import { useMemo, useState } from 'react'
import { ApiError, listDeliveries } from '../../api/client'
import type { Delivery, EnrollmentDetail } from '../../api/types'

/**
 * 發送紀錄只帶最新一批。「載入更早紀錄」的結果併回進度詳情，
 * 摘要卡、步驟、流程圖、發送紀錄表看的是同一份資料。重新整理後從最新一批重來。
 */
export function useDeliveryPages(base: EnrollmentDetail) {
  const [extra, setExtra] = useState<{ base: EnrollmentDetail; items: Delivery[]; next: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const mine = extra && extra.base === base ? extra : null
  const d = useMemo(
    () =>
      mine ? { ...base, delivery_history: [...base.delivery_history, ...mine.items], delivery_history_next_cursor: mine.next } : base,
    [base, mine],
  )
  const next = d.delivery_history_next_cursor

  async function loadEarlier() {
    if (!next) return
    setBusy(true)
    setError(null)
    try {
      const page = await listDeliveries(base.enrollment_id, next)
      setExtra({ base, items: [...(mine?.items ?? []), ...page.items], next: page.next_cursor })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return
      setError(e instanceof ApiError ? e : new ApiError(0, null, null))
    } finally {
      setBusy(false)
    }
  }

  return { d, busy, error, loadEarlier }
}
