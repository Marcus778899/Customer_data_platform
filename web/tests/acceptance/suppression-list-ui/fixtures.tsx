/**
 * suppression-list-ui 驗收測試共用 fixture（qa 撰寫，worker 不可改）。
 * 後端依 docs/contracts/suppression.md、fields.md、profiles.md 做有狀態的 mock；網址、畫面、文案依 docs/ui/suppression.md 與設計稿。
 *
 * 對 worker 的假設（規格沒寫死、測試定下來的）：
 *   - 網址：`/suppressions`、`?tab=imports`、`/suppressions/import`、`/fields?tab=opt-out`；篩選用跟 API 同名的參數。
 *   - 對話框用既有 `Dialog`（role="dialog"，名稱＝標題）。
 *   - 逾時用 `AbortSignal.timeout`（同 entry-hold-ui）；測試把它縮短，不等真的秒數。
 *   - 檔案用原生 `input type=file`；讀檔用 `FileReader`、`Blob.text()`、`arrayBuffer()` 都可以。
 *   - 「檔案列號」= CSV 的第幾列（跟試算表相同）：欄名列是第 1 列，引號內的換行不另算一列。
 *   - 指定退訂欄位對話框：欄位用原生 select（value = field_id）。
 */
import { expect, vi } from 'vitest'
import {
  AMY, backend, json, problem, profileDetail, resetEnv, start, teardown, type Call,
} from '../journey-customer-ui/fixtures'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

export { AMY, json, problem, start, screen, waitFor, within, userEvent }
export type { Call }

// jsdom 的 Blob 沒有 text()／arrayBuffer()
const read = (blob: Blob, how: 'readAsText' | 'readAsArrayBuffer') =>
  new Promise<unknown>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(r.error)
    r[how](blob)
  })
if (typeof Blob !== 'undefined') {
  Blob.prototype.text ??= function (this: Blob) { return read(this, 'readAsText') as Promise<string> }
  Blob.prototype.arrayBuffer ??= function (this: Blob) { return read(this, 'readAsArrayBuffer') as Promise<ArrayBuffer> }
}

export type Role = 'VIEWER' | 'EDITOR' | 'ADMIN'
export const ADMIN = { user_id: '01JD0USER0000000000000002', email: 'boss@example.com', display_name: '陳柏翰', role: 'ADMIN' as const }
export const EDITOR = AMY
export const VIEWER = { ...AMY, display_name: '周曉彤', role: 'VIEWER' as const }
export const ME = { ADMIN, EDITOR, VIEWER }
export const LIN_REF = { user_id: '01JD0USER0000000000000003', display_name: '林佳穎' }
export const WANG_REF = { user_id: '01JD0USER0000000000000004', display_name: '王大明' }

export const PID = '01JCX7K2M4N8P3Q6R9S5T1V0WZ'
export const PID2 = '01JCX7K2M4N8P3Q6R9S5T1V0W2'
export const IMP = '01JG0MPRT00000000000000001'
export const IMP2 = '01JG0MPRT00000000000000002'
export const IMP3 = '01JG0MPRT00000000000000003'
export const FILE = '退訂-12月.csv'
export const FIELD_OPT = '01JG0F1E1D0000000000000001'
export const RULE = '01JG0RVE000000000000000001'
export const RULE_OLD = '01JG0RVE000000000000000009'
export const API = '/api/v1'
export const SUP = `${API}/suppressions`
export const IMPORTS = `${API}/suppression-imports`
export const RULES = `${API}/suppression-rules`

export interface Sup {
  suppression_id: string
  target: { type: string; value: string; masked: boolean }
  profile_id: string | null
  profile_name: string | null
  profile_identifier: { type: string; value: string; masked: boolean } | null
  source: 'MANUAL' | 'IMPORT' | 'FIELD'
  import_id: string | null
  rule_id: string | null
  source_name: string | null
  note: string | null
  status: 'ACTIVE' | 'LIFTED'
  created_by: { user_id: string; display_name: string } | null
  created_at: string
  lifted_by: { user_id: string; display_name: string } | null
  lifted_at: string | null
  lift_reason: string | null
}

let seq = 0
export function sup(over: Partial<Sup> = {}): Sup {
  seq += 1
  return {
    suppression_id: `01JG0SVP${String(seq).padStart(18, '0')}`,
    target: { type: 'EMAIL', value: 'l***@gmail.com', masked: true },
    profile_id: PID, profile_name: '林志明', profile_identifier: { type: 'EMAIL', value: 'l***@gmail.com', masked: true },
    source: 'IMPORT', import_id: IMP, rule_id: null, source_name: FILE, note: 'EDM 平台匯出的退訂名單',
    status: 'ACTIVE', created_by: LIN_REF, created_at: '2026-12-27T01:32:00Z', lifted_by: null, lifted_at: null, lift_reason: null,
    ...over,
  }
}
export const manual = (over: Partial<Sup> = {}) =>
  sup({ source: 'MANUAL', import_id: null, source_name: null, note: '客人來電說不要再收簡訊', created_at: '2026-12-22T07:41:00Z', ...over })
export const fromField = (over: Partial<Sup> = {}) =>
  sup({
    target: { type: 'PROFILE', value: PID, masked: false }, source: 'FIELD', import_id: null, rule_id: RULE, source_name: '行銷同意',
    note: null, created_by: null, created_at: '2026-12-25T19:10:00Z', ...over,
  })
export const unknownOne = (over: Partial<Sup> = {}) =>
  sup({ target: { type: 'EMAIL', value: 'k***@example.com', masked: true }, profile_id: null, profile_name: null, profile_identifier: null, ...over })
export const lifted = (over: Partial<Sup> = {}) =>
  sup({ status: 'LIFTED', lifted_by: WANG_REF, lifted_at: '2026-12-27T02:04:00Z', lift_reason: '客戶到店要求恢復', ...over })
/** 同一個人的三種來源 */
export const three = () => [sup(), fromField(), manual()]

export interface Imp {
  import_id: string; type: string; file_name: string | null; note: string | null
  total: number; added: number; duplicated: number; invalid: number; active_count: number
  created_by: { user_id: string; display_name: string } | null; created_at: string
}
export const imp = (over: Partial<Imp> = {}): Imp => ({
  import_id: IMP, type: 'EMAIL', file_name: FILE, note: 'EDM 平台匯出的退訂名單', total: 3200, added: 3100, duplicated: 88, invalid: 12,
  active_count: 3097, created_by: LIN_REF, created_at: '2026-12-27T01:32:00Z', ...over,
})

export interface Rule {
  rule_id: string; field_id: string; key: string; display_name: string; values: string[] | null; status: 'ACTIVE' | 'REMOVED'
  active_count: number
  created_by: { user_id: string; display_name: string } | null; created_at: string
  removed_by: { user_id: string; display_name: string } | null; removed_at: string | null
}
export const rule = (over: Partial<Rule> = {}): Rule => ({
  rule_id: RULE, field_id: FIELD_OPT, key: 'marketing_consent', display_name: '行銷同意', values: ['false'], status: 'ACTIVE',
  active_count: 1208, created_by: { user_id: ADMIN.user_id, display_name: '陳柏翰' }, created_at: '2026-12-20T06:00:00Z',
  removed_by: null, removed_at: null, ...over,
})
export const removed = (over: Partial<Rule> = {}) =>
  rule({
    rule_id: RULE_OLD, field_id: '01JG0F1E1D0000000000000009', key: 'old_consent', display_name: '舊版行銷同意', values: ['N'],
    status: 'REMOVED', active_count: 54, removed_by: WANG_REF, removed_at: '2026-12-05T02:12:00Z', ...over,
  })

export const field = (over: Record<string, unknown> = {}) => ({
  field_id: FIELD_OPT, scope: 'PROFILE', event_name: null, key: 'marketing_consent', ref: 'marketing_consent', display_name: '行銷同意',
  description: null, data_type: 'BOOLEAN', sensitivity: 'PUBLIC', allowed_values: [], operators: ['EQ'], journey_operators: ['EQ'],
  status: 'ACTIVE', needs_review: false, used_by_count: { audiences: 0, journeys: 0 }, first_seen_at: '2026-12-01T00:00:00Z',
  last_seen_at: '2026-12-20T00:00:00Z', updated_by: null, updated_at: '2026-12-20T00:00:00Z', ...over,
})

export interface RulePreview { matched: number; already_suppressed: number; with_value: number }
export type Handler = (c: Call) => Response | Promise<Response>

export interface World {
  api: ReturnType<typeof backend>
  items: Sup[]
  imports: Imp[]
  rules: Rule[]
  fields: ReturnType<typeof field>[]
  /** 查詢時間；之後 add 的封鎖比它晚 */
  now: string
  q: Record<string, string>
  rulePreview: (values: string[] | null) => RulePreview
  add: (s: Sup) => Sup
  lift: (ids: string[], reason?: string) => void
  /** 覆寫一個端點；path 可用字串或正規表示式 */
  on: (method: string, path: string | RegExp, h: Handler) => void
  off: () => void
  calls: (method: string, path: string | RegExp) => Call[]
}

export const person = (s: Sup) => s.profile_id ?? `${s.target.type}:${s.target.value}`
const newestFirst = (a: Sup, b: Sup) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0)
const matches = (want: string | RegExp, path: string) => (typeof want === 'string' ? want === path : want.test(path))
const EMAIL = /^[^@\s]+@[^@\s]+$/
const PHONE = /^(\+|0)[0-9 ()-]{6,}$/

export function importResult(type: string, values: string[]) {
  const seen = new Set<string>()
  const invalid_rows: { row: number; message: string }[] = []
  let duplicated = 0
  values.forEach((raw, i) => {
    const v = raw.trim().toLowerCase()
    const ok = type === 'EMAIL' ? EMAIL.test(v) : type === 'PHONE' ? PHONE.test(v) : v !== ''
    if (!ok) invalid_rows.push({ row: i + 1, message: '格式不正確' })
    else if (seen.has(v)) duplicated += 1
    else seen.add(v)
  })
  const added = seen.size
  return {
    total: values.length, added, duplicated, invalid: invalid_rows.length, matched: added - Math.floor(added / 2),
    unmatched: Math.floor(added / 2), already_suppressed: 0, invalid_rows: invalid_rows.slice(0, 100),
  }
}

export interface Opts {
  role?: Role
  path?: string
  items?: Sup[]
  imports?: Imp[]
  rules?: Rule[]
  fields?: ReturnType<typeof field>[]
  profile?: Record<string, unknown>
  before?: (w: World) => void
}

export function open(opts: Opts = {}): World {
  const me = ME[opts.role ?? 'ADMIN']
  const api = backend({}, me)
  const inner = globalThis.fetch
  const overrides: { method: string; path: string | RegExp; h: Handler }[] = []
  const w: World = {
    api,
    items: opts.items ?? [...three(), unknownOne()],
    imports: opts.imports ?? [imp()],
    rules: opts.rules ?? [],
    fields: opts.fields ?? [field()],
    now: '2026-12-28T02:00:00Z',
    q: {},
    rulePreview: () => ({ matched: 1208, already_suppressed: 240, with_value: 8420 }),
    add: (s) => {
      w.now = new Date(Date.parse(w.now) + 60_000).toISOString().replace('.000', '')
      const made = { ...s, created_at: w.now }
      w.items.push(made)
      return made
    },
    lift: (ids, reason = '客戶到店要求恢復') => {
      w.items = w.items.map((s) =>
        ids.includes(s.suppression_id) ? { ...s, status: 'LIFTED', lifted_by: WANG_REF, lifted_at: '2026-12-27T02:04:00Z', lift_reason: reason } : s)
    },
    on: (method, path, h) => { overrides.unshift({ method, path, h }) },
    off: () => { overrides.length = 0 },
    calls: (method, path) => api.calls.filter((c) => c.method === method && matches(path, c.path)),
  }
  const active = () => w.items.filter((s) => s.status === 'ACTIVE')
  const samePerson = (s: Sup) => active().filter((x) => person(x) === person(s)).sort(newestFirst)

  function handle(c: Call): Response | null {
    const q = new URLSearchParams(c.search)
    const body = (c.body ?? {}) as Record<string, unknown>
    const { method: m, path: p } = c
    let hit: RegExpExecArray | null
    if (p === SUP && m === 'GET') {
      const status = q.get('status') ?? 'ACTIVE'
      const found = w.items
        .filter((s) => s.status === status)
        .filter((s) => !q.get('source') || s.source === q.get('source'))
        .filter((s) => !q.get('matched') || String(s.profile_id !== null) === q.get('matched'))
        .filter((s) => !q.get('import_id') || s.import_id === q.get('import_id'))
        .filter((s) => !q.get('rule_id') || s.rule_id === q.get('rule_id'))
        .filter((s) => !q.get('q') || person(s) === w.q[q.get('q')!])
        .sort(newestFirst)
      return json({ items: found.slice(0, Number(q.get('limit') ?? 20)), next_cursor: null, suppressed_customers: 3742, unmatched_identifiers: 420 })
    }
    if (p === SUP && m === 'POST') {
      const made = w.add(manual({ note: (body.note as string) || null, profile_id: String(body.profile_id) }))
      return json(made, 201)
    }
    if ((hit = /^\/api\/v1\/suppressions\/([^/]+)$/.exec(p)) && m === 'GET') {
      const s = w.items.find((x) => x.suppression_id === hit![1])
      if (!s) return problem(404, 'SUPPRESSION_NOT_FOUND')
      const same = samePerson(s)
      return json({ suppression: s, same_person: same.slice(0, 100), active_count: same.length, as_of: w.now })
    }
    if ((hit = /^\/api\/v1\/suppressions\/([^/]+)\/lift$/.exec(p)) && m === 'POST') {
      const s = w.items.find((x) => x.suppression_id === hit![1])
      if (!s) return problem(404, 'SUPPRESSION_NOT_FOUND')
      if (s.status !== 'ACTIVE') return problem(409, 'SUPPRESSION_LIFTED')
      const same = samePerson(s)
      if (same.length !== body.active_count || same.some((x) => x.created_at > String(body.as_of))) return problem(409, 'SUPPRESSION_CHANGED')
      w.lift(same.map((x) => x.suppression_id), String(body.reason))
      return json({ lifted_count: same.length })
    }
    if ((hit = /^\/api\/v1\/profiles\/([^/]+)\/suppression$/.exec(p)) && m === 'GET') {
      const mine = w.items.filter((s) => s.profile_id === hit![1])
      const on = mine.filter((s) => s.status === 'ACTIVE').sort(newestFirst)
      return json({
        suppressed: on.length > 0, active_count: on.length, active: on.slice(0, 100),
        lifted: mine.filter((s) => s.status === 'LIFTED').slice(0, 20), as_of: w.now,
      })
    }
    if ((hit = /^\/api\/v1\/profiles\/([^/]+)$/.exec(p)) && m === 'GET' && hit[1] !== 'search') {
      return json(profileDetail({ profile_id: hit[1], attributes: { name: '林志明' }, masked_paths: ['identifiers[0].value'], ...opts.profile }))
    }
    if (p === `${IMPORTS}/preview` && m === 'POST') return json(importResult(String(body.type), body.values as string[]))
    if (p === IMPORTS && m === 'POST') {
      const result = importResult(String(body.type), body.values as string[])
      const made = imp({
        import_id: IMP3, type: String(body.type), file_name: (body.file_name as string) ?? null, note: (body.note as string) || null,
        total: result.total, added: result.added, duplicated: result.duplicated, invalid: result.invalid, active_count: result.added,
        created_by: { user_id: me.user_id, display_name: me.display_name }, created_at: new Date().toISOString(),
      })
      w.imports = [made, ...w.imports]
      return json({ import: made, result }, 201)
    }
    if (p === IMPORTS && m === 'GET') return json({ items: w.imports.slice(0, Number(q.get('limit') ?? 20)), next_cursor: null })
    if ((hit = /^\/api\/v1\/suppression-imports\/([^/]+)\/lift$/.exec(p)) && m === 'POST') {
      const i = w.imports.find((x) => x.import_id === hit![1])
      if (!i) return problem(404, 'SUPPRESSION_IMPORT_NOT_FOUND')
      if (i.active_count === 0) return problem(409, 'SUPPRESSION_LIFTED')
      const count = i.active_count
      i.active_count = 0
      w.lift(w.items.filter((s) => s.import_id === i.import_id).map((s) => s.suppression_id), String(body.reason))
      return json({ lifted_count: count, import: i })
    }
    if (p === RULES && m === 'GET') return json({ items: w.rules.filter((r) => r.status === (q.get('status') ?? 'ACTIVE')) })
    if (p === `${RULES}/preview` && m === 'POST') return json({ ...w.rulePreview(body.values as string[] | null), as_of: w.now })
    if (p === RULES && m === 'POST') {
      const f = w.fields.find((x) => x.field_id === body.field_id)
      if (!f) return problem(404, 'FIELD_NOT_FOUND')
      const made = rule({
        rule_id: '01JG0RVE000000000000000077', field_id: f.field_id, key: f.key, display_name: f.display_name!,
        values: body.values as string[] | null, active_count: w.rulePreview(body.values as string[] | null).matched,
      })
      w.rules = [made, ...w.rules]
      return json(made, 201)
    }
    if ((hit = /^\/api\/v1\/suppression-rules\/([^/]+)\/(remove|lift)$/.exec(p)) && m === 'POST') {
      const r = w.rules.find((x) => x.rule_id === hit![1])
      if (!r) return problem(404, 'SUPPRESSION_RULE_NOT_FOUND')
      if (hit[2] === 'remove') {
        if (r.status === 'REMOVED') return problem(409, 'SUPPRESSION_RULE_REMOVED')
        Object.assign(r, { status: 'REMOVED', removed_at: w.now, removed_by: { user_id: me.user_id, display_name: me.display_name } })
        return json(r)
      }
      if (r.status === 'ACTIVE') return problem(409, 'SUPPRESSION_RULE_ACTIVE')
      if (r.active_count === 0) return problem(409, 'SUPPRESSION_LIFTED')
      const count = r.active_count
      r.active_count = 0
      return json({ lifted_count: count, rule: r })
    }
    if (p === `${API}/fields` && m === 'GET') {
      const statuses = (q.get('status') ?? 'ACTIVE').split(',')
      return json({ items: w.fields.filter((f) => statuses.includes(f.status) && (!q.get('scope') || f.scope === q.get('scope'))) })
    }
    if (p === `${API}/event-definitions` && m === 'GET') return json({ items: [] })
    return null
  }

  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
    const method = (init?.method ?? 'GET').toUpperCase()
    const call: Call = {
      method, path: url.pathname, search: url.search, headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    const over = overrides.find((o) => o.method === method && matches(o.path, url.pathname))
    let res: Response | Promise<Response> | null = over ? over.h(call) : null
    if (!over) res = handle(call)
    if (res) api.calls.push(call)
    const out = Promise.resolve(res ?? inner(input, init))
    const signal = init?.signal
    if (!signal) return out
    return Promise.race([out, new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))])
  })
  opts.before?.(w)
  start(opts.path ?? '/suppressions')
  return w
}

/** 把請求逾時縮短（AbortSignal.timeout） */
export function armTimeout() {
  return vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
    const c = new AbortController()
    setTimeout(() => c.abort(new DOMException('timeout', 'TimeoutError')), 150)
    return c.signal
  })
}
export const hang = () => new Promise<Response>(() => {})
export const offline = () => Promise.reject(new TypeError('Failed to fetch'))
/** 寫入沒有得到明確結果的幾種情形 */
export const UNSURE: [string, () => Response | Promise<Response>][] = [
  ['500', () => problem(500, 'INTERNAL_ERROR')],
  ['504', () => problem(504, 'GATEWAY_TIMEOUT')],
  ['斷線', offline],
  ['逾時', hang],
]

export function resetAll() {
  cleanup()
  teardown()
  vi.restoreAllMocks()
  resetEnv()
}

export const norm = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
export const main = () => norm(document.querySelector('main'))
export const body = () => norm(document.body)
export const sees = (want: string | RegExp) =>
  waitFor(() => (typeof want === 'string' ? expect(main()).toContain(want) : expect(main()).toMatch(want)))
export const dlg = () => screen.getByRole('dialog')
export const findDialog = (name?: string | RegExp) => screen.findByRole('dialog', name ? { name } : {})
export const dlgText = () => norm(dlg())
export const inDialog = (want: string | RegExp) =>
  waitFor(() => (typeof want === 'string' ? expect(dlgText()).toContain(want) : expect(dlgText()).toMatch(want)))
export const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
export const off = (el: Element) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true
export const button = (name: string | RegExp, scope: HTMLElement = document.body) => within(scope).getByRole('button', { name })
export const hasButton = (name: string | RegExp, scope: HTMLElement = document.body) => within(scope).queryAllByRole('button', { name }).length > 0
export const press = async (name: string | RegExp, scope: HTMLElement = document.body) =>
  userEvent.click(await within(scope).findByRole('button', { name }))
export const flash = (want: string | RegExp) =>
  waitFor(() => {
    const hit = screen.queryAllByRole('status').find((s) => (typeof want === 'string' ? norm(s).includes(want) : want.test(norm(s))))
    expect(hit, `沒有提示「${want}」`).toBeTruthy()
    return hit!
  })
export const expectNoIds = () => expect(document.body.textContent).not.toMatch(/01J[A-Z0-9]{10}/)
const ID = /01J[A-Z0-9]{10}/
/** 客戶頁：D-080 只准「進階資訊」有 ID，拿掉那一塊再檢查其他全部（含開著的對話框） */
export function expectNoIdsOutsideAdvanced() {
  const copy = document.body.cloneNode(true) as HTMLElement
  const advanced = [...copy.querySelectorAll('details')].filter((d) => norm(d.querySelector('summary')) === '進階資訊')
  expect(advanced).toHaveLength(1)
  advanced[0].remove()
  expect(copy.textContent).not.toMatch(ID)
}
/** 斷言這次沒有做成；「不確定有沒有解除」不算 */
export const NOT_SENT = /沒有送出|(?<!不確定有)沒有解除/
export const query = () => new URLSearchParams(window.location.search)
export const lastSearch = (w: World, path: string = SUP) => new URLSearchParams(w.calls('GET', path).at(-1)?.search ?? '')
export const rows = () => screen.queryAllByRole('row').filter((r) => within(r).queryAllByRole('columnheader').length === 0)
