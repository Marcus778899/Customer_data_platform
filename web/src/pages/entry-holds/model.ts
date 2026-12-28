// 等待放行的純邏輯（docs/ui/audience-surge.md）
import type { EntryHold } from '../../api/types'

export const num = (n: number) => n.toLocaleString('en-US')

/** 重打的人數：接受逗號、空白、全形數字 */
export const normalizeCount = (typed: string) => typed.normalize('NFKC').replace(/[,\s]/g, '')

export const countMatches = (typed: string, waiting: number) => normalizeCount(typed) === String(waiting)

/** 現在的人數已不超過上限（入口仍然停著） */
export const isUnder = (h: EntryHold) => h.waiting_count <= h.threshold

/** 量尺：超過時深色是上限佔多少；沒超過時是目前人數佔上限多少 */
export function gaugePercent(h: EntryHold): number {
  const ratio = isUnder(h) ? h.waiting_count / h.threshold : h.threshold / h.waiting_count
  return Math.round(ratio * 1000) / 10
}

/** 超過多少：兩倍以上寫倍數，否則寫多幾人 */
export function excessText(h: EntryHold): string {
  const ratio = h.waiting_count / h.threshold
  return ratio >= 2 ? `這次約 ${num(Math.round(ratio))} 倍` : `這次多 ${num(h.waiting_count - h.threshold)} 人`
}

export const waitingTotal = (holds: readonly EntryHold[]) => holds.reduce((sum, h) => sum + h.waiting_count, 0)

/** 誰處理的；系統取消寫「系統」，管理金鑰沒有使用者 */
export const resolverName = (h: EntryHold) =>
  h.status === 'CANCELLED' ? '系統' : (h.resolved_by?.display_name ?? '管理金鑰')

export type HoldMode = 'release' | 'skip' | 'restore'

export interface Resolved {
  mode: HoldMode
  hold: EntryHold
}
