// 單筆的資料與「現在知道多少」：所有讀取與寫入的結果都從這裡套用到畫面
import { useCallback, useEffect, useRef, useState } from 'react'
import { getExport, type ApiError, type Stay } from '../../api/client'
import type { ExportList, ExportView } from '../../api/types'
import { asApiError } from '../suppressions/model'
import { createClock, type Doubt } from './model'

const POLL_MS = 3000

/** 到期自己重讀（docs/ui/uat-fix-v0.5.0.md 2.3） */
const AFTER_DUE_MS = 1000
const RETRY_MS = 30_000
/** 每個期限最多自動讀幾次：到期那次，加後端還說可以用時的 3 次 */
const AUTO_READS = 4
/** setTimeout 一次最多等多久，超過就分段。電腦休眠時計時器不走，分段短一點，醒來後最晚這麼久就會發現到期 */
const MAX_WAIT_MS = 600_000

export interface ReadLog {
  /** 每個期限已經自動讀了幾次 */
  auto: Record<string, number>
  /** 最近一次讀取結束的時刻，不分誰讀的、成不成功 */
  endedAt?: number
  autoEndedAt?: number
}

/** 下一次自動讀是為了哪個期限、什麼時候；不用再讀回 null */
export function nextRead(
  e: Pick<ExportList, 'status' | 'csv_available' | 'csv_expires_at' | 'expires_at'>,
  log: ReadLog,
): { key: string; at: number } | null {
  if (e.status !== 'READY') return null
  const deadlines = [
    { key: `csv:${e.csv_expires_at}`, due: e.csv_available ? e.csv_expires_at : null },
    { key: `list:${e.expires_at}`, due: e.expires_at },
  ]
  for (const { key, due } of deadlines) {
    if (!due || (log.auto[key] ?? 0) >= AUTO_READS) continue
    const dueAt = Date.parse(due)
    let at = dueAt + AFTER_DUE_MS
    if (log.autoEndedAt !== undefined) at = Math.max(at, log.autoEndedAt + RETRY_MS)
    // 到期前讀的不算：那時本來就還可以用
    if (log.endedAt !== undefined && log.endedAt >= dueAt) at = Math.max(at, log.endedAt + RETRY_MS)
    return { key, at }
  }
  return null
}

export const waitFor = (at: number, now: number) => Math.min(Math.max(0, at - now), MAX_WAIT_MS)

/** 手動重讀是從哪一顆按鈕按的 */
export type RefreshFrom = 'recount' | 'notice'

interface State {
  view?: ExportView
  /** 最近一次讀取失敗；有舊資料時畫面照舊資料 */
  error?: ApiError
  /** 剛從製作中變成做好了 */
  finished?: ExportView
  doubt?: Doubt
  refreshing?: RefreshFrom
  /** 手動重讀失敗：畫面上是先前讀到的 */
  stale?: { from: RefreshFrom; error: ApiError }
}

const received = (s: State, view: ExportView): State => ({
  view,
  refreshing: s.refreshing,
  finished: s.view?.export.status === 'PREPARING' && view.export.status === 'READY' ? view : s.finished,
})

export function useExport(id: string) {
  const [state, setState] = useState<State>({})
  const [settled, setSettled] = useState(0)
  const [hidden, setHidden] = useState(document.visibilityState === 'hidden')
  const [clock] = useState(createClock)
  const refreshing = useRef(false)
  /** 還沒回來的讀取有幾個 */
  const reading = useRef(0)
  const readLog = useRef<ReadLog>({ auto: {} })
  /** 讀取結束或分段等完，到期重讀要重新排 */
  const [round, setRound] = useState(0)
  /** 有還沒確認的寫入（與 state.doubt 同步，但收到回應的當下就讀得到） */
  const doubtedRef = useRef(false)
  /** 開著的對話框送過東西 */
  const sentRef = useRef(false)
  /** 這一頁的每一個 GET 共用：收到 401、403 時才問要不要留在原頁 */
  const [stay] = useState<Required<Stay>>(() => {
    const leaves = () => !doubtedRef.current && !sentRef.current
    return { redirectOn401: leaves, pageOn403: leaves }
  })

  const apply = useCallback(
    (view: ExportView, at: number) => {
      if (!clock.accept(at)) return
      doubtedRef.current = false
      setState((s) => received(s, view))
      setSettled((n) => n + 1)
    },
    [clock],
  )

  /** 放、收回成功的回應；它不帶 suppressed_since，沿用畫面上的 */
  const applyWrite = useCallback(
    (next: ExportList) => {
      clock.accept(clock.ticket())
      doubtedRef.current = false
      setState((s) => received(s, { export: next, suppressed_since: s.view?.suppressed_since ?? null }))
    },
    [clock],
  )

  /** 從這一刻起不知道誰讀得到；之前送出的讀取不再算數 */
  const markDoubt = useCallback(
    (name: string | null) => {
      clock.accept(clock.ticket())
      doubtedRef.current = true
      setState((s) => ({ ...s, doubt: { name: name ?? s.doubt?.name ?? null, checking: false } }))
    },
    [clock],
  )

  /** 回 true = 讀成功（就算結果比畫面舊、沒套用也一樣）。auto = 到期自己讀的，失敗不寫在畫面上 */
  const reload = useCallback(async (auto = false) => {
    reading.current += 1
    const at = clock.ticket()
    setState((s) => (s.view ? { ...s, doubt: s.doubt && { name: s.doubt.name, checking: true } } : {}))
    try {
      apply(await getExport(id, stay), at)
      return true
    } catch (e) {
      const error = asApiError(e)
      // 自動讀失敗當作沒讀過；找不到不算失敗
      if (auto && error.status !== 404) return false
      if (!clock.accept(at)) return false
      // 找不到就不留舊資料
      setState((s) =>
        error.status === 404
          ? { error }
          : {
              ...s,
              error,
              doubt: s.doubt && { ...s.doubt, checking: false, error },
              stale: s.refreshing && { from: s.refreshing, error },
            },
      )
      setSettled((n) => n + 1)
      return false
    } finally {
      reading.current -= 1
      readLog.current.endedAt = Date.now()
      if (auto) readLog.current.autoEndedAt = Date.now()
      setRound((n) => n + 1)
    }
  }, [id, clock, apply, stay])

  /** 手動重讀：進行中只送一次 */
  const refresh = useCallback(
    async (from: RefreshFrom) => {
      if (refreshing.current) return false
      refreshing.current = true
      setState((s) => ({ ...s, refreshing: from, stale: undefined }))
      try {
        return await reload()
      } finally {
        refreshing.current = false
        setState((s) => ({ ...s, refreshing: undefined }))
      }
    },
    [reload],
  )

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => !cancelled && void reload())
    return () => {
      cancelled = true
      clock.accept(clock.ticket())
      readLog.current = { auto: {} }
    }
  }, [reload, clock])

  useEffect(() => {
    const onChange = () => setHidden(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])

  const preparing = state.view?.export.status === 'PREPARING'
  useEffect(() => {
    if (!preparing || hidden) return
    const timer = window.setTimeout(() => void reload(), POLL_MS)
    return () => window.clearTimeout(timer)
  }, [preparing, hidden, settled, reload])

  // 到期自己重讀。背景不讀；不確定誰讀得到時也不讀，讀成功會把那句話收掉
  const shown = state.view?.export
  const doubted = state.doubt !== undefined
  useEffect(() => {
    if (!shown || hidden || doubted) return
    const next = nextRead(shown, readLog.current)
    if (!next) return
    const timer = window.setTimeout(
      () => {
        // 別的讀取還沒回來：等它結束會重新排
        if (reading.current > 0 || doubtedRef.current) return
        if (Date.now() < next.at) return setRound((n) => n + 1)
        const { auto } = readLog.current
        auto[next.key] = (auto[next.key] ?? 0) + 1
        void reload(true)
      },
      waitFor(next.at, Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [shown, hidden, doubted, round, reload])

  const clearFinished = useCallback(() => setState((s) => ({ ...s, finished: undefined })), [])
  return { ...state, stay, sentRef, ticket: clock.ticket, apply, applyWrite, markDoubt, reload, refresh, clearFinished }
}
