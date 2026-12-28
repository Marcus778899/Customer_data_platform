// 封鎖名單的純邏輯（docs/ui/suppression.md、.agent/reports/suppression-ui.review.md「前端單採用的做法」）
import { ApiError } from '../../api/client'
import type { Suppression, SuppressionRule } from '../../api/types'
import { addedBy, identifierText, SOURCE_LABEL } from '../../plain'

export const asApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, null, null))
/** 寫入沒有明確結果：斷線、逾時、5xx；之後不可斷言「沒有送出」 */
export const isUnsure = (e: ApiError) => e.status === 0 || e.status >= 500

/** 名單上這一筆是誰：姓名 → 現在客戶的識別碼 → 名單上的識別碼 */
export function subjectName(s: Suppression): string {
  if (s.profile_name) return s.profile_name
  if (s.profile_identifier) return identifierText(s.profile_identifier)
  return s.profile_id ? '未具名客戶' : identifierText(s.target)
}

export function sourceText(s: Suppression): string {
  if (s.source === 'IMPORT') return `${SOURCE_LABEL.IMPORT}「${s.source_name ?? '（沒有檔名）'}」`
  if (s.source === 'FIELD') return `${SOURCE_LABEL.FIELD}「${s.source_name}」`
  return `${SOURCE_LABEL.MANUAL}，${addedBy(s)}`
}

export interface Snapshot {
  list: Suppression[]
  count: number
  asOf: string
}

export type Change =
  | { kind: 'added'; count: number; ids: string[] }
  | { kind: 'removed'; count: number }
  /** 有增有減、超過清單上限比不出來，或看起來一樣 */
  | { kind: 'changed'; ids: string[] }
  | { kind: 'none' }

export function describeChange(prev: Snapshot, next: Snapshot): Change {
  if (prev.count > prev.list.length || next.count > next.list.length) return { kind: 'changed', ids: [] }
  const before = new Set(prev.list.map((s) => s.suppression_id))
  const after = new Set(next.list.map((s) => s.suppression_id))
  const added = [...after].filter((id) => !before.has(id))
  const removed = [...before].filter((id) => !after.has(id))
  if (added.length && !removed.length) return { kind: 'added', count: added.length, ids: added }
  if (removed.length && !added.length) return { kind: 'removed', count: removed.length }
  if (added.length) return { kind: 'changed', ids: added }
  return { kind: 'none' }
}

/** open = 打開對話框；changed／lifted = 兩種 409；check = 結果不明後按「查結果」 */
export type ReadCause = 'open' | 'changed' | 'lifted' | 'check'

export interface ChangeNotice {
  change: Change
  /** 開頭「還沒有解除」之類；有過結果不明就不寫 */
  lead: string
}

export function changeNotice(cause: ReadCause, prev: Snapshot | null, next: Snapshot, unsure: boolean): ChangeNotice | null {
  if (cause === 'open' || !prev) return null
  let change = describeChange(prev, next)
  if (change.kind === 'none') {
    if (cause === 'check') return null
    change = { kind: 'changed', ids: [] }
  }
  const lead = unsure || cause === 'check' ? '' : change.kind === 'removed' ? '還沒有全部解除。' : '還沒有解除。'
  return { change, lead }
}

export const hasFieldSentence = (snap: Snapshot) => snap.count > snap.list.length || snap.list.some((s) => s.source === 'FIELD')

/** 整批解除退訂欄位：這個欄位確定沒有在用時才寫「不再自動封鎖」；讀不到清單就用兩種情況都成立的那句 */
export function fieldNotInUse(active: SuppressionRule[] | undefined, fieldId: string): boolean {
  return active !== undefined && !active.some((r) => r.field_id === fieldId)
}

export const FIELD_AGAIN = '來源再送同樣的退訂值不會重新封鎖；退訂欄位還在用時，資料要先變成沒退訂、再變回退訂才會。'
