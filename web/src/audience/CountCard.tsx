// 會圈到誰：像帳單一樣把人數算給你看
import { ApiError } from '../api/client'
import type { Estimate } from '../api/types'
import { AppLink } from '../components/AppLink'
import { LucideIcon } from '../components/LucideIcon'
import { shortTime } from './time'

export const isTimeout = (e: ApiError) => e.code === 'AUDIENCE_QUERY_TIMEOUT'
export const count = (n: number) => n.toLocaleString('en-US')
export function share(e: Estimate): number {
  return e.total ? Math.round((e.count / e.total) * 1000) / 10 : 0
}

export function CountCard({
  estimate,
  error,
  busy,
  empty,
  excluding,
  note,
  onRetry,
  canSave,
  locked,
}: {
  estimate: Estimate | undefined
  error: ApiError | undefined
  busy: boolean
  /** 沒有可以算的條件時寫的字 */
  empty?: string
  excluding: boolean
  note?: string
  onRetry: () => void
  canSave?: boolean
  /** 條件用到只有管理員能用的欄位、而且看的人不是管理員；savedId = 存過的受眾 */
  locked?: { savedId?: string }
}) {
  const invalid = error && (error.status === 400 || error.code === 'AUDIENCE_CYCLE')
  const shown = empty || error ? undefined : estimate
  return (
    <section className={`ct${busy && shown ? ' stale' : ''}`} aria-label="人數預估">
      <div className="ct-top">
        <h2>會圈到</h2>
        {shown ? (
          <>
            <p className="ct-n" aria-live="polite">
              <strong>{count(shown.count)}</strong>
              <span>人</span>
            </p>
            {shown.count > 0 && (
              <>
                <div className="ct-bar" aria-hidden="true">
                  <i style={{ width: `${share(shown)}%` }} />
                </div>
                <span className="muted num">占全部客戶 {share(shown)}%</span>
              </>
            )}
          </>
        ) : empty ? (
          <>
            <p className="ct-n">
              <strong className="none">{empty}</strong>
            </p>
            <span className="muted">加入條件後，這裡會馬上顯示人數和幾位樣本。</span>
          </>
        ) : error ? (
          <p className="ct-n">
            <strong className="none">算不出來</strong>
          </p>
        ) : (
          <p role="status">
            <span className="ct-busy">計算中</span>
          </p>
        )}
      </div>
      {shown && shown.count > 0 && (
        <dl className="ct-led">
          <dt>全部客戶</dt>
          <dd>{count(shown.total)}</dd>
          {excluding ? (
            <>
              <dt>符合條件</dt>
              <dd>{count(shown.matched)}</dd>
              <dt>其中要排除</dt>
              <dd>− {count(shown.excluded)}</dd>
              <dt className="sum">會圈到</dt>
              <dd className="sum">{count(shown.count)}</dd>
            </>
          ) : (
            <>
              <dt className="sum">符合條件</dt>
              <dd className="sum">{count(shown.matched)}</dd>
            </>
          )}
        </dl>
      )}
      {error && !empty && (
        <p className="ct-note err" role="alert">
          {invalid && locked ? (
            <>
              這個受眾用到只有管理員能用的欄位，這一頁算不出人數。
              {locked.savedId && (
                <>
                  存好的人數請看
                  <AppLink className="nw" to={`/audience/${encodeURIComponent(locked.savedId)}`}>
                    受眾頁
                  </AppLink>
                  。
                </>
              )}
            </>
          ) : invalid
            ? '先改好標紅的條件，才能算人數。'
            : isTimeout(error)
              ? `條件太多，算太久了。${canSave ? '條件還在，可以照常儲存；' : ''}稍後再算，或少放幾個條件。`
              : '人數載入失敗，請再試一次。'}
          {!invalid && (
            <>
              <br />
              <button type="button" className="btn secondary sm" onClick={onRetry}>
                <LucideIcon name="rotate-cw" />
                再算一次
              </button>
            </>
          )}
        </p>
      )}
      {shown?.count === 0 && <p className="ct-note warn">沒有人符合。把條件逐一移除看看，通常是其中一個數字太嚴。</p>}
      {shown && shown.total > 0 && share(shown) >= 95 && <p className="ct-note warn">這幾乎是全部客戶。確認一下是不是少了條件。</p>}
      {note && <p className="ct-note">{note}</p>}
      {shown && (
        <div className="ct-foot">
          {busy ? (
            <span className="ct-busy" role="status">
              重新計算中
            </span>
          ) : (
            <>
              <span>{shortTime(shown.as_of)} 計算</span>
              <button type="button" className="btn link sm" onClick={onRetry}>
                <LucideIcon name="rotate-cw" />
                重新計算
              </button>
            </>
          )}
        </div>
      )}
    </section>
  )
}
