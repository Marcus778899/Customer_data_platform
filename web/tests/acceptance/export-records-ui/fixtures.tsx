// export-records-ui 驗收測試共用 fixture（qa 撰寫，worker 不可改）；export-create-ui 可直接引用。
// 後端依 docs/contracts/export.md §2～§3 做有狀態的 mock；文案依 docs/ui/export.md、設計稿與 export-ui.ruling.md §2。
//
// 對 worker 的假設（規格沒寫死、測試定下來的）：
//   - 「交給瀏覽器」= 對 href 指向 `/api/v1/exports/{id}/csv`、帶 `download` 屬性的 <a> 呼叫 click()（或對掛在 document 上的 <a> 送 click 事件）。
//   - 逾時、每 3 秒重讀、約 10 秒看紀錄：用 setTimeout／setInterval／AbortSignal.timeout（測試用假時鐘推進）。
//   - 對話框用既有 `Dialog`（role="dialog"，名稱＝標題）；帳號選擇是原生 radio。
//   - 「把那一列捲進看得到的地方」= 對那一列（或它裡面的元素）呼叫 scrollIntoView。
//   - 篩選鈕是 button＋aria-pressed。
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, vi } from 'vitest'
import { json, mockApi, problem, resetEnv, start, teardown, type Api, type Call } from '../shell/helpers'

export { json, problem, screen, waitFor, within, act }
export type { Call }

process.env.TZ = 'Asia/Taipei'

/** 台北 2026-12-28 15:20 */
export const NOW = Date.parse('2026-12-28T07:20:00Z')

export type Role = 'VIEWER' | 'EDITOR' | 'ADMIN'
export const ADMIN = { user_id: '01JD0USER0000000000000002', email: 'boss@example.com', display_name: '陳柏翰', role: 'ADMIN' as Role }
export const ME_REF = { user_id: ADMIN.user_id, display_name: ADMIN.display_name }
export const WANG = { user_id: '01JD0USER0000000000000004', display_name: '王怡婷' }

export const EID = '01JG1EXP0RT000000000000001'
export const EID2 = '01JG1EXP0RT000000000000002'
export const SID = '01JF0SEGMENT000000000000A1'
export const SID2 = '01JF0SEGMENT000000000000A2'
export const SEG = '高價值沉睡客戶'
export const API = '/api/v1'
export const EXPORTS = `${API}/exports`
export const ONE = `${EXPORTS}/${EID}`
export const EVENTS = `${ONE}/events`
export const CSV = `${ONE}/csv`
export const READERS = `${API}/outbound-readers`
export const PAGE = `/exports/${EID}`

export interface Share { name: string; status: 'ACTIVE' | 'REVOKED' | 'MISSING'; shared_by: typeof ME_REF; shared_at: string }
export interface Exp {
  export_id: string; segment_id: string; segment_name: string; segment_version: number
  status: 'PREPARING' | 'READY' | 'FAILED' | 'EXPIRED'
  failure: 'QUERY_TIMEOUT' | 'TOO_MANY_ROWS' | 'PROCESSING_FAILED' | null
  columns: { kind: 'IDENTIFIER' | 'ATTRIBUTE'; key: string; header: string; field_id: string | null; data_type: string | null; sensitivity: string | null }[]
  counts: {
    members: number; suppressed: number; no_identifier: number; exported: number; consent_unknown: number
    identifiers: { type: string; people: number; multiple: number }[]
  } | null
  created_by: typeof ME_REF; created_at: string
  snapshot_at: string | null; csv_expires_at: string | null; expires_at: string | null
  csv_available: boolean; readers: Share[]; purged_at: string | null
}
export interface Ev { event_id: string; at: string; actor: typeof ME_REF; action: 'DOWNLOADED' | 'SHARED' | 'UNSHARED'; reader: string | null }
export interface Reader { name: string; status: 'ACTIVE' | 'REVOKED' }

const col = (kind: 'IDENTIFIER' | 'ATTRIBUTE', key: string, header: string, sensitivity: string | null = null) => ({
  kind, key, header, sensitivity,
  field_id: kind === 'ATTRIBUTE' ? `01JG0F1E1D000000000000${key.length.toString().padStart(4, '0')}` : null,
  data_type: kind === 'ATTRIBUTE' ? 'STRING' : null,
})
export const COLUMNS = [
  col('IDENTIFIER', 'EMAIL', 'Email'), col('IDENTIFIER', 'PHONE', '手機'),
  col('ATTRIBUTE', 'member_tier', '會員等級', 'PUBLIC'), col('ATTRIBUTE', 'name', '姓名', 'PII'),
]
const idents = (email: number, phone: number) => [
  { type: 'EMAIL', people: email, multiple: 3 }, { type: 'PHONE', people: phone, multiple: 0 },
  { type: 'MEMBER_ID', people: 0, multiple: 0 }, { type: 'LINE_USER_ID', people: 0, multiple: 0 }, { type: 'DEVICE_ID', people: 0, multiple: 0 },
]
export const COUNTS = { members: 1248, suppressed: 37, no_identifier: 21, exported: 1190, consent_unknown: 412, identifiers: idents(1102, 986) }

export function exp(over: Partial<Exp> = {}): Exp {
  return {
    export_id: EID, segment_id: SID, segment_name: SEG, segment_version: 3, status: 'READY', failure: null, columns: COLUMNS, counts: COUNTS,
    created_by: ME_REF, created_at: '2026-12-28T06:41:00Z', snapshot_at: '2026-12-28T06:41:00Z',
    csv_expires_at: '2027-01-04T06:41:00Z', expires_at: '2027-06-26T06:41:00Z', csv_available: true, readers: [], purged_at: null, ...over,
  }
}
export const preparing = (over: Partial<Exp> = {}) =>
  exp({ status: 'PREPARING', counts: null, snapshot_at: null, csv_expires_at: null, expires_at: null, csv_available: false, created_at: '2026-12-28T07:20:00Z', ...over })
export const failed = (failure: Exp['failure'], over: Partial<Exp> = {}) => preparing({ status: 'FAILED', failure, ...over })
export const expired = (over: Partial<Exp> = {}) =>
  exp({
    status: 'EXPIRED', csv_available: false, readers: [], created_at: '2026-06-20T02:12:00Z', snapshot_at: '2026-06-20T02:12:00Z',
    csv_expires_at: '2026-06-27T02:12:00Z', expires_at: '2026-12-17T02:12:00Z', purged_at: '2026-12-17T02:30:00Z', ...over,
  })
export const csvExpired = (over: Partial<Exp> = {}) =>
  exp({
    csv_available: false, created_at: '2026-12-15T01:30:00Z', snapshot_at: '2026-12-15T01:30:00Z',
    csv_expires_at: '2026-12-22T01:30:00Z', expires_at: '2027-06-13T01:30:00Z', ...over,
  })
export const share = (name: string, status: Share['status'] = 'ACTIVE', over: Partial<Share> = {}): Share =>
  ({ name, status, shared_by: ME_REF, shared_at: '2026-12-28T06:52:00Z', ...over })
export const reader = (name: string, status: Reader['status'] = 'ACTIVE'): Reader => ({ name, status })

let seq = 0
export const ev = (action: Ev['action'], over: Partial<Ev> = {}): Ev => {
  seq += 1
  return { event_id: `01JG1EVENT${String(seq).padStart(16, '0')}`, at: '2026-12-28T06:47:00Z', actor: ME_REF, action, reader: null, ...over }
}

type Handler = (c: Call) => Response | Promise<Response>
export interface World {
  api: Api
  exports: Exp[]
  events: Record<string, Ev[]>
  readers: Reader[]
  suppressedSince: number | null
  audiences: Record<string, string>
  /** 已交給瀏覽器的下載 */
  downloads: { href: string; download: string; at: number }[]
  /** 交給瀏覽器的那一刻要發生的事（例：後端寫下 DOWNLOADED） */
  onDownload: (() => void) | null
  get: (id?: string) => Exp
  patch: (over: Partial<Exp>, id?: string) => void
  /** 後端記下一筆下載（預設自己的） */
  record: (actor?: typeof ME_REF) => Ev
  on: (method: string, path: string, h: Handler) => void
  off: (method?: string, path?: string) => void
  calls: (method: string, path: string | RegExp) => Call[]
  count: (method: string, path: string | RegExp) => number
}

export interface Opts {
  role?: Role
  path?: string
  exports?: Exp[]
  events?: Ev[]
  readers?: Reader[]
  suppressedSince?: number | null
  audiences?: Record<string, string>
  before?: (w: World) => void
  /** export-create-ui 補的端點：回 null 就照原本的處理 */
  extra?: (c: Call) => Response | null
}

let unlisten: (() => void) | null = null

export function open(opts: Opts = {}): World {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW })
  // 原生 AbortSignal.timeout 不受假時鐘控制：改用假的 setTimeout
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
    const c = new AbortController()
    setTimeout(() => c.abort(new DOMException('timeout', 'TimeoutError')), ms)
    return c.signal
  })
  Element.prototype.scrollIntoView = vi.fn()
  const me = { ...ADMIN, role: opts.role ?? 'ADMIN' }
  const api = mockApi({ me })
  const inner = globalThis.fetch
  const overrides: { method: string; path: string; h: Handler }[] = []
  const matches = (want: string | RegExp, path: string) => (typeof want === 'string' ? want === path : want.test(path))
  const w: World = {
    api,
    exports: opts.exports ?? [exp()],
    events: { [EID]: opts.events ?? [ev('DOWNLOADED')] },
    readers: opts.readers ?? [reader('agency_a'), reader('callcenter_b')],
    suppressedSince: opts.suppressedSince === undefined ? 3 : opts.suppressedSince,
    audiences: opts.audiences ?? { [SID]: SEG },
    downloads: [],
    onDownload: null,
    get: (id = EID) => w.exports.find((e) => e.export_id === id)!,
    patch: (over, id = EID) => { w.exports = w.exports.map((e) => (e.export_id === id ? { ...e, ...over } : e)) },
    record: (actor = ME_REF) => {
      const made = ev('DOWNLOADED', { actor, at: new Date(Date.now()).toISOString() })
      w.events[EID] = [made, ...(w.events[EID] ?? [])]
      return made
    },
    on: (method, path, h) => { overrides.unshift({ method, path, h }) },
    off: (method, path) => {
      for (let i = overrides.length - 1; i >= 0; i--) {
        if (!method || (overrides[i].method === method && overrides[i].path === path)) overrides.splice(i, 1)
      }
    },
    calls: (method, path) => api.calls.filter((c) => c.method === method && matches(path, c.path)),
    count: (method, path) => w.calls(method, path).length,
  }

  function paged<T>(all: T[], q: URLSearchParams) {
    const limit = Number(q.get('limit') ?? 20)
    const from = Number(q.get('cursor') ?? 0)
    return { items: all.slice(from, from + limit), next_cursor: from + limit < all.length ? String(from + limit) : null }
  }

  function handle(c: Call): Response | null {
    const q = new URLSearchParams(c.search)
    const { method: m, path: p } = c
    let hit: RegExpExecArray | null
    if (p === EXPORTS && m === 'GET') {
      const statuses = q.get('status')?.split(',')
      const found = w.exports
        .filter((e) => !q.get('segment_id') || e.segment_id === q.get('segment_id'))
        .filter((e) => !statuses || statuses.includes(e.status))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
      return json(paged(found, q))
    }
    if ((hit = /^\/api\/v1\/exports\/([^/]+)$/.exec(p)) && m === 'GET') {
      const e = w.exports.find((x) => x.export_id === hit![1])
      return e ? json({ export: e, suppressed_since: e.status === 'READY' ? w.suppressedSince : null }) : problem(404, 'EXPORT_NOT_FOUND')
    }
    if ((hit = /^\/api\/v1\/exports\/([^/]+)\/events$/.exec(p)) && m === 'GET') {
      if (!w.exports.some((x) => x.export_id === hit![1])) return problem(404, 'EXPORT_NOT_FOUND')
      return json(paged(w.events[hit[1]] ?? [], q))
    }
    if (/^\/api\/v1\/exports\/[^/]+\/csv$/.test(p)) return new Response('"Email"\r\n', { status: 200 })
    if (p === READERS && m === 'GET') return json({ items: w.readers })
    if ((hit = /^\/api\/v1\/exports\/([^/]+)\/readers\/([^/]+)$/.exec(p)) && (m === 'PUT' || m === 'DELETE')) {
      const e = w.exports.find((x) => x.export_id === hit![1])
      if (!e) return problem(404, 'EXPORT_NOT_FOUND')
      const name = decodeURIComponent(hit[2])
      const had = e.readers.find((r) => r.name === name)
      if (m === 'DELETE') {
        if (!had) return json(e)
        w.patch({ readers: e.readers.filter((r) => r.name !== name) }, e.export_id)
        w.events[e.export_id] = [ev('UNSHARED', { reader: name }), ...(w.events[e.export_id] ?? [])]
        return json(w.get(e.export_id))
      }
      if (e.status === 'PREPARING' || e.status === 'FAILED') return problem(409, 'EXPORT_NOT_READY')
      if (e.status === 'EXPIRED') return problem(409, 'EXPORT_EXPIRED')
      const account = w.readers.find((r) => r.name === name)
      if (!account) return problem(404, 'OUTBOUND_READER_NOT_FOUND')
      if (account.status === 'REVOKED') return problem(409, 'OUTBOUND_READER_REVOKED')
      if (had?.status !== 'ACTIVE') {
        w.patch({ readers: [...e.readers.filter((r) => r.name !== name), share(name)].sort((a, b) => a.name.localeCompare(b.name)) }, e.export_id)
        w.events[e.export_id] = [ev('SHARED', { reader: name }), ...(w.events[e.export_id] ?? [])]
      }
      return json(w.get(e.export_id))
    }
    if ((hit = /^\/api\/v1\/audiences\/([^/]+)$/.exec(p)) && m === 'GET') {
      const name = w.audiences[hit[1]]
      return name ? json({ segment_id: hit[1], name, version: 3, description: null }) : problem(404, 'AUDIENCE_NOT_FOUND')
    }
    return null
  }

  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
    const method = (init?.method ?? 'GET').toUpperCase()
    const call: Call = {
      method, path: url.pathname, search: url.search, headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    const over = overrides.find((o) => o.method === method && o.path === url.pathname)
    const res: Response | Promise<Response> | null = over ? over.h(call) : (opts.extra?.(call) ?? handle(call))
    if (res) api.calls.push(call)
    const out = Promise.resolve(res ?? inner(input, init))
    const signal = init?.signal
    if (!signal) return out
    return Promise.race([out, new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))])
  })

  const isCsv = (a: HTMLAnchorElement) => /\/api\/v1\/exports\/[^/]+\/csv$/.test(a.pathname)
  const handOver = (a: HTMLAnchorElement) => {
    // 同源、帶 download：不能把頁面換掉
    expect(a.origin).toBe(window.location.origin)
    expect(a.hasAttribute('download')).toBe(true)
    w.downloads.push({ href: a.pathname, download: a.download, at: Date.now() })
    w.onDownload?.()
  }
  const original = HTMLAnchorElement.prototype.click
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (isCsv(this)) handOver(this)
    else original.call(this)
  })
  const capture = (e: Event) => {
    const a = (e.target as Element).closest?.('a')
    if (!a || !isCsv(a)) return
    e.preventDefault()
    handOver(a)
  }
  document.addEventListener('click', capture, true)
  unlisten = () => document.removeEventListener('click', capture, true)

  opts.before?.(w)
  start(opts.path ?? PAGE)
  return w
}

export function resetAll() {
  cleanup()
  unlisten?.()
  unlisten = null
  teardown()
  vi.useRealTimers()
  vi.restoreAllMocks()
  resetEnv()
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
}

/** 推進假時鐘（分小段，讓請求與畫面跟得上） */
export async function advance(ms: number) {
  for (let left = ms; left > 0; left -= 500) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(500, left)) })
  }
}

export const hang = () => new Promise<Response>(() => {})
export const offline = () => Promise.reject(new TypeError('Failed to fetch'))
export const later = (ms: number, make: () => Response) => () => new Promise<Response>((r) => setTimeout(() => r(make()), ms))

/**
 * 扣住下一個請求，之後再放行。回應的內容在「送出當下」就定了（晚回來的舊資料）；
 * release 可以換成別的結果（寫入要在放行時才算、或改成失敗）。只扣一次，後面的照常。
 */
export function held(w: World, method: string, path: string, at: () => Response | null = () => null) {
  const waiting: ((other?: Response | Promise<Response>) => void)[] = []
  let sent = 0
  w.on(method, path, () => {
    w.off(method, path)
    sent += 1
    const then = at()
    return new Promise<Response>((resolve) => waiting.push((other) => resolve(other ?? then!)))
  })
  return {
    sent: () => sent,
    release: async (other?: () => Response | Promise<Response>) => {
      expect(waiting.length, `沒有扣到 ${method} ${path}`).toBeGreaterThan(0)
      await act(async () => {
        waiting.shift()!(other?.())
        await vi.advanceTimersByTimeAsync(100)
      })
    },
  }
}
/** 扣住「每一個」符合的請求（開發模式下同一個讀取會送兩次），放行時全部給同一個結果 */
export function heldAll(w: World, method: string, path: string) {
  const waiting: ((r: Response | Promise<Response>) => void)[] = []
  let sent = 0
  w.on(method, path, () => {
    sent += 1
    return new Promise<Response>((resolve) => waiting.push(resolve))
  })
  return {
    sent: () => sent,
    release: async (make: () => Response | Promise<Response>) => {
      expect(waiting.length, `沒有扣到 ${method} ${path}`).toBeGreaterThan(0)
      w.off(method, path)
      await act(async () => {
        for (const resolve of waiting.splice(0)) resolve(make())
        await vi.advanceTimersByTimeAsync(100)
      })
    },
  }
}
export const oneNow = (w: World) => () => json({ export: w.get(), suppressed_since: w.suppressedSince })
export const eventsNow = (w: World) => () => json({ items: [...(w.events[EID] ?? [])].slice(0, 20), next_cursor: null })
export const readersNow = (w: World) => () => json({ items: w.readers })

export const norm = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
export const main = () => norm(document.querySelector('main'))
export const body = () => norm(document.body)
const has = (text: string, want: string | RegExp) => (typeof want === 'string' ? expect(text).toContain(want) : expect(text).toMatch(want))
export const sees = (want: string | RegExp) => waitFor(() => has(main(), want))
export const statuses = () => screen.queryAllByRole('status').map(norm)
export const status = (want: string | RegExp) =>
  waitFor(() => {
    const hit = screen.queryAllByRole('status').find((s) => (typeof want === 'string' ? norm(s).includes(want) : want.test(norm(s))))
    expect(hit, `沒有 role="status" 的提示「${want}」；畫面：${body().slice(0, 600)}`).toBeTruthy()
    return hit!
  })
export const dlg = () => screen.getByRole('dialog')
export const dlgText = () => norm(dlg())
export const findDialog = () => screen.findByRole('dialog')
export const inDialog = (want: string | RegExp) => waitFor(() => has(dlgText(), want))
export const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
export const off = (el: Element) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true
export const button = (name: string | RegExp, scope: HTMLElement = document.body) => within(scope).getByRole('button', { name })
export const hasButton = (name: string | RegExp, scope: HTMLElement = document.body) => within(scope).queryAllByRole('button', { name }).length > 0
export const user = () => userEvent.setup({ delay: null })
export const press = async (name: string | RegExp, scope: HTMLElement = document.body) =>
  user().click(await within(scope).findByRole('button', { name }))
/** 帳號表的那一列 */
export const rowOf = (name: string) => screen.queryAllByRole('row').find((r) => norm(r).includes(name))

/** 單筆頁讀完（抬頭、紀錄、帳號） */
export async function ready() {
  await screen.findByRole('heading', { level: 1, name: SEG })
  await advance(500)
}

const ID = /01J[A-Z0-9]{10}/
export const expectNoIds = () => expect(document.body.textContent).not.toMatch(ID)
/** D-080：只有「進階資訊」可以有 ID */
export function expectNoIdsOutsideAdvanced() {
  const copy = document.body.cloneNode(true) as HTMLElement
  for (const d of copy.querySelectorAll('details')) if (norm(d.querySelector('summary')) === '進階資訊') d.remove()
  expect(copy.textContent).not.toMatch(ID)
}
/** 「有沒有下載」「不確定有沒有放成」不算斷言沒有做成 */
export const NOT_DOWNLOADED = /(?<!有)沒有下載/
export const query = () => new URLSearchParams(window.location.search)
