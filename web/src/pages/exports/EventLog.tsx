// 誰做過什麼：新到舊，全部載入後最後接「匯出」那一列；讀不到只在這一塊重試
import type { ExportEvent, ExportList } from '../../api/types'
import { MoreControls } from '../../components/ui'
import type { usePagedList } from '../../hooks'
import { num, when } from './model'
import { ReqId } from './ReqId'

function What({ event }: { event: ExportEvent }) {
  if (event.action === 'DOWNLOADED') return <b>下載 CSV</b>
  if (event.action === 'SHARED') {
    return (
      <>
        <b>放給</b> {event.reader}
      </>
    )
  }
  return (
    <>
      <b>從</b> {event.reader} <b>收回</b>
    </>
  )
}

export function EventLog({ e, log }: { e: ExportList; log: ReturnType<typeof usePagedList<ExportEvent>> }) {
  const { data, items, next, error, loading, reload, loadMore, moreBusy, moreError } = log
  return (
    <section className="ex-sec">
      <div className="au-h">
        <h2>誰做過什麼</h2>
      </div>
      <div className="ex-log">
        {loading && (
          <div role="status" aria-busy="true" style={{ padding: 'var(--space-4)' }}>
            <span className="sr">正在讀取操作紀錄</span>
            <span className="skel" />
            <span className="skel" />
          </div>
        )}
        {error && (
          <div style={{ padding: 'var(--space-4)' }}>
            <div className="msg error" role="alert">
              <p>
                <strong>暫時讀不到操作紀錄</strong>
              </p>
              <p>
                其他部分不受影響。
                <ReqId error={error} />
              </p>
              <p>
                <button type="button" className="btn secondary" onClick={reload}>
                  重試
                </button>
              </p>
            </div>
          </div>
        )}
        {data && (
          <ol className="sup-log">
            {items.map((x) => (
              <li key={x.event_id}>
                <time dateTime={x.at}>{when(x.at)}</time>
                <p>
                  <What event={x} />
                </p>
                <span className="by">{x.actor.display_name}</span>
              </li>
            ))}
            {next === null && e.counts && (
              <li>
                <time dateTime={e.created_at}>{when(e.created_at)}</time>
                <p>
                  <b>匯出</b>，放進名單 {num(e.counts.exported)} 人
                  {items.length === 0 && (
                    <>
                      <br />
                      <span className="note">還沒有人下載，也沒有放給任何帳號</span>
                    </>
                  )}
                </p>
                <span className="by">{e.created_by.display_name}</span>
              </li>
            )}
          </ol>
        )}
      </div>
      <MoreControls next={next} busy={moreBusy} error={moreError} onMore={loadMore} />
    </section>
  )
}
