// export-create-ui 驗收測試共用工具（qa 撰寫，worker 不可改）。假後端接在 export-records-ui/fixtures.tsx 上，只補缺的端點。
// 依據：.agent/reports/export-create-ui-cases.md（定案）、docs/contracts/{export,segments,fields,suppression}.md、設計稿 ea-*、en-*、ec-*。
//
// 對 worker 的假設（規格沒寫死、測試定下來的）：
//   - 勾選是原生 checkbox，<label> 文字以名稱開頭（Email、手機、會員等級…）。
//   - 按鈕名稱照設計稿；「看正在製作的那一份」「看匯出紀錄」「回受眾列表」連結或按鈕都可以。
//   - 匯出鈕不能按用 aria-disabled，名稱是「匯出…」或「匯出 N 人…」。
//   - 重試欄位／受眾／名稱的鈕叫「重試」；人數重算叫「再算一次」；留在原頁的每一塊用「重新登入」。
//   - 固定標題是 h1「匯出「X」的名單」；整頁已刪除的 h1 是「這個受眾已經被刪除」。
import { fireEvent } from '@testing-library/react'
import { expect, vi } from 'vitest'
import {
  ADMIN, API, EXPORTS, ME_REF, NOW, SEG, SID, SID2, act, exp, json, norm, off, offline, open, preparing, problem, resetAll,
  type Call, type Exp, type Opts, type World,
} from '../export-records-ui/fixtures'

export * from '../export-records-ui/fixtures'
export { fireEvent, resetAll }

export const PREVIEW = `${EXPORTS}/preview`
export const AUD = `${API}/audiences/${SID}`
export const FIELDS = `${API}/fields`
export const EVENTDEFS = `${API}/event-definitions`
export const SETTINGS = `${API}/settings`
export const RULES = `${API}/suppression-rules`
export const ME = `${API}/auth/me`
export const CREATE = `/audience/${SID}/export`
export const VIEW = `/audience/${SID}`
export const LIST = `/exports?segment_id=${SID}`
export const SEG2 = 'VIP 名單'
export const LIN = { user_id: '01JD0USER0000000000000009', display_name: '林佳穎' }

export interface Field {
  field_id: string; key: string; display_name: string; sensitivity: 'PUBLIC' | 'INTERNAL' | 'PII' | 'RESTRICTED'; status: 'ACTIVE' | 'DISABLED'
}
const fid = (n: number) => `01JG0F1E1D00000000000${String(n).padStart(5, '0')}`
export const field = (n: number, key: string, display_name: string, sensitivity: Field['sensitivity'] = 'PUBLIC', status: Field['status'] = 'ACTIVE'): Field =>
  ({ field_id: fid(n), key, display_name, sensitivity, status })
export const baseFields = (): Field[] => [
  field(1, 'member_tier', '會員等級'),
  field(2, 'registered_on', '註冊日期'),
  field(3, 'favorite_store', '常去門市', 'INTERNAL'),
  field(4, 'name', '姓名', 'PII'),
  field(5, 'birthday', '生日', 'PII'),
  field(6, 'id_card_no', '身分證字號', 'RESTRICTED'),
  field(7, 'health_note', '健康狀況備註', 'RESTRICTED'),
  field(8, 'city', '居住城市'),
  field(9, 'old_code', '停用的代碼', 'PUBLIC', 'DISABLED'),
]
const fieldBody = (f: Field) => ({
  ...f, scope: 'PROFILE', event_name: null, ref: f.key, data_type: 'STRING', allowed_values: [], operators: ['EQ', 'NEQ'], journey_operators: ['EQ'],
  description: null, needs_review: false, used_by_count: { audiences: 0, journeys: 0 },
  first_seen_at: '2026-12-01T00:00:00Z', last_seen_at: '2026-12-01T00:00:00Z', updated_by: null, updated_at: '2026-12-01T00:00:00Z',
})

export interface Segment { name: string; version: number; updated_by: typeof ME_REF | null; deleted?: boolean }
/** 條件裡的值帶版本號：白話句看得出是第幾版 */
export const cond = (version: number) => `分店版本${version}`
const audienceBody = (id: string, s: Segment) => ({
  segment_id: id, name: s.name, version: s.version, description: null, updated_by: s.updated_by, updated_at: '2026-12-28T06:32:00Z',
  created_by: ME_REF, created_at: '2026-12-01T00:00:00Z', used_by_count: { audiences: 0, journeys: 0 }, references: [],
  used_by: { audiences: [], journeys: [] },
  definition: { tree: { op: 'AND', children: [{ type: 'attribute', field: 'city', operator: 'EQ', value: cond(s.version) }] }, exclusions: [] },
})

export const IDENT = [
  ['EMAIL', 'Email', 1102, 14], ['PHONE', '手機', 986, 8], ['MEMBER_ID', '會員編號', 1211, 0],
  ['LINE_USER_ID', 'LINE 使用者 ID', 640, 3], ['DEVICE_ID', '裝置 ID', 0, 0],
] as const
export function countsFor(identifiers: string[]) {
  const people = IDENT.filter(([t]) => identifiers.includes(t)).map((i) => i[2] as number)
  const max = Math.max(0, ...people)
  const exported = max === 0 ? 0 : Math.min(1211, max + (people.length > 1 ? 88 : 0))
  return {
    members: 1248, suppressed: 37, no_identifier: 1248 - 37 - exported, exported, consent_unknown: exported ? 412 : 0,
    identifiers: IDENT.map(([type, , n, multiple]) => ({ type, people: n, multiple })),
  }
}
export type Counts = ReturnType<typeof countsFor>

export interface Body { segment_id: string; segment_version: number; identifiers: string[]; attributes: string[] }

export interface CWorld extends World {
  seg: Record<string, Segment>
  fields: Field[]
  rules: unknown[]
  /** 預覽的人數；預設照勾選算 */
  counts: (identifiers: string[]) => Counts
  /** 後端做出一份（預設自己的、製作中、最新） */
  make: (body: Body, over?: Partial<Exp>) => Exp
  posts: () => Body[]
  previews: () => Body[]
  bump: (version?: number, by?: typeof ME_REF | null) => void
  restrict: (name: string) => void
}

let made = 0
export function columnsOf(body: Body, fields: Field[]): Exp['columns'] {
  return [
    ...IDENT.filter(([t]) => body.identifiers.includes(t)).map(([key, header]) => ({
      kind: 'IDENTIFIER' as const, key, header, field_id: null, data_type: null, sensitivity: null,
    })),
    ...body.attributes.map((a) => {
      const f = fields.find((x) => x.field_id === a)!
      return { kind: 'ATTRIBUTE' as const, key: f.key, header: f.display_name, field_id: f.field_id, data_type: 'STRING', sensitivity: f.sensitivity }
    }),
  ]
}
/** 舊的匯出（比任何新做的早） */
export const old = (i: number, over: Partial<Exp> = {}) =>
  exp({ export_id: `01JG1EXPOLD${String(i).padStart(15, '0')}`, created_at: new Date(NOW - 86_400_000 - i * 1000).toISOString(), ...over })

export interface COpts extends Omit<Opts, 'extra' | 'before' | 'path'> {
  path?: string
  fields?: Field[]
  rules?: unknown[]
  seg?: Partial<Segment>
  before?: (w: CWorld) => void
}

export function openCreate(opts: COpts = {}): CWorld {
  let w!: CWorld
  const extra = (c: Call): Response | null => {
    const { method: m, path: p } = c
    const q = new URLSearchParams(c.search)
    let hit: RegExpExecArray | null
    if (m === 'GET' && (hit = /^\/api\/v1\/audiences\/([^/]+)$/.exec(p))) {
      const s = w.seg[hit[1]]
      return s && !s.deleted ? json(audienceBody(hit[1], s)) : problem(404, 'AUDIENCE_NOT_FOUND')
    }
    if (m === 'GET' && /^\/api\/v1\/audiences\/[^/]+\/estimate$/.test(p)) {
      return json({ count: 1248, matched: 1302, excluded: 54, total: 48210, as_of: new Date(Date.now()).toISOString() })
    }
    if (m === 'GET' && /^\/api\/v1\/audiences\/[^/]+\/sample$/.test(p)) {
      return json({ columns: [], items: [], as_of: new Date(Date.now()).toISOString() })
    }
    if (m === 'GET' && p === FIELDS) {
      const statuses = q.get('status')?.split(',') ?? ['ACTIVE']
      return json({ items: w.fields.filter((f) => statuses.includes(f.status)).map(fieldBody) })
    }
    if (m === 'GET' && p === EVENTDEFS) return json({ items: [] })
    if (m === 'GET' && p === SETTINGS) return json({ time_zone: 'Asia/Taipei' })
    if (m === 'GET' && p === RULES) return json({ items: w.rules })
    if (m === 'POST' && p === PREVIEW) {
      const body = c.body as Body
      const s = w.seg[body.segment_id]
      if (!s || s.deleted) return problem(404, 'AUDIENCE_NOT_FOUND')
      return json({ segment_version: s.version, counts: w.counts(body.identifiers), as_of: new Date(Date.now()).toISOString() })
    }
    if (m === 'POST' && p === EXPORTS) {
      const body = c.body as Body
      const s = w.seg[body.segment_id]
      if (body.attributes.some((a) => !w.fields.some((f) => f.field_id === a && f.status === 'ACTIVE' && f.sensitivity !== 'RESTRICTED'))) {
        return problem(400, 'VALIDATION_FAILED')
      }
      if (!s || s.deleted) return problem(404, 'AUDIENCE_NOT_FOUND')
      if (body.segment_version !== s.version) return problem(409, 'AUDIENCE_CONFLICT')
      if (w.exports.some((e) => e.segment_id === body.segment_id && e.status === 'PREPARING' && e.created_by.user_id === ADMIN.user_id)) {
        return problem(409, 'EXPORT_IN_PROGRESS')
      }
      return json(w.make(body), 201)
    }
    return null
  }
  open({
    ...opts,
    path: opts.path ?? CREATE,
    exports: opts.exports ?? [],
    extra,
    before: (base) => {
      w = Object.assign(base, {
        seg: { [SID]: { name: SEG, version: 3, updated_by: ME_REF, ...opts.seg }, [SID2]: { name: SEG2, version: 1, updated_by: ME_REF } },
        fields: opts.fields ?? baseFields(),
        rules: opts.rules ?? [],
        counts: countsFor,
        make: (body: Body, over: Partial<Exp> = {}) => {
          made += 1
          const e = preparing({
            export_id: `01JG1EXPNEW${String(made).padStart(15, '0')}`, segment_id: body.segment_id, segment_version: body.segment_version,
            segment_name: w.seg[body.segment_id]?.name ?? SEG, columns: columnsOf(body, w.fields),
            created_at: new Date(NOW + made * 1000).toISOString(), ...over,
          })
          w.exports = [e, ...w.exports]
          return e
        },
        posts: () => w.calls('POST', EXPORTS).map((c) => c.body as Body),
        previews: () => w.calls('POST', PREVIEW).map((c) => c.body as Body),
        bump: (version?: number, by: typeof ME_REF | null = LIN) => {
          const s = w.seg[SID]
          w.seg[SID] = { ...s, version: version ?? s.version + 1, updated_by: by }
        },
        restrict: (name: string) => {
          w.fields = w.fields.map((f) => (f.display_name === name ? { ...f, sensitivity: 'RESTRICTED' as const } : f))
        },
      }) as CWorld
      opts.before?.(w)
    },
  })
  return w
}

// ---------- 快速的查詢與等待（DOM 查詢＋fireEvent） ----------
export const tick = (ms = 5) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
export const settle = async (n = 4) => { for (let i = 0; i < n; i++) await tick() }
/** 過了停手的 300ms，並讓回應回來 */
export const debounce = async () => {
  await tick(350)
  await settle()
}
export async function until(what: string, ok: () => unknown) {
  for (let i = 0; i < 200; i++) {
    if (ok()) return
    await tick(i < 100 ? 5 : 50)
  }
  throw new Error(`等不到：${what}；畫面：${norm(document.body).slice(0, 900)}`)
}
export const mainEl = () => document.querySelector<HTMLElement>('main') ?? document.body
export const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
/** 頁面（不含對話框）的文字 */
export function pageText() {
  const copy = mainEl().cloneNode(true) as HTMLElement
  copy.querySelectorAll('[role="dialog"]').forEach((d) => d.remove())
  return norm(copy)
}
export const h1Text = () => norm(document.querySelector('main h1'))
export const nameOf = (el: Element) => el.getAttribute('aria-label') ?? norm(el)
type Name = string | RegExp
const hits = (want: Name, name: string) => (typeof want === 'string' ? name === want : want.test(name))
export const controls = (scope: ParentNode = mainEl()) => [...scope.querySelectorAll<HTMLElement>('button, a[href]')]
export const pageControls = (name: Name) => controls().filter((c) => !c.closest('[role="dialog"]') && hits(name, nameOf(c)))
export const pageControl = (name: Name) => pageControls(name)[0]
export const dialogControl = (name: Name) => (dialog() ? controls(dialog()!).find((c) => hits(name, nameOf(c))) : undefined)
export const dialogNames = () => (dialog() ? controls(dialog()!).map(nameOf).sort() : [])
export async function clickEl(el: Element) {
  await act(async () => { fireEvent.click(el) })
}
async function press(what: string, get: () => HTMLElement | undefined) {
  await until(`按得到「${what}」`, () => { const el = get(); return el && !off(el) })
  const el = get()!
  el.focus()
  await clickEl(el)
  await settle()
}
export const clickPage = (name: Name) => press(String(name), () => pageControl(name))
export const clickDialog = (name: Name) => press(String(name), () => dialogControl(name))
export async function esc() {
  await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }) })
  await settle()
}

export const EXPORT_BUTTON = /^匯出( [\d,]+ 人)?…$/
export const exportButton = () => pageControl(EXPORT_BUTTON)
export const boxes = () => [...mainEl().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
const labelOf = (i: HTMLInputElement) => i.getAttribute('aria-label') ?? norm(i.labels?.[0] ?? i.closest('label'))
export const findBox = (name: string) => boxes().find((i) => labelOf(i).startsWith(name))
export function box(name: string) {
  const hit = findBox(name)
  expect(hit, `沒有「${name}」這個勾選框；畫面：${pageText().slice(0, 600)}`).toBeTruthy()
  return hit!
}
export async function check(...names: string[]) {
  for (const n of names) {
    await until(`勾得到「${n}」`, () => findBox(n) && !off(findBox(n)!))
    await clickEl(box(n))
  }
}
export const checked = () => boxes().filter((i) => i.checked).map((i) => labelOf(i).split(/個資|一般|內部|[\d,]+ 人|沒有/)[0].trim())

export async function loaded() {
  await until('勾選頁讀完', () => h1Text().startsWith('匯出「') && findBox('Email') && findBox('會員等級'))
  await settle()
}
export const PICK = ['Email', '手機', '姓名']
export const enabledExport = () => { const b = exportButton(); return !!b && !off(b) && /\d 人…$/.test(nameOf(b)) }
export async function pick(...names: string[]) {
  await check(...(names.length ? names : PICK))
  await debounce()
}
/** 開勾選頁、勾好 Email、手機、姓名、等人數算好 */
export async function ready(opts: COpts = {}, names: string[] = PICK) {
  const w = openCreate(opts)
  await loaded()
  await pick(...names)
  await until('可以匯出', enabledExport)
  return w
}
export async function openDialog() {
  await clickPage(EXPORT_BUTTON)
  expect(dialog(), '對話框沒打開').not.toBeNull()
}
/** 匯出 N 人… → 開始製作 */
export async function startSend() {
  await openDialog()
  await clickDialog('開始製作')
}

// ---------- 回應 ----------
export type Make = (c: Call) => Response | Promise<Response>
/** 只影響下一個符合的請求 */
export function once(w: World, method: string, path: string, make: Make) {
  w.on(method, path, (c) => {
    w.off(method, path)
    return make(c)
  })
}
export const fail = {
  offline: () => offline(),
  '500': () => problem(500, 'INTERNAL_ERROR'),
  '401': () => problem(401, 'UNAUTHENTICATED'),
  '403': () => problem(403, 'FORBIDDEN'),
}
/**
 * 扣住符合條件的請求（開發模式下同一個讀取會送兩次，全部扣住）。
 * stop() 之後的同一路徑照常回應；release 放行扣住的。
 */
export function hold(w: CWorld, method: string, path: string, when: (c: Call) => boolean = () => true) {
  const waiting: { c: Call; done: (r: Response | Promise<Response>) => void }[] = []
  let armed = true
  const handler = (c: Call): Response | Promise<Response> => {
    if (armed && when(c)) return new Promise<Response>((done) => waiting.push({ c, done }))
    // 不扣的照假後端原本的回應
    w.off(method, path)
    const out = globalThis.fetch(c.path + c.search, { method: c.method, body: c.body ? JSON.stringify(c.body) : undefined })
    w.on(method, path, handler)
    w.api.calls.pop()
    return out
  }
  w.on(method, path, handler)
  return {
    count: () => waiting.length,
    stop: () => { armed = false },
    release: async (make?: Make) => {
      armed = false
      expect(waiting.length, `沒有扣到 ${method} ${path}`).toBeGreaterThan(0)
      const all = waiting.splice(0)
      await act(async () => {
        for (const { c, done } of all) {
          if (make) done(make(c))
          else {
            w.off(method, path)
            done(globalThis.fetch(c.path + c.search, { method: c.method, body: c.body ? JSON.stringify(c.body) : undefined }))
            w.api.calls.pop()
          }
        }
        await vi.advanceTimersByTimeAsync(50)
      })
      await settle()
    },
  }
}

/** 換頁（瀏覽器上一頁那一類；對話框開著也能發生） */
export async function goto(path: string) {
  await act(async () => {
    window.history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await settle()
}
export const forbiddenPage = () => h1Text() === '你沒有權限使用這個功能'
export const atLogin = () => window.location.pathname === '/login'
export const focusOk = () => document.activeElement !== null && document.activeElement !== document.body
export const h1 = () => document.querySelector<HTMLElement>('main h1')
export { vi }
