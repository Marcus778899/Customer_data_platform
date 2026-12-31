// @vitest-environment jsdom
/**
 * A4、A5-1～A5-3、V-2、V-6-2：審核頁的讀取狀態。受眾明細與名稱清單各自讀取中、讀到、查不到、讀不到
 * × 有沒有節點變更 × 直接、間接換版。假後端的「讀取中」由測試決定何時回應。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COUNTS_PATH, NAME, SEG, all, audNode, audienceRoutes, cleanup, countItem, counts, dictionaryRoutes, eventNode, flat,
  journey, json, leaf, nowrapTexts, paragraphs, problem, resetEnv, richDictionary, screen, seg, teardown, userEvent, waitFor, within,
  type Def, type N, type Routes,
} from './fixtures'
import { API, REVIEW_PATH, WANG, callsTo, isDisabled, journeyBackend, mustAction, review } from '../journey-review-ui/fixtures'
import { journeyVersion } from '../journey-customer-ui/fixtures'
import { JID, start } from '../journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const names: Record<string, string> = { [SEG.value]: NAME.value, [SEG.vip]: NAME.vip, [SEG.active]: NAME.active, [SEG.birthday]: NAME.birthday }
type Pins = Record<string, number>
const listed = (pins: Pins) => Object.entries(pins).map(([segment_id, version]) => ({ segment_id, name: names[segment_id], version }))
const detailKey = (id: string) => `GET /api/v1/audiences/${id}`
const FIELDS = 'GET /api/v1/fields'
const EVENTS = 'GET /api/v1/event-definitions'
const AUDIENCES = 'GET /api/v1/audiences'

interface Setup { draft: Def; base?: Def | null; pinned?: Pins; basePins?: Pins; routes?: Routes }
function openReview(o: Setup) {
  const latest_review = review(o.base === null ? { base_version: null } : {})
  const b = journeyBackend({
    me: WANG, kind: 'pending',
    draft: { journey_id: JID, revision: 4, definition: o.draft, layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review },
    routes: {
      ...dictionaryRoutes(richDictionary()),
      ...audienceRoutes(undefined, o.pinned ?? {}),
      [`GET ${API}/versions/3`]: () => json(journeyVersion(3, '等 3 天', { nodes: (o.base ?? o.draft).nodes, audiences: listed(o.basePins ?? {}) })),
      [`GET ${COUNTS_PATH}`]: () => counts([countItem('aud_1', SEG.value, NAME.value, 8)]),
      ...o.routes,
    },
  })
  start(REVIEW_PATH)
  return b
}

const main = () => document.querySelector('main')!
const cardOf = (heading: RegExp | string) => screen.getByRole('heading', { name: heading }).parentElement!
const who = () => cardOf('誰會進入')
const changes = () => cardOf(/這次改了什麼|這次送審的內容/)
const retries = () => screen.queryAllByRole('button', { name: /重試/ })
const box = () => document.querySelector<HTMLElement>('.msg.warn.rv-note')
const NAMES_LINE = '有些名稱現在讀不到。'
const AUD_LINE = '有些受眾現在讀不到，這次有沒有換版本看不出來。'
/** 第一次送審沒有版本可比，只寫前半句（review-diff.md 第 5 節） */
const FIRST_AUD_LINE = '有些受眾現在讀不到。'
const boxLines = () => [...(box()?.querySelectorAll('p') ?? [])].map((p) => p.textContent).filter((t) => t === NAMES_LINE || t!.startsWith('有些受眾'))

/* ---------- A4：受眾換版 × 節點變更 ---------- */
const audDraft = () => journey(audNode({ segment_id: SEG.value }), all(seg(SEG.active)))
const longer = (d: Def): Def => ({ ...d, nodes: d.nodes.map((n) => (n.id === 'wait_1' ? { ...n, config: { duration: 'PT2H' } } : n)) })
type Indirect = '換了版本' | '版本相同' | '讀不到' | '斷線' | '查不到' | '沒有在用了'
const INDIRECT: Indirect[] = ['換了版本', '版本相同', '讀不到', '斷線', '查不到', '沒有在用了']
const moved = (name: string, from: number, to: number) => `間接用到的受眾「${name}」從第 ${from} 版換成第 ${to} 版，會影響誰符合條件。`
/* review-diff.md 3.1、3.5：原本四句灰字由總覽與 ② 取代 */
const NOTHING = '旅程設定、節點、下一步都跟 v3 一樣。'
const PART = '上面還沒算進讀不到的受眾，重試之後才完整。'
/** 總覽三格；沒有總覽 = null */
const overview = () => {
  const dl = changes().querySelector('dl')
  return dl ? [...dl.querySelectorAll('dd')].map((d) => d.textContent) : null
}
const said = () => [...changes().querySelectorAll('p')].filter((p) => !p.closest('table, details')).map((p) => p.textContent ?? '')

interface A4 { indirect: Indirect; direct: boolean; node: boolean; other: boolean }
const A4_CASES: A4[] = INDIRECT.flatMap((indirect) =>
  [false, true].flatMap((direct) => [false, true].flatMap((node) => [false, true].map((other) => ({ indirect, direct, node, other })))),
)
/** other = 另外還有一個間接受眾確定換了版本 */
function expectedA4(c: A4) {
  const sentences = [...(c.indirect === '換了版本' ? [moved(NAME.vip, 2, 3)] : []), ...(c.other ? [moved(NAME.birthday, 1, 4)] : [])]
  const failed = c.indirect === '讀不到' || c.indirect === '斷線'
  const modified = Number(c.direct) + Number(c.node)
  const rows = modified > 0
  const nothing = !rows && !failed && sentences.length === 0
  const nodes = rows ? `修改 ${modified} 個` : failed ? '名稱、設定沒有改' : '沒有改'
  return { sentences, failed, rows, nothing, summary: nothing ? null : ['沒有改', nodes, '沒有改'] }
}
function setupA4(c: A4): Setup {
  const pinned: Pins = { [SEG.value]: 3, [SEG.active]: c.direct ? 3 : 2 }
  if (c.indirect !== '沒有在用了') pinned[SEG.vip] = c.indirect === '版本相同' ? 2 : 3
  const basePins: Pins = { [SEG.value]: 3, [SEG.active]: 2, [SEG.vip]: 2 }
  if (c.other) {
    pinned[SEG.birthday] = 4
    basePins[SEG.birthday] = 1
  }
  const routes: Routes = {}
  if (c.indirect === '讀不到') routes[detailKey(SEG.vip)] = () => problem(500, 'INTERNAL_ERROR')
  if (c.indirect === '斷線') routes[detailKey(SEG.vip)] = () => Promise.reject(new TypeError('Failed to fetch'))
  if (c.indirect === '查不到') routes[detailKey(SEG.vip)] = () => problem(404, 'AUDIENCE_NOT_FOUND')
  return { draft: audDraft(), base: c.node ? longer(audDraft()) : audDraft(), pinned, basePins, routes }
}

describe('A4 間接用到的受眾換版本', () => {
  it.each(A4_CASES.map((c) => [`間接${c.indirect}・直接${c.direct ? '有' : '沒'}換・節點${c.node ? '有' : '沒'}改・另一個間接${c.other ? '有' : '沒'}換`, c] as const))(
    '%s',
    async (_t, c) => {
      openReview(setupA4(c))
      const want = expectedA4(c)
      await screen.findByRole('heading', { name: /跟 v3 比/ })
      await waitFor(
        () => {
          const card = changes()
          expect(said().filter((s) => s.startsWith('間接用到的受眾')).sort()).toEqual([...want.sentences].sort())
          expect(said().filter((s) => s === NOTHING || s === PART)).toEqual(want.nothing ? [NOTHING] : want.failed ? [PART] : [])
          expect(overview()).toEqual(want.summary)
          expect(!!within(card).queryByRole('table')).toBe(want.rows)
          expect(boxLines()).toEqual(want.failed ? [AUD_LINE] : [])
        },
        { timeout: 10000 },
      )
      expect(retries()).toHaveLength(want.failed ? 1 : 0)
      const card = changes()
      // 總覽 → ① → ② → 差異表
      const order = [
        card.querySelector('dl'),
        ...want.sentences.map((s) => paragraphs(s, card)[0]),
        want.failed ? paragraphs(PART, card)[0] : null,
        within(card).queryByRole('table'),
      ].filter((e): e is HTMLElement => !!e)
      for (const s of want.sentences) {
        const p = paragraphs(s, card)[0]
        for (const e of order.filter((e) => !want.sentences.includes(e.textContent ?? ''))) {
          const following = !!(e.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)
          expect(following, `${s} 相對 ${e.tagName}`).toBe(e.tagName === 'DL')
        }
      }
    },
  )

  it('版本號跟單位不拆行', async () => {
    openReview(setupA4({ indirect: '換了版本', direct: false, node: false, other: false }))
    const sentence = moved(NAME.vip, 2, 3)
    await waitFor(() => expect(paragraphs(sentence)).toHaveLength(1))
    expect(nowrapTexts(paragraphs(sentence)[0])).toEqual(['第 2 版', '第 3 版'])
  })

  it('第一次發佈：沒有上一版，不寫', async () => {
    openReview({ draft: audDraft(), base: null, pinned: { [SEG.value]: 3, [SEG.active]: 2, [SEG.vip]: 3 } })
    await screen.findByRole('heading', { name: '這次送審的內容' })
    await waitFor(() => expect(flat(who())).toContain(NAME.value))
    expect(flat(main())).not.toContain('間接用到的受眾')
  })
})

/* ---------- A5-1：讀取中 ---------- */
const eventDraft = (timeout = 'P1D', eventName = 'order_completed', field = 'order_total'): Def => {
  const d = journey(eventNode({ profile_filter: seg(SEG.vip) }), all(seg(SEG.active)))
  d.nodes.find((n) => n.id === 'wait_1')!.type = 'WaitForEventNode'
  Object.assign(d.nodes.find((n) => n.id === 'wait_1')!, {
    name: '等下單',
    config: { event_name: eventName, timeout, event_filter: all(leaf(`properties.${field}`, 'GT', 5)) },
    outputs: { occurred: 'cond_1', timeout: 'cond_1' },
  })
  return withAudience(d)
}
/** 事件入口之外再加一個受眾入口（只有 API 建立才會有） */
function withAudience(d: Def): Def {
  d.nodes[0].outputs = { next: ['src_1', 'aud_1'] }
  d.nodes.push(audNode({ segment_id: SEG.value }))
  return d
}
const bothDraft = (config: Record<string, unknown> = {}): Def => withAudience(journey(eventNode({ profile_filter: seg(SEG.vip), ...config })))
const EVENT_PINS: Pins = { [SEG.value]: 3, [SEG.vip]: 1, [SEG.active]: 2 }
const eventSetup = (routes: Routes = {}): Setup => ({
  draft: eventDraft(), base: eventDraft('P2D'), pinned: { ...EVENT_PINS }, basePins: { ...EVENT_PINS }, routes,
})
const audSetup = (routes: Routes = {}): Setup => ({
  draft: audDraft(), base: longer(audDraft()), pinned: { [SEG.value]: 3, [SEG.active]: 2, [SEG.vip]: 2 },
  basePins: { [SEG.value]: 3, [SEG.active]: 2, [SEG.vip]: 2 }, routes,
})
const BUSY = ['正在讀取誰會進入', '正在讀取變更']

describe('A5-1 讀取中先畫骨架', () => {
  const gated = (key: string) => {
    let succeed!: () => void
    let fail!: () => void
    const gate = new Promise<void>((resolve, reject) => {
      succeed = () => resolve()
      fail = () => reject(new TypeError('Failed to fetch'))
    })
    const all_ = { ...dictionaryRoutes(richDictionary()), ...audienceRoutes(undefined, { [SEG.value]: 3, [SEG.active]: 2, [SEG.vip]: 2 }) }
    const real = all_[key]
    return {
      route: (c: Parameters<typeof real>[0]) => gate.then(() => real(c)),
      succeed,
      fail,
    }
  }
  const WAITS: [string, string][] = [
    ['直接用到的受眾', detailKey(SEG.value)],
    ['只有上一版用到的受眾', detailKey(SEG.vip)],
    ['欄位清單', FIELDS],
    ['事件清單', EVENTS],
  ]
  const expectBusy = async () => {
    await screen.findByRole('heading', { name: '誰會進入' })
    for (const t of BUSY) await waitFor(() => expect(screen.getByText(t).closest('[role="status"]')).toBeTruthy())
    expect(flat(who())).not.toContain('指定的受眾')
    expect(flat(who())).not.toContain('cart_item_added')
    expect(flat(who())).not.toContain('進入受眾')
    expect(screen.queryByRole('table')).toBeNull()
    expect(flat(main())).not.toContain('跟 v3 一樣')
    expect(main().querySelector('dl.rv-sum')).toBeNull()
  }
  const expectDone = () => waitFor(() => { for (const t of BUSY) expect(screen.queryByText(t)).toBeNull() }, { timeout: 10000 })

  it.each(WAITS)('%s還在讀：兩塊都不寫字；讀到後寫出來', async (_t, key) => {
    const g = gated(key)
    openReview(audSetup({ [key]: g.route }))
    await expectBusy()
    for (const name of ['核准並發佈', '退回']) expect(isDisabled(await mustAction(name))).toBe(false)
    g.succeed()
    await expectDone()
    await waitFor(() => expect(flat(who())).toContain(NAME.value))
    expect(screen.getByRole('table')).toBeTruthy()
  })

  it.each(WAITS)('%s最後失敗：骨架收掉', async (_t, key) => {
    const g = gated(key)
    openReview(audSetup({ [key]: g.route }))
    await expectBusy()
    g.fail()
    await expectDone()
    expect(screen.getByRole('table')).toBeTruthy()
  })

  it('只有事件入口（沒有「誰會進入」）：變更那一塊照樣先畫骨架', async () => {
    const g = gated(EVENTS)
    const draft = journey(eventNode())
    openReview({ draft, base: journey(eventNode({ event_name: 'order_completed' })), routes: { [EVENTS]: g.route } })
    await waitFor(() => expect(screen.getByText('正在讀取變更').closest('[role="status"]')).toBeTruthy())
    expect(flat(main())).not.toContain('cart_item_added')
    expect(screen.queryByRole('table')).toBeNull()
    g.succeed()
    await expectDone()
    await waitFor(() => expect(flat(screen.getByRole('table'))).toContain('放入購物車'))
  })
})

/* ---------- A5-2：讀不到 ---------- */
const down = () => problem(500, 'INTERNAL_ERROR')
type Fail = 'ok' | 'down' | 'gone'
type ListFail = 'ok' | '事件' | '欄位'
const DETAIL: Record<Fail, Routes[string] | undefined> = { ok: undefined, down, gone: () => problem(404, 'AUDIENCE_NOT_FOUND') }

describe('A5-2 黃底提示', () => {
  const CASES = (['ok', 'down', 'gone'] as Fail[]).flatMap((aud) =>
    (['ok', '事件', '欄位'] as ListFail[]).flatMap((list) => [false, true].map((rows) => [aud, list, rows] as const)),
  )
  it.each(CASES)('受眾明細 %s × 名稱清單 %s × 有節點變更 %s', async (aud, list, rows) => {
    const routes: Routes = {}
    if (DETAIL[aud]) routes[detailKey(SEG.active)] = DETAIL[aud]
    if (list !== 'ok') routes[list === '事件' ? EVENTS : FIELDS] = down
    openReview({ ...eventSetup(routes), base: eventDraft(rows ? 'P2D' : 'P1D') })
    // 事件清單讀不到：誰會進入的事件名稱一定在畫面上。欄位名稱只在差異表寫出節點的條件時出現：
    // 這份資料只有等事件節點用到事件屬性，它有變更（rows）才看得到。其他節點種類見 diff-table.test.tsx
    const nameLine = list === '事件' || (list === '欄位' && rows)
    const lines = [...(nameLine ? [NAMES_LINE] : []), ...(aud === 'down' ? [AUD_LINE] : [])]
    await screen.findByRole('heading', { name: '誰會進入' })
    await waitFor(
      () => {
        expect(screen.queryByText('正在讀取誰會進入')).toBeNull()
        expect(flat(who())).toContain('做了')
        expect(boxLines()).toEqual(lines)
        expect(!!box()).toBe(lines.length > 0)
        expect(retries()).toHaveLength(lines.length > 0 ? 1 : 0)
        if (!rows) {
          expect(said().filter((s) => s === NOTHING || s === PART)).toEqual([aud === 'down' ? PART : NOTHING])
          expect(overview()).toEqual(aud === 'down' ? ['沒有改', '名稱、設定沒有改', '沒有改'] : null)
        }
      },
      { timeout: 10000 },
    )
    if (box()) expect(box()!.getAttribute('role')).toBe('alert')
  })

  it('沒有畫面上讀不到的名稱：清單失敗也不提示', async () => {
    openReview({ draft: audDraft(), base: longer(audDraft()), pinned: { [SEG.value]: 3, [SEG.active]: 2 }, routes: { [EVENTS]: down } })
    await screen.findByRole('table', {}, { timeout: 10000 })
    await waitFor(() => expect(flat(who())).toContain(NAME.value))
    expect(flat(main())).not.toContain(NAMES_LINE)
    expect(box()).toBeNull()
  })

  it('有受眾入口：提示放在左欄最上面，不另加間距', async () => {
    openReview(audSetup({ [detailKey(SEG.value)]: down }))
    await waitFor(() => expect(box()).toBeTruthy(), { timeout: 10000 })
    expect(box()!.parentElement!.classList.contains('rv-main')).toBe(true)
    expect(box()!.parentElement!.firstElementChild).toBe(box())
    expect(box()!.getAttribute('style')).toBeNull()
  })

  it('沒有受眾入口：提示仍在差異表上方', async () => {
    openReview({ draft: journey(eventNode()), base: journey(eventNode({ event_name: 'order_completed' })), routes: { [EVENTS]: down } })
    await waitFor(() => expect(box()).toBeTruthy(), { timeout: 10000 })
    const table = await screen.findByRole('table')
    expect(box()!.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('受眾名稱：上一版有就用它', async () => {
    openReview(audSetup({ [detailKey(SEG.value)]: down, [detailKey(SEG.active)]: down, [AUDIENCES]: down }))
    await waitFor(() => expect(box()).toBeTruthy(), { timeout: 10000 })
    await waitFor(() => expect(paragraphs(`進入受眾「${NAME.value}」的客戶。`, who())).toHaveLength(1))
    expect(flat(main())).not.toContain('指定的受眾')
    expect(flat(main())).not.toContain('名稱讀不到的受眾')
  })

  it('受眾名稱讀不到（上一版也沒有）：句中寫（名稱讀不到的受眾），不加引號', async () => {
    openReview({ draft: audDraft(), base: null, routes: { [detailKey(SEG.value)]: down, [detailKey(SEG.active)]: down, [AUDIENCES]: down } })
    await waitFor(() => expect(paragraphs('進入受眾（名稱讀不到的受眾）的客戶。', who())).toHaveLength(1), { timeout: 10000 })
    expect(flat(changes())).toContain('（名稱讀不到的受眾）')
    expect(flat(main())).not.toContain('指定的受眾')
    expect(flat(main())).not.toContain('「（名稱')
    expect(flat(main())).not.toContain('01JDSEGMENT')
  })

  it('限定受眾與事件名稱讀不到', async () => {
    openReview({ draft: bothDraft(), base: null, routes: { [EVENTS]: down, [detailKey(SEG.vip)]: down, [AUDIENCES]: down } })
    await waitFor(() => expect(flat(who())).toContain('做了（名稱讀不到的事件）的客戶。只限受眾（名稱讀不到的受眾）。'), { timeout: 10000 })
    expect(boxLines()).toEqual([NAMES_LINE, FIRST_AUD_LINE])
    for (const code of ['cart_item_added', '指定的受眾']) expect(flat(main())).not.toContain(code)
  })

  it('欄位名稱讀不到', async () => {
    openReview(eventSetup({ [FIELDS]: down }))
    await waitFor(() => expect(flat(changes())).toContain('（名稱讀不到的欄位）'), { timeout: 10000 })
    expect(flat(changes())).not.toContain('order_total')
  })

  it('重試：一顆鈕重讀受眾明細（含只有上一版用到的）與三份清單，讀到後提示消失', async () => {
    let failing = true
    const good = { ...dictionaryRoutes(richDictionary()), ...audienceRoutes(undefined, { [SEG.value]: 3, [SEG.active]: 2, [SEG.vip]: 3 }) }
    const flaky = (key: string): Routes[string] => (c) => (failing ? down() : good[key](c))
    const keys = [detailKey(SEG.value), detailKey(SEG.vip), FIELDS, EVENTS]
    const b = openReview({
      ...audSetup(Object.fromEntries(keys.map((k) => [k, flaky(k)]))),
    })
    await waitFor(() => expect(boxLines()).toContain(AUD_LINE), { timeout: 10000 })
    const all_ = [detailKey(SEG.value), detailKey(SEG.active), detailKey(SEG.vip), FIELDS, EVENTS, AUDIENCES]
    const times = () => all_.map((k) => callsTo(b.api, 'GET', k.slice(4)).length)
    const before = times()
    expect(retries()).toHaveLength(1)
    failing = false
    await userEvent.click(retries()[0])
    await waitFor(() => expect(box()).toBeNull(), { timeout: 10000 })
    await waitFor(() => times().forEach((n, i) => expect(n, all_[i]).toBeGreaterThan(before[i])))
    await waitFor(() => expect(paragraphs(moved(NAME.vip, 2, 3))).toHaveLength(1))
  })
})

/* ---------- A5-3：清單讀到了，但沒有這個事件、欄位 ---------- */
describe('A5-3 還沒啟用的事件、欄位', () => {
  const EV = '（還沒啟用的事件）'
  const FD = '（還沒啟用的欄位）'
  const noFilter = (d: Def): Def => ({ ...d, nodes: d.nodes.map((n) => (n.id === 'wait_1' ? { ...n, config: { ...n.config, event_filter: null } } : n)) })
  const CASES: [string, Def, Def, string[], string[]][] = [
    ['一個事件（沒有篩選）', noFilter(eventDraft('P1D', 'checkout_done')), noFilter(eventDraft('P2D', 'checkout_done')), [EV], ['checkout_done']],
    // 事件沒啟用時，它的屬性也查不到：兩個代碼
    ['一個事件，它的屬性也查不到', eventDraft('P1D', 'checkout_done'), eventDraft('P2D', 'checkout_done', 'order_total'), [EV, FD], ['checkout_done', 'order_total']],
    ['兩個不同的事件', eventDraft('P1D', 'checkout_done'), eventDraft('P1D', 'paid_done'), ['（還沒啟用的事件 1）', '（還沒啟用的事件 2）'], ['checkout_done', 'paid_done']],
    ['一個欄位', eventDraft('P1D', 'order_completed', 'ghost_a'), eventDraft('P2D', 'order_completed', 'ghost_a'), [FD], ['ghost_a']],
    ['兩個欄位', eventDraft('P1D', 'order_completed', 'ghost_a'), eventDraft('P1D', 'order_completed', 'ghost_b'), ['（還沒啟用的欄位 1）', '（還沒啟用的欄位 2）'], ['ghost_a', 'ghost_b']],
    ['一個事件加一個欄位', eventDraft('P1D', 'checkout_done', 'ghost_a'), eventDraft('P2D', 'checkout_done', 'ghost_a'), [EV], ['checkout_done', 'ghost_a']],
  ]
  it.each(CASES)('%s', async (_t, draft, base, said, codes) => {
    openReview({ draft, base, pinned: { ...EVENT_PINS }, basePins: { ...EVENT_PINS } })
    const table = await screen.findByRole('table')
    await waitFor(() => { for (const s of said) expect(flat(table)).toContain(s) })
    const outside = () => {
      const copy = main().cloneNode(true) as HTMLElement
      copy.querySelectorAll('details').forEach((d) => d.remove())
      return copy.textContent ?? ''
    }
    for (const code of codes) expect(outside()).not.toContain(code)
    expect(box()).toBeNull()
    expect(retries()).toHaveLength(0)
    const adv = [...main().querySelectorAll<HTMLDetailsElement>('details.adv')]
    if (codes.length < 2) return expect(adv).toHaveLength(0)
    expect(adv).toHaveLength(1)
    expect(adv[0].open).toBe(false)
    expect(adv[0].querySelector('summary')!.textContent).toBe('進階資訊')
    for (const code of codes) expect(adv[0].textContent).toContain(code)
    expect(table.compareDocumentPosition(adv[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('誰會進入：做了（還沒啟用的事件）的客戶', async () => {
    openReview({ draft: bothDraft({ event_name: 'checkout_done', profile_filter: null }), base: null })
    await waitFor(() => expect(paragraphs(`做了${EV}的客戶。`)).toHaveLength(1))
    expect(box()).toBeNull()
  })
})

/* ---------- V-2、V-6-2 ---------- */
describe('誰會進入', () => {
  const ANY = '符合下面任何一項就會進入。'
  const three = () => {
    const d = bothDraft()
    const second: N = { ...eventNode({ event_name: 'order_completed' }), id: 'src_2', name: '下單' }
    d.nodes[0].outputs = { next: ['src_1', 'src_2', 'aud_1'] }
    d.nodes.push(second)
    return d
  }
  it.each([
    ['一個受眾入口', audDraft(), false],
    ['事件＋受眾', bothDraft(), true],
    ['兩個事件＋受眾', three(), true],
  ])('V-2 %s', async (_t, draft, many) => {
    openReview({ draft, base: null, pinned: { [SEG.value]: 3, [SEG.active]: 2, [SEG.vip]: 2 } })
    await screen.findByRole('heading', { name: '誰會進入' })
    await waitFor(() => expect(flat(who())).toContain('的客戶'))
    expect(paragraphs(ANY, who())).toHaveLength(many ? 1 : 0)
    expect(who().classList.contains('rv-who')).toBe(true)
    if (many) {
      const p = paragraphs(ANY, who())[0]
      expect(p.classList.contains('muted')).toBe(true)
      expect(who().children[1]).toBe(p)
    }
  })

  it('V-6-2 受眾入口與限定受眾的版本號不拆行', async () => {
    openReview({ draft: bothDraft(), base: null, pinned: { [SEG.value]: 3, [SEG.vip]: 2 } })
    await screen.findByRole('heading', { name: '誰會進入' })
    await waitFor(() => expect(nowrapTexts(who()).sort()).toEqual(['（第 2 版）', '（第 3 版）']))
  })
})
