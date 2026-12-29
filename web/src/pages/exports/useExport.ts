// 單筆的資料：製作中每 3 秒重讀一次（分頁在背景時暫停、離開就停），做好時原地換成名單
import { useCallback, useEffect, useRef, useState } from 'react'
import { getExport, type ApiError } from '../../api/client'
import type { ExportView } from '../../api/types'
import { asApiError } from '../suppressions/model'

const POLL_MS = 3000

interface State {
  view?: ExportView
  /** 最近一次讀取失敗；有舊資料時畫面照舊資料 */
  error?: ApiError
  /** 剛從製作中變成做好了 */
  finished?: ExportView
}

export function useExport(id: string) {
  const [state, setState] = useState<State>({})
  const [settled, setSettled] = useState(0)
  const [hidden, setHidden] = useState(document.visibilityState === 'hidden')
  const seq = useRef(0)

  const apply = useCallback((view: ExportView) => {
    seq.current += 1
    setState((s) => ({
      view,
      finished: s.view?.export.status === 'PREPARING' && view.export.status === 'READY' ? view : s.finished,
    }))
    setSettled((n) => n + 1)
  }, [])

  const reload = useCallback(async () => {
    const mine = ++seq.current
    setState((s) => (s.view ? s : {}))
    try {
      const view = await getExport(id)
      if (mine === seq.current) apply(view)
    } catch (e) {
      if (mine !== seq.current) return
      const error = asApiError(e)
      // 找不到就不留舊資料
      setState((s) => (error.status === 404 ? { error } : { ...s, error }))
      setSettled((n) => n + 1)
    }
  }, [id, apply])

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => !cancelled && void reload())
    return () => {
      cancelled = true
      seq.current += 1
    }
  }, [reload])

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
  return { ...state, apply, reload, clearFinished }
}
