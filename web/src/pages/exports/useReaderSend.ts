// 放、收回的送出：一次只送一個；有過結果不明之後的說法與 401 處理都不同
import { useRef, useState } from 'react'
import { shareExport, unshareExport } from '../../api/client'
import type { ExportList } from '../../api/types'
import { asApiError } from '../suppressions/model'
import { useSending } from '../suppressions/useSending'
import type { Failed } from './FailureNote'
import { judgeFailure } from './model'

export function useReaderSend(id: string, method: 'PUT' | 'DELETE', onDone: (e: ExportList, name: string) => void) {
  const [failed, setFailed] = useState<Failed | null>(null)
  const unsure = useRef(false)
  const attempted = useRef(false)
  const { busy, sending, guarded } = useSending()

  const send = (name: string, after?: (f: Failed) => void) =>
    guarded(async () => {
      attempted.current = true
      const wasUnsure = unsure.current
      try {
        const call = method === 'PUT' ? shareExport : unshareExport
        onDone(await call(id, name, !wasUnsure), name)
      } catch (e) {
        const error = asApiError(e)
        const kind = judgeFailure(error, wasUnsure)
        if (kind === 'redirect') return
        if (kind === 'unsure') unsure.current = true
        const next: Failed = { kind, error, wasUnsure, name }
        setFailed(next)
        after?.(next)
      }
    })

  return { failed, send, busy, sending, attempted, unsure }
}
