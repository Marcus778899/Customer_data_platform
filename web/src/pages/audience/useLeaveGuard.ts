// 有未儲存變更時攔站內導覽（跳對話框）與關分頁（瀏覽器內建文字）
import { useEffect, useRef, useState } from 'react'
import { navigate, setNavigationBlocker } from '../../router'

export function useLeaveGuard(dirty: boolean) {
  const [to, setTo] = useState<string | null>(null)
  const state = useRef({ dirty: false, bypass: false })
  useEffect(() => {
    state.current.dirty = dirty
  }, [dirty])
  useEffect(() => {
    const s = state.current
    setNavigationBlocker((next) => {
      if (s.bypass || !s.dirty) return false
      setTo(next)
      return true
    })
    return () => setNavigationBlocker(null)
  }, [])
  useEffect(() => {
    if (!dirty) return
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [dirty])
  return {
    /** 被攔下、等使用者決定的目的地 */
    to,
    stay: () => setTo(null),
    /** 不再攔截，直接過去 */
    go: (next: string) => {
      state.current.bypass = true
      navigate(next)
    },
  }
}
