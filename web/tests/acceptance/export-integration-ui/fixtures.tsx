// export-integration-ui 驗收測試共用工具（qa 撰寫，worker 不可改）。
// 一個有狀態的假後端：受眾、欄位、封鎖、匯出、出件區共用同一份資料，整個 App 掛起來。
// 依據：docs/contracts/{export,segments,fields,suppression}.md、auth.md §1.1。
//   - 讀取、分頁、放到出件區、收回沿用 export-records-ui 的假後端；這裡補受眾、欄位、預覽、建立、單筆與 CSRF 檢查。
//   - 製作中由測試呼叫 finish()／failMaking() 決定何時做好，不用計時。
//   - 人數照 people 現算：被封鎖的先扣、沒有任何勾選聯絡方式的再扣；做好之後才封鎖的只影響 suppressed_since。
import {
  ADMIN, API, EXPORTS, ME_REF, NOW, SEG, SID, act, advance, ev, json, open, preparing, problem, share,
  type Call, type Exp, type Role, type World,
} from '../export-records-ui/fixtures'
import { LIN, field, type Body, type Field } from '../export-create-ui/fixtures'
import { cookie } from '../shell/helpers'

export const PREVIEW = `${EXPORTS}/preview`
export const VIEW = `/audience/${SID}`
export const CREATE = `${VIEW}/export`
const FIELDS = `${API}/fields`

const TYPES = [['EMAIL', 'Email'], ['PHONE', '手機'], ['MEMBER_ID', '會員編號'], ['LINE_USER_ID', 'LINE 使用者 ID'], ['DEVICE_ID', '裝置 ID']] as const

/**
 * 受眾裡固定的 10 個人。勾 Email＋手機時的手算答案：
 * 受眾 10、被封鎖 1（p6）、沒有聯絡方式 2（p5 只有會員編號、p7 什麼都沒有）、放進名單 7、其中不知道有沒有同意 7。
 */
interface Person { id: string; has: Partial<Record<(typeof TYPES)[number][0], number>>; suppressed?: boolean }
const people = (): Person[] => [
  { id: 'p1', has: { EMAIL: 1, PHONE: 1 } },
  { id: 'p2', has: { EMAIL: 1 } },
  { id: 'p3', has: { PHONE: 1 } },
  { id: 'p4', has: { EMAIL: 2 } },
  { id: 'p5', has: { MEMBER_ID: 1 } },
  { id: 'p6', has: { EMAIL: 1, PHONE: 1 }, suppressed: true },
  { id: 'p7', has: {} },
  { id: 'p8', has: { EMAIL: 1, PHONE: 1 } },
  { id: 'p9', has: { EMAIL: 1 } },
  { id: 'p10', has: { PHONE: 1 } },
]

export const F = {
  tier: field(1, 'member_tier', '會員等級'),
  mobile: field(2, 'mobile', '手機'),
  city: field(3, 'city', '居住城市'),
  name: field(4, 'name', '姓名', 'PII'),
  idNo: field(5, 'id_card_no', '身分證字號', 'RESTRICTED'),
}

export interface IWorld extends World {
  segment: { version: number; updated_by: typeof ME_REF }
  fields: Field[]
  people: Person[]
  /** 別人改了受眾條件 */
  bump: () => void
  setSensitivity: (name: string, level: Field['sensitivity']) => void
  suppress: (id: string) => void
  /** 下一次建立：後端照做，回應沒回來 */
  loseNextCreate: boolean
  /** 製作中的做好了 */
  finish: (exportId: string) => void
  failMaking: (exportId: string) => void
  /** CSRF 不對而被拒絕的寫入 */
  rejected: Call[]
  writes: () => Call[]
  posts: () => Body[]
  /** 打到 /exports 底下的請求 */
  exportCalls: () => Call[]
}

const fieldBody = (f: Field) => ({
  ...f, scope: 'PROFILE', event_name: null, ref: f.key, data_type: 'STRING', allowed_values: [], operators: ['EQ', 'NEQ'],
  journey_operators: ['EQ'], description: null, needs_review: false, used_by_count: { audiences: 0, journeys: 0 },
  first_seen_at: '2026-12-01T00:00:00Z', last_seen_at: '2026-12-01T00:00:00Z', updated_by: null, updated_at: '2026-12-01T00:00:00Z',
})

const invalid = (at: string, message: string) =>
  json({ type: 'about:blank', title: 'x', status: 400, code: 'VALIDATION_FAILED', detail: message, request_id: 'REQ-VALIDATION_FAILED', errors: [{ field: at, message }] }, 400)
const dup = (list: string[]) => new Set(list).size !== list.length

/** 現在，但不早於這份名單建立的時間 */
const since = (e: Exp) => Math.max(Date.now(), Date.parse(e.created_at) + 1)

export function openWorld(opts: { path?: string; role?: Role; exports?: Exp[] } = {}): IWorld {
  let w!: IWorld
  /** export_id → 快照裡的人 */
  const rows: Record<string, string[]> = {}
  let made = 0

  const audienceBody = () => ({
    segment_id: SID, name: SEG, version: w.segment.version, description: null, updated_by: w.segment.updated_by,
    updated_at: '2026-12-28T06:32:00Z', created_by: ME_REF, created_at: '2026-12-01T00:00:00Z',
    used_by_count: { audiences: 0, journeys: 0 }, references: [], used_by: { audiences: [], journeys: [] },
    definition: { tree: { op: 'AND', children: [{ type: 'attribute', field: 'city', operator: 'EQ', value: `分店版本${w.segment.version}` }] }, exclusions: [] },
  })

  function compute(identifiers: string[]) {
    const open_ = w.people.filter((p) => !p.suppressed)
    const listed = open_.filter((p) => TYPES.some(([t]) => identifiers.includes(t) && p.has[t]))
    return {
      ids: listed.map((p) => p.id),
      counts: {
        members: w.people.length,
        suppressed: w.people.length - open_.length,
        no_identifier: identifiers.length ? open_.length - listed.length : open_.length,
        exported: listed.length,
        consent_unknown: listed.length,
        identifiers: TYPES.map(([type]) => ({
          type, people: open_.filter((p) => p.has[type]).length, multiple: open_.filter((p) => (p.has[type] ?? 0) > 1).length,
        })),
      },
    }
  }

  function columnsOf(body: Body): Exp['columns'] {
    const out: Exp['columns'] = TYPES.filter(([t]) => body.identifiers.includes(t)).map(([key, header]) => ({
      kind: 'IDENTIFIER', key, header, field_id: null, data_type: null, sensitivity: null,
    }))
    for (const id of body.attributes) {
      const f = w.fields.find((x) => x.field_id === id)!
      const taken = out.some((c) => c.header.toLowerCase() === f.display_name.toLowerCase())
      out.push({
        kind: 'ATTRIBUTE', key: f.key, header: taken ? `${f.display_name}（${f.key}）` : f.display_name,
        field_id: f.field_id, data_type: 'STRING', sensitivity: f.sensitivity,
      })
    }
    return out
  }

  function create(body: Body): Response | Promise<Response> {
    const ids = body.identifiers
    const attrs = body.attributes
    if (!ids || ids.length < 1 || ids.length > 5 || dup(ids)) return invalid('identifiers', '聯絡方式要勾 1～5 種、不可重複')
    if (!attrs || attrs.length > 50 || dup(attrs)) return invalid('attributes', '欄位最多 50 個、不可重複')
    for (let i = 0; i < attrs.length; i++) {
      const f = w.fields.find((x) => x.field_id === attrs[i])
      if (!f || f.status !== 'ACTIVE') return invalid(`attributes[${i}]`, '欄位不能使用')
      if (f.sensitivity === 'RESTRICTED') return invalid(`attributes[${i}]`, `「${f.display_name}」是高度敏感欄位，不能匯出`)
    }
    if (body.segment_id !== SID) return problem(404, 'AUDIENCE_NOT_FOUND')
    if (body.segment_version !== w.segment.version) return problem(409, 'AUDIENCE_CONFLICT')
    if (w.exports.some((e) => e.segment_id === body.segment_id && e.status === 'PREPARING' && e.created_by.user_id === ADMIN.user_id)) {
      return problem(409, 'EXPORT_IN_PROGRESS')
    }
    made += 1
    const e = preparing({
      export_id: `01JG1EXPNEW${String(made).padStart(15, '0')}`, segment_version: body.segment_version, columns: columnsOf(body),
      created_at: new Date(NOW + made * 1000).toISOString(),
    })
    w.exports = [e, ...w.exports]
    w.events[e.export_id] = []
    if (w.loseNextCreate) {
      w.loseNextCreate = false
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    return json(e, 201)
  }

  const extra = (c: Call): Response | null => {
    const { method: m, path: p } = c
    const q = new URLSearchParams(c.search)
    if (m !== 'GET' && !p.startsWith(`${API}/auth/`)) {
      const token = c.headers['X-XSRF-TOKEN']
      if (!token || token !== cookie('XSRF-TOKEN')) {
        w.rejected.push(c)
        return problem(403, 'CSRF_INVALID')
      }
    }
    if (m === 'GET' && p === `${API}/audiences`) return json({ items: [audienceBody()], next_cursor: null })
    if (m === 'GET' && p === `${API}/audiences/${SID}`) return json(audienceBody())
    if (m === 'GET' && p === `${API}/audiences/${SID}/estimate`) {
      return json({ count: 10, matched: 10, excluded: 0, total: 48210, as_of: new Date(Date.now()).toISOString() })
    }
    if (m === 'GET' && p === `${API}/audiences/${SID}/sample`) return json({ columns: [], items: [], as_of: new Date(Date.now()).toISOString() })
    if (m === 'GET' && p === FIELDS) {
      const statuses = q.get('status')?.split(',') ?? ['ACTIVE']
      return json({ items: w.fields.filter((f) => statuses.includes(f.status)).map(fieldBody) })
    }
    if (m === 'GET' && p === `${API}/event-definitions`) return json({ items: [] })
    if (m === 'GET' && p === `${API}/settings`) return json({ time_zone: 'Asia/Taipei' })
    if (m === 'GET' && p === `${API}/suppression-rules`) return json({ items: [] })
    if (m === 'POST' && p === PREVIEW) {
      const body = c.body as Body
      if (!body.identifiers || body.identifiers.length > 5 || dup(body.identifiers)) return invalid('identifiers', '聯絡方式最多 5 種、不可重複')
      if (body.segment_id !== SID) return problem(404, 'AUDIENCE_NOT_FOUND')
      return json({ segment_version: w.segment.version, counts: compute(body.identifiers).counts, as_of: new Date(Date.now()).toISOString() })
    }
    if (m === 'POST' && p === EXPORTS) return create(c.body as Body) as Response
    const one = /^\/api\/v1\/exports\/([^/]+)$/.exec(p)
    if (m === 'GET' && one) {
      const e = w.exports.find((x) => x.export_id === one[1])
      if (!e) return problem(404, 'EXPORT_NOT_FOUND')
      const since = e.status === 'READY' ? (rows[e.export_id] ?? []).filter((id) => w.people.find((x) => x.id === id)!.suppressed).length : null
      return json({ export: e, suppressed_since: since })
    }
    return null
  }

  open({
    path: opts.path ?? VIEW,
    role: opts.role,
    exports: opts.exports ?? [],
    extra,
    before: (base) => {
      w = Object.assign(base, {
        segment: { version: 3, updated_by: ME_REF },
        fields: Object.values(F).map((f) => ({ ...f })),
        people: people(),
        loseNextCreate: false,
        rejected: [] as Call[],
        bump: () => { w.segment = { version: w.segment.version + 1, updated_by: LIN } },
        setSensitivity: (name: string, level: Field['sensitivity']) => {
          w.fields = w.fields.map((f) => (f.display_name === name ? { ...f, sensitivity: level } : f))
        },
        suppress: (id: string) => { w.people = w.people.map((x) => (x.id === id ? { ...x, suppressed: true } : x)) },
        finish: (exportId: string) => {
          const e = w.get(exportId)
          const kinds = e.columns.filter((c) => c.kind === 'IDENTIFIER').map((c) => c.key)
          const { ids, counts } = compute(kinds)
          rows[exportId] = ids
          const at = since(e)
          const iso = (plusDays: number) => new Date(at + plusDays * 86_400_000).toISOString()
          w.patch({ status: 'READY', counts, snapshot_at: iso(0), csv_expires_at: iso(7), expires_at: iso(180), csv_available: true }, exportId)
        },
        failMaking: (exportId: string) => w.patch({ status: 'FAILED', failure: 'PROCESSING_FAILED' }, exportId),
        writes: () => w.api.calls.filter((c) => c.method !== 'GET'),
        posts: () => w.calls('POST', EXPORTS).map((c) => c.body as Body),
        exportCalls: () => w.api.calls.filter((c) => c.path.startsWith(EXPORTS)),
      }) as unknown as IWorld
      // 放到出件區、收回、下載的時間照現在算，不早於名單建立（沿用的假後端給的是固定時間）
      w.events = new Proxy({} as IWorld['events'], {
        set(target, exportId: string, list: IWorld['events'][string]) {
          const [head] = list
          if (head) {
            head.at = new Date(since(w.get(exportId))).toISOString()
            if (head.action === 'SHARED') {
              const readers = w.get(exportId).readers.map((r) => (r.name === head.reader ? { ...r, shared_at: head.at } : r))
              w.patch({ readers }, exportId)
            }
          }
          target[exportId] = list
          return true
        },
      })
      // 瀏覽器拿走檔案的那一刻，後端記一筆下載
      w.onDownload = () => {
        const id = w.downloads[w.downloads.length - 1].href.split('/')[4]
        w.events[id] = [ev('DOWNLOADED'), ...(w.events[id] ?? [])]
      }
    },
  })
  return w
}

export { share, act, advance }
