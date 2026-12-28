// @vitest-environment jsdom
/**
 * audience-integration（前端）：一個有狀態的假後端（fields.md §2、audience.md §2、journeys.md §3、§4.2、§4.3、auth.md §1.1）
 * 串起「管理員啟用新欄位與新事件 → 受眾與旅程的下拉選得到 → 編輯者建受眾、建旅程、送審 → 另一位管理員核准 → 放行、略過」。
 * 單一畫面的細節由各前置單的驗收測試涵蓋，這裡只驗跨畫面、跨角色的銜接。真後端見 api 端的 audience-integration。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  dictionaryRoutes, eventDef, fieldDef, type Dictionary,
} from '../../journey-canvas-ui/dictionary'
import {
  AMY, backend, bodyText, choose, cleanup, journeyDetail, json, problem, resetEnv, screen, start, teardown, user, userEvent,
  waitFor, within,
} from '../../journey-canvas-ui/fixtures'
import type { Call, Def } from '../../journey-canvas-ui/fixtures'
import { journeyVersion } from '../../journey-customer-ui/fixtures'
import { dialog, mustAction, REF_AMY, ref } from '../../journey-review-ui/fixtures'
import { expectNoTypingCodes } from '../../canvas-dictionary-ui/fixtures'
import { addNode, nodeButton } from '../../journey-canvas-ui/fixtures'
import { pickAudience, radio } from '../../canvas-audience-ui/fixtures'
import { addKind, button, h1, navLink, options, control as byLabel, pick, saved, type as fill } from '../../audience-builder-ui/fixtures'
import {
  dialog as fieldDialog, noDialog, pending, press, radio as sensitivity, tab, textbox,
} from '../../field-registry-ui/fixtures'
import {
  HOLDS, RELEASE_TITLE, control, dlg, findDialog, flashWith, hasControl, hold, holdCalls, holdWorld, holdsLink,
  openSkip, submitRelease, text,
} from '../../entry-hold-ui/fixtures'
import { cookie } from '../../shell/helpers'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const JID = '01JD9AUDFLOW0000000000001'
const RID = '01JD9AUDREVIEW00000000001'
const SID = '01JD9AUDSEGMENT0000000001'
const API = `/api/v1/journeys/${JID}`
const WANG = user({ user_id: '01JD0USER0000000000000003', email: 'wang@example.com', display_name: '王小華', role: 'ADMIN' })
const SEEN = '2026-12-20T02:00:00Z'
const AUD_NAME = '常去信義店的客戶'
const TYPABLE = ['受眾名稱', '說明（選填）', '值']
const COUNT = 42

/** 受眾可用的比較（fields.md §1 STRING 那一列）；旅程的由 fieldDef 依表帶出 */
const STRING_OPS = ['EQ', 'NEQ', 'CONTAINS', 'NOT_CONTAINS', 'STARTS_WITH', 'ENDS_WITH', 'IN', 'NOT_IN', 'IS_NULL', 'IS_NOT_NULL']
const stringField = (key: string, name: string | null, over: Parameters<typeof fieldDef>[3] = {}) => ({
  ...fieldDef(key, name, 'STRING', over), operators: STRING_OPS,
})

const dictionary = (): Dictionary => ({
  events: [
    eventDef('order_completed', '完成訂單'),
    eventDef('store_visited', null, 'PENDING'),
    eventDef('tmp_event', null, 'PENDING'),
  ],
  fields: [
    stringField('tier', '會員等級'),
    stringField('fav_store', null, { status: 'PENDING', sensitivity: 'PII' }),
    stringField('tmp_flag', null, { status: 'PENDING', sensitivity: 'PII' }),
  ],
})

/** 必填出口（journeys.md §4）；沒列到的節點型別一律當錯，免得新節點被放過 */
const PORTS: Record<string, string[]> = {
  StartNode: ['next'], EventSourceNode: ['next'], AudienceSourceNode: ['next'], ConditionNode: ['yes', 'no'], EndNode: [],
}
const PORT_LABEL: Record<string, string> = { next: '下一步', yes: '是', no: '否' }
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
        : [issue(`outputs.${port}`, `「${n.name ?? n.id}」的「${PORT_LABEL[port]}」出口還沒有連線。`)]
    })
  })
}

interface Definition { tree: unknown; exclusions: unknown[] }
interface World {
  dict: Dictionary
  audience: { name: string; definition: Definition } | null
  journeyName: string
  revision: number
  definition: Def | null
  published: Def | null
  review: Record<string, unknown> | null
}

function world() {
  const w: World = { dict: dictionary(), audience: null, journeyName: '', revision: 0, definition: null, published: null, review: null }
  const holds = holdWorld([
    hold({ hold_id: '01JD9AUDHOLD0000000000001', journey_id: JID, journey_name: '門市回訪', segment_id: SID, segment_name: AUD_NAME, waiting_count: 1500 }),
    hold({ hold_id: '01JD9AUDHOLD0000000000002', journey_id: JID, journey_name: '門市回訪', segment_id: SID, segment_name: AUD_NAME, waiting_count: 1203 }),
  ])
  const [first, second] = holds.holds
  holds.holds = []

  const csrfOk = (c: Call) => !!c.headers['x-xsrf-token'] && c.headers['x-xsrf-token'] === cookie('XSRF-TOKEN')
  const guard = (fn: (c: Call) => Response | Promise<Response>) => (c: Call) => (csrfOk(c) ? fn(c) : problem(403, 'CSRF_INVALID'))
  const isAdmin = () => api.me!.role === 'ADMIN'

  const summary = () => ({
    segment_id: SID, name: w.audience!.name, description: null, version: 1, updated_by: REF_AMY, updated_at: SEEN,
    definition: w.audience!.definition, used_by_count: { audiences: 0, journeys: 0 }, references: [],
  })
  const audience = () => ({ ...summary(), created_by: REF_AMY, created_at: SEEN, used_by: { audiences: [], journeys: [] } })
  const estimate = () => json({ count: COUNT, matched: COUNT, excluded: 0, total: 300, as_of: SEEN })
  const sample = () => json({ columns: [], items: [], as_of: SEEN })

  const detail = () =>
    journeyDetail({
      journey_id: JID, name: w.journeyName, status: w.published ? 'ACTIVE' : 'DRAFT', latest_version: w.published ? 1 : null,
      published_at: w.published ? SEEN : null, has_draft: !!w.definition, review_status: w.review?.status === 'PENDING' ? 'PENDING' : null,
      latest_review: w.review?.status === 'PENDING' ? w.review : null, versions: w.published ? [{ version: 1, published_at: SEEN }] : [],
      has_entry_hold: holds.holds.some((h) => h.status === 'OPEN'),
    })
  const draft = () => ({
    journey_id: JID, revision: w.revision, definition: w.definition, layout: null, updated_at: SEEN, updated_by: REF_AMY,
    latest_review: w.review,
  })

  const dictRoutes = dictionaryRoutes(w.dict)
  const listing = (path: 'GET /api/v1/fields' | 'GET /api/v1/event-definitions') => (c: Call) =>
    !isAdmin() && (new URLSearchParams(c.search).get('status') ?? '').includes('PENDING') ? problem(403, 'FORBIDDEN') : dictRoutes[path](c)
  const patch = (item: object) =>
    guard((c) => {
      if (!isAdmin()) return problem(403, 'FORBIDDEN')
      Object.assign(item, c.body as object, { needs_review: false })
      return json(item)
    })

  const holdRoutes = Object.fromEntries(
    Object.entries(holds.routes).map(([k, fn]) => [k, (c: Call) => (!isAdmin() ? problem(403, 'FORBIDDEN') : k.startsWith('POST') ? guard(fn)(c) : fn(c))]),
  )

  const api = backend({
    ...dictRoutes,
    'GET /api/v1/fields': listing('GET /api/v1/fields'),
    'GET /api/v1/event-definitions': listing('GET /api/v1/event-definitions'),
    'PATCH /api/v1/fields/F-p-fav_store': patch(w.dict.fields[1]),
    'PATCH /api/v1/event-definitions/store_visited': patch(w.dict.events[1]),
    'GET /api/v1/audiences': () => json({ items: w.audience ? [summary()] : [], next_cursor: null }),
    'POST /api/v1/audiences': guard((c) => {
      w.audience = c.body as World['audience']
      return json(audience(), 201)
    }),
    [`GET /api/v1/audiences/${SID}`]: () => json(audience()),
    [`GET /api/v1/audiences/${SID}/estimate`]: estimate,
    [`GET /api/v1/audiences/${SID}/sample`]: sample,
    'POST /api/v1/audiences/estimate': guard(estimate),
    'POST /api/v1/audiences/sample': guard(sample),

    'POST /api/v1/journeys/drafts': guard((c) => {
      w.journeyName = (c.body as { name: string }).name
      w.revision = 1
      w.definition = { name: w.journeyName, description: null, settings: {}, entry_node: 'start', nodes: [{ id: 'start', type: 'StartNode', name: null, config: {}, outputs: {} }] }
      return json({ journey_id: JID, status: 'DRAFT', revision: 1 }, 201)
    }),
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
      return json({ valid: !errors.length, errors, warnings: [], transactional_nodes: [] })
    }),
    [`GET ${API}/draft/audience-counts`]: () => {
      const entries = (w.definition?.nodes ?? []).filter((n) => n.type === 'AudienceSourceNode')
      return json({
        items: entries.map((n) => ({ node_id: n.id, segment_id: n.config.segment_id, name: w.audience?.name, version: 1, count: COUNT })),
        cancelled_holds: [], as_of: SEEN,
      })
    },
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
        version: null, transactional_nodes: [],
      }
      return json(w.review, 201)
    }),
    [`POST ${API}/reviews/${RID}/approve`]: guard(() => {
      if (!isAdmin()) return problem(403, 'FORBIDDEN')
      if ((w.review!.submitted_by as { user_id: string }).user_id === api.me!.user_id) return problem(403, 'SELF_APPROVAL_FORBIDDEN')
      w.published = w.definition
      w.definition = null
      w.review = { ...w.review!, status: 'APPROVED', decided_by: ref(api.me!.user_id, api.me!.display_name), decided_at: SEEN, version: 1 }
      return json(w.review)
    }),
    [`GET ${API}/versions/1`]: () =>
      json(journeyVersion(1, '', {
        journey_id: JID, name: w.journeyName, nodes: w.published!.nodes,
        audiences: [{ segment_id: SID, name: w.audience!.name, version: 1 }],
      })),
    ...holdRoutes,
  }, WANG)

  return { w, api, holds, first, second }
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
const fieldChoices = () => options(byLabel('欄位'))
/** 下拉裡可選的文字（不含「請選擇」那一格）。比整份清單：沒啟用的項目沒有顯示名稱，比代碼永遠比不到 */
const listed = (select: HTMLElement) =>
  [...(select as HTMLSelectElement).options].filter((o) => o.value !== '').map((o) => o.textContent?.trim())
/** 畫面上所有能打字的格子叫什麼：多出任何一格（例如手打代碼）就對不起來 */
const typable = () =>
  [...document.querySelectorAll<HTMLInputElement>('main input:not([type="radio"]):not([type="checkbox"]), main textarea')].map(
    (el) => el.getAttribute('aria-label') ?? el.labels?.[0]?.textContent?.trim(),
  )

describe('管理員啟用 → 編輯者建受眾與旅程 → 另一位管理員核准 → 放行與略過', () => {
  it('整條流程的路徑、內容、CSRF 標頭符合契約；沒啟用的選不到、全程不手打代碼', async () => {
    const t = world()
    const { api, w } = t
    const u = userEvent.setup()

    // 1) 管理員在欄位管理啟用新欄位與新事件
    start('/account/password')
    await screen.findAllByRole('navigation', { name: '主要導覽' })
    await u.click(navLink('欄位管理'))
    await h1('欄位管理')
    await press(u, await pending('fav_store'), /^確認並啟用/)
    let d = await fieldDialog()
    await u.type(textbox(d, /^顯示名稱/), '常去門市')
    await u.click(sensitivity(d, '一般'))
    await press(u, d, '啟用欄位')
    await noDialog()
    await u.click(tab('事件'))
    await press(u, await pending('store_visited'), /^確認並啟用/)
    d = await fieldDialog()
    await u.type(textbox(d, /^顯示名稱/), '到店')
    await press(u, d, '啟用事件')
    await noDialog()
    withCsrf(writesTo(api, 'PATCH', '/api/v1/fields/F-p-fav_store'), 1)
    expect(writesTo(api, 'PATCH', '/api/v1/fields/F-p-fav_store')[0].body).toMatchObject({ status: 'ACTIVE', display_name: '常去門市', sensitivity: 'PUBLIC', data_type: 'STRING' })
    withCsrf(writesTo(api, 'PATCH', '/api/v1/event-definitions/store_visited'), 1)
    expect(writesTo(api, 'PATCH', '/api/v1/event-definitions/store_visited')[0].body).toMatchObject({ status: 'ACTIVE', display_name: '到店' })

    // 2) 不重新整理，直接到「受眾」：剛啟用的欄位選得到
    await u.click(navLink('受眾'))
    await h1('受眾')
    await u.click((await screen.findAllByRole('link', { name: /新增受眾/ }))[0])
    await h1('新的受眾')
    await addKind(u, '客戶資料')
    await waitFor(() => expect(fieldChoices()).toContain('常去門市'))
    expect(fieldChoices()).toEqual(['會員等級', '常去門市'])
    await addKind(u, '客戶做過的事')
    await waitFor(() => expect(options(byLabel('事件'))).toContain('到店'))
    expect(options(byLabel('事件'))).toEqual(['完成訂單', '到店'])

    // 3) 編輯者建受眾
    as(api, AMY, '/audience/new')
    await h1('新的受眾')
    await u.type(await screen.findByLabelText('受眾名稱'), AUD_NAME)
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '常去門市')
    expect(fieldChoices()).toEqual(['會員等級', '常去門市'])
    await pick(u, '比較', '等於')
    await fill(u, '值', '信義店')
    await addKind(u, '客戶做過的事')
    await pick(u, '事件', '到店')
    expect(options(byLabel('事件'))).toEqual(['完成訂單', '到店'])
    await pick(u, '算什麼', '有沒有做過')
    expect(typable()).toEqual(TYPABLE)
    await u.click(button('儲存受眾'))
    await saved(AUD_NAME)
    const made = writesTo(api, 'POST', '/api/v1/audiences')
    withCsrf(made, 1)
    expect(made[0].body).toMatchObject({ name: AUD_NAME, definition: { exclusions: [] } })
    expect((made[0].body as { definition: Definition }).definition.tree).toEqual({
      op: 'AND',
      children: [
        { type: 'attribute', field: 'fav_store', operator: 'EQ', value: '信義店' },
        { type: 'behavior', event: 'store_visited', occurrence: 'ANY' },
      ],
    })

    // 4) 編輯者建旅程：事件下拉有剛啟用的事件；改用受眾進入，下拉選剛建的受眾
    as(api, AMY, '/journeys/new')
    await u.type(await screen.findByLabelText('旅程名稱'), '門市回訪')
    await u.click(screen.getByRole('button', { name: '建立草稿' }))
    await screen.findByRole('complementary', { name: '節點庫' })
    await u.click(await screen.findByRole('button', { name: '做了某件事' }))
    const events = (await screen.findByRole('combobox', { name: /哪件事|事件名稱/ })) as HTMLSelectElement
    await waitFor(() => expect(listed(events)).toContain('到店'))
    expect(listed(events)).toEqual(['完成訂單', '到店'])
    await choose(events, ['store_visited'])
    expectNoTypingCodes()
    await u.click(radio('進入某個受眾'))
    await pickAudience('哪個受眾', AUD_NAME)
    expectNoTypingCodes()

    // 新欄位用在旅程的條件節點；出口全部接到「結束」（漏接時假後端照契約擋送審）
    await addNode('條件')
    await u.click(screen.getByRole('button', { name: /^(加入第一個條件|加入(欄位)?條件)$/ }))
    await waitFor(() => expect(listed(byLabel('欄位'))).toContain('常去門市'))
    expect(listed(byLabel('欄位'))).toEqual(['會員等級', '常去門市'])
    await choose(byLabel('欄位'), ['fav_store'])
    await choose(byLabel('比較'), ['EQ'])
    await u.type(byLabel<HTMLInputElement>('值'), '信義店')
    expectNoTypingCodes()
    await addNode('結束')
    await u.click(nodeButton('分流'))
    for (const port of ['是', '否']) await choose(screen.getByLabelText(port), ['結束 1'])
    await u.click(nodeButton('進入條件'))
    await choose(screen.getByLabelText('進入後'), ['條件 1'])
    await u.click(screen.getByRole('button', { name: /^儲存草稿/ }))
    await waitFor(() => expect(bodyText()).toMatch(/已儲存（\d{2}:\d{2}）/))
    const put = writesTo(api, 'PUT', `${API}/draft`)
    withCsrf(put, 1)
    expect((put[0].body as { revision: number }).revision).toBe(1)
    const nodes = (put[0].body as { definition: Def }).definition.nodes
    expect(nodes.filter((n) => n.type === 'EventSourceNode')).toEqual([])
    const entries = nodes.filter((n) => n.type === 'AudienceSourceNode')
    expect(entries).toHaveLength(1)
    expect(entries[0].config.segment_id).toBe(SID)
    const conditions = nodes.filter((n) => n.type === 'ConditionNode')
    expect(conditions).toHaveLength(1)
    expect(conditions[0].config.condition).toEqual({ op: 'AND', children: [{ type: 'attribute', field: 'fav_store', operator: 'EQ', value: '信義店' }] })
    expect(issuesOf({ nodes } as Def)).toEqual([])
    expect(entries[0].outputs.next).toBe(conditions[0].id)

    // 5) 送審前看得到人數
    await u.click(screen.getByRole('button', { name: '送審' }))
    const submitDialog = await dialog(/送審/)
    await waitFor(() => expect(text(submitDialog)).toContain(`${COUNT} 人`))
    expect(text(submitDialog)).toMatch(/已經在(受眾|[「『][^」』]+[」』])裡，不會進入/)
    await u.click(within(submitDialog).getByRole('button', { name: '送審' }))
    await waitFor(() => expect(w.review?.status).toBe('PENDING'))
    const submit = writesTo(api, 'POST', `${API}/draft/submit`)
    withCsrf(submit, 1)
    expect((submit[0].body as { revision: number }).revision).toBe(w.revision)
    expect(w.published).toBeNull()

    // 6) 另一位管理員核准（核准前也看得到人數）
    as(api, WANG, `/journeys/${JID}`)
    await screen.findByRole('heading', { level: 1, name: /門市回訪/ })
    await u.click(await mustAction('核准並發佈'))
    const approveDialog = await dialog(/核准並發佈/)
    await waitFor(() => expect(text(approveDialog)).toContain(`${COUNT} 人`))
    await u.click(within(approveDialog).getByRole('button', { name: '核准並發佈' }))
    await waitFor(() => expect(w.published).not.toBeNull())
    withCsrf(writesTo(api, 'POST', `${API}/reviews/${RID}/approve`), 1)
    await waitFor(() => expect(bodyText()).toContain('最新版本 v1'))

    // 7) 背景重算後超過上限：編輯者只看得到要找管理員
    t.holds.holds = [t.first]
    const before = holdCalls(api).length
    as(api, AMY, `/journeys/${JID}`)
    await waitFor(() => expect(bodyText()).toContain('有受眾入口暫停中，等管理員決定'))
    expect(hasControl(/^(放行|略過|恢復入口)/)).toBe(false)
    expect(holdCalls(api).length).toBe(before)

    // 8) 管理員從旅程頁放行
    as(api, WANG, `/journeys/${JID}`)
    const bar = await waitFor(() => {
      const hit = screen.queryAllByRole('status').find((s) => /1,500 人等你決定要不要進入/.test(text(s)))
      expect(hit).toBeTruthy()
      return hit!
    })
    await u.click(control(/^放行/, bar))
    await findDialog(RELEASE_TITLE)
    await submitRelease('1500', '資料匯入造成')
    await flashWith('已放行 1,500 人')
    const release = writesTo(api, 'POST', `${HOLDS}/${t.first.hold_id}/release`)
    withCsrf(release, 1)
    expect(release[0].body).toEqual({ waiting_count: 1500, note: '資料匯入造成' })
    await waitFor(() => expect(bodyText()).not.toContain('等你決定要不要進入'))

    // 9) 之後又超過一次：管理員經導覽到「等待放行」略過
    t.holds.holds = [...t.holds.holds, t.second]
    await u.click(holdsLink())
    await openSkip(t.second)
    await u.click(within(dlg()).getByRole('button', { name: '略過 1,203 人' }))
    await flashWith('已略過 1,203 人')
    const skip = writesTo(api, 'POST', `${HOLDS}/${t.second.hold_id}/skip`)
    withCsrf(skip, 1)
    expect(skip[0].body).toEqual({ waiting_count: 1203 })
    expect(writesTo(api, 'POST', `${HOLDS}/${t.second.hold_id}/release`)).toEqual([])
    expect(t.holds.holds.map((h) => h.status)).toEqual(['RELEASED', 'SKIPPED'])
  })
})
