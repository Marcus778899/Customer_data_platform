// 審核頁的讀取狀態（docs/ui/ratify-v0.5.0.md A4、A5）：讀不到、查不到時寫什麼
import type { Dictionary } from '../../audience/useDictionary'
import { keyOfRef, lookups, namesFrom, type Names } from '../../canvas/dictionary'

const UNREADABLE = { audience: '（名稱讀不到的受眾）', event: '（名稱讀不到的事件）', field: '（名稱讀不到的欄位）' }
const DISABLED = { event: '（還沒啟用的事件）', field: '（還沒啟用的欄位）' }
const PLACEHOLDERS = new Set<string>([...Object.values(UNREADABLE), ...Object.values(DISABLED)])
/** 判斷欄位只有 API 做得到時寫的字 */
export const API_ONLY_FIELD = '（只能用 API 設定的欄位）'
/** 在整句裡找替代字（含編號），排版用 */
export const PLACEHOLDER_PATTERN = new RegExp([...PLACEHOLDERS, API_ONLY_FIELD].map((p) => p.replace('）', '(?: \\d+)?）')).join('|'), 'g')

/** 同一頁有兩個以上的會編號：（還沒啟用的事件 2） */
const NUMBERED = /^（還沒啟用的(事件|欄位) \d+）$/

/** 替代字不加引號 */
export const isPlaceholder = (name: string) => PLACEHOLDERS.has(name) || NUMBERED.test(name)
export const quoted = (name: string) => (isPlaceholder(name) ? name : `「${name}」`)

export const audienceName = (name: string | undefined, failed: boolean) => name ?? (failed ? UNREADABLE.audience : '指定的受眾')

/**
 * 審核頁用的名稱查詢（畫布仍用 namesFrom）：查不到的寫替代字，並記下用到了哪些。
 * used 在呼叫 names 的當下才填，要在取完所有名稱之後讀。
 * prior 是先寫一遍收集到的代碼：照它的順序編號（畫面第一次出現的順序），只有一個不編號。
 */
export function reviewNames(dict: Dictionary, prior?: { events: ReadonlySet<string>; fields: ReadonlySet<string> }) {
  const found = lookups(dict)
  const used = { unreadable: false, events: new Set<string>(), fields: new Set<string>() }
  const missing = (kind: 'event' | 'field', failed: boolean, code: string) => {
    if (failed) {
      used.unreadable = true
      return UNREADABLE[kind]
    }
    used[`${kind}s`].add(code)
    const all = [...(prior?.[`${kind}s`] ?? [])]
    return all.length > 1 && all.includes(code) ? DISABLED[kind].replace('）', ` ${all.indexOf(code) + 1}）`) : DISABLED[kind]
  }
  const names: Names = {
    ...namesFrom(dict),
    event: (name) => (name ? (found.event(name)?.display_name ?? missing('event', dict.eventsError, name)) : name),
    eventField: (event, ref) => found.eventField(event, keyOfRef(ref))?.display_name ?? missing('field', dict.fieldsError, keyOfRef(ref)),
    condField: (ref, entry) => found.condField(ref, entry)?.display_name ?? missing('field', dict.fieldsError, keyOfRef(ref)),
  }
  return { names, used }
}

/** 黃底提示要寫的句子；沒有就不顯示。first = 第一次送審，沒有版本可比 */
export const unreadableLines = (names: boolean, audiences: boolean, first = false): string[] => [
  ...(names ? ['有些名稱現在讀不到。'] : []),
  ...(audiences ? [first ? '有些受眾現在讀不到。' : '有些受眾現在讀不到，這次有沒有換版本看不出來。'] : []),
]
