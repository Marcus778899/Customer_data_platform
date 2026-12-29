// 放到出件區：逐列回答「現在讀得到嗎」
import type { ExportList, ExportShare, OutboundReader } from '../../api/types'
import { LucideIcon } from '../../components/LucideIcon'
import { canShareAgain, day, when } from './model'

export type ReaderAct =
  | { kind: 'share' }
  | { kind: 'reshare' | 'unshare' | 'remove'; share: ExportShare }

function Row({
  share,
  expires,
  again,
  onAct,
}: {
  share: ExportShare
  expires: string
  again: boolean
  onAct: (act: ReaderAct) => void
}) {
  const { name, status } = share
  return (
    <tr>
      <td className="first">
        <b>{name}</b>
      </td>
      <td data-label="現在">
        {status === 'ACTIVE' && (
          <>
            <span className="ex-can yes">
              <LucideIcon name="circle-check" />
              可以讀
            </span>
            <small>
              到 <span className="nw">{day(expires)}</span> 為止
            </small>
          </>
        )}
        {status === 'REVOKED' && (
          <>
            <span className="ex-can no">
              <LucideIcon name="ban" />
              不能登入
            </span>
            <small>帳號已撤銷</small>
          </>
        )}
        {status === 'MISSING' && (
          <>
            <span className="ex-can lost">
              <LucideIcon name="circle-alert" />
              沒有人讀得到
            </span>
            <small>{again ? '當時的帳號已經不在，現在有同名的新帳號' : '當時的帳號已經不在'}</small>
          </>
        )}
      </td>
      <td data-label="放的時間">
        {when(share.shared_at)}
        <small>{share.shared_by.display_name}</small>
      </td>
      <td>
        <div className="sup-acts">
          {status === 'ACTIVE' ? (
            <button type="button" className="btn secondary sm" aria-label={`收回 ${name} 的這份名單`} onClick={() => onAct({ kind: 'unshare', share })}>
              收回…
            </button>
          ) : (
            <>
              {again && (
                <button type="button" className="btn secondary sm" aria-label={`重新放給 ${name}`} onClick={() => onAct({ kind: 'reshare', share })}>
                  重新放…
                </button>
              )}
              <button type="button" className={`btn ${again ? 'ghost-dark' : 'secondary'} sm`} aria-label={`移除 ${name}`} onClick={() => onAct({ kind: 'remove', share })}>
                移除…
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  )
}

export function Outbound({
  e,
  readers,
  onAct,
}: {
  e: ExportList
  /** GET /outbound-readers；還沒讀到或讀不到為 undefined */
  readers: readonly OutboundReader[] | undefined
  onAct: (act: ReaderAct) => void
}) {
  if (e.status === 'EXPIRED' || !e.expires_at) {
    return (
      <section className="ex-sec">
        <div className="au-h">
          <h2>放到出件區</h2>
        </div>
        <p className="muted">已經沒有帳號讀得到。當時放給誰，看下面的紀錄。</p>
      </section>
    )
  }
  const expires = e.expires_at
  const noAccounts = readers !== undefined && readers.length === 0
  return (
    <section className="ex-sec">
      <div className="au-h">
        <h2>放到出件區</h2>
        {!noAccounts && (
          <button type="button" className="btn secondary" onClick={() => onAct({ kind: 'share' })}>
            <LucideIcon name="plus" />
            放給一個帳號…
          </button>
        )}
      </div>
      <p className="muted">對方用自己的帳號直接來讀，不用傳檔案。只有列在這裡的帳號讀得到這份名單。</p>
      {e.readers.length === 0 ? (
        <div className="card msg">
          {noAccounts ? (
            <>
              <h3 className="sec">還沒有任何對方的帳號</h3>
              <p>帳號由維運人員建立。把對方是誰告訴他們，建好後再回來這裡放。</p>
            </>
          ) : (
            <p>還沒有放給任何帳號，所以現在沒有人能從出件區讀到這份名單。</p>
          )}
        </div>
      ) : (
        <table className="stack ex-rd">
          <thead>
            <tr>
              <th scope="col">帳號</th>
              <th scope="col">現在讀得到嗎</th>
              <th scope="col">誰放的</th>
              <th scope="col">
                <span className="sr">動作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {e.readers.map((s) => (
              <Row key={s.name} share={s} expires={expires} again={canShareAgain(s, readers ?? [])} onAct={onAct} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
