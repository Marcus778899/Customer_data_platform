// @vitest-environment jsdom
/**
 * canvas-audience-ui（architect 審查「要改」第 1～3 項）：只換受眾版本也算修改、差異表寫事件顯示名稱、
 * 「誰會進入」受眾入口與事件入口都列。文案只斷言必要資訊（名稱、版本、條件數），不鎖整句。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COUNTS_PATH, NAME, SEG, all, audNode, audienceRoutes, cleanup, countItem, counts, dictionaryRoutes, eventNode,
  expectNoSegmentId, journey, json, leaf, problem, resetEnv, richDictionary, screen, seg, sleep, teardown, waitFor, within,
  bodyText, quoted,
  type Def, type N, type Routes,
} from './fixtures'
import { API, REVIEW_PATH, WANG, callsTo, journeyBackend, review } from '../journey-review-ui/fixtures'
import { journeyVersion } from '../journey-customer-ui/fixtures'
import { start } from '../journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

/** segment_id → 版本。draft = 這次送審固定的版本；base = 上線的 v3 固定的版本 */
type Pins = Record<string, number>
const names: Record<string, string> = { [SEG.value]: NAME.value, [SEG.vip]: NAME.vip, [SEG.active]: NAME.active }
const listed = (pins: Pins) => Object.entries(pins).map(([segment_id, version]) => ({ segment_id, name: names[segment_id], version }))

function openReview(o: { draft: Def; base?: Def; pinned?: Pins; basePins?: Pins; routes?: Routes }) {
  const b = journeyBackend({
    me: WANG, kind: 'pending',
    draft: {
      journey_id: '01JCXYZJOURNEY0000000001', revision: 4, definition: o.draft, layout: null,
      updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: review(),
    },
    routes: {
      ...dictionaryRoutes(richDictionary()),
      ...audienceRoutes(undefined, o.pinned ?? {}),
      [`GET ${API}/versions/3`]: () => json(journeyVersion(3, '等 3 天', {
        nodes: (o.base ?? o.draft).nodes, audiences: listed(o.basePins ?? {}),
      })),
      [`GET ${COUNTS_PATH}`]: () => counts([countItem('aud_1', SEG.value, NAME.value, 8)]),
      ...o.routes,
    },
  })
  start(REVIEW_PATH)
  return b
}

/** 三張表裡的節點表（用 caption 找） */
const nodeTable = () => screen.getByRole('table', { name: /^節點/ })
const rowNow = (node: string) => {
  const table = nodeTable()
  const hit = within(table).getAllByRole('row').find((r) => r.textContent!.includes(node))
  expect(hit, `差異表沒有「${node}」`).toBeTruthy()
  return hit!
}
const row = async (node: string) => {
  await screen.findByRole('table', { name: /^節點/ })
  return rowNow(node)
}
const cell = (r: HTMLElement, i: number) => within(r).getAllByRole('cell')[i].textContent ?? ''
/** 總覽「節點」那一格（docs/ui/review-diff.md 3.1）；還沒有總覽 = undefined */
const nodeSummary = () => [...document.querySelectorAll('dt')].find((dt) => dt.textContent === '節點')?.nextElementSibling?.textContent
const nothingShown = () => waitFor(() => expect(bodyText()).toContain('旅程設定、節點、下一步都跟 v3 一樣。'))

const CASES: { title: string; node: string; def: () => Def; pinned: Pins; before: Pins }[] = [
  {
    title: '受眾入口', node: '進入沉睡客戶', def: () => journey(audNode()),
    pinned: { [SEG.value]: 3 }, before: { [SEG.value]: 1 },
  },
  {
    title: '事件限定受眾', node: '進入點', def: () => journey(eventNode({ profile_filter: seg(SEG.vip) })),
    pinned: { [SEG.vip]: 3 }, before: { [SEG.vip]: 1 },
  },
  {
    title: '條件節點（兩個受眾只換了後一個）', node: '分流判斷', def: () => journey(eventNode(), all(seg(SEG.vip), seg(SEG.active))),
    pinned: { [SEG.vip]: 2, [SEG.active]: 3 }, before: { [SEG.vip]: 2, [SEG.active]: 1 },
  },
]

describe('只換受眾版本（節點設定沒變）', () => {
  it.each(CASES)('$title：第 1 版 → 第 3 版，列為「修改」且前後版本都看得到', async (c) => {
    openReview({ draft: c.def(), pinned: c.pinned, basePins: c.before })
    await waitFor(() => expect(nodeSummary()).toBe('修改 1 個'))
    await waitFor(() => {
      const r = rowNow(c.node)
      expect(cell(r, 1)).toContain('修改')
      expect(cell(r, 2)).toContain('第 1 版')
      expect(cell(r, 3)).toContain('第 3 版')
    })
    expectNoSegmentId()
  })

  it('版本相同：三格都沒改，只寫一句', async () => {
    const pins = { [SEG.value]: 3, [SEG.active]: 2 }
    openReview({ draft: journey(audNode(), all(seg(SEG.active))), pinned: pins, basePins: pins })
    // 受眾明細到了（「誰會進入」寫得出版本）才判斷
    await waitFor(() => expect(bodyText()).toContain('第 3 版'))
    await nothingShown()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('受眾明細查不到：不誤列為修改', async () => {
    const b = openReview({
      draft: journey(eventNode(), all(seg(SEG.active))), basePins: { [SEG.active]: 1 },
      routes: { [`GET /api/v1/audiences/${SEG.active}`]: () => problem(500, 'INTERNAL_ERROR') },
    })
    await waitFor(() => expect(callsTo(b.api, 'GET', `/api/v1/audiences/${SEG.active}`).length).toBeGreaterThan(0))
    await sleep(200)
    expect(nodeSummary()).toBe('名稱、設定沒有改')
    expect(screen.queryByRole('table')).toBeNull()
  })
})

describe('差異表寫事件顯示名稱', () => {
  const wait = (event_name: string): N => ({
    id: 'wait_ev', type: 'WaitForEventNode', name: '等下單', config: { event_name, timeout: 'P1D' }, outputs: {},
  })
  const withWait = (entry: N, event: string): Def => {
    const d = journey(entry)
    d.nodes.push(wait(event))
    return d
  }
  const draft = () => withWait(eventNode({ profile_filter: seg(SEG.vip) }), 'order_completed')
  const base = () => withWait(eventNode({ event_name: 'product_viewed', profile_filter: seg(SEG.vip) }), 'product_viewed')
  const pins = { [SEG.vip]: 2 }
  const CODES = /cart_item_added|order_completed|product_viewed/

  it('限定受眾的事件入口與沒用到受眾的節點：前後都寫顯示名稱，不出現事件代碼', async () => {
    openReview({ draft: draft(), base: base(), pinned: pins, basePins: pins })
    await screen.findByRole('table', { name: /^節點/ })
    await waitFor(() => {
      const entry = rowNow('進入點')
      expect(cell(entry, 2)).toContain('瀏覽商品')
      expect(cell(entry, 3)).toContain('放入購物車')
      expect(cell(entry, 3)).toMatch(quoted('', NAME.vip))
      const other = rowNow('等下單')
      expect(cell(other, 2)).toContain('瀏覽商品')
      expect(cell(other, 3)).toContain('完成訂單')
    })
    expect(nodeTable().textContent).not.toMatch(CODES)
    expectNoSegmentId()
  })

  it('字典載入失敗：頁面照常能看、可審核', async () => {
    openReview({
      draft: draft(), base: base(), pinned: pins, basePins: pins,
      routes: {
        'GET /api/v1/fields': () => problem(500, 'INTERNAL_ERROR'),
        'GET /api/v1/event-definitions': () => problem(500, 'INTERNAL_ERROR'),
      },
    })
    expect(cell(await row('進入點'), 1)).toContain('修改')
    expect(cell(await row('等下單'), 1)).toContain('修改')
    expect(screen.getByRole('button', { name: /核准/ })).toBeTruthy()
    expectNoSegmentId()
  })
})

describe('誰會進入', () => {
  const both = (event: N): Def => {
    const d = journey(event)
    d.nodes[0].outputs = { next: ['src_1', 'aud_1'] }
    d.nodes.push(audNode())
    return d
  }
  const card = () => screen.getByRole('heading', { name: '誰會進入' }).parentElement!
  const pins = { [SEG.value]: 3, [SEG.vip]: 2 }

  it.each([
    [true, /(只限|限定|只讓|只有)[^。]*VIP 名單/],
    [false, /(不含|排除|不在)[^。]*VIP 名單/],
  ] as const)('事件＋受眾兩個入口、事件入口沒改（限定受眾 is_member = %s）：兩個都列出', async (isMember, limit) => {
    const entry = eventNode({ event_filter: all(leaf('properties.cart_total', 'GT', 500)), profile_filter: seg(SEG.vip, isMember) })
    openReview({ draft: both(entry), pinned: pins, basePins: pins })
    await screen.findByRole('heading', { name: '誰會進入' })
    await waitFor(() => {
      const text = card().textContent ?? ''
      expect(text).toMatch(quoted('', NAME.value))
      expect(text).toContain('第 3 版')
      expect(text).toContain('放入購物車')
      expect(text).toMatch(limit)
      expect(text).toContain('第 2 版')
      expect(text).toMatch(/1\s*(項|個)條件/)
    })
    expect(card().textContent).not.toContain('cart_item_added')
    expectNoSegmentId()
  })

  it('事件入口不限受眾、沒有篩選：列出事件顯示名稱', async () => {
    openReview({ draft: both(eventNode()), pinned: pins, basePins: pins })
    await screen.findByRole('heading', { name: '誰會進入' })
    await waitFor(() => {
      const text = card().textContent ?? ''
      expect(text).toContain('放入購物車')
      expect(text).toMatch(quoted('', NAME.value))
    })
  })

  it('只有事件入口（有限定受眾）：不加「誰會進入」', async () => {
    openReview({ draft: journey(eventNode({ profile_filter: seg(SEG.vip) })), pinned: pins, basePins: pins })
    await nothingShown()
    expect(screen.queryByRole('heading', { name: '誰會進入' })).toBeNull()
  })
})
