// 客戶頁第一塊：他收不收得到行銷訊息（設計稿 cu-*）
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { getProfileSuppression } from '../../api/client'
import type { ProfileSuppression, Suppression } from '../../api/types'
import { shortTime } from '../../audience/time'
import { AuthContext } from '../../auth'
import { LucideIcon } from '../../components/LucideIcon'
import { RequestId, Skeleton } from '../../components/ui'
import { addedBy, identifierText, SOURCE_LABEL } from '../../plain'
import { useFetch } from '../../useFetch'
import { num } from '../entry-holds/model'
import { LiftDialog } from './LiftDialog'
import { LiftFlash, type Lifted } from './LiftFlash'
import { MarkDialog } from './MarkDialog'
import { sourceText } from './model'
import { SOURCE_ICON } from './SourceCell'

/** API 只給最近解除的 20 筆 */
const LIFTED_LIMIT = 20

function Row({ s, lifted }: { s: Suppression; lifted?: boolean }) {
  return (
    <li>
      <time dateTime={s.created_at}>{shortTime(s.created_at)}</time>
      <div className="sup-src">
        <LucideIcon name={SOURCE_ICON[s.source]} />
        <div>
          {s.source === 'MANUAL' ? SOURCE_LABEL.MANUAL : sourceText(s)}
          {s.source === 'IMPORT' && !lifted && <small>名單上是 {identifierText(s.target)}</small>}
          {!lifted && s.note && <p className="note">「{s.note}」</p>}
        </div>
      </div>
      {lifted && s.lifted_at ? (
        <div className="by">
          {s.lifted_by?.display_name ?? '管理金鑰'}在 {shortTime(s.lifted_at)} 解除
          <p className="note">「{s.lift_reason}」</p>
        </div>
      ) : (
        <div className="by">{addedBy(s)}</div>
      )}
    </li>
  )
}

export function CustomerBlock({ profileId, name }: { profileId: string; name: string }) {
  // 沒有登入資訊（頁面元件單獨渲染時）就沒有這一塊：不查、不顯示
  const role = useContext(AuthContext)?.user.role
  const load = useCallback(() => getProfileSuppression(profileId), [profileId])
  const { data, error, reload } = useFetch<ProfileSuppression>(role ? load : null)
  const [dialog, setDialog] = useState<'mark' | 'lift' | null>(null)
  const [done, setDone] = useState<Lifted | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const focusHeading = useRef(false)

  useEffect(() => {
    if (!data || !focusHeading.current) return
    focusHeading.current = false
    heading.current?.focus()
  }, [data])

  if (!role) return null
  const flash = done && (
    <LiftFlash
      key={done.suppressionId}
      done={done}
      onClose={() => setDone(null)}
      onSeeNew={() => {
        setDone(null)
        focusHeading.current = true
        reload()
      }}
    />
  )
  if (error) {
    // 解除成功的提示要留著，重讀失敗不代表剛才沒做成
    return (
      <>
        {flash}
        <div className="sup-me msg error" role="alert">
          <p>
            <strong>暫時不知道他有沒有被封鎖。</strong>
          </p>
          <p>
            伺服器暫時無法回應。查到之前，請不要告訴客戶收得到或收不到。 <RequestId error={error} />
          </p>
          <p>
            <button type="button" className="btn secondary" onClick={reload}>
              重試
            </button>
          </p>
        </div>
      </>
    )
  }

  if (!data) {
    return (
      <>
        {flash}
        <Skeleton lines={2} />
      </>
    )
  }

  const on = data.suppressed
  const admin = role === 'ADMIN'
  const canMark = role !== 'VIEWER'
  const why = on ? (admin ? null : '只有管理員能解除封鎖。') : canMark ? null : '你的角色是檢視者。要加入請找編輯者或管理員。'
  const lifted = data.lifted.length
  return (
    <>
      {flash}
      <section className={`sup-me${on ? ' on' : ''}`} aria-label="行銷訊息">
        <div className="sup-me-top">
          <LucideIcon name={on ? 'bell-off' : 'bell'} />
          <div>
            <h2 tabIndex={-1} ref={heading}>
              {on ? '收不到行銷訊息' : '沒有被封鎖'}
            </h2>
            <p>
              {!on
                ? '行銷訊息會照常發給他。'
                : data.active_count > data.active.length
                  ? `名單上有他的 ${num(data.active_count)} 筆封鎖，下面列最新的 ${num(data.active.length)} 筆。交易通知照常發送。`
                  : `名單上有他的 ${num(data.active_count)} 筆封鎖。交易通知（訂單、出貨、驗證碼）照常發送。`}
            </p>
          </div>
          <button
            type="button"
            className={`btn secondary${why ? ' off' : ''}`}
            aria-disabled={why ? true : undefined}
            aria-describedby={why ? 'sup-me-why' : undefined}
            onClick={() => !why && setDialog(on ? 'lift' : 'mark')}
          >
            {on ? (
              '解除封鎖…'
            ) : (
              <>
                <LucideIcon name="bell-off" />
                加入封鎖名單…
              </>
            )}
          </button>
        </div>
        {why && (
          <p className="jh-why" id="sup-me-why">
            {why}
          </p>
        )}
        {data.active.length > 0 && (
          <ol className="sup-log" aria-label="目前的封鎖，新到舊">
            {data.active.map((s) => (
              <Row key={s.suppression_id} s={s} />
            ))}
          </ol>
        )}
        {lifted > 0 && (
          <details>
            <summary>
              看解除過的{lifted >= LIFTED_LIMIT && '最近'} {lifted} 筆
            </summary>
            <ol className="sup-log gone" aria-label="解除過的封鎖，新到舊">
              {data.lifted.map((s) => (
                <Row key={s.suppression_id} s={s} lifted />
              ))}
            </ol>
          </details>
        )}
      </section>
      {dialog === 'lift' && data.active[0] && (
        <LiftDialog
          row={data.active[0]}
          name={name}
          initial={{ list: data.active, count: data.active_count, asOf: data.as_of }}
          onClose={(changed) => {
            setDialog(null)
            if (changed) reload()
          }}
          onDone={(r) => {
            setDialog(null)
            setDone(r)
            reload()
          }}
        />
      )}
      {dialog === 'mark' && (
        <MarkDialog
          profileId={profileId}
          name={name}
          onClose={(changed) => {
            setDialog(null)
            if (changed) reload()
          }}
          onDone={() => {
            focusHeading.current = true
            setDialog(null)
            reload()
          }}
        />
      )}
    </>
  )
}
