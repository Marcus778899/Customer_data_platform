// 匯出紀錄清單（設計稿 er-*）；狀態與「只看一個受眾」寫在網址
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { getAudience, listExports } from '../../api/client'
import type { ExportList, ExportStatus } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { Crumbs } from '../../components/Shell'
import { MoreControls } from '../../components/ui'
import { usePagedList } from '../../hooks'
import { navigate, type Loc } from '../../router'
import { useFetch } from '../../useFetch'
import { AdminOnly } from './AdminOnly'
import { ExportTable, ExportTableSkeleton } from './ExportTable'
import { LoadError } from './LoadError'

const FILTERS: { value: ExportStatus | null; label: string }[] = [
  { value: null, label: '全部' },
  { value: 'PREPARING', label: '製作中' },
  { value: 'READY', label: '做好的' },
  { value: 'FAILED', label: '沒有做成' },
  { value: 'EXPIRED', label: '已到期' },
]

export function ExportsPage({ loc }: { loc: Loc }) {
  return (
    <AdminOnly>
      <Records loc={loc} />
    </AdminOnly>
  )
}

function url(status: string | null, segmentId: string | null) {
  const p = new URLSearchParams()
  if (segmentId) p.set('segment_id', segmentId)
  if (status) p.set('status', status)
  const q = p.toString()
  return `/exports${q ? `?${q}` : ''}`
}

/** 只看一個受眾時寫它的名字：取第一筆的；清單是空的改讀受眾，讀不到（已刪除）寫「這個受眾」 */
function useSegmentName(segmentId: string | null, loaded: boolean, items: readonly ExportList[]) {
  const known = items[0]?.segment_name
  const load = useMemo(
    () => (segmentId && loaded && !known ? () => getAudience(segmentId) : null),
    [segmentId, loaded, known],
  )
  const found = useFetch(load).data?.name
  return known ?? found
}

function Records({ loc }: { loc: Loc }) {
  const params = new URLSearchParams(loc.search)
  const status = FILTERS.find((f) => f.value !== null && f.value === params.get('status'))?.value ?? null
  const segmentId = params.get('segment_id')
  const load = useCallback(
    (cursor?: string) => listExports({ segment_id: segmentId ?? undefined, status: status ?? undefined, cursor }),
    [segmentId, status],
  )
  const { data, items, next, error, loading, reload, loadMore, moreBusy, moreError } = usePagedList<ExportList>(load)
  const name = useSegmentName(segmentId, data !== undefined, items)
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])
  const label = FILTERS.find((f) => f.value === status)?.label

  return (
    <>
      <Crumbs items={[{ label: '匯出紀錄' }]} />
      <div className="pagehead">
        <div>
          <h1 tabIndex={-1} ref={h1}>
            匯出紀錄
          </h1>
          <p className="muted" style={{ maxWidth: '62ch' }}>
            每一份交出去的名單：給了誰的資料、少了多少人、誰拿過。名單內容到期會刪除，紀錄一直保留，不能修改或刪除。
          </p>
        </div>
      </div>
      {segmentId && (
        <p className="hold-only">
          只看{name ? `「${name}」` : '這個受眾'}
          <AppLink to={url(status, null)}>看全部</AppLink>
        </p>
      )}
      <div className="sup-tools">
        <fieldset className="chips">
          <legend className="sr">狀態</legend>
          {FILTERS.map((f) => (
            <button
              type="button"
              className="chip"
              key={f.label}
              aria-pressed={f.value === status}
              onClick={() => navigate(url(f.value, segmentId), { replace: true })}
            >
              {f.label}
            </button>
          ))}
        </fieldset>
      </div>

      {loading && <ExportTableSkeleton />}
      {error && <LoadError title="暫時讀不到匯出紀錄" error={error} onRetry={reload} />}
      {data && items.length === 0 && (
        <div className="card msg">
          {status ? (
            <>
              <h2 className="sec">沒有「{label}」的匯出</h2>
              <button type="button" className="btn secondary" onClick={() => navigate(url(null, segmentId), { replace: true })}>
                看全部
              </button>
            </>
          ) : (
            <>
              <h2 className="sec">還沒有匯出過名單</h2>
              <p>先到一個受眾，按「匯出名單」。</p>
              <p>
                <AppLink className="btn" to="/audience">
                  到受眾
                </AppLink>
              </p>
            </>
          )}
        </div>
      )}
      {data && items.length > 0 && (
        <>
          <ExportTable items={items} more={next !== null} />
          <div className="au-more">
            <MoreControls next={next} busy={moreBusy} error={moreError} onMore={loadMore} />
          </div>
        </>
      )}
    </>
  )
}
