// 條件引用事件屬性（trigger.properties.*）卻查不到時，說明真正的原因（判斷順序同 journeys.md §4.2）
import { hasAudienceEntry, type Def } from './model'

export interface TriggerContext {
  /** 每個事件入口選的事件；'' = 還沒選 */
  entryEvents: readonly string[]
  hasAudienceEntry: boolean
}

export const triggerContext = (def: Def): TriggerContext => ({
  entryEvents: def.nodes.flatMap((n) => (n.type === 'EventSourceNode' ? [typeof n.config.event_name === 'string' ? n.config.event_name : ''] : [])),
  hasAudienceEntry: hasAudienceEntry(def),
})

export function triggerNote({ entryEvents, hasAudienceEntry }: TriggerContext): string {
  if (entryEvents.some(Boolean)) return '進入旅程的事件沒有啟用這個屬性。請換一個，或請管理員到「欄位管理」確認。'
  if (entryEvents.length === 0 && hasAudienceEntry) return '這是事件的屬性，現在用受眾進入，沒有事件可以比對。請換成客戶資料的欄位，或移除這個條件。'
  return '先在進入條件選好事件，才知道有沒有這個屬性。'
}
