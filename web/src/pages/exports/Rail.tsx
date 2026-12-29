// 右欄：會放進名單幾人、怎麼減的、檔案有哪幾欄、匯出鈕（設計稿 en-rail）
import type { ReactNode, RefObject } from 'react'
import type { ApiError } from '../../api/client'
import type { ExportPreview, IdentifierType } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { IDENTIFIER_HEADERS, type Consent, type Verdict } from './create'
import { isForbidden, isLogin, num, type LoginCheck } from './model'
import { ReqId } from './ReqId'
import { LoginTrouble } from './Trouble'
import { Waterfall } from './Waterfall'

export interface Column {
  header: string
  pii: boolean
  attribute: boolean
}

function ConsentNote({ kind, unknown }: { kind: Consent; unknown: number }) {
  if (kind === 'none') return null
  return (
    <small>
      <span className="ex-unk" aria-hidden="true" />
      {kind === 'some' && (
        <>
          其中 {num(unknown)} 人不知道有沒有<span className="nw">同意收行銷訊息</span>，<span className="nw">照樣放進去</span>
        </>
      )}
      {kind !== 'some' && (
        <>
          全部都不知道有沒有<span className="nw">同意收行銷訊息</span>
        </>
      )}
      {kind === 'noRule' && (
        <>
          ，因為還沒有<span className="nw">指定退訂欄位。</span>
          <AppLink to="/fields?tab=opt-out">去指定</AppLink>
        </>
      )}
      {kind === 'allUnread' && '：可能沒有指定退訂欄位，或這些人都還沒有填'}
    </small>
  )
}

export function Rail({
  segmentId,
  heading,
  verdict,
  data,
  dataIdentifiers,
  error,
  checked,
  computing,
  consent,
  columns,
  unconfirmed,
  unconfirmedBox,
  onExport,
  onRecount,
  onLogin,
}: {
  segmentId: string
  heading: RefObject<HTMLHeadingElement | null>
  verdict: Verdict
  /** 目前或上一次算好的人數，與那次勾的聯絡方式 */
  data: ExportPreview | undefined
  dataIdentifiers: IdentifierType[]
  error: ApiError | undefined
  checked: boolean
  /** 人數還沒回來；跟能不能按是兩回事（重讀失敗時也可能還在算） */
  computing: boolean
  consent: Consent
  columns: Column[]
  unconfirmed: boolean
  unconfirmedBox: ReactNode
  onExport: () => void
  onRecount: () => void
  onLogin: () => Promise<LoginCheck>
}) {
  const c = data?.counts
  const waiting = verdict.kind === 'wait' || computing
  const nobody = verdict.kind === 'nobody'
  const compared = dataIdentifiers.length > 0 && checked
  const stale = !error && waiting && compared
  const pii = columns.filter((x) => x.attribute && x.pii)
  const ids = columns.filter((x) => !x.attribute)
  const canExport = verdict.enabled && !unconfirmed
  const off = (enabled: boolean, extra = '') => ({
    type: 'button' as const,
    className: `btn${enabled ? '' : ' off'}${extra}`,
    'aria-disabled': enabled ? undefined : true,
  })

  let head: ReactNode
  let note: ReactNode = null
  if (error) {
    const slow = error.code === 'AUDIENCE_QUERY_TIMEOUT'
    head = (
      <p className="ct-n">
        <strong className="none">{slow ? '這次算太久，沒有算出來' : isForbidden(error) || isLogin(error) ? '沒有算出來' : '暫時算不出人數'}</strong>
      </p>
    )
    if (error.status === 401) note = <LoginTrouble onLogin={onLogin} onIn={onRecount} />
    else if (!isForbidden(error)) {
      note = (
        <p className="ct-note err" role="alert">
          {slow ? '受眾人數多或條件複雜時會這樣。' : error.status === 0 ? '連不上伺服器。' : '伺服器暫時無法回應。'}
          {checked && '你的勾選都還在。'}
          <ReqId error={error} />
        </p>
      )
    }
  } else if (!c) {
    head = (
      <>
        <p className="ct-busy" role="status">
          計算中
        </p>
        <span className="skel ex-skel-n" />
      </>
    )
  } else if (nobody) {
    head = (
      <p className="ct-n">
        <strong>0</strong>
        <span>人</span>
      </p>
    )
    note = <p className="ct-note">{verdict.text}</p>
  } else if (!checked) {
    head = (
      <p className="ct-n">
        <strong className="none">先勾要用什麼聯絡他們</strong>
      </p>
    )
  } else if (!compared) {
    head = (
      <p className="ct-busy" role="status">
        計算中
      </p>
    )
  } else {
    head = (
      <>
        <p className="ct-n" role="status">
          <strong>{num(c.exported)}</strong>
          <span>人</span>
        </p>
        {waiting && (
          <p className="ct-busy" role="status">
            重新計算中
          </p>
        )}
      </>
    )
  }

  /** 匯出鈕下面那一句；有未確認時不寫「按下去會再請你確認」 */
  const why = nobody || (unconfirmed && verdict.kind === 'ready') ? '' : verdict.text
  const exportLabel = verdict.kind === 'ready' || verdict.kind === 'empty' ? `匯出 ${num(c!.exported)} 人…` : '匯出…'

  return (
    <section className={`ct${stale ? ' stale' : ''}`} aria-label="名單摘要">
      <div className="ct-top">
        <h2 tabIndex={-1} ref={heading}>
          {error ? '名單摘要' : '會放進名單'}
        </h2>
        {head}
      </div>
      {!error && !nobody && c && (
        <Waterfall
          counts={c}
          columns={compared ? dataIdentifiers.map((t) => ({ kind: 'IDENTIFIER' as const, header: IDENTIFIER_HEADERS[t] })) : null}
          consent={<ConsentNote kind={consent} unknown={c.consent_unknown} />}
        />
      )}
      {!error && !c && (
        <div className="ex-wf">
          <span className="skel" />
          <span className="skel" />
          <span className="skel" />
        </div>
      )}
      {note}
      {columns.length > 0 && (
        <div className="ex-cols">
          <h3>檔案會有這幾欄</h3>
          <ol className="ex-head">
            {columns.map((x) => (
              <li key={`${x.attribute}-${x.header}`}>
                {x.header}
                {x.pii && <small>個資</small>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {pii.length > 0 && (
        <p className="ct-note warn">
          你勾了 {pii.length} 個個資欄位：{pii.map((x) => x.header).join('、')}。
          {ids.length > 0 && `${ids.map((x) => x.header).join('、')}也是個資。`}檔案裡都不遮罩。
        </p>
      )}
      <div className="sup-go">
        {unconfirmedBox}
        {(verdict.kind === 'tooSlow' || verdict.kind === 'failed') && (
          <button type="button" className="btn ex-gapb" onClick={onRecount}>
            再算一次
          </button>
        )}
        {verdict.kind === 'tooSlow' ? (
          <>
            {checked && <p className="ex-gapb">不等人數也可以先做，做好後、下載前就看得到少了誰。</p>}
            <button {...off(canExport, ' secondary')} aria-describedby={why ? 'ex-go-why' : undefined} onClick={() => !unconfirmed && onExport()}>
              不等人數，直接做…
            </button>
          </>
        ) : nobody ? (
          <AppLink className="btn secondary" to={`/audience/${encodeURIComponent(segmentId)}`}>
            回受眾看條件
          </AppLink>
        ) : (
          <button {...off(canExport)} aria-describedby={why ? 'ex-go-why' : undefined} onClick={() => !unconfirmed && onExport()}>
            <LucideIcon name="file-down" />
            {exportLabel}
          </button>
        )}
        {why && <p id="ex-go-why">{why}</p>}
      </div>
    </section>
  )
}
