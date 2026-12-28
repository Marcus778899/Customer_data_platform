// 對話框與送出區塊共用：一次只送一個；換了畫面焦點跟過去
import { useEffect, useRef, useState } from 'react'

export function useSending() {
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  async function guarded(work: () => Promise<void>) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    try {
      await work()
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  return { busy, sending, guarded }
}

/** 對話框內容換掉（不是第一次顯示）時，把焦點移到原因欄或第一顆按鈕；anchor 放在對話框裡任一元素上 */
export function useRefocus(view: unknown) {
  const anchor = useRef<HTMLDivElement>(null)
  const shown = useRef(view)
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    const box = anchor.current?.closest('[role="dialog"]')
    if (!box || box.contains(document.activeElement)) return
    box.querySelector<HTMLElement>('[data-autofocus], textarea, button:not([aria-disabled="true"])')?.focus()
  }, [view])
  return anchor
}
