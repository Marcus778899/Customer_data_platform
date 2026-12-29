// 人數預覽：停手 300ms 才算，只認最後送出的那一次（定案 X2；不可用 createClock）
import { useCallback, useEffect, useRef, useState } from 'react'
import { checkSession, previewExport, type ApiError } from '../../api/client'
import type { ExportPreview, IdentifierType } from '../../api/types'
import { asApiError } from '../suppressions/model'
import type { PageStay } from './useStay'

const SETTLE_MS = 300

interface Settled {
  want: string
  identifiers: IdentifierType[]
  data?: ExportPreview
  error?: ApiError
}

export function usePreview(segmentId: string, identifiers: IdentifierType[], { stay }: PageStay) {
  const key = identifiers.join(',')
  const [round, setRound] = useState({ n: 0, delay: 0 })
  const want = `${round.n}:${key}`
  const [result, setResult] = useState<Settled | null>(null)
  const [last, setLast] = useState<Settled | null>(null)
  const sent = useRef<string | null>(null)

  useEffect(() => {
    let live = true
    const delay = sent.current === null || sent.current === key ? round.delay : SETTLE_MS
    const timer = window.setTimeout(() => {
      sent.current = key
      const ids = key ? (key.split(',') as IdentifierType[]) : []
      let asked = false
      const redirectOn401 = () => {
        asked = true
        return stay.redirectOn401()
      }
      previewExport({ segment_id: segmentId, identifiers: ids }, { redirectOn401, mayResend: () => live }).then(
        (data) => {
          if (!live) return
          const next = { want, identifiers: ids, data }
          setResult(next)
          setLast(next)
        },
        (e: unknown) => {
          if (!live) return
          const error = asApiError(e)
          // 換 CSRF 途中的 401 不會自己到登入頁
          if (error.status === 401 && !asked) void checkSession(stay).catch(() => {})
          setResult({ want, identifiers: ids, error })
        },
      )
    }, delay)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [want, key, round, segmentId, stay])

  const current = result?.want === want ? result : undefined
  const recompute = useCallback((delay = 0) => setRound((r) => ({ n: r.n + 1, delay })), [])
  /** 舊的人數作廢（409） */
  const reset = useCallback(() => {
    setLast(null)
    recompute()
  }, [recompute])
  return { current, last, recompute, reset }
}
