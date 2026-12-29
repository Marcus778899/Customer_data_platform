// @vitest-environment jsdom
/**
 * suppression-integration（前端）：一個有狀態的假後端（suppression.md §3、§4、journeys.md §3、§4.4、journey-engine.md §4、auth.md §1.1）
 * 串起「編輯者標記與上傳 → 旅程標交易通知並送審 → 管理員在審核看到清單並核准 → 旅程進度看得出為什麼沒發 → 管理員解除」。
 * 單一畫面的細節由各前置單的驗收測試涵蓋，這裡只驗跨畫面、跨角色的銜接。真後端見 api 端的 suppression-integration。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dictionaryRoutes } from '../../journey-canvas-ui/dictionary'
import {
  AMY, addNode, backend, choose, cleanup, journeyDetail, json, problem, rename, resetEnv, screen, selectNode, start, teardown,
  typeInto, userEvent, waitFor, within,
} from '../../journey-canvas-ui/fixtures'
import type { Call, Def } from '../../journey-canvas-ui/fixtures'
import {
  enrollmentDetail, journeyVersion, profileDetail, traceEntry, EID, PID,
} from '../../journey-customer-ui/fixtures'
import { dialog, mustAction, REF_AMY, ref, REVIEW_PATH, WANG } from '../../journey-review-ui/fixtures'
import { imp, importResult, manual, sup, type Imp, type Sup } from '../../suppression-list-ui/fixtures'
import { item } from '../../canvas-message-type-ui/fixtures'
import { cookie } from '../../shell/helpers'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const JID = '01JD9SUPFLOW0000000000001'
const RID = '01JD9SUPREVIEW00000000001'
const API = `/api/v1/journeys/${JID}`
const SUP = '/api/v1/suppressions'
const IMPORTS = '/api/v1/suppression-imports'
const STATE = `/api/v1/profiles/${PID}/suppression`
const MARK_ID = '01JG0SVPMARK00000000000001'
const UPLOAD_ID = '01JG0SVPPVPD00000000000001'
const OLD_BATCH = '01JG0MPRT00000000000000001'
const NEW_BATCH = '01JG0MPRT00000000000000002'
const SEEN = '2026-12-28T02:00:00Z'
const NAME = '林志明'
const MAIL = 'lin@example.com'
const UNKNOWN = 'new@example.com'
const FILE = '退訂.csv'
const CSV = `Email\n${MAIL}\n${UNKNOWN}\n`
const NOTE = '客服回報'
const EVENT = 'order_completed'

/** 必填出口（journeys.md §4）；「被略過時」選填不列。沒列到的節點型別一律當錯 */
const PORTS: Record<string, string[]> = {
  StartNode: ['next'], EventSourceNode: ['next'], SendMessageNode: ['sent'], EndNode: [],
}
const issuesOf = (definition: Def | null) => {
  const nodes = definition?.nodes ?? []
  const ids = new Set(nodes.map((n) => n.id))
  return nodes.flatMap((n, i) => {
    const issue = (field: string, message: string) => ({ field: `definition.nodes[${i}].${field}`, message, rule: 4, node_id: n.id })
    if (!PORTS[n.type]) return [issue('type', `「${n.name ?? n.id}」的節點型別不支援。`)]
    return PORTS[n.type].flatMap((port) => {
      const to = [n.outputs[port]].flat()
      return to.every((id) => typeof id === 'string' && ids.has(id))
        ? []
        : [issue(`outputs.${port}`, `「${n.name ?? n.id}」有出口還沒有連線。`)]
    })
  })
}
const transactionalOf = (definition: Def | null) =>
  (definition?.nodes ?? [])
    .filter((n) => n.config.message_type === 'TRANSACTIONAL')
    .map((n) => ({ node_id: n.id, node_name: n.name, template_id: n.config.template_id, channel_id: n.config.channel_id, change: 'NEW' }))

interface World {
  sups: Sup[]
  imports: Imp[]
  now: string
  /** 上傳寫入了，但回應沒回來 */
  loseUploadResponse: boolean
  journeyName: string
  revision: number
  definition: Def | null
  published: Def | null
  review: Record<string, unknown> | null
  /** 核准後這位客戶走了一趟旅程：當時有沒有被封鎖；第 2 則交易通知送出了沒 */
  run: { blocked: boolean; secondDelivered: boolean } | null
}

function world() {
  const w: World = {
    sups: [],
    // 紀錄裡本來就有一批檔名、說明、人數都一樣的舊紀錄：查結果不可認成它
    imports: [imp({ import_id: OLD_BATCH, file_name: FILE, note: NOTE, total: 2, added: 2, duplicated: 0, invalid: 0, active_count: 0, created_by: REF_AMY })],
    now: '2026-12-28T02:00:00Z', loseUploadResponse: false,
    journeyName: '', revision: 0, definition: null, published: null, review: null, run: null,
  }
  const tick = () => (w.now = new Date(Date.parse(w.now) + 60_000).toISOString().replace('.000', ''))

  const csrfOk = (c: Call) => !!c.headers['x-xsrf-token'] && c.headers['x-xsrf-token'] === cookie('XSRF-TOKEN')
  const guard = (fn: (c: Call) => Response) => (c: Call) => (csrfOk(c) ? fn(c) : problem(403, 'CSRF_INVALID'))
  const isAdmin = () => api.me!.role === 'ADMIN'

  const mine = (status: Sup['status']) =>
    w.sups.filter((s) => s.profile_id === PID && s.status === status).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  const state = () =>
    json({ suppressed: mine('ACTIVE').length > 0, active_count: mine('ACTIVE').length, active: mine('ACTIVE'), lifted: mine('LIFTED'), as_of: w.now })
  const one = (id: string) => () => {
    const s = w.sups.find((x) => x.suppression_id === id)
    if (!s) return problem(404, 'SUPPRESSION_NOT_FOUND')
    return json({ suppression: s, same_person: mine('ACTIVE'), active_count: mine('ACTIVE').length, as_of: w.now })
  }
  const lift = (id: string) =>
    guard((c) => {
      if (!isAdmin()) return problem(403, 'FORBIDDEN')
      const b = c.body as { active_count: number; as_of: string; reason?: string }
      if (!b.reason?.trim()) return problem(400, 'VALIDATION_FAILED')
      if (w.sups.find((s) => s.suppression_id === id)?.status !== 'ACTIVE') return problem(409, 'SUPPRESSION_LIFTED')
      const active = mine('ACTIVE')
      if (active.length !== b.active_count || active.some((s) => s.created_at > b.as_of)) return problem(409, 'SUPPRESSION_CHANGED')
      for (const s of active) {
        Object.assign(s, { status: 'LIFTED', lifted_by: ref(api.me!.user_id, api.me!.display_name), lifted_at: w.now, lift_reason: b.reason })
      }
      return json({ lifted_count: active.length })
    })

  const detail = () =>
    journeyDetail({
      journey_id: JID, name: w.journeyName, status: w.published ? 'ACTIVE' : 'DRAFT', latest_version: w.published ? 1 : null,
      published_at: w.published ? SEEN : null, has_draft: !!w.definition, review_status: w.review?.status === 'PENDING' ? 'PENDING' : null,
      latest_review: w.review?.status === 'PENDING' ? w.review : null, versions: w.published ? [{ version: 1, published_at: SEEN }] : [],
    })
  const draft = () => ({
    journey_id: JID, revision: w.revision, definition: w.definition, layout: null, updated_at: SEEN, updated_by: REF_AMY,
    latest_review: w.review,
  })

  /** 發送節點依旅程順序：[行銷, 交易通知] */
  const sends = () => {
    const nodes = w.published!.nodes
    const first = nodes.find((n) => n.type === 'SendMessageNode' && n.config.message_type !== 'TRANSACTIONAL')!
    return [first, nodes.find((n) => n.id === [first.outputs.sent].flat()[0])!]
  }
  const enrollment = () => {
    const [marketing, notice] = sends()
    const { blocked, secondDelivered } = w.run!
    const record = (seq: number, node: typeof marketing, over: Record<string, unknown>) => ({
      idempotency_key: `k${seq}`, node_id: node.id, trace_seq: seq, node_name: node.name, template_id: node.config.template_id,
      channel_id: node.config.channel_id, channel_type: 'MOCK', message_type: node.config.message_type ?? 'MARKETING',
      status: 'SENT', skip_reason: null, cancel_reason: null, attempted_at: SEEN, delivery_id: null, ...over,
    })
    const first = record(2, marketing, blocked ? { status: 'SKIPPED', skip_reason: 'SUPPRESSED' } : {})
    return enrollmentDetail({
      journey_id: JID, journey_name: w.journeyName, journey_version: 1, profile_name: NAME, status: 'COMPLETED',
      current_node_id: 'end', current_node_type: 'EndNode', current_node_name: '結束', wake_condition: null, terminated_at: SEEN,
      trace: [
        traceEntry(1, 'src', 'EventSourceNode', '完成訂單'),
        traceEntry(2, marketing.id, 'SendMessageNode', marketing.name, blocked
          ? { out_port: 'skipped', evaluated: { message_type: 'MARKETING', skip_reason: 'SUPPRESSED' } }
          : { out_port: 'sent' }),
        traceEntry(3, notice.id, 'SendMessageNode', notice.name, { out_port: 'sent' }),
      ],
      delivery_history: secondDelivered ? [record(3, notice, {}), first] : [first],
    })
  }

  const routes: Record<string, (c: Call) => Response> = {
    ...(dictionaryRoutes() as Record<string, (c: Call) => Response>),
    [`GET /api/v1/profiles/${PID}`]: () => json(profileDetail({ profile_id: PID, attributes: { name: NAME }, masked_paths: ['identifiers[0].value'] })),
    [`GET /api/v1/profiles/${PID}/enrollments`]: () => json({ items: [], next_cursor: null }),
    [`GET ${STATE}`]: state,
    [`GET ${SUP}/${MARK_ID}`]: one(MARK_ID),
    [`GET ${SUP}/${UPLOAD_ID}`]: one(UPLOAD_ID),
    [`POST ${SUP}/${MARK_ID}/lift`]: lift(MARK_ID),
    [`POST ${SUP}/${UPLOAD_ID}/lift`]: lift(UPLOAD_ID),
    [`POST ${SUP}`]: guard((c) => {
      if (api.me!.role === 'VIEWER') return problem(403, 'FORBIDDEN')
      const b = c.body as { profile_id: string; note?: string }
      const made = manual({ suppression_id: MARK_ID, profile_id: b.profile_id, note: b.note ?? null, created_by: REF_AMY, created_at: tick() })
      w.sups.push(made)
      return json(made, 201)
    }),
    [`POST ${IMPORTS}/preview`]: guard((c) => {
      const b = c.body as { type: string; values: string[] }
      return json(importResult(b.type, b.values))
    }),
    [`GET ${IMPORTS}`]: (c) =>
      json({ items: w.imports.slice(0, Number(new URLSearchParams(c.search).get('limit') ?? 20)), next_cursor: null }),
    [`POST ${IMPORTS}`]: guard((c) => {
      const b = c.body as { type: string; values: string[]; file_name?: string; note?: string }
      const result = importResult(b.type, b.values)
      const batch = imp({
        import_id: NEW_BATCH, type: b.type, file_name: b.file_name ?? null, note: b.note ?? null, total: result.total,
        added: result.added, duplicated: result.duplicated, invalid: result.invalid, active_count: result.added,
        created_by: REF_AMY, created_at: tick(),
      })
      w.imports = [batch, ...w.imports]
      if (b.values.includes(MAIL)) {
        w.sups.push(sup({ suppression_id: UPLOAD_ID, profile_id: PID, import_id: NEW_BATCH, source_name: batch.file_name, note: batch.note, created_by: REF_AMY, created_at: batch.created_at }))
      }
      return w.loseUploadResponse ? problem(504, 'GATEWAY_TIMEOUT') : json({ import: batch, result }, 201)
    }),

    'POST /api/v1/journeys/drafts': guard((c) => {
      w.journeyName = (c.body as { name: string }).name
      w.revision = 1
      w.definition = { name: w.journeyName, description: null, settings: {}, entry_node: 'start', nodes: [{ id: 'start', type: 'StartNode', name: null, config: {}, outputs: {} }] }
      return json({ journey_id: JID, status: 'DRAFT', revision: 1 }, 201)
    }),
    'GET /api/v1/audiences': () => json({ items: [], next_cursor: null }),
    'GET /api/v1/entry-holds': () => json({ items: [], next_cursor: null }),
    [`GET ${API}`]: () => json(detail()),
    [`GET ${API}/draft`]: () => (w.definition ? json(draft()) : problem(404, 'DRAFT_NOT_FOUND')),
    [`PUT ${API}/draft`]: guard((c) => {
      const b = c.body as { revision: number; definition: Def }
      if (w.review?.status === 'PENDING') return problem(409, 'DRAFT_IN_REVIEW')
      if (b.revision !== w.revision) return problem(409, 'DRAFT_CONFLICT')
      w.revision += 1
      w.definition = b.definition
      return json(draft())
    }),
    [`POST ${API}/draft/validate`]: guard(() => {
      const errors = issuesOf(w.definition)
      return json({ valid: !errors.length, errors, warnings: [], transactional_nodes: transactionalOf(w.definition) })
    }),
    [`GET ${API}/reviews`]: () => json({ items: w.review ? [w.review] : [], next_cursor: null }),
    [`POST ${API}/draft/submit`]: guard((c) => {
      if ((c.body as { revision: number }).revision !== w.revision) return problem(409, 'DRAFT_CONFLICT')
      const errors = issuesOf(w.definition)
      if (errors.length) {
        return json(
          { type: 'about:blank', title: 'x', status: 400, code: 'VALIDATION_FAILED', detail: '草稿沒有通過檢查。', request_id: 'REQ-VALIDATION', errors },
          400,
        )
      }
      w.review = {
        review_id: RID, journey_id: JID, action: 'PUBLISH', status: 'PENDING', revision: w.revision, base_version: null, note: null,
        submitted_by: ref(api.me!.user_id, api.me!.display_name), submitted_at: SEEN, decided_by: null, decided_at: null, reason: null,
        version: null, transactional_nodes: transactionalOf(w.definition),
      }
      return json(w.review, 201)
    }),
    [`POST ${API}/reviews/${RID}/approve`]: guard(() => {
      if (!isAdmin()) return problem(403, 'FORBIDDEN')
      w.published = w.definition
      w.definition = null
      w.review = { ...w.review!, status: 'APPROVED', decided_by: ref(api.me!.user_id, api.me!.display_name), decided_at: SEEN, version: 1 }
      return json(w.review)
    }),
    [`GET ${API}/versions/1`]: () => json(journeyVersion(1, '', { journey_id: JID, name: w.journeyName, nodes: w.published!.nodes })),
    [`GET ${API}/versions/1/node-stats`]: () => json({ items: [], as_of: SEEN }),
    [`GET /api/v1/enrollments/${EID}`]: () => json(enrollment()),
  }

  const api = backend(routes, AMY)
  /** 打到沒列的 GET 會拿到空清單，畫面照樣過：流程最後一定要查 */
  const unlisted = () => {
    const known = new Set([...Object.keys(routes), 'GET /api/v1/auth/me'])
    return [...new Set(api.calls.map((c) => `${c.method} ${c.path}`).filter((k) => k.startsWith('GET ') && !known.has(k)))]
  }
  return { w, api, unlisted }
}

type Api = ReturnType<typeof world>['api']
const as = (api: Api, who: typeof WANG, path: string) => {
  cleanup()
  api.me = who
  start(path)
}
const writesTo = (api: Api, method: string, path: string) => api.calls.filter((c) => c.method === method && c.path === path)
const withCsrf = (calls: Call[], n: number) => {
  expect(calls).toHaveLength(n)
  for (const c of calls) expect(c.headers['x-xsrf-token'], `${c.method} ${c.path} 的 CSRF 標頭`).toBeTruthy()
}
const norm = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ')
const main = () => norm(document.querySelector('main'))
const sees = (want: string) => waitFor(() => expect(main()).toContain(want))
const block = () => screen.findByRole('region', { name: '行銷訊息' })

async function pickFile(u: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { level: 1, name: '上傳名單' })
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('input[type="file"]')
    expect(el).not.toBeNull()
    return el!
  })
  await u.upload(input, new File([CSV], FILE, { type: 'text/csv' }))
  await u.click(await screen.findByRole('radio', { name: /Email/ }))
  await u.selectOptions(screen.getByRole('combobox', { name: '這一欄是什麼' }), 'email')
  await u.type(screen.getByRole('textbox', { name: /^說明/ }), NOTE)
  return screen.findByRole('button', { name: '加入 2 個 email' })
}

/** 時間軸上那一步的文字 */
const stepOf = (name: string) => {
  const list = screen.getByRole('list', { name: /步驟，由舊到新/ })
  const hit = within(list).getAllByRole('listitem').find((li) => li.textContent!.includes(name))
  if (!hit) throw new Error(`時間軸沒有「${name}」`)
  return norm(hit)
}
const messageCard = () => norm(screen.getByRole('heading', { name: '訊息有送出嗎？' }).parentElement)

describe('標記與上傳 → 送審與核准 → 旅程進度 → 解除', () => {
  it('整條流程的路徑、內容、CSRF 標頭符合契約；看得出為什麼沒發', async () => {
    const { api, w, unlisted } = world()
    const u = userEvent.setup({ applyAccept: false })

    // 1) 編輯者在客戶頁標記
    start(`/customers/${PID}`)
    await screen.findByRole('heading', { name: '沒有被封鎖' })
    await u.click(await screen.findByRole('button', { name: /加入封鎖名單/ }))
    let d = await dialog(/加入封鎖名單/)
    await u.type(within(d).getByRole('textbox', { name: /^說明/ }), '客人來電')
    await u.click(within(d).getByRole('button', { name: '加入封鎖名單' }))
    await screen.findByRole('heading', { name: '收不到行銷訊息' })
    withCsrf(writesTo(api, 'POST', SUP), 1)
    expect(writesTo(api, 'POST', SUP)[0].body).toEqual({ profile_id: PID, note: '客人來電' })

    // 2) 編輯者上傳名單：裡面有這位客戶的 email 和一個還不認得的
    as(api, AMY, '/suppressions/import')
    await u.click(await pickFile(u))
    await screen.findByRole('heading', { name: '已加入 2 個 email' })
    const previews = writesTo(api, 'POST', `${IMPORTS}/preview`)
    expect(previews.length).toBeGreaterThan(0)
    withCsrf(previews, previews.length)
    withCsrf(writesTo(api, 'POST', IMPORTS), 1)
    expect(writesTo(api, 'POST', IMPORTS)[0].body).toEqual({ type: 'EMAIL', values: [MAIL, UNKNOWN], file_name: FILE, note: NOTE })

    // 編輯者看得到兩筆，但不能解除
    as(api, AMY, `/customers/${PID}`)
    await screen.findByRole('heading', { name: '收不到行銷訊息' })
    expect(norm(await block())).toMatch(/2\s*筆封鎖/)
    expect(main()).toContain('只有管理員能解除封鎖')
    await u.click(screen.getByRole('button', { name: /解除封鎖/ }))
    expect(screen.queryByRole('dialog')).toBeNull()

    // 3) 編輯者建旅程：一則行銷、一則交易通知
    as(api, AMY, '/journeys/new')
    await u.type(await screen.findByLabelText('旅程名稱'), '下單後通知')
    await u.click(screen.getByRole('button', { name: '建立草稿' }))
    await screen.findByRole('complementary', { name: '節點庫' })
    await u.click(await screen.findByRole('button', { name: '做了某件事' }))
    const events = await screen.findByRole('combobox', { name: /哪件事|事件名稱/ })
    await waitFor(() => expect((events as HTMLSelectElement).options.length).toBeGreaterThan(1))
    await choose(events, [EVENT])
    for (const [name, template] of [['加購優惠', 'addon_offer'], ['出貨通知', 'shipping']]) {
      await addNode('訊息')
      await rename(name)
      await typeInto('管道代碼', 'mock_email')
      await typeInto('範本代碼', template)
    }
    await u.click(screen.getByRole('radio', { name: /^交易通知/ }))
    await addNode('結束')
    await selectNode('加購優惠')
    await choose(screen.getByLabelText('送出後'), ['出貨通知'])
    await selectNode('出貨通知')
    await choose(screen.getByLabelText('送出後'), ['結束 1'])
    await selectNode('進入條件')
    await choose(screen.getByLabelText('進入後'), ['加購優惠'])
    await u.click(screen.getByRole('button', { name: /^儲存草稿/ }))
    await waitFor(() => expect(main()).toMatch(/已儲存（\d{2}:\d{2}）/))
    const put = writesTo(api, 'PUT', `${API}/draft`)
    withCsrf(put, 1)
    const nodes = (put[0].body as { definition: Def }).definition.nodes
    expect(issuesOf({ nodes } as Def)).toEqual([])
    const marketing = nodes.find((n) => n.name === '加購優惠')!
    const notice = nodes.find((n) => n.name === '出貨通知')!
    expect(marketing.config.message_type ?? 'MARKETING').toBe('MARKETING')
    expect(notice.config).toMatchObject({ message_type: 'TRANSACTIONAL', template_id: 'shipping', channel_id: 'mock_email' })
    expect([marketing.outputs.sent].flat()).toEqual([notice.id])

    // 送審：對話框列出交易通知
    await u.click(screen.getByRole('button', { name: '送審' }))
    d = await dialog(/送審？/)
    await waitFor(() => expect(norm(item('出貨通知', d))).toContain('新標的'))
    expect(norm(d)).toMatch(/1 個節點.*交易通知/)
    await u.click(within(d).getByRole('button', { name: '送審' }))
    await waitFor(() => expect(w.review?.status).toBe('PENDING'))
    withCsrf(writesTo(api, 'POST', `${API}/draft/submit`), 1)
    expect((writesTo(api, 'POST', `${API}/draft/submit`)[0].body as { revision: number }).revision).toBe(w.revision)

    // 4) 管理員在審核頁看到清單並核准
    as(api, WANG, REVIEW_PATH.replace(/journeys\/[^/]+/, `journeys/${JID}`))
    await screen.findByRole('heading', { name: /這次改了什麼|這次送審的內容/ })
    const list = await screen.findByRole('region', { name: '交易通知節點' })
    expect(norm(item('出貨通知', list))).toContain('shipping')
    expect(norm(list)).not.toContain('加購優惠')
    expect(norm(list)).toContain('封鎖名單上的人也會收到')
    await u.click(await mustAction('核准並發佈'))
    d = await dialog(/核准並發佈/)
    await waitFor(() => expect(item('出貨通知', d)).toBeTruthy())
    await u.click(within(d).getByRole('button', { name: '核准並發佈' }))
    await waitFor(() => expect(w.published).not.toBeNull())
    withCsrf(writesTo(api, 'POST', `${API}/reviews/${RID}/approve`), 1)

    // 5) 這位客戶走了一趟：行銷被擋，交易通知還在排隊（沒有發送紀錄）
    w.run = { blocked: w.sups.some((s) => s.profile_id === PID && s.status === 'ACTIVE'), secondDelivered: false }
    as(api, AMY, `/enrollments/${EID}`)
    await screen.findByRole('list', { name: /步驟，由舊到新/ })
    expect(stepOf('加購優惠')).toContain('未發送')
    expect(stepOf('加購優惠')).toContain('封鎖名單')
    expect(messageCard()).toContain('已知 1 則沒有發。')
    expect(messageCard()).toContain('另有 1 則查不到發送紀錄，無法確認有沒有送出。')
    expect(messageCard()).not.toMatch(/沒有，當時客戶在封鎖名單上|都沒有發/)

    // 送出後重新整理
    w.run.secondDelivered = true
    await u.click(screen.getByRole('button', { name: '重新整理' }))
    await waitFor(() => expect(messageCard()).toContain('送出 1 則，1 則沒有發。'))
    expect(messageCard()).toContain('沒有發的是因為當時客戶在封鎖名單上；「出貨通知」是交易通知')
    expect(messageCard()).not.toContain('查不到')
    expect(stepOf('出貨通知')).toMatch(/已送出.*交易通知/)

    // 6) 管理員解除
    as(api, WANG, `/customers/${PID}`)
    await screen.findByRole('heading', { name: '收不到行銷訊息' })
    const seenAt = w.now
    await u.click(screen.getByRole('button', { name: /解除封鎖/ }))
    d = await dialog(new RegExp(`解除「${NAME}」的封鎖`))
    await u.type(within(d).getByRole('textbox', { name: /解除原因/ }), '客戶來電要求恢復')
    await u.click(within(d).getByRole('button', { name: '解除全部 2 筆' }))
    await screen.findByRole('heading', { name: '沒有被封鎖' })
    const lifts = api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/lift'))
    withCsrf(lifts, 1)
    // 帶的是最新的那一筆
    expect(lifts[0].path).toBe(`${SUP}/${UPLOAD_ID}/lift`)
    expect(lifts[0].body).toEqual({ active_count: 2, as_of: seenAt, reason: '客戶來電要求恢復' })
    await waitFor(() =>
      expect(screen.queryAllByRole('status').some((s) => norm(s).includes(`${NAME}會重新收到行銷訊息`))).toBe(true))
    expect(norm(await block())).toMatch(/看解除過的\s*2\s*筆/)

    expect(unlisted()).toEqual([])
  })

  it('上傳沒有回應但其實有寫入：查結果認得出來，不會再送一次', async () => {
    const { api, w, unlisted } = world()
    const u = userEvent.setup({ applyAccept: false })
    w.loseUploadResponse = true
    start('/suppressions/import')
    await u.click(await pickFile(u))
    await sees('不確定有沒有加入')
    expect(screen.queryByRole('heading', { name: /已加入/ })).toBeNull()

    await u.click(screen.getByRole('button', { name: '查結果' }))
    await screen.findByRole('heading', { name: '已加入 2 個 email' })
    expect(main()).toContain('上傳紀錄裡查得到這一批')
    expect(screen.getByRole('link', { name: '看這一批' }).getAttribute('href')).toBe(`/suppressions?import_id=${NEW_BATCH}`)
    withCsrf(writesTo(api, 'POST', IMPORTS), 1)
    expect(unlisted()).toEqual([])
  })
})
