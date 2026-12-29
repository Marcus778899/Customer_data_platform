// 放、收回的送出：一次只送一個；送過之後的 401 留在原頁，結果不明時馬上告訴頁面
import { useRef, useState, type RefObject } from 'react'
import { shareExport, unshareExport } from '../../api/client'
import type { ExportList } from '../../api/types'
import { asApiError } from '../suppressions/model'
import { useSending } from '../suppressions/useSending'
import type { Failed } from './FailureNote'
import { judgeFailure } from './model'

export function useReaderSend(
  id: string,
  method: 'PUT' | 'DELETE',
  /** 這個對話框送過東西沒有；由頁面持有，讀取收到 401 時也看它 */
  sentRef: RefObject<boolean>,
  on: { done: (e: ExportList, name: string) => void; unsure: (name: string) => void },
) {
  const [failed, setFailed] = useState<Failed | null>(null)
  const wasUnsure = useRef(false)
  const { busy, sending, guarded } = useSending()

  const send = (name: string, after?: (f: Failed) => void) =>
    guarded(async () => {
      const sentBefore = sentRef.current
      sentRef.current = true
      try {
        const call = method === 'PUT' ? shareExport : unshareExport
        on.done(await call(id, name, !sentBefore), name)
      } catch (e) {
        const error = asApiError(e)
        const kind = judgeFailure(error, sentBefore)
        if (kind === 'redirect') return
        const next: Failed = { kind, error, wasUnsure: wasUnsure.current, name }
        if (kind === 'unsure') {
          wasUnsure.current = true
          on.unsure(name)
        }
        setFailed(next)
        after?.(next)
      }
    })

  return { failed, send, busy, sending }
}
