// 名單：一列一筆封鎖
import type { Suppression } from '../../api/types'
import { shortTime } from '../../audience/time'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { addedBy, identifierText } from '../../plain'
import { subjectName } from './model'
import { SourceCell } from './SourceCell'

function Who({ s }: { s: Suppression }) {
  const name = subjectName(s)
  let sub
  if (!s.profile_id) {
    sub =
      s.status === 'LIFTED' ? (
        '還不認得就解除了'
      ) : (
        <span className="sup-hold">
          <LucideIcon name="bookmark" />
          還不認得，先記住
        </span>
      )
  } else if (s.target.type !== 'PROFILE') sub = `以 ${identifierText(s.target)} 加入`
  else if (s.profile_identifier && s.profile_name) sub = identifierText(s.profile_identifier)
  return (
    <>
      <span className="sup-who">
        {s.profile_id ? <AppLink to={`/customers/${encodeURIComponent(s.profile_id)}`}>{name}</AppLink> : name}
      </span>
      {sub && <small>{sub}</small>}
    </>
  )
}

/** 解除鈕的可讀名稱要帶是誰 */
function liftLabel(s: Suppression): string {
  if (!s.profile_id && /^\*+$/.test(s.target.value)) return `解除「一個${identifierText(s.target).replace('（已遮罩）', '號碼')}」的封鎖`
  return `解除「${subjectName(s)}」的封鎖`
}

export function SuppressionTable({
  items,
  caption,
  lifted,
  onLift,
}: {
  items: Suppression[]
  caption: string
  lifted: boolean
  /** 只有管理員才傳 */
  onLift?: (s: Suppression) => void
}) {
  return (
    <table className={`stack sup-list${lifted ? ' gone' : onLift ? ' can' : ''}`}>
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">誰</th>
          <th scope="col">怎麼來的</th>
          <th scope="col">{lifted ? '加入' : '加入時間、誰加的'}</th>
          {lifted && <th scope="col">解除</th>}
          {!lifted && onLift && (
            <th scope="col">
              <span className="sr">動作</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {items.map((s) => (
          <tr key={s.suppression_id}>
            <td data-label="誰" className="who">
              <Who s={s} />
            </td>
            <td className="src">
              <SourceCell s={s} />
            </td>
            <td data-label="加入">
              <time dateTime={s.created_at}>{shortTime(s.created_at)}</time>
              <small>{addedBy(s)}</small>
            </td>
            {lifted && s.lifted_at && (
              <td data-label="解除">
                <time dateTime={s.lifted_at}>{shortTime(s.lifted_at)}</time>
                <small>{s.lifted_by?.display_name ?? '管理金鑰'}</small>
                <small>「{s.lift_reason}」</small>
              </td>
            )}
            {!lifted && onLift && (
              <td>
                <div className="sup-acts">
                  <button type="button" className="btn secondary sm" aria-label={liftLabel(s)} onClick={() => onLift(s)}>
                    解除…
                  </button>
                </div>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
