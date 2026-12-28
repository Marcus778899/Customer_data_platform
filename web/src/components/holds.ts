// 管理員的待處理數（journeys.md §4.3：載入頁面時查，不輪詢）。其他角色永遠是空的。
import { createContext, useContext } from 'react'
import type { EntryHold } from '../api/types'

export interface Holds {
  /** 全部 OPEN 的批數；查不到為 null（畫面不顯示數字） */
  openCount: number | null
  /** OPEN 的批次，新到舊 */
  items: readonly EntryHold[]
  /** false = 超過一頁，items 不是全部 */
  complete: boolean
  refresh: () => void
  /** 送出過、還沒得到明確結果的批次（hold_id）；關掉對話框再開也要記得 */
  unsureSends: Set<string>
}

export const HoldsContext = createContext<Holds>({ openCount: null, items: [], complete: true, refresh: () => undefined, unsureSends: new Set() })

export const useHolds = () => useContext(HoldsContext)
