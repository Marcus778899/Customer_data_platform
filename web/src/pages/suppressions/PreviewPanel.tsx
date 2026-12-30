// 會加入封鎖名單：像帳單一樣從檔案列數一路減到加入數
import type { CSSProperties, ReactNode } from 'react'
import type { ApiError } from '../../api/client'
import type { ImportResult } from '../../api/types'
import { shortTime } from '../../audience/time'
import { AppLink } from '../../components/AppLink'
import { RequestId } from '../../components/ui'
import { addedBy } from '../../plain'
import { num } from '../entry-holds/model'
import { unsureLead } from './unsure'
import type { Done, useUpload } from './useUpload'

function Ledger({ total, duplicated, invalid, added, label }: { total: number; duplicated: number; invalid: number; added: number; label: string }) {
  return (
    <dl className="ct-led">
      <dt>檔案裡共</dt>
      <dd>{num(total)}</dd>
      <dt>重複的，只算一次</dt>
      <dd>−{num(duplicated)}</dd>
      <dt>格式不對或空白，略過</dt>
      <dd>−{num(invalid)}</dd>
      <dt className="sum">{label}</dt>
      <dd className="sum">{num(added)}</dd>
    </dl>
  )
}

export function PreviewPanel({
  done,
  result,
  error,
  busyRows,
  onRetry,
  noun,
  columnName,
  upload,
  onSubmit,
  onCheck,
}: {
  done: Done | null
  result: ImportResult | undefined
  error: ApiError | undefined
  /** 計算中時正在比對幾列 */
  busyRows: number | null
  onRetry: () => void
  noun: string
  columnName: string
  upload: ReturnType<typeof useUpload>
  onSubmit: () => void
  onCheck: () => void
}) {
  if (done) {
    const b = done.batch
    const verdict = done.found?.verdict
    // 分不出是哪一批時不挑一批給人看
    if (verdict === 'unclear') return null
    return (
      <div className="au-side" id="sup-result">
        <section className="ct" aria-label={verdict === 'earlier' ? '先前那次上傳' : '這次上傳'}>
          <div className="ct-top">
            <h2>{b.file_name ?? '（沒有檔名）'}</h2>
            <p className="muted">
              {addedBy(b)} {shortTime(b.created_at)} 上傳
              {b.note && (
                <>
                  <br />
                  {b.note}
                </>
              )}
            </p>
          </div>
          <Ledger total={b.total} duplicated={b.duplicated} invalid={b.invalid} added={b.added} label="已加入" />
        </section>
      </div>
    )
  }

  const { state, busy } = upload
  const blocked = state.kind === 'unknown' || state.kind === 'notAdded'
  const head = (body: ReactNode) => (
    <div className="ct-top">
      <h2>會加入封鎖名單</h2>
      {body}
    </div>
  )
  const none = (text: string) => (
    <p className="ct-n">
      <strong className="none">{text}</strong>
    </p>
  )

  let content
  if (error) {
    const forbidden = error.code === 'FORBIDDEN'
    // 4xx 再算幾次都一樣，請人重新整理；其他才是伺服器沒回應
    const refused = error.status === 400 || error.status === 403
    content = (
      <>
        {head(none('現在算不出來'))}
        <p className="ct-note err" role="alert">
          {forbidden
            ? '你的角色不能上傳名單，請編輯者或管理員來做。還沒有封鎖任何人。'
            : refused
              ? '沒有算出來，請重新整理再試一次。還沒有封鎖任何人。'
              : '伺服器暫時無法回應，還沒有封鎖任何人。你選的檔案和欄位都還在。'}{' '}
          <RequestId error={error} />
          {!refused && (
            <>
              <br />
              <button type="button" className="btn secondary sm" onClick={onRetry}>
                再算一次
              </button>
            </>
          )}
        </p>
      </>
    )
  } else if (busyRows !== null) {
    content = (
      <div role="status" aria-busy="true">
        {head(
          <>
            {none('計算中')}
            <span className="ct-busy">正在比對 {num(busyRows)} 列</span>
          </>,
        )}
      </div>
    )
  } else if (!result) {
    content = (
      <>
        {head(none('選好檔案和欄位，這裡會先算給你看'))}
        <p className="ct-note">算完、按下「加入」之前，不會封鎖任何人。</p>
      </>
    )
  } else if (result.added === 0) {
    content = (
      <>
        {head(
          <p className="ct-n">
            <strong>0</strong>
            <span>{noun}</span>
          </p>,
        )}
        <p className="ct-note err" role="alert">
          「{columnName}」這一欄沒有任何{noun.replace(/^個/, '').trimEnd()}，{num(result.total)} 列都格式不對。是不是選錯欄了？
        </p>
        <div className="sup-go">
          <button type="button" className="btn off" aria-disabled="true">
            加入
          </button>
          <p>有可用的內容才能加入。</p>
        </div>
      </>
    )
  } else {
    content = (
      <>
        {head(
          <>
            <p className="ct-n" role="status">
              <strong>{num(result.added)}</strong>
              <span>{noun}</span>
            </p>
            <div className="sup-split" style={{ '--in': `${(result.matched / result.added) * 100}%` } as CSSProperties} aria-hidden="true">
              <i />
              <u />
            </div>
            <ul className="sup-key">
              <li>
                <span>
                  <b>{num(result.matched)}</b> 個是現在的客戶，立刻封鎖
                </span>
              </li>
              <li className="later">
                <span>
                  <b>{num(result.unmatched)}</b> 個還不認得，先記住
                </span>
              </li>
            </ul>
          </>,
        )}
        <Ledger total={result.total} duplicated={result.duplicated} invalid={result.invalid} added={result.added} label="會加入" />
        {result.already_suppressed > 0 && (
          <p className="ct-note">其中 {num(result.already_suppressed)} 個本來就在封鎖中，再加一筆紀錄，狀態不變。</p>
        )}
        <div className="sup-go">
          {state.kind === 'unknown' && (
            <div className="msg error" role="alert">
              <p>
                <strong>{unsureLead(state.error.status)}不確定有沒有加入</strong>
              </p>
              <p>
                {state.before === undefined
                  ? '沒辦法自動查出剛才那一份，請到上傳紀錄確認，不要直接重送。'
                  : '先查上傳紀錄，再決定要不要重送。'}{' '}
                <RequestId error={state.error} />
              </p>
              <p>
                {state.before === undefined ? (
                  <AppLink className="btn secondary" to="/suppressions?tab=imports">
                    到上傳紀錄查看
                  </AppLink>
                ) : (
                  <button type="button" className="btn secondary" aria-disabled={busy || undefined} onClick={() => !busy && onCheck()}>
                    查結果
                  </button>
                )}
              </p>
            </div>
          )}
          {state.kind === 'notAdded' && (
            <div className="sup-again">
              <div className="msg info ex-info" role="status">
                <p>
                  <b>查過了，上傳紀錄裡還沒有剛才那一批。</b>檔案和欄位都還在，可以再送一次：會先再查一遍，有就直接顯示結果。
                </p>
              </div>
              <button type="button" className="btn" aria-disabled={busy || undefined} onClick={() => !busy && onSubmit()}>
                {busy ? '加入中…' : '再送一次'}
              </button>
            </div>
          )}
          {state.kind === 'forbidden' && state.prior && (
            <div className="msg warn" role="alert">
              <p>
                <b>這次沒有加入，你的角色不能上傳名單。</b>先前送出的那一次，請到
                <AppLink to="/suppressions?tab=imports">上傳紀錄</AppLink>看。
              </p>
            </div>
          )}
          {state.kind === 'forbidden' && !state.prior && (
            <div className="msg error" role="alert">
              <p>
                <strong>沒有加入，你的角色不能上傳名單</strong>
              </p>
              <p>請編輯者或管理員來做。</p>
            </div>
          )}
          {state.kind === 'rejected' && state.prior && (
            <div className="msg warn" role="alert">
              <p>
                <b>這次沒有送出。</b>先前送出的那一次還沒看到，再按一次會先查一遍。 <RequestId error={state.error} />
              </p>
            </div>
          )}
          {state.kind === 'rejected' && !state.prior && (
            <div className="msg error" role="alert">
              <p>
                沒有送出，請重新整理再試一次。 <RequestId error={state.error} />
              </p>
            </div>
          )}
          {state.kind !== 'notAdded' && (
            <>
              <button
                type="button"
                className={`btn${blocked ? ' off' : ''}`}
                aria-disabled={busy || blocked || undefined}
                onClick={() => !busy && !blocked && onSubmit()}
              >
                {busy && !blocked ? '加入中…' : `加入 ${num(result.added)} ${noun}`}
              </button>
              <p>{busy ? '請先不要關閉這一頁。' : '加入後立刻生效。已經送出的訊息收不回來。'}</p>
            </>
          )}
        </div>
      </>
    )
  }

  return (
    <div className="au-side" id="sup-result">
      <section className="ct" aria-label="預覽">
        {content}
      </section>
    </div>
  )
}
