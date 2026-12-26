// 改條件停手 600ms 後重算人數與樣本；只認最後一次的回應
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, estimateDefinition, sampleDefinition } from '../api/client'
import type { Definition, Estimate, Sample } from '../api/types'

export const DEBOUNCE_MS = 600

interface Result<T> {
  request: string
  data?: T
  error?: ApiError
}

function useCalculation<T>(
  body: string | null,
  run: (body: { definition: Definition; segment_id?: string }) => Promise<T>,
) {
  const [nonce, setNonce] = useState(0)
  const [result, setResult] = useState<Result<T> | null>(null)
  const [last, setLast] = useState<{ request: string; data: T } | undefined>(undefined)
  // 打開既有受眾、按重試不用等；新增時的第一個條件照樣等停手
  const immediate = useRef(body !== null)
  const request = body === null ? null : `${nonce}|${body}`

  useEffect(() => {
    if (request === null) return
    let cancelled = false
    const timer = window.setTimeout(
      () => {
        immediate.current = false
        const sent = request.slice(request.indexOf('|') + 1)
        run(JSON.parse(sent) as { definition: Definition; segment_id?: string }).then(
          (data) => {
            if (cancelled) return
            setResult({ request, data })
            setLast({ request, data })
          },
          (e: unknown) => {
            if (!cancelled) setResult({ request, error: e instanceof ApiError ? e : new ApiError(0, null, null) })
          },
        )
      },
      immediate.current ? 0 : DEBOUNCE_MS,
    )
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [request, run])

  const retry = useCallback(() => {
    immediate.current = true
    setNonce((n) => n + 1)
  }, [])
  const current = result && result.request === request ? result : null
  const sentBody = (r: string) => JSON.parse(r.slice(r.indexOf('|') + 1)) as { definition: Definition }
  return {
    /** 最近一次成功的值（重算中先顯示舊的） */
    data: current?.error ? undefined : last?.data,
    definition: current?.error || !last ? undefined : sentBody(last.request).definition,
    error: current?.error,
    /** 這個錯誤是哪個條件算出來的 */
    errorBody: current?.error && request ? sentBody(request).definition : undefined,
    busy: request !== null && !current,
    retry,
  }
}

export function useEstimate(definition: Definition | null, segmentId: string | undefined) {
  const body = definition ? JSON.stringify({ definition, segment_id: segmentId }) : null
  const estimate = useCalculation<Estimate>(body, estimateDefinition)
  const sample = useCalculation<Sample>(body, sampleDefinition)
  return { estimate, sample }
}
