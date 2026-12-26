/**
 * audience-builder-ui 驗收測試的假後端與操作工具（qa 撰寫，worker 不可改）。
 * 後端依 docs/contracts/audience.md、fields.md、auth.md mock；畫面依 docs/ui/audience.md 與設計稿 index.html 的 al-*、ad-*、ae-*。
 *
 * 對實作的假設（契約、規格沒寫到的）：
 *   - 列表網址 /audience（沿用佔位頁）；受眾頁、新增、編輯的網址不假設，一律從畫面上的連結點進去。
 *   - 舊版沒有本單內的入口：網址 = 受眾頁網址 + /versions/{version}（對齊 audience.md §2 的 API 路徑）。
 *   - 控制項用設計稿的 aria-label（事件、算什麼、比較、數值、多久、單位、期間、欄位、值、受眾…）找。
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { expect, vi } from 'vitest'
import { App } from '../../../src/App'

export type Role = 'VIEWER' | 'EDITOR' | 'ADMIN'
type DataType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'DATETIME' | 'ENUM' | 'ARRAY'
type Json = Record<string, unknown>
export interface Leaf extends Json { type: string }
export type Tree = { op: string; children: Tree[] } | Leaf
export interface Definition { tree: Tree; exclusions: { type: 'segment'; segment_id: string }[] }

export const NOW = () => new Date().toISOString()
const SEEN = '2026-12-20T02:00:00Z'

// ---------- 字典（fields.md §1 的表） ----------
const OPS: Record<DataType, string[]> = {
  STRING: ['EQ', 'NEQ', 'CONTAINS', 'NOT_CONTAINS', 'STARTS_WITH', 'ENDS_WITH', 'IN', 'NOT_IN'],
  NUMBER: ['EQ', 'NEQ', 'GT', 'GTE', 'LT', 'LTE', 'BETWEEN'],
  BOOLEAN: ['EQ'],
  DATE: ['BEFORE', 'AFTER', 'BETWEEN', 'WITHIN_LAST', 'MORE_THAN_AGO', 'WITHIN_NEXT', 'ANNIVERSARY_WITHIN_NEXT'],
  DATETIME: ['BEFORE', 'AFTER', 'BETWEEN', 'WITHIN_LAST', 'MORE_THAN_AGO', 'WITHIN_NEXT'],
  ENUM: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
  ARRAY: ['CONTAINS_ANY', 'CONTAINS_ALL', 'NOT_CONTAINS', 'IS_EMPTY'],
}
const JOURNEY_OPS: Record<DataType, string[]> = {
  STRING: ['EQ', 'NEQ', 'CONTAINS', 'IN', 'NOT_IN'],
  NUMBER: ['EQ', 'NEQ', 'GT', 'GTE', 'LT', 'LTE'],
  BOOLEAN: ['EQ'],
  DATE: [],
  DATETIME: [],
  ENUM: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
  ARRAY: ['CONTAINS'],
}
const meta = (over: Json) => ({
  description: null, status: 'ACTIVE', needs_review: false, used_by_count: { audiences: 0, journeys: 0 },
  first_seen_at: SEEN, last_seen_at: SEEN, updated_by: null, updated_at: SEEN, ...over,
})
function field(key: string, display_name: string, data_type: DataType, over: Json = {}) {
  const event_name = (over.event_name as string | undefined) ?? null
  return {
    ...meta({}),
    field_id: `F-${event_name ?? 'p'}-${key}`,
    scope: event_name ? 'EVENT' : 'PROFILE',
    event_name, key, ref: event_name ? `properties.${key}` : key,
    display_name, data_type, sensitivity: 'PUBLIC', allowed_values: [] as string[],
    operators: [...OPS[data_type], 'IS_NULL', 'IS_NOT_NULL'],
    journey_operators: [...JOURNEY_OPS[data_type], 'IS_NULL', 'IS_NOT_NULL'],
    ...over,
  }
}
export const TIERS = ['一般', '銀卡', '金卡', '白金卡']
export const fields = () => [
  field('member_tier', '會員等級', 'ENUM', { allowed_values: TIERS }),
  field('birthday', '生日', 'DATE', { sensitivity: 'PII' }),
  field('registered_at', '註冊日', 'DATE'),
  field('last_login_at', '最近登入時間', 'DATETIME'),
  field('points', '累積點數', 'NUMBER'),
  field('line_bound', '已綁定 LINE', 'BOOLEAN'),
  field('city', '居住城市', 'STRING'),
  field('interests', '興趣標籤', 'ARRAY'),
  field('allergens', '過敏原', 'ARRAY', { sensitivity: 'PII' }),
  field('id_card_no', '身分證字號', 'STRING', { sensitivity: 'RESTRICTED' }),
  field('store_code', '門市代碼', 'STRING', { status: 'DISABLED' }),
  field('amount', '訂單金額', 'NUMBER', { event_name: 'order_completed', sensitivity: 'INTERNAL' }),
  field('item_count', '商品件數', 'NUMBER', { event_name: 'order_completed' }),
  field('category', '商品類別', 'ENUM', { event_name: 'order_completed', allowed_values: ['彩妝', '保養', '香氛'] }),
]
const eventDef = (event_name: string, display_name: string) => ({
  ...meta({}), event_name, display_name, property_count: 0, recent_count: 10,
})
export const events = () => [
  eventDef('order_completed', '完成訂單'),
  eventDef('cart_added', '加入購物車'),
  eventDef('product_viewed', '瀏覽商品'),
  eventDef('message_opened', '開啟訊息'),
]
const VALUES: Record<string, string[]> = {
  'F-p-member_tier': TIERS,
  'F-p-city': ['台中市', '台北市', '台南市'],
  'F-p-interests': ['保健', '保養', '彩妝', '香氛'],
}

// ---------- 受眾 ----------
export const S = {
  sleep: '01JF0SEGMENT00000000000A1',
  complaint: '01JF0SEGMENT00000000000B1',
  active: '01JF0SEGMENT00000000000C1',
  vip: '01JF0SEGMENT00000000000D1',
  birthday: '01JF0SEGMENT00000000000E1',
}
export const WHO = { user_id: '01JD0USER0000000000000009', display_name: '陳柏翰' }
export const sumOver = (value = 50000): Leaf => ({
  type: 'behavior', event: 'order_completed', occurrence: 'AGGREGATE',
  aggregation: { function: 'SUM', field: 'properties.amount' }, operator: 'GTE', value,
  time_window: { kind: 'RELATIVE', last: 'P365D' },
})
export const longAgo: Leaf = {
  type: 'behavior', event: 'order_completed', occurrence: 'LAST_OCCURRED', operator: 'MORE_THAN_AGO', value: 'P90D',
}
export const attr = (f: string, operator: string, value?: unknown): Leaf =>
  value === undefined ? { type: 'attribute', field: f, operator } : { type: 'attribute', field: f, operator, value }
export const and = (...children: Tree[]): Tree => ({ op: 'AND', children })
export const ex = (...ids: string[]) => ids.map((segment_id) => ({ type: 'segment' as const, segment_id }))

export interface Stored {
  segment_id: string
  name: string
  description: string | null
  version: number
  updated_at: string
  definition: Definition
  journeys: { journey_id: string; name: string; version: number | null; segment_version: number | null }[]
}
const stored = (segment_id: string, name: string, definition: Definition, over: Partial<Stored> = {}): Stored => ({
  segment_id, name, description: null, version: 1, updated_at: SEEN, definition, journeys: [], ...over,
})
export const JOURNEY = { journey_id: '01JF0JOURNEY0000000000001', name: '沉睡高價值客戶挽回', version: 1, segment_version: 3 }
export const audiences = (): Stored[] => [
  stored(S.sleep, '高價值沉睡客戶', { tree: and(sumOver(), longAgo), exclusions: ex(S.complaint) }, {
    version: 3, description: '給沉睡客戶挽回旅程使用', journeys: [JOURNEY],
  }),
  stored(S.complaint, '客訴處理中', { tree: attr('city', 'EQ', '台北市'), exclusions: [] }),
  stored(S.active, '近期活躍客戶', {
    tree: {
      op: 'OR',
      children: [
        { type: 'behavior', event: 'product_viewed', occurrence: 'COUNT', operator: 'GTE', value: 3, time_window: { kind: 'RELATIVE', last: 'P30D' } },
        { type: 'behavior', event: 'message_opened', occurrence: 'COUNT', operator: 'GTE', value: 1, time_window: { kind: 'RELATIVE', last: 'P30D' } },
      ],
    },
    exclusions: [],
  }),
  stored(S.vip, 'VIP 名單', { tree: attr('member_tier', 'EQ', '金卡'), exclusions: [] }),
  stored(S.birthday, '生日快到了', { tree: attr('birthday', 'ANNIVERSARY_WITHIN_NEXT', 'P7D'), exclusions: [] }),
]

export const estimate = (count = 1248, over: Json = {}) => ({
  count, matched: count + 54, excluded: 54, total: 48210, as_of: NOW(), ...over,
})
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000 - 60_000).toISOString()
export const person = (i: number, name: string | null, id: string, values: Json = {}) => ({
  profile_id: `01JCXYZPROFILE0000000000${i}`,
  profile_name: name,
  profile_identifier: { type: 'EMAIL', value: id, masked: true },
  values,
})
const why = (sum: number, days: number) => ({ c1: { value: sum, masked: false }, c2: { value: daysAgo(days), masked: false } })
export const sample = () => ({
  columns: [
    { key: 'c1', path: 'definition.tree.children[0]', kind: 'BEHAVIOR', label: '完成訂單', data_type: 'NUMBER' },
    { key: 'c2', path: 'definition.tree.children[1]', kind: 'BEHAVIOR', label: '完成訂單', data_type: 'DATETIME' },
  ],
  items: [
    person(1, '張雅筑', 'y***@example.com', why(62300, 128)),
    person(2, '王大明', 'w***@example.com', why(51080, 97)),
    person(3, '歐陽志明', 'o***@example.com', why(188400, 203)),
    person(4, null, 'n***@example.com', why(50000, 91)),
    person(5, '李佩珊', 'p***@example.com', why(73915, 146)),
    person(6, '林小華', 'h***@example.com', why(90000, 111)),
  ],
  as_of: NOW(),
})

// ---------- 假後端 ----------
export interface Call { method: string; path: string; query: URLSearchParams; body: Json | undefined }
type Override = (call: Call) => Response | Promise<Response> | null

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' } })
export const problem = (status: number, code: string, detail = 'd', errors?: { field: string; message: string }[]) =>
  json({ type: 'about:blank', title: 'x', status, code, detail, request_id: 'REQ-' + code, ...(errors ? { errors } : {}) }, status)

export interface Api {
  role: Role
  audiences: Stored[]
  timeZone: string
  calls: Call[]
  override: Override
  of: (method: string, path: string | RegExp) => Call[]
  /** POST /audiences/estimate 收到的 body */
  tries: () => { definition: Definition; segment_id?: string }[]
  writes: () => Call[]
}

export function mockApi(opts: { role?: Role; audiences?: Stored[] } = {}): Api {
  const api: Api = {
    role: opts.role ?? 'EDITOR',
    audiences: opts.audiences ?? audiences(),
    timeZone: 'Asia/Taipei',
    calls: [],
    override: () => null,
    of: (method, path) =>
      api.calls.filter((c) => c.method === method && (typeof path === 'string' ? c.path === path : path.test(c.path))),
    tries: () =>
      api.of('POST', '/api/v1/audiences/estimate').map((c) => c.body as unknown as { definition: Definition; segment_id?: string }),
    writes: () =>
      api.calls.filter(
        (c) => c.method !== 'GET' && !c.path.startsWith('/api/v1/auth/') && !/\/audiences\/(estimate|sample)$/.test(c.path),
      ),
  }
  const refs = (s: Stored) => {
    const ids = [...leaves(s.definition.tree), ...s.definition.exclusions]
      .filter((l) => l.type === 'segment')
      .map((l) => (l as Json).segment_id as string)
    return [...new Set(ids)].map((id) => ({ segment_id: id, name: api.audiences.find((a) => a.segment_id === id)?.name ?? id }))
  }
  const users = (s: Stored) => api.audiences.filter((a) => a !== s && refs(a).some((r) => r.segment_id === s.segment_id))
  const summary = (s: Stored) => ({
    segment_id: s.segment_id, name: s.name, description: s.description, version: s.version, updated_by: WHO,
    updated_at: s.updated_at, definition: s.definition,
    used_by_count: { audiences: users(s).length, journeys: s.journeys.length }, references: refs(s),
  })
  const full = (s: Stored) => ({
    ...summary(s), created_by: WHO, created_at: SEEN,
    used_by: { audiences: users(s).map((a) => ({ segment_id: a.segment_id, name: a.name })), journeys: s.journeys },
  })
  const missing = () => problem(404, 'AUDIENCE_NOT_FOUND', '找不到這個受眾。')
  const nameTaken = (name: unknown, self?: Stored) =>
    api.audiences.some((a) => a !== self && a.name.trim() === String(name).trim())

  function handle(c: Call): Response {
    const { method, path, query, body = {} } = c
    if (path === '/api/v1/auth/me') {
      return json({ user_id: '01JD0USER0000000000000001', email: 'amy@example.com', display_name: '林佳穎', role: api.role })
    }
    if (path === '/api/v1/settings') return json({ time_zone: api.timeZone })
    const statuses = (query.get('status') ?? 'ACTIVE').split(',')
    if (method === 'GET' && (path === '/api/v1/fields' || path === '/api/v1/event-definitions')) {
      if (api.role !== 'ADMIN' && statuses.includes('PENDING')) return problem(403, 'FORBIDDEN', '只有管理員能查看待確認的項目')
    }
    if (path === '/api/v1/fields' && method === 'GET') {
      const scope = query.get('scope')
      const ev = query.get('event_name')
      return json({
        items: fields().filter((f) => statuses.includes(f.status as string) && (!scope || f.scope === scope) && (!ev || f.event_name === ev)),
      })
    }
    if (path === '/api/v1/event-definitions' && method === 'GET') return json({ items: events() })
    const values = /^\/api\/v1\/fields\/([^/]+)\/values$/.exec(path)
    if (values) return json({ items: VALUES[decodeURIComponent(values[1])] ?? [], as_of: NOW() })

    if (path === '/api/v1/audiences' && method === 'GET') {
      const q = (query.get('q') ?? '').toLowerCase()
      // 假後端一頁最多給 20 筆（後端可以給得比 limit 少），載入更多才測得到
      const limit = Math.min(Number(query.get('limit') ?? 20), 20)
      const from = Number(query.get('cursor') ?? 0)
      const hit = api.audiences.filter((a) => a.name.toLowerCase().includes(q))
      const next = from + limit < hit.length ? String(from + limit) : null
      return json({ items: hit.slice(from, from + limit).map(summary), next_cursor: next })
    }
    if (path === '/api/v1/audiences/estimate' && method === 'POST') return json(estimate())
    if (path === '/api/v1/audiences/sample' && method === 'POST') return json(sample())
    if (path === '/api/v1/audiences' && method === 'POST') {
      if (nameTaken(body.name)) return problem(409, 'AUDIENCE_NAME_TAKEN', '已經有同名的受眾。')
      const made = stored('01JF0SEGMENT00000000000Z1', String(body.name), body.definition as Definition, {
        description: (body.description as string | null | undefined) ?? null, updated_at: NOW(),
      })
      api.audiences.unshift(made)
      return json(full(made), 201)
    }
    const one = /^\/api\/v1\/audiences\/([^/]+)(\/estimate|\/sample|\/versions\/(\d+))?$/.exec(path)
    if (one) {
      const s = api.audiences.find((a) => a.segment_id === decodeURIComponent(one[1]))
      if (!s) return missing()
      if (one[2] === '/estimate') return json(estimate())
      if (one[2] === '/sample') return json(sample())
      if (one[3]) {
        if (Number(one[3]) > s.version) return missing()
        return json({ segment_id: s.segment_id, name: s.name, version: Number(one[3]), definition: s.definition, created_by: WHO, created_at: SEEN })
      }
      if (method === 'GET') return json(full(s))
      if (method === 'PUT') {
        if (body.version !== s.version) return problem(409, 'AUDIENCE_CONFLICT', '受眾已被其他人修改。')
        if (nameTaken(body.name, s)) return problem(409, 'AUDIENCE_NAME_TAKEN', '已經有同名的受眾。')
        if (JSON.stringify(body.definition) !== JSON.stringify(s.definition)) s.version += 1
        s.name = String(body.name)
        s.description = body.description as string | null
        s.definition = body.definition as Definition
        s.updated_at = NOW()
        return json(full(s))
      }
      if (method === 'DELETE') {
        const inUse = [...users(s), ...s.journeys].map((x) => x.name)
        if (inUse.length) return problem(409, 'AUDIENCE_IN_USE', `受眾正在使用中：${inUse.join('、')}`)
        api.audiences = api.audiences.filter((a) => a !== s)
        return new Response(null, { status: 204 })
      }
    }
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
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Json) : undefined,
      }
      api.calls.push(call)
      return (await api.override(call)) ?? handle(call)
    }),
  )
  visibility('auto')
  return api
}

/**
 * jsdom 沒有 IntersectionObserver：auto = 一觀察就算進入可視範圍；manual = 由測試呼叫 show()。
 */
const observers: { cb: IntersectionObserverCallback; els: Set<Element>; io: IntersectionObserver }[] = []
export function visibility(mode: 'auto' | 'manual') {
  observers.length = 0
  class FakeObserver {
    els = new Set<Element>()
    root = null
    rootMargin = ''
    thresholds = [0]
    cb: IntersectionObserverCallback
    constructor(cb: IntersectionObserverCallback) {
      this.cb = cb
      observers.push({ cb, els: this.els, io: this as unknown as IntersectionObserver })
    }
    observe(el: Element) {
      this.els.add(el)
      if (mode === 'auto') queueMicrotask(() => this.els.has(el) && this.cb([entry(el, true)], this as unknown as IntersectionObserver))
    }
    unobserve(el: Element) {
      this.els.delete(el)
    }
    disconnect() {
      this.els.clear()
    }
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', FakeObserver)
}
const entry = (target: Element, isIntersecting: boolean) =>
  ({ target, isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 }) as IntersectionObserverEntry
/** 讓（或不讓）含某段文字的被觀察元素進入可視範圍；觀察的是列或列裡的元素都算 */
export function show(text: string, visible = true) {
  for (const o of observers) {
    for (const el of [...o.els]) {
      if ((el.closest('tr') ?? el).textContent?.includes(text)) o.cb([entry(el, visible)], o.io)
    }
  }
}

export function deferred() {
  let resolve!: (r: Response) => void
  const promise = new Promise<Response>((r) => (resolve = r))
  return { promise, resolve }
}

// ---------- 畫面操作 ----------
export function start(path = '/audience') {
  window.history.pushState({}, '', path)
  return render(<StrictMode><App /></StrictMode>)
}
export function reset() {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.sessionStorage.clear()
}
export const user = () => userEvent.setup()
export type User = ReturnType<typeof userEvent.setup>

/** 去掉所有空白，避免中英文間距、換行影響比對 */
export const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '')
export const main = () => squash(document.querySelector('main')?.textContent)
export const has = (text: string) => expect(main()).toContain(squash(text))
export const hasNot = (text: string) => expect(main()).not.toContain(squash(text))
export const waitText = (text: string) => waitFor(() => has(text))

export const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name })
export const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name })
export const buttons = (name: string | RegExp) => screen.queryAllByRole<HTMLButtonElement>('button', { name })
export const link = (name: string | RegExp) => within(document.querySelector('main') as HTMLElement).getByRole('link', { name })
export const disabled = (el: Element) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true'
export const dialog = () => screen.findByRole('dialog')
export const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
export const navLink = (name: string) => within(screen.getAllByRole('navigation', { name: '主要導覽' })[0]).getByRole('link', { name })

export const all = <T extends HTMLElement = HTMLSelectElement>(label: string) => screen.queryAllByLabelText(label) as T[]
export const control = <T extends HTMLElement = HTMLSelectElement>(label: string, index = -1): T => {
  const list = all<T>(label)
  const el = list.at(index)
  if (!el) throw new Error(`找不到控制項「${label}」第 ${index} 個（共 ${list.length} 個）`)
  return el
}
export const options = (s: HTMLSelectElement) => [...s.options].filter((o) => o.value !== '').map((o) => squash(o.textContent))
export const chosen = (s: HTMLSelectElement) => squash(s.selectedOptions[0]?.textContent)
/** 選單載入完才選得到 */
export async function pick(u: User, label: string, option: string, index = -1) {
  await waitFor(() => expect(options(control(label, index))).toContain(squash(option)))
  const s = control(label, index)
  await u.selectOptions(s, [...s.options].find((o) => squash(o.textContent) === squash(option))!)
}
export async function type(u: User, label: string, value: string, index = -1) {
  const el = await waitFor(() => control<HTMLInputElement>(label, index))
  await u.clear(el)
  if (value) await u.type(el, value)
}
/** 固定選項／多選清單的點選鈕（按鈕或核取方塊皆可） */
export const chip = (name: string) =>
  (screen.queryByRole('button', { name }) ?? screen.getByRole('checkbox', { name })) as HTMLElement
export const chipOn = (el: HTMLElement) =>
  el.getAttribute('aria-pressed') === 'true' || (el as HTMLInputElement).checked === true
export const addKind = (u: User, kind: '客戶做過的事' | '客戶資料' | '在不在某個受眾') =>
  u.click(screen.getAllByRole('button', { name: new RegExp(`^${kind}`) }).at(-1)!)
/** 第 n 張條件卡（以移除鈕的名稱認） */
export const card = (n: number | string) => button(`移除條件 ${n}`).closest('li') as HTMLElement

export const leaves = (t: Tree): Leaf[] => ('children' in t ? (t.children as Tree[]).flatMap(leaves) : [t as Leaf])
export const lastTry = (api: Api) => api.tries().at(-1)
/** 等到最後一次試算的葉節點剛好是這些 */
export const sent = (api: Api, ...expected: Json[]) =>
  waitFor(() => {
    expect(lastTry(api), '還沒有送出試算').toBeDefined()
    expect(leaves(lastTry(api)!.definition.tree)).toEqual(expected)
  })
export const settle = (ms = 900) => new Promise((r) => setTimeout(r, ms))

/** 儲存成功會離開表單回受眾頁（編輯頁的標題跟受眾頁同名，不能只看標題） */
export async function saved(name: string) {
  await waitFor(() => expect(screen.queryByLabelText('受眾名稱')).toBeNull())
  await h1(name)
}
export async function openNew(u: User) {
  start('/audience')
  await h1('受眾')
  await u.click((await screen.findAllByRole('link', { name: /新增受眾/ }))[0])
  await h1('新的受眾')
}
export async function openView(u: User, name = '高價值沉睡客戶') {
  start('/audience')
  await u.click(await screen.findByRole('link', { name }))
  await h1(name)
}
export async function openEdit(u: User, name = '高價值沉睡客戶') {
  await openView(u, name)
  await u.click(link(/編輯受眾/))
  await screen.findByLabelText('受眾名稱')
}
