// 上傳紀錄：一次上傳是一批
import { useState } from 'react'
import { listSuppressionImports } from '../../api/client'
import type { SuppressionImport } from '../../api/types'
import { shortTime } from '../../audience/time'
import { useAuth } from '../../auth'
import { LucideIcon } from '../../components/LucideIcon'
import { ErrorBox, MoreControls } from '../../components/ui'
import { identifierLabel } from '../../format'
import { usePagedList } from '../../hooks'
import { addedBy } from '../../plain'
import { navigate } from '../../router'
import { num } from '../entry-holds/model'
import { BatchDialog } from './BatchDialog'
import { StayFlash } from './StayFlash'
import { TableSkeleton } from './TableSkeleton'

const load = (cursor?: string) => listSuppressionImports({ cursor })
const fileName = (i: SuppressionImport) => i.file_name ?? '（沒有檔名）'

export function ImportsTab() {
  const { user } = useAuth()
  const admin = user.role === 'ADMIN'
  const { data, items, next, error, loading, reload, loadMore, moreBusy, moreError } = usePagedList<SuppressionImport>(load)
  const [asking, setAsking] = useState<SuppressionImport | null>(null)
  const [done, setDone] = useState<{ name: string; count: number } | null>(null)

  const see = (i: SuppressionImport) =>
    navigate(`/suppressions?import_id=${encodeURIComponent(i.import_id)}${i.active_count === 0 ? '&status=LIFTED' : ''}`)

  return (
    <>
      {done && (
        <StayFlash onClose={() => setDone(null)}>
          <b>已解除 {num(done.count)} 筆。</b>「{done.name}」這一批都解除了；另外被封鎖的人仍收不到行銷訊息。
        </StayFlash>
      )}
      {loading && <TableSkeleton />}
      {error && <ErrorBox title="暫時無法載入上傳紀錄。" error={error} onRetry={reload} />}
      {data && items.length === 0 && (
        <div className="card msg">
          <h2 className="sec">還沒有上傳過名單</h2>
          <p>每次上傳的檔名、加入幾筆、誰傳的，都會留在這裡。</p>
        </div>
      )}
      {data && items.length > 0 && (
        <>
          <table className={`stack sup-list sup-imp${admin ? ' can' : ''}`}>
            <caption>已顯示 {items.length} 次上傳，新到舊</caption>
            <thead>
              <tr>
                <th scope="col">上傳時間</th>
                <th scope="col">檔案</th>
                <th scope="col">加入多少</th>
                <th scope="col">還在封鎖</th>
                <th scope="col">
                  <span className="sr">動作</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.import_id}>
                  <td data-label="上傳">
                    <time dateTime={i.created_at}>{shortTime(i.created_at)}</time>
                    <small>{addedBy(i)}</small>
                  </td>
                  <td className="src">
                    <div className="sup-src">
                      <LucideIcon name="file-up" />
                      <div>
                        <span className="file" title={fileName(i)}>
                          {fileName(i)}
                        </span>
                        {i.note && <small>「{i.note}」</small>}
                      </div>
                    </div>
                  </td>
                  <td data-label="內容">
                    {identifierLabel(i.type)} <b>{num(i.added)}</b> 筆
                    <small>
                      檔案 {num(i.total)} 個
                      {i.duplicated > 0 && `，重複 ${num(i.duplicated)}`}
                      {i.invalid > 0 && (
                        <>
                          、<span className="nw">格式不對 {num(i.invalid)}</span>
                        </>
                      )}
                    </small>
                  </td>
                  <td data-label="還在封鎖">
                    {i.active_count > 0 ? (
                      <>
                        <b>{num(i.active_count)}</b> 筆
                      </>
                    ) : (
                      <span className="sup-off">已解除</span>
                    )}
                  </td>
                  <td>
                    <div className="sup-acts">
                      <button type="button" className="btn ghost-dark sm" aria-label={`看「${fileName(i)}」這一批`} onClick={() => see(i)}>
                        看這一批
                      </button>
                      {admin && i.active_count > 0 && (
                        <button type="button" className="btn secondary sm" aria-label={`整批解除「${fileName(i)}」`} onClick={() => setAsking(i)}>
                          整批解除…
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <MoreControls next={next} busy={moreBusy} error={moreError} onMore={loadMore} />
        </>
      )}
      {asking && (
        <BatchDialog
          batch={{ kind: 'import', id: asking.import_id, name: fileName(asking), count: asking.active_count }}
          heading="整批解除這次上傳？"
          summary={
            <>
              <b>{fileName(asking)}</b>
              <br />
              {addedBy(asking)} {shortTime(asking.created_at)} 上傳
            </>
          }
          points={
            <>
              <li>只解除這一批。同一個人另外在客戶頁標記過、在別的名單上，仍然收不到行銷訊息。</li>
              <li>其他人馬上恢復：之後走到的行銷訊息會照常發，之前沒發的不補送。</li>
              <li>
                <b>解除後不能一次復原。</b>要再封鎖，只能重新上傳。
              </li>
            </>
          }
          onClose={(changed) => {
            setAsking(null)
            if (changed) reload()
          }}
          onDone={(count) => {
            setDone({ name: fileName(asking), count })
            setAsking(null)
            reload()
          }}
        />
      )}
    </>
  )
}
