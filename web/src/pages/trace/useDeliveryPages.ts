import { useMemo, useState } from 'react'
import { ApiError, listDeliveries } from '../../api/client'
import type { Delivery, EnrollmentDetail } from '../../api/types'

interface Pages { base: EnrollmentDetail; items: Delivery[]; next: string | null; busy: boolean; error: ApiError | null }

/**
 * 發送紀錄只帶最新一批。「載入更早紀錄」的結果併回進度詳情，
 * 摘要卡、步驟、流程圖、發送紀錄表看的是同一份資料。重新整理後從最新一批重來。
 */
export function useDeliveryPages(base: EnrollmentDetail) {
  const [pages, setPages] = useState<Pages | null>(null)
  const mine = pages?.base === base ? pages : null
  const items = mine?.items
  const next = mine ? mine.next : base.delivery_history_next_cursor
  const d = useMemo(
    () => (items ? { ...base, delivery_history: [...base.delivery_history, ...items], delivery_history_next_cursor: next } : base),
    [base, items, next],
  )

  async function loadEarlier() {
    if (!next || mine?.busy) return
    const settle = (p: Partial<Pages>) => setPages((cur) => (cur?.base === base ? { ...cur, busy: false, ...p } : cur))
    setPages({ base, items: items ?? [], next, busy: true, error: null })
    try {
      const page = await listDeliveries(base.enrollment_id, next)
      const have = new Set(d.delivery_history.map((x) => x.idempotency_key))
      settle({ items: [...(items ?? []), ...page.items.filter((x) => !have.has(x.idempotency_key))], next: page.next_cursor })
    } catch (e) {
      settle({ error: e instanceof ApiError ? (e.status === 401 ? null : e) : new ApiError(0, null, null) })
    }
  }

  return { d, busy: mine?.busy ?? false, error: mine?.error ?? null, loadEarlier }
}
