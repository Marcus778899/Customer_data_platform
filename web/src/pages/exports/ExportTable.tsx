import type { CSSProperties } from 'react'
import type { ExportList } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { badge, columnSummary, day, num, percent, shortDay, when } from './model'

const FAILED_WHY = {
  QUERY_TIMEOUT: '算太久，超過時間上限',
  TOO_MANY_ROWS: '人太多，超過 1,000,000 人',
  PROCESSING_FAILED: '製作時出了問題',
}

function People({ e }: { e: ExportList }) {
  const c = e.counts
  if (!c) return <span className="muted">{e.status === 'PREPARING' ? '做好才知道' : '沒有名單'}</span>
  const lost = c.members - c.exported
  return (
    <>
      <b>{num(c.exported)}</b> 人
      <div className="ex-mini" aria-hidden="true">
        {c.exported > 0 && <i style={{ '--w': percent(c.exported, c.members) } as CSSProperties} />}
        {lost > 0 && <u style={{ '--s': percent(lost, c.members) } as CSSProperties} />}
      </div>
      <small>
        受眾 {num(c.members)} 人，<span className="nw">少 {num(lost)} 人</span>
      </small>
    </>
  )
}

function Now({ e }: { e: ExportList }) {
  if (e.status === 'PREPARING') return <span className="ct-busy">製作中</span>
  const b = badge(e)
  const readable = e.readers.filter((r) => r.status === 'ACTIVE').length
  return (
    <>
      <span className={`badge b-${b.tone}`}>{b.label}</span>
      {e.status === 'FAILED' && <small>{e.failure ? FAILED_WHY[e.failure] : ''}</small>}
      {e.status === 'EXPIRED' && <small>{e.purged_at ? '內容已刪除，只剩紀錄' : '已經讀不到，正在刪除'}</small>}
      {e.status === 'READY' && e.expires_at && (
        <small>
          {e.csv_available && e.csv_expires_at ? (
            <>
              <span className="nw">CSV 到 {shortDay(e.csv_expires_at)}，</span>
              <span className="nw">名單到 {day(e.expires_at)}</span>
            </>
          ) : (
            <>名單到 {day(e.expires_at)}，還可以放到出件區</>
          )}
        </small>
      )}
      {e.readers.length > 0 && (
        <small>
          放給 {e.readers.length} 個帳號，{readable} 個讀得到
        </small>
      )}
    </>
  )
}

const HEAD = (
  <thead>
    <tr>
      <th scope="col">匯出的受眾</th>
      <th scope="col">放進名單</th>
      <th scope="col">現在能做什麼</th>
      <th scope="col">誰匯出的</th>
    </tr>
  </thead>
)

export function ExportTable({ items, more }: { items: readonly ExportList[]; more: boolean }) {
  return (
    <table className="stack ex-list">
      <caption>
        已顯示 {items.length} 次匯出{more || items.length > 1 ? '，新到舊' : ''}
      </caption>
      {HEAD}
      <tbody>
        {items.map((e) => (
          <tr key={e.export_id} className={e.status === 'EXPIRED' ? 'gone' : undefined}>
            <td className="first">
              <span className="ex-name">
                <AppLink to={`/exports/${encodeURIComponent(e.export_id)}`}>{e.segment_name}</AppLink>
              </span>
              <small>{columnSummary(e.columns)}</small>
            </td>
            <td className="ex-num" data-label="人數">
              <People e={e} />
            </td>
            <td data-label="現在">
              <Now e={e} />
            </td>
            <td data-label="匯出">
              {when(e.created_at)}
              <small>{e.created_by.display_name}</small>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function ExportTableSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <span className="sr">載入中</span>
      <table className="stack ex-list" aria-hidden="true">
        <tbody>
          {[0, 1, 2].map((i) => (
            <tr key={i}>
              {[80, 60, 70, 50].map((w) => (
                <td key={w}>
                  <span className="skel" style={{ width: `${w}%` }} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
