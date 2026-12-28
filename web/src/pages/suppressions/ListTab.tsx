// 名單頁籤：查一個人、篩選、解除一個人
import { useCallback, useState, type ReactNode } from 'react'
import { listSuppressions } from '../../api/client'
import type { Suppression, SuppressionPage } from '../../api/types'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { ErrorBox, MoreControls } from '../../components/ui'
import { usePagedList } from '../../hooks'
import { navigate, type Loc } from '../../router'
import { num } from '../entry-holds/model'
import { LiftDialog } from './LiftDialog'
import { LiftFlash, type Lifted } from './LiftFlash'
import { SearchBox } from './SearchBox'
import { SuppressionTable } from './SuppressionTable'
import { TableSkeleton } from './TableSkeleton'
import { ViewerWhy } from './ViewerWhy'

const FILTERS = ['status', 'source', 'matched', 'import_id', 'rule_id', 'q'] as const

function Sumup({ page }: { page: SuppressionPage }) {
  return (
    <div className="sup-sumup">
      <div>
        <p className="sup-big">
          <strong>{num(page.suppressed_customers)}</strong>位客戶收不到行銷訊息
        </p>
      </div>
      <div className="sup-rest">
        <p>
          {page.unmatched_identifiers > 0 ? (
            <>
              <strong>{num(page.unmatched_identifiers)}</strong> 個識別碼還不認得，先記住
              <small>之後資料進來、對到哪位客戶，就自動封鎖哪位，不用再做什麼。</small>
            </>
          ) : (
            <small>名單上的識別碼都對到客戶了。之後上傳還不認得的，也會先記住。</small>
          )}
        </p>
      </div>
    </div>
  )
}

export function ListTab({ loc, tabs }: { loc: Loc; tabs: ReactNode }) {
  const { user } = useAuth()
  const params = new URLSearchParams(loc.search)
  const [status, source, matched, importId, ruleId, q] = FILTERS.map((k) => params.get(k) ?? undefined)
  const lifted = status === 'LIFTED'
  const load = useCallback(
    (cursor?: string) => listSuppressions({ status, source, matched, import_id: importId, rule_id: ruleId, q, cursor }),
    [status, source, matched, importId, ruleId, q],
  )
  const { data, items, next, error, loading, reload, loadMore, moreBusy, moreError } = usePagedList<Suppression>(load)
  const [asking, setAsking] = useState<Suppression | null>(null)
  const [done, setDone] = useState<Lifted | null>(null)

  const set = (name: (typeof FILTERS)[number], value: string) => {
    const p = new URLSearchParams(loc.search)
    if (value) p.set(name, value)
    else p.delete(name)
    const s = p.toString()
    navigate(`/suppressions${s ? `?${s}` : ''}`, { replace: true })
  }
  const batch = importId || ruleId
  const filtered = !!(status || source || matched || batch)
  const batchName = items[0]?.source_name

  return (
    <>
      {done && (
        <LiftFlash
          key={done.suppressionId}
          done={done}
          onClose={() => setDone(null)}
          onSeeNew={() => {
            setDone(null)
            reload()
          }}
        />
      )}
      {data && <Sumup page={data as SuppressionPage} />}
      {tabs}
      {batch && (
        <p className="hold-only">
          只看{batchName ? (importId ? `「${batchName}」這一批` : `退訂欄位「${batchName}」這一批`) : '這一次上傳'}
          <AppLink to="/suppressions">看全部</AppLink>
        </p>
      )}
      <div className="sup-tools">
        <SearchBox key={q ?? ''} initial={q ?? ''} onSearch={(v) => set('q', v.trim())} />
        <div className="field half">
          <label htmlFor="sup-source">怎麼來的</label>
          <select id="sup-source" value={source ?? ''} onChange={(e) => set('source', e.target.value)}>
            <option value="">全部</option>
            <option value="MANUAL">客戶頁標記</option>
            <option value="IMPORT">上傳名單</option>
            <option value="FIELD">退訂欄位</option>
          </select>
        </div>
        <div className="field half">
          <label htmlFor="sup-matched">對到客戶了嗎</label>
          <select id="sup-matched" value={matched ?? ''} onChange={(e) => set('matched', e.target.value)}>
            <option value="">全部</option>
            <option value="true">已對到客戶</option>
            <option value="false">還不認得</option>
          </select>
        </div>
      </div>
      <div className="sup-tools">
        <fieldset className="chips">
          <legend className="sr">狀態</legend>
          <button type="button" className="chip" aria-pressed={!lifted} onClick={() => set('status', '')}>
            封鎖中
          </button>
          <button type="button" className="chip" aria-pressed={lifted} onClick={() => set('status', 'LIFTED')}>
            已解除
          </button>
        </fieldset>
      </div>
      {user.role === 'EDITOR' && <p className="sup-why">要解除封鎖，請找管理員。</p>}
      {user.role === 'VIEWER' && <ViewerWhy />}

      {loading && <TableSkeleton />}
      {error && <ErrorBox title="暫時無法載入封鎖名單。" error={error} onRetry={reload} />}
      {data && items.length === 0 && (
        <div className="card msg">
          {q && !filtered ? (
            <>
              <h2 className="sec">名單上查不到「{q}」</h2>
              <p>這個人沒有被封鎖，或是平台沒有這個識別碼。</p>
              <p>
                <AppLink className="btn secondary" to={`/customers?q=${encodeURIComponent(q)}`}>
                  到客戶頁查有沒有這個人
                </AppLink>
              </p>
            </>
          ) : filtered || q ? (
            <>
              <h2 className="sec">沒有符合這些條件的紀錄</h2>
              <button type="button" className="btn secondary" onClick={() => navigate('/suppressions', { replace: true })}>
                清除篩選
              </button>
            </>
          ) : (
            <>
              <h2 className="sec">還沒有人在名單上</h2>
              <p>把其他平台的退訂名單傳上來，或在客戶頁標記一位客戶。</p>
              {user.role !== 'VIEWER' && (
                <p>
                  <AppLink className="btn" to="/suppressions/import">
                    <LucideIcon name="file-up" />
                    上傳名單
                  </AppLink>
                </p>
              )}
            </>
          )}
        </div>
      )}
      {data && items.length > 0 && (
        <>
          <SuppressionTable
            items={items}
            lifted={lifted}
            caption={
              q
                ? `查到 ${items.length} 筆封鎖，新到舊。同一個人的封鎖會一次全部解除。`
                : lifted
                  ? `已顯示 ${items.length} 筆，依加入時間新到舊`
                  : `已顯示 ${items.length} 筆，新到舊。一列是一筆封鎖，同一個人可能有好幾筆。`
            }
            onLift={user.role === 'ADMIN' ? setAsking : undefined}
          />
          <MoreControls next={next} busy={moreBusy} error={moreError} onMore={loadMore} />
        </>
      )}
      {asking && (
        <LiftDialog
          row={asking}
          onClose={(changed) => {
            setAsking(null)
            if (changed) reload()
          }}
          onDone={(r) => {
            setAsking(null)
            setDone(r)
            reload()
          }}
        />
      )}
    </>
  )
}
