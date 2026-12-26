/**
 * 資料字典的假資料（qa 撰寫，worker 不可改）。形狀依 docs/contracts/fields.md §1、§2（canvas-dictionary-ui，D-101）。
 * 假後端照契約過濾 status（省略 = 只回 ACTIVE）、scope、event_name；要寫得出停用項目的名稱，前端得帶 status=ACTIVE,DISABLED。
 */
import type { Call } from '../shell/helpers'

export type DataType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'DATETIME' | 'ENUM' | 'ARRAY'
type Status = 'PENDING' | 'ACTIVE' | 'DISABLED'
/** fields.md §1 的 journey_operators（順序照表） */
export const JOURNEY_OPS: Record<DataType, string[]> = {
  STRING: ['EQ', 'NEQ', 'CONTAINS', 'IN', 'NOT_IN', 'IS_NULL', 'IS_NOT_NULL'],
  NUMBER: ['EQ', 'NEQ', 'GT', 'GTE', 'LT', 'LTE', 'IS_NULL', 'IS_NOT_NULL'],
  BOOLEAN: ['EQ', 'IS_NULL', 'IS_NOT_NULL'],
  DATE: ['IS_NULL', 'IS_NOT_NULL'],
  DATETIME: ['IS_NULL', 'IS_NOT_NULL'],
  ENUM: ['EQ', 'NEQ', 'IN', 'NOT_IN', 'IS_NULL', 'IS_NOT_NULL'],
  ARRAY: ['CONTAINS', 'IS_NULL', 'IS_NOT_NULL'],
}

const SEEN = '2026-12-20T02:00:00Z'
const common = (display_name: string | null, status: Status) => ({
  display_name, description: null, status, needs_review: false, used_by_count: { audiences: 0, journeys: 0 },
  first_seen_at: SEEN, last_seen_at: SEEN, updated_by: null, updated_at: SEEN,
})

export interface FieldOver {
  event?: string
  status?: Status
  sensitivity?: 'PUBLIC' | 'INTERNAL' | 'PII' | 'RESTRICTED'
  allowed?: string[]
}
export function fieldDef(key: string, name: string | null, type: DataType, over: FieldOver = {}) {
  const scope = over.event ? 'EVENT' : 'PROFILE'
  return {
    ...common(name, over.status ?? 'ACTIVE'),
    field_id: `F-${over.event ?? 'p'}-${key}`,
    scope, event_name: over.event ?? null, key, ref: over.event ? `properties.${key}` : key,
    data_type: type, sensitivity: over.sensitivity ?? 'PUBLIC', allowed_values: over.allowed ?? [],
    operators: ['EQ'], journey_operators: JOURNEY_OPS[type],
  }
}
export const eventDef = (event_name: string, name: string | null, status: Status = 'ACTIVE') => ({
  ...common(name, status), event_name, property_count: 0, recent_count: 0,
})

export interface Dictionary {
  fields: ReturnType<typeof fieldDef>[]
  events: ReturnType<typeof eventDef>[]
  /** field_id → GET /fields/{id}/values 的建議值；沒列的回 [] */
  values?: Record<string, string[]>
}

export const EVENT_NAMES: Record<string, string> = {
  cart_item_added: '放入購物車',
  add_to_cart: '新增到購物車',
  order_completed: '完成訂單',
}
/** 三個事件用同一組屬性，舊測試用到的鍵都在 */
export const eventProps = (event: string) => [
  fieldDef('cart_total', '購物車金額', 'NUMBER', { event }),
  fieldDef('order_total', '訂單金額', 'NUMBER', { event }),
  fieldDef('item_count', '商品數量', 'NUMBER', { event }),
  fieldDef('amount', '金額', 'NUMBER', { event }),
  fieldDef('coupon_code', '優惠碼', 'STRING', { event }),
  fieldDef('utm_source', '來源管道', 'STRING', { event }),
  fieldDef('cart_id', '購物車編號', 'STRING', { event }),
]
export const baseDictionary = (): Dictionary => ({
  events: Object.entries(EVENT_NAMES).map(([e, n]) => eventDef(e, n)),
  fields: [
    fieldDef('tier', '會員等級', 'STRING'),
    fieldDef('city', '居住城市', 'STRING'),
    fieldDef('total_spent', '累積消費', 'NUMBER'),
    ...Object.keys(EVENT_NAMES).flatMap(eventProps),
  ],
})

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

export function dictionaryRoutes(dict: Dictionary = baseDictionary()): Record<string, (c: Call) => Response> {
  const wanted = (q: URLSearchParams) => (q.get('status') ?? 'ACTIVE').split(',')
  return {
    'GET /api/v1/fields': (c) => {
      const q = new URLSearchParams(c.search)
      const statuses = wanted(q)
      return reply({
        items: dict.fields.filter((f) => statuses.includes(f.status)
          && (!q.get('scope') || f.scope === q.get('scope')) && (!q.get('event_name') || f.event_name === q.get('event_name'))),
      })
    },
    'GET /api/v1/event-definitions': (c) => {
      const statuses = wanted(new URLSearchParams(c.search))
      return reply({ items: dict.events.filter((e) => statuses.includes(e.status)) })
    },
    ...Object.fromEntries(dict.fields.map((f) => [`GET /api/v1/fields/${f.field_id}/values`, () => reply({ items: dict.values?.[f.field_id] ?? [], as_of: SEEN })])),
    'GET /api/v1/settings': () => reply({ time_zone: 'Asia/Taipei' }),
  }
}
