/**
 * field-registry-ui 驗收測試的假後端與操作工具（qa 撰寫，worker 不可改）。
 * 後端依 docs/contracts/fields.md、auth.md mock；畫面依 docs/ui/audience.md 與設計稿 index.html 的 fm-*。
 * 路由網址規格沒定：一律從導覽「欄位管理」點進去，需要網址時讀當下的 location。
 */
import { StrictMode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, vi } from 'vitest'
import { App } from '../../../src/App'

export type Role = 'VIEWER' | 'EDITOR' | 'ADMIN'
type Status = 'PENDING' | 'ACTIVE' | 'DISABLED'
export type DataType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'DATETIME' | 'ENUM' | 'ARRAY'

interface Common {
  display_name: string | null
  description: string | null
  status: Status
  needs_review: boolean
  used_by_count: { audiences: number; journeys: number }
  first_seen_at: string | null
  last_seen_at: string | null
  updated_by: null
  updated_at: string
}
export interface Field extends Common {
  field_id: string
  scope: 'PROFILE' | 'EVENT'
  event_name: string | null
  key: string
  ref: string
  data_type: DataType
  sensitivity: 'PUBLIC' | 'INTERNAL' | 'PII' | 'RESTRICTED'
  allowed_values: string[]
  operators: string[]
  journey_operators: string[]
}
export interface EventDef extends Common {
  event_name: string
  property_count: number
  recent_count: number
}

const SEEN = '2026-12-20T02:00:00Z'
const common = (over: Partial<Common>): Common => ({
  display_name: null, description: null, status: 'ACTIVE', needs_review: false,
  used_by_count: { audiences: 0, journeys: 0 }, first_seen_at: SEEN, last_seen_at: SEEN, updated_by: null, updated_at: SEEN,
  ...over,
})

export function field(key: string, over: Partial<Field> = {}): Field {
  const scope = over.scope ?? 'PROFILE'
  return {
    ...common(over),
    field_id: `F-${over.event_name ?? 'p'}-${key}`,
    scope, event_name: null, key, ref: scope === 'EVENT' ? `properties.${key}` : key,
    data_type: 'STRING', sensitivity: over.status === 'PENDING' ? 'PII' : 'PUBLIC', allowed_values: [],
    operators: ['EQ'], journey_operators: ['EQ'],
    ...over,
  }
}
const prop = (event_name: string, key: string, over: Partial<Field> = {}) => field(key, { scope: 'EVENT', event_name, ...over })
export const event = (event_name: string, over: Partial<EventDef> = {}): EventDef => ({
  ...common(over), event_name, property_count: 0, recent_count: 0, ...over,
})

export const seedFields = (): Field[] => [
  field('last_store_visit', { status: 'PENDING', data_type: 'DATE' }),
  field('interest_tags', { status: 'PENDING', data_type: 'ARRAY' }),
  field('member_tier', { display_name: '會員等級', data_type: 'ENUM', allowed_values: ['銀卡', '金卡'], used_by_count: { audiences: 4, journeys: 2 } }),
  field('phone', { display_name: '手機', sensitivity: 'PII' }),
  field('store_region', { display_name: 'store_region', sensitivity: 'PII', needs_review: true }),
  field('id_card_no', { display_name: '身分證字號', sensitivity: 'RESTRICTED' }),
  field('store_code', { display_name: '門市代碼', status: 'DISABLED', used_by_count: { audiences: 1, journeys: 0 } }),
  field('tmp_import_flag', { status: 'DISABLED', sensitivity: 'PII' }),
  prop('order_completed', 'amount', { display_name: '訂單金額', data_type: 'NUMBER', sensitivity: 'INTERNAL' }),
  prop('order_completed', 'gift_wrap', { status: 'PENDING', data_type: 'BOOLEAN' }),
  prop('order_completed', 'legacy_order_no', { display_name: '舊訂單編號', status: 'DISABLED' }),
  prop('return_requested', 'refund_amount', { status: 'PENDING', data_type: 'NUMBER' }),
  prop('return_requested', 'reason', { status: 'PENDING' }),
  prop('return_requested', 'bank_account', { status: 'PENDING' }),
  prop('legacy_checkout', 'coupon', { display_name: '舊優惠券' }),
]
export const seedEvents = (): EventDef[] => [
  event('return_requested', { status: 'PENDING', recent_count: 27 }),
  event('order_completed', { display_name: '完成訂單', property_count: 1, recent_count: 12480 }),
  event('member_joined', { display_name: '註冊會員' }),
  event('legacy_checkout', { display_name: '舊版結帳', status: 'DISABLED', property_count: 1 }),
  event('debug_ping', { status: 'DISABLED', recent_count: 412 }),
]

export interface Call { method: string; path: string; query: URLSearchParams; body: Record<string, unknown> | undefined }
type Override = (call: Call) => Response | Promise<Response> | null

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' } })
/** 後端（FieldService）實際回的 detail；detail 是人可讀的整句（journey-engine.md §1） */
const DETAILS: Record<string, string> = {
  VALIDATION_FAILED: '請求內容有誤',
  FORBIDDEN: '只有管理員能查看待確認的項目',
  DEFINITION_EXISTS: '字典裡已經有這個項目。',
  DISPLAY_NAME_TAKEN: '這個顯示名稱已被使用。',
  FIELD_NOT_FOUND: '找不到這個欄位。',
  EVENT_DEFINITION_NOT_FOUND: '找不到這個事件。',
}
/** 409 FIELD_IN_USE：整句說明後接受眾名稱（fields.md §4：最多 5 個） */
export const inUseDetail = (...audiences: string[]) => `受眾正在使用這個欄位，不能改型別：${audiences.slice(0, 5).join('、')}`
export const problem = (status: number, code: string, detail = DETAILS[code] ?? 'd') =>
  json({ type: 'about:blank', title: 'x', status, code, detail, request_id: 'REQ-' + code }, status)

export interface Api {
  role: Role
  fields: Field[]
  events: EventDef[]
  calls: Call[]
  /** 回 null 表示照假後端的預設行為 */
  override: Override
  writes: () => Call[]
}

export function mockApi(opts: { role?: Role; fields?: Field[]; events?: EventDef[] } = {}): Api {
  const api: Api = {
    role: opts.role ?? 'ADMIN',
    fields: opts.fields ?? seedFields(),
    events: opts.events ?? seedEvents(),
    calls: [],
    override: () => null,
    writes: () => api.calls.filter((c) => c.method !== 'GET' && !c.path.startsWith('/api/v1/auth/')),
  }
  const taken = (list: { display_name: string | null; status: Status }[], self: unknown, name: unknown) =>
    list.some((x) => x !== self && x.status === 'ACTIVE' && x.display_name?.trim() === String(name ?? '').trim())
  const siblings = (f: { scope: string; event_name: string | null }) =>
    api.fields.filter((x) => x.scope === f.scope && x.event_name === f.event_name)

  function handle(c: Call): Response {
    const { method, path, query, body = {} } = c
    if (path === '/api/v1/auth/me') {
      return json({ user_id: '01JD0USER0000000000000002', email: 'boss@example.com', display_name: '陳柏翰', role: api.role })
    }
    const statuses = (query.get('status') ?? 'ACTIVE').split(',')
    if (method === 'GET' && (path === '/api/v1/fields' || path === '/api/v1/event-definitions')) {
      if (api.role !== 'ADMIN' && statuses.includes('PENDING')) return problem(403, 'FORBIDDEN')
    }
    if (path === '/api/v1/fields' && method === 'GET') {
      const scope = query.get('scope')
      const ev = query.get('event_name')
      return json({
        items: api.fields.filter(
          (f) => statuses.includes(f.status) && (!scope || f.scope === scope) && (!ev || f.event_name === ev),
        ),
      })
    }
    if (path === '/api/v1/fields' && method === 'POST') {
      const made = field(String(body.key), { ...(body as Partial<Field>), status: 'ACTIVE' })
      if (made.scope === 'EVENT' && !api.events.some((e) => e.event_name === made.event_name)) return problem(404, 'EVENT_DEFINITION_NOT_FOUND')
      if (siblings(made).some((f) => f.key === made.key)) return problem(409, 'DEFINITION_EXISTS')
      if (taken(siblings(made), null, made.display_name)) return problem(409, 'DISPLAY_NAME_TAKEN')
      api.fields.push(made)
      return json(made, 201)
    }
    const fid = /^\/api\/v1\/fields\/([^/]+)$/.exec(path)
    if (fid && method === 'PATCH') {
      const f = api.fields.find((x) => x.field_id === decodeURIComponent(fid[1]))
      if (!f) return problem(404, 'FIELD_NOT_FOUND')
      const next = { ...f, ...(body as Partial<Field>) }
      if (next.status === 'ACTIVE') {
        if (!next.display_name?.trim()) return problem(400, 'VALIDATION_FAILED')
        if ((f.status === 'PENDING' || f.display_name === null) && !(body.data_type && body.sensitivity)) return problem(400, 'VALIDATION_FAILED')
        if (next.data_type === 'ENUM' && !next.allowed_values.length) return problem(400, 'VALIDATION_FAILED')
        if (taken(siblings(f), f, next.display_name)) return problem(409, 'DISPLAY_NAME_TAKEN')
      }
      Object.assign(f, body, { needs_review: false })
      return json(f)
    }
    if (/^\/api\/v1\/fields\/[^/]+\/values$/.test(path)) return json({ items: [], as_of: SEEN })
    if (path === '/api/v1/event-definitions' && method === 'GET') {
      return json({ items: api.events.filter((e) => statuses.includes(e.status)) })
    }
    if (path === '/api/v1/event-definitions' && method === 'POST') {
      const made = event(String(body.event_name), { ...(body as Partial<EventDef>), status: 'ACTIVE' })
      if (api.events.some((e) => e.event_name === made.event_name)) return problem(409, 'DEFINITION_EXISTS')
      if (taken(api.events, null, made.display_name)) return problem(409, 'DISPLAY_NAME_TAKEN')
      api.events.push(made)
      return json(made, 201)
    }
    const eid = /^\/api\/v1\/event-definitions\/([^/]+)$/.exec(path)
    if (eid && method === 'PATCH') {
      const e = api.events.find((x) => x.event_name === decodeURIComponent(eid[1]))
      if (!e) return problem(404, 'EVENT_DEFINITION_NOT_FOUND')
      const next = { ...e, ...(body as Partial<EventDef>) }
      if (next.status === 'ACTIVE') {
        if (!next.display_name?.trim()) return problem(400, 'VALIDATION_FAILED')
        if (taken(api.events, e, next.display_name)) return problem(409, 'DISPLAY_NAME_TAKEN')
      }
      Object.assign(e, body, { needs_review: false })
      return json(e)
    }
    if (path === '/api/v1/settings') return json({ time_zone: 'Asia/Taipei' })
    // suppression.md §5（suppression-list-ui）：欄位管理會查退訂欄位
    if (path === '/api/v1/suppression-rules' && method === 'GET') return json({ items: [] })
    if (method === 'GET') return json({ items: [], next_cursor: null })
    return problem(404, 'NOT_FOUND')
  }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
      const call: Call = {
        method: (init?.method ?? 'GET').toUpperCase(),
        path: url.pathname,
        query: url.searchParams,
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined,
      }
      api.calls.push(call)
      return (await api.override(call)) ?? handle(call)
    }),
  )
  return api
}

export function start(path: string) {
  window.history.pushState({}, '', path)
  return render(<StrictMode><App /></StrictMode>)
}
export function reset() {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.sessionStorage.clear()
}

export const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
export const main = () => norm(document.querySelector('main')?.textContent)
export const user = () => userEvent.setup()
type User = ReturnType<typeof userEvent.setup>

export const sideNav = () => screen.findByRole('navigation', { name: '主要導覽' })

/** 由導覽點「欄位管理」，不等頁面內容（載入中、載入失敗的案例用） */
export async function gotoFields(u: User) {
  start('/account/password')
  await u.click(within(await sideNav()).getByRole('link', { name: '欄位管理' }))
}
/** 由導覽進欄位管理（客戶欄位頁籤） */
export async function openFields(u: User) {
  await gotoFields(u)
  await screen.findByRole('heading', { level: 1, name: '欄位管理' })
}
export const tab = (name: '客戶欄位' | '事件') => {
  const re = new RegExp(`^${name}\\s*(\\d+\\s*待確認)?$`)
  const scope = within(document.querySelector('main') as HTMLElement)
  return [...scope.queryAllByRole('tab', { name: re }), ...scope.queryAllByRole('link', { name: re }), ...scope.queryAllByRole('button', { name: re })][0]
}
export async function openEvents(u: User) {
  await openFields(u)
  await u.click(tab('事件'))
  await waitFor(() => expect(rows('order_completed')).toHaveLength(1))
}
export async function openProps(u: User, display = '完成訂單') {
  await openEvents(u)
  await u.click(screen.getByRole('link', { name: `管理${display}的屬性` }))
  await screen.findByRole('heading', { level: 1, name: `「${display}」的屬性` })
}

const outsideDialog = (el: HTMLElement) => !el.closest('[role="dialog"], [role="alertdialog"]')
/** 使用中與已停用清單裡含該代碼的列 */
export const rows = (code: string) => screen.queryAllByRole('row').filter((r) => outsideDialog(r) && r.textContent!.includes(code))
export async function row(code: string) {
  await waitFor(() => expect(rows(code)).toHaveLength(1))
  return rows(code)[0]
}
/** 「等你確認」清單裡含該代碼的項目 */
export const pendings = (code: string) => screen.queryAllByRole('listitem').filter((li) => outsideDialog(li) && li.textContent!.includes(code))
export async function pending(code: string) {
  await waitFor(() => expect(pendings(code)).toHaveLength(1))
  return pendings(code)[0]
}
export const press = (u: User, el: HTMLElement, name: string | RegExp) => u.click(within(el).getByRole('button', { name }))
export const dialog = () => screen.findByRole('dialog')
export const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
export const textbox = (d: HTMLElement, name: RegExp) => within(d).getByRole<HTMLInputElement>('textbox', { name })
export const typeSelect = (d: HTMLElement) => within(d).getByRole<HTMLSelectElement>('combobox', { name: /^型別/ })
export const radio = (d: HTMLElement, label: '一般' | '內部' | '個資' | '高度敏感') =>
  within(d).getByRole<HTMLInputElement>('radio', { name: new RegExp(`^${label}`) })
export const selected = (s: HTMLSelectElement) => norm(s.selectedOptions[0]?.textContent)
export const alerts = (d: HTMLElement) => norm(within(d).queryAllByRole('alert').map((a) => a.textContent).join(' '))
export const statuses = () => norm(screen.queryAllByRole('status').map((a) => a.textContent).join(' '))
export const headButton = (name: '新增欄位' | '新增事件' | '新增屬性') => screen.getAllByRole('button', { name })[0]
export const chip = (name: '全部' | '使用中' | '待補名稱' | '已停用') => screen.getByRole('button', { name })
