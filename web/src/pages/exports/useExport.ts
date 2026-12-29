// 單筆的資料與「現在知道多少」：所有讀取與寫入的結果都從這裡套用到畫面
import { useCallback, useEffect, useRef, useState } from 'react'
import { getExport, type ApiError, type Stay } from '../../api/client'
import type { ExportList, ExportView } from '../../api/types'
import { asApiError } from '../suppressions/model'
import { createClock, type Doubt } from './model'

const POLL_MS = 3000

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

  /** 回 true = 讀成功（就算結果比畫面舊、沒套用也一樣） */
  const reload = useCallback(async () => {
    const at = clock.ticket()
    setState((s) => (s.view ? { ...s, doubt: s.doubt && { name: s.doubt.name, checking: true } } : {}))
    try {
      apply(await getExport(id, stay), at)
      return true
    } catch (e) {
      if (!clock.accept(at)) return false
      const error = asApiError(e)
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

  const clearFinished = useCallback(() => setState((s) => ({ ...s, finished: undefined })), [])
  return { ...state, stay, sentRef, ticket: clock.ticket, apply, applyWrite, markDoubt, reload, refresh, clearFinished }
}
