// 送出一次：忙碌中不重複送；失敗留在原地由呼叫端顯示（401 交給全域導回登入）
import { useState } from 'react'
import { ApiError } from '../../api/client'

export function useSubmit() {
  const [busy, setBusy] = useState(false)
  async function submit(run: () => Promise<void>, onError: (e: unknown) => void | Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await run()
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) await onError(e)
    } finally {
      setBusy(false)
    }
  }
  return { busy, submit }
}
