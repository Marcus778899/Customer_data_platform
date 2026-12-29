// 等待放行（只有管理員）：「等你決定」「已處理」兩個清單，可只看一個旅程
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getJourney, listEntryHolds } from '../../api/client'
import type { EntryHold, EntryHoldPage } from '../../api/types'
import { ROLE_LABEL, useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { useHolds } from '../../components/holds'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import { ErrorBox, MoreControls } from '../../components/ui'
import { usePagedList } from '../../hooks'
import { navigate, type Loc } from '../../router'
import { useFetch } from '../../useFetch'
import { DoneTable } from './DoneTable'
import { HoldCard } from './HoldCard'
import { HoldDialog } from './HoldDialog'
import { HoldFlash } from './HoldFlash'
import { num, type HoldMode, type Resolved } from './model'

const crumbs = <Crumbs items={[{ label: '旅程', to: '/journeys' }, { label: '等待放行' }]} />

export function EntryHoldsPage({ loc }: { loc: Loc }) {
  const { user } = useAuth()
  if (user.role !== 'ADMIN') {
    return (
      <>
        {crumbs}
        <div className="card msg">
          <h1 className="h1-card">只有管理員能放行客戶</h1>
          <p>
            你的角色是{ROLE_LABEL[user.role]}。哪些旅程有客戶在等，看旅程列表的「有客戶等待放行」標籤；要處理請找管理員。
          </p>
          <AppLink className="btn secondary" to="/journeys">
            回旅程列表
          </AppLink>
        </div>
      </>
    )
  }
  return <Holds loc={loc} />
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

function url(done: boolean, journeyId: string | null) {
  const p = new URLSearchParams()
  if (done) p.set('tab', 'done')
  if (journeyId) p.set('journey_id', journeyId)
  const q = p.toString()
  return `/entry-holds${q ? `?${q}` : ''}`
}

/** 只看一個旅程時寫它的名字；清單是空的就另外查 */
function useJourneyName(journeyId: string | null, items: readonly EntryHold[]) {
  const known = items[0]?.journey_name
  const load = useMemo(() => (journeyId && !known ? () => getJourney(journeyId) : null), [journeyId, known])
  const found = useFetch(load).data?.name
  return known ?? found
}

function Skeletons() {
  return (
    <ul className="holds" role="status" aria-busy="true">
      <li className="sr">載入中</li>
      {[0, 1].map((i) => (
        <li className="hold" aria-hidden="true" key={i}>
          <div className="hold-n">
            <span className="skel" />
            <span className="skel" />
          </div>
          <div>
            <span className="skel" />
            <span className="skel" />
          </div>
          <div className="hold-act">
            <span className="skel" />
          </div>
        </li>
      ))}
    </ul>
  )
}

function Holds({ loc }: { loc: Loc }) {
  const params = new URLSearchParams(loc.search)
  const done = params.get('tab') === 'done'
  const journeyId = params.get('journey_id')
  const holds = useHolds()
  const load = useCallback(
    (cursor?: string) =>
      listEntryHolds({ status: done ? 'RELEASED,SKIPPED,CANCELLED' : 'OPEN', journey_id: journeyId ?? undefined, cursor }),
    [done, journeyId],
  )
  const { data, items, next, error, loading, reload, loadMore, moreBusy, moreError } = usePagedList<EntryHold>(load)
  const listCount = (data as EntryHoldPage | undefined)?.open_count
  const openCount = listCount ?? holds.openCount
  // 共用的待處理數變了、又跟清單對不上：清單舊了，重讀。清單還沒讀到時先不比，讀到了再比
  const shared = holds.openCount
  const compared = useRef<number | null>(null)
  useEffect(() => {
    if (shared === null || listCount === undefined || compared.current === shared) return
    compared.current = shared
    if (listCount !== shared) reload()
  }, [shared, listCount, reload])
  const loadedAt = useMemo(() => (data ? hhmm(new Date()) : null), [data])
  const name = useJourneyName(journeyId, items)
  const [asking, setAsking] = useState<{ hold: EntryHold; mode: HoldMode } | null>(null)
  const [result, setResult] = useState<Resolved | null>(null)

  const refresh = () => {
    reload()
    holds.refresh()
  }
  const go = (d: boolean) => navigate(url(d, journeyId), { replace: true })

  return (
    <>
      {crumbs}
      {result && <HoldFlash key={result.hold.hold_id} done={result} onClose={() => setResult(null)} />}
      <div className="pagehead">
        <div>
          <h1>等待放行</h1>
          <p className="muted hold-intro">
            一次有太多人開始符合受眾時，平台會先把這批人留在旅程外面，由你決定要不要讓他們進入。已經在旅程裡的客戶不受影響。
          </p>
        </div>
      </div>
      {journeyId && (
        <p className="hold-only">
          {name ? `只看「${name}」` : '只看這個旅程'}
          <AppLink to={url(done, null)}>{openCount ? `看全部 ${num(openCount)} 批` : '看全部'}</AppLink>
        </p>
      )}
      <div className="hold-tools">
        <fieldset className="chips">
          <legend className="sr">要看哪些</legend>
          <button type="button" className="chip" aria-pressed={!done} onClick={() => go(false)}>
            等你決定
            {!journeyId && openCount !== null && <span className="n">{num(openCount)}</span>}
          </button>
          <button type="button" className="chip" aria-pressed={done} onClick={() => go(true)}>
            已處理
          </button>
        </fieldset>
        <p className="muted">
          {loadedAt && <span>{loadedAt} 載入</span>}
          <button type="button" className="btn secondary sm" onClick={refresh}>
            <LucideIcon name="rotate-cw" />
            重新整理
          </button>
        </p>
      </div>

      {loading && <Skeletons />}
      {error && <ErrorBox title="無法載入等待放行的客戶。" error={error} onRetry={refresh} />}
      {data && items.length === 0 && (
        <div className="card msg">
          <h2 className="sec">{done ? '還沒有處理過的紀錄' : '現在沒有客戶在等'}</h2>
          {done ? (
            <p>放行、略過，或因為旅程停止、發新版而取消的，都會留在這裡。</p>
          ) : (
            <>
              <p>一次太多人開始符合受眾時，會先停在這裡等你決定。平常的客戶會直接進入旅程，不用處理。</p>
              <button type="button" className="btn secondary" onClick={() => go(true)}>
                看已處理的
              </button>
            </>
          )}
        </div>
      )}
      {data && items.length > 0 && (
        <>
          {done ? (
            <DoneTable items={items} more={!!next} />
          ) : (
            <ul className="holds">
              {items.map((h) => (
                <HoldCard key={h.hold_id} hold={h} onAct={(mode) => setAsking({ hold: h, mode })} />
              ))}
            </ul>
          )}
          <MoreControls next={next} busy={moreBusy} error={moreError} onMore={loadMore} />
        </>
      )}
      {asking && (
        <HoldDialog
          key={asking.hold.hold_id}
          hold={asking.hold}
          mode={asking.mode}
          onClose={(changed) => {
            setAsking(null)
            if (changed) refresh()
          }}
          onDone={(r) => {
            setAsking(null)
            setResult(r)
            refresh()
          }}
        />
      )}
    </>
  )
}
