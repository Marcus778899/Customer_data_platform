// 編輯畫布用的字典查詢（fields.md）：清單由編輯頁抓一次，經 context 往下給節點卡、面板與旅程設定。
import { createContext, useContext, useMemo } from 'react'
import type { Dictionary } from '../audience/useDictionary'
import type { EventDefinition, FieldDefinition } from '../api/types'

export const EVENT_PREFIX = 'properties.'
export const TRIGGER_PREFIX = 'trigger.properties.'

export const CanvasDictContext = createContext<{ dict: Dictionary; isAdmin: boolean } | null>(null)

export const keyOfRef = (ref: string) =>
  ref.startsWith(TRIGGER_PREFIX) ? ref.slice(TRIGGER_PREFIX.length) : ref.startsWith(EVENT_PREFIX) ? ref.slice(EVENT_PREFIX.length) : ref

export interface FieldChoice {
  /** 條件裡的寫法 */
  ref: string
  def: FieldDefinition
}

export function lookups(dict: Dictionary | undefined) {
  const events = new Map<string, EventDefinition>((dict?.events ?? []).map((e) => [e.event_name, e]))
  // 事件停用時，它的屬性也算停用（fields.md §4），畫面才說得出原因
  const all = (dict?.fields ?? []).map((f) =>
    f.event_name && events.get(f.event_name)?.status === 'DISABLED' ? { ...f, status: 'DISABLED' as const } : f,
  )
  const fields = new Map<string, FieldDefinition>(all.map((f) => [`${f.event_name ?? ''}|${f.key}`, f]))
  const eventField = (event: string, key: string) => fields.get(`${event}|${key}`)
  const profileField = (key: string) => fields.get(`|${key}`)
  /** 條件節點、退出屬性的寫法：客戶屬性鍵或 trigger.properties.<鍵>（任一進入事件的屬性） */
  const condField = (ref: string, entry: readonly string[]) => {
    if (!ref.startsWith(TRIGGER_PREFIX)) return profileField(ref)
    const key = keyOfRef(ref)
    const found = entry.flatMap((e) => eventField(e, key) ?? [])
    return found.find((f) => f.status === 'ACTIVE') ?? found[0]
  }
  const active = all.filter((f) => f.status === 'ACTIVE')
  const eventProps = (event: string, prefix: string): FieldChoice[] =>
    active.filter((f) => f.event_name === event).map((f) => ({ ref: `${prefix}${f.key}`, def: f }))
  const profileFields = (): FieldChoice[] => active.filter((f) => f.scope === 'PROFILE').map((f) => ({ ref: f.key, def: f }))
  const triggerProps = (entry: readonly string[]): FieldChoice[] => {
    const seen = new Map<string, FieldChoice>()
    for (const e of entry) for (const c of eventProps(e, TRIGGER_PREFIX)) if (!seen.has(c.ref)) seen.set(c.ref, c)
    return [...seen.values()]
  }
  const audiences = new Map((dict?.audiences ?? []).map((a) => [a.segment_id, a.name]))
  return { audience: (id: string) => audiences.get(id), event: (name: string) => events.get(name), eventField, profileField, condField, eventProps, profileFields, triggerProps }
}

export interface Names {
  /** 顯示名稱；查不到回代碼 */
  event: (name: string) => string
  eventField: (event: string, ref: string) => string
  condField: (ref: string, entry: readonly string[]) => string
  /** 查不到回 undefined：畫面不能拿 ID 頂替 */
  audience: (id: string) => string | undefined
}

export function namesFrom(dict: Dictionary | undefined): Names {
  const l = lookups(dict)
  return {
    audience: l.audience,
    event: (name) => l.event(name)?.display_name ?? name,
    eventField: (event, ref) => l.eventField(event, keyOfRef(ref))?.display_name ?? keyOfRef(ref),
    condField: (ref, entry) => l.condField(ref, entry)?.display_name ?? keyOfRef(ref),
  }
}

export function useCanvasDict() {
  const ctx = useContext(CanvasDictContext)
  const dict = ctx?.dict
  return useMemo(() => ({ dict, isAdmin: ctx?.isAdmin ?? false, ...lookups(dict) }), [dict, ctx?.isAdmin])
}

/** 沒有 context（單獨使用畫布元件）時回 undefined，呼叫端顯示代碼 */
export function useNames(): Names | undefined {
  const dict = useContext(CanvasDictContext)?.dict
  return useMemo(() => (dict ? namesFrom(dict) : undefined), [dict])
}
