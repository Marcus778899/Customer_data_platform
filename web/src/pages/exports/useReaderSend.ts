// 放、收回的送出：一次只送一個；送過之後的 401 留在原頁，結果不明時馬上告訴頁面
import { useCallback, useRef, useState } from 'react'
import { shareExport, unshareExport } from '../../api/client'
import type { ExportList } from '../../api/types'
import { asApiError } from '../suppressions/model'
import { useSending } from '../suppressions/useSending'
import type { Failed } from './FailureNote'
import { judgeFailure } from './model'

export function useReaderSend(
  id: string,
  method: 'PUT' | 'DELETE',
  on: { done: (e: ExportList, name: string) => void; unsure: (name: string) => void },
) {
  const [failed, setFailed] = useState<Failed | null>(null)
  const wasUnsure = useRef(false)
  const attempted = useRef(false)
  const { busy, sending, guarded } = useSending()

  const send = (name: string, after?: (f: Failed) => void) =>
    guarded(async () => {
      const sentBefore = attempted.current
      attempted.current = true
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

  const sent = useCallback(() => attempted.current, [])
  return { failed, send, busy, sending, sent }
}
