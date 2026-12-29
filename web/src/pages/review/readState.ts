// 審核頁的讀取狀態（docs/ui/ratify-v0.5.0.md A4、A5）：讀不到、查不到時寫什麼
import type { Dictionary } from '../../audience/useDictionary'
import { keyOfRef, lookups, namesFrom, type Names } from '../../canvas/dictionary'
import type { JourneyVersion } from '../../api/types'

const UNREADABLE = { audience: '（名稱讀不到的受眾）', event: '（名稱讀不到的事件）', field: '（名稱讀不到的欄位）' }
const DISABLED = { event: '（還沒啟用的事件）', field: '（還沒啟用的欄位）' }
const PLACEHOLDERS = new Set<string>([...Object.values(UNREADABLE), ...Object.values(DISABLED)])

/** 替代字不加引號 */
export const isPlaceholder = (name: string) => PLACEHOLDERS.has(name)
export const quoted = (name: string) => (isPlaceholder(name) ? name : `「${name}」`)

export const audienceName = (name: string | undefined, failed: boolean) => name ?? (failed ? UNREADABLE.audience : '指定的受眾')

/**
 * 審核頁用的名稱查詢（畫布仍用 namesFrom）：查不到的寫替代字，並記下用到了哪些。
 * used 在呼叫 names 的當下才填，要在取完所有名稱之後讀。
 */
export function reviewNames(dict: Dictionary, audience: (id: string) => string | undefined) {
  const found = lookups(dict)
  const used = { unreadable: false, events: new Set<string>(), fields: new Set<string>() }
  const missing = (kind: 'event' | 'field', failed: boolean, code: string) => {
    if (failed) {
      used.unreadable = true
      return UNREADABLE[kind]
    }
    used[`${kind}s`].add(code)
    return DISABLED[kind]
  }
  const names: Names = {
    ...namesFrom(dict),
    audience,
    event: (name) => (name ? (found.event(name)?.display_name ?? missing('event', dict.eventsError, name)) : name),
    eventField: (event, ref) => found.eventField(event, keyOfRef(ref))?.display_name ?? missing('field', dict.fieldsError, keyOfRef(ref)),
    condField: (ref, entry) => found.condField(ref, entry)?.display_name ?? missing('field', dict.fieldsError, keyOfRef(ref)),
  }
  return { names, used }
}

export interface Moved {
  id: string
  name: string
  from: number
  to: number
}

/** 節點沒有直接用到（經由別的受眾引用）、而且上線與這次固定的版本不同的受眾 */
export function repinnedIndirect(
  base: Pick<JourneyVersion, 'audiences'> | null,
  current: { direct: ReadonlySet<string>; versionOf: (id: string) => number | undefined; nameOf: (id: string) => string | undefined },
): Moved[] {
  return (base?.audiences ?? []).flatMap((a) => {
    const to = current.versionOf(a.segment_id)
    if (current.direct.has(a.segment_id) || to === undefined || to === a.version) return []
    return [{ id: a.segment_id, name: current.nameOf(a.segment_id) ?? a.name, from: a.version, to }]
  })
}

/** 差異表沒有列時的那一行 */
export function noChangeText(failed: boolean, moved: boolean): string {
  if (failed) return `節點設定沒有變更；${moved ? '其他' : ''}受眾有沒有換版本，重試之後才知道。`
  return moved ? '節點沒有變更。' : '節點沒有變更（可能只改了旅程設定或名稱）。'
}

/** 黃底提示要寫的句子；沒有就不顯示 */
export const unreadableLines = (names: boolean, audiences: boolean): string[] => [
  ...(names ? ['有些名稱現在讀不到。'] : []),
  ...(audiences ? ['有些受眾現在讀不到，這次有沒有換版本看不出來。'] : []),
]
