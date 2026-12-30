// 欄位管理的用語、驗證與彙總（不含畫面）。規格 docs/ui/audience.md、契約 docs/contracts/fields.md
import { ApiError } from '../../api/client'
import { isForbidden } from '../exports/model'
import type { DataType, EventDefinition, FieldDefinition, Sensitivity, UsedByCount } from '../../api/types'
import type { LucideName } from '../../components/LucideIcon'

export const TYPE_LABEL: Record<DataType, string> = {
  STRING: '文字',
  NUMBER: '數字',
  DATE: '日期',
  DATETIME: '日期與時間',
  BOOLEAN: '是或否',
  ENUM: '固定選項',
  ARRAY: '多選清單',
}
export const DATA_TYPES = Object.keys(TYPE_LABEL) as DataType[]

export const SENSITIVITY: Record<Sensitivity, { label: string; icon: LucideName; help: string }> = {
  PUBLIC: { label: '一般', icon: 'eye', help: '樣本顯示原值。例：會員等級、居住城市' },
  INTERNAL: { label: '內部', icon: 'building-2', help: '樣本顯示原值，但不適合給公司以外的人看。例：累積消費、客訴狀態' },
  PII: { label: '個資', icon: 'eye-off', help: '樣本一律遮罩。例：手機、email、生日' },
  RESTRICTED: { label: '高度敏感', icon: 'lock', help: '只有管理員能用在條件裡，樣本不顯示，也不能匯出。例：身分證字號、健康資料' },
}
export const SENSITIVITIES = Object.keys(SENSITIVITY) as Sensitivity[]

export const ALL_STATUSES = ['PENDING', 'ACTIVE', 'DISABLED'] as const

export type Filter = 'all' | 'active' | 'review' | 'disabled'
export const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'active', label: '使用中' },
  { key: 'review', label: '待補名稱' },
  { key: 'disabled', label: '已停用' },
]
export const parseFilter = (v: string | null): Filter => FILTERS.find((f) => f.key === v)?.key ?? 'all'

type Listed = Pick<FieldDefinition, 'status' | 'needs_review'>
export function matchesFilter(item: Listed, filter: Filter): boolean {
  if (item.status === 'PENDING') return false
  if (filter === 'active') return item.status === 'ACTIVE'
  if (filter === 'review') return item.needs_review
  if (filter === 'disabled') return item.status === 'DISABLED'
  return true
}

export const nameOfField = (f: Pick<FieldDefinition, 'display_name' | 'key'>) => f.display_name ?? f.key
export const nameOfEvent = (e: Pick<EventDefinition, 'display_name' | 'event_name'>) => e.display_name ?? e.event_name

/** 「4 個受眾、2 個旅程」的兩段；沒有用到 = 空陣列 */
export function usageParts(u: UsedByCount): string[] {
  const parts: string[] = []
  if (u.audiences > 0) parts.push(`${u.audiences} 個受眾`)
  if (u.journeys > 0) parts.push(`${u.journeys} 個旅程`)
  return parts
}

/** 事件頁籤的待確認數：新事件＋清單上事件的新屬性（新事件自己的屬性隨事件一起確認，不另計） */
export function pendingEventCount(events: EventDefinition[], fields: FieldDefinition[]): number {
  const listed = new Set(events.filter((e) => e.status !== 'PENDING').map((e) => e.event_name))
  const newEvents = events.filter((e) => e.status === 'PENDING').length
  return newEvents + fields.filter((f) => f.status === 'PENDING' && f.scope === 'EVENT' && listed.has(f.event_name ?? '')).length
}

const CODE = /^[a-z][a-z0-9_]*$/
export function codeError(code: string): string | null {
  if (code.length > 100) return '代碼最多 100 個字。'
  return CODE.test(code) ? null : '只能用小寫英文、數字和底線，開頭要是英文。例：loyalty_points'
}
export const NAME_REQUIRED = '請填顯示名稱。'

/** 選項：一行一個、去前後空白、略過空行 */
export const parseOptions = (text: string) =>
  text
    .split('\n')
    .map((v) => v.trim())
    .filter(Boolean)

export function optionsError(values: string[]): string | null {
  if (values.length === 0) return '至少要填一個選項。'
  if (values.length > 100) return '最多 100 個選項。'
  if (values.some((v) => v.length > 200)) return '每個選項最多 200 個字。'
  const dup = values.find((v, i) => values.indexOf(v) !== i)
  return dup === undefined ? null : `「${dup}」重複了，請刪掉一個。`
}

/** 代碼已存在時，依那一筆的狀態給下一步 */
export function existsMessage(found: { status: string; display_name: string | null } | undefined): string {
  if (found?.status === 'PENDING') return '已經收到過這個代碼。請取消，到「等你確認」清單啟用。'
  if (found?.status === 'DISABLED') return '這個代碼已停用。請取消，到「已停用」裡啟用。'
  return found?.display_name ? `已經有這個代碼，名稱是「${found.display_name}」。` : '已經有這個代碼。'
}

export const nameTakenMessage = (kind: string, name: string) =>
  `已經有${kind}叫「${name}」，請換一個名稱，選單裡才分得出來。`
export const eventTakenMessage = (name: string) => `已經有事件叫「${name}」，請換一個名稱。`
export const reactivateTakenMessage = (kind: string, name: string) =>
  `停用期間，已經有別的${kind}叫「${name}」。請換一個名稱再啟用。`

/** detail 是後端給人看的整句（journey-engine.md §1、§5），原樣顯示 */
export const inUseMessage = (detail: string | null) => detail || '有受眾正在用，不能改型別。'

export const SAVE_FAILED = '沒有儲存成功，你填的內容還在。請再試一次。'
const goneMessage = (kind: string) => `這個${kind}已經不存在，可能剛被別人改過。請關閉後重新整理。`
const INVALID = '有內容不符合規則，沒有儲存。請檢查標紅的欄位；都沒有標紅時，請把請求編號給技術人員。'

export function failureMessage(e: unknown): string {
  if (!(e instanceof ApiError)) return SAVE_FAILED
  if (isForbidden(e)) return '你的帳號沒有權限執行這項操作。'
  // 不是角色問題的 403（例：頁面的安全碼過期）
  if (e.status === 403) return `沒有儲存，你填的內容還在，可以再按一次。${e.requestId ? `（請求編號 ${e.requestId}）` : ''}`
  if (e.status === 404) return goneMessage(e.code === 'EVENT_DEFINITION_NOT_FOUND' ? '事件' : '欄位')
  if (e.status === 400) return e.requestId ? `${INVALID}（請求編號 ${e.requestId}）` : INVALID
  return SAVE_FAILED
}

export const asApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, null, null))
