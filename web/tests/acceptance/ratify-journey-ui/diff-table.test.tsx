// @vitest-environment jsdom
/**
 * A5-4（仲裁第 4 節）：審核頁「跟上一版比」寫出事件、條件、分組、管道。
 * 任何節點只改一個設定都看得出改了什麼；寫出來一樣時明講；意思一樣的不列為修改。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COUNTS_PATH, NAME, SEG, all, audNode, audienceRoutes, cleanup, counts, dictionaryRoutes, eventNode, flat, journey, json, leaf, problem,
  resetEnv, richDictionary, screen, seg, teardown, waitFor, within, type Def, type N, type Routes,
} from './fixtures'
import { API, REVIEW_PATH, WANG, journeyBackend, review } from '../journey-review-ui/fixtures'
import { journeyVersion } from '../journey-customer-ui/fixtures'
import { JID, start } from '../journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const PINS: Record<string, number> = { [SEG.value]: 3, [SEG.vip]: 2, [SEG.active]: 1 }
const names: Record<string, string> = { [SEG.value]: NAME.value, [SEG.vip]: NAME.vip, [SEG.active]: NAME.active }
const VIP = `「${NAME.vip}」裡（第 2 版）`

function openReview(draft: Def, base: Def | null, routes: Routes = {}) {
  journeyBackend({
    me: WANG, kind: 'pending',
    draft: {
      journey_id: JID, revision: 4, definition: draft, layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null,
      latest_review: review(base ? {} : { base_version: null }),
    },
    routes: {
      ...dictionaryRoutes(richDictionary()),
      ...audienceRoutes(undefined, PINS),
      [`GET ${API}/versions/3`]: () =>
        json(journeyVersion(3, '等 3 天', {
          nodes: base?.nodes ?? [],
          audiences: Object.entries(PINS).map(([segment_id, version]) => ({ segment_id, name: names[segment_id], version })),
        })),
      [`GET ${COUNTS_PATH}`]: () => counts([]),
      ...routes,
    },
  })
  start(REVIEW_PATH)
}

const SAME = '；設定有改，但寫出來跟上一版一樣'
const node = (type: string, config: Record<string, unknown>, name: string | null = '這一步'): N => ({ id: 'x_1', type, name, config, outputs: {} })
const withNode = (n?: N): Def => {
  const d = journey(eventNode())
  if (n) d.nodes.push(n)
  return d
}
const rows = async (name: RegExp = /^節點/) => {
  const table = await screen.findByRole('table', { name }, { timeout: 10000 })
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell').map((c) => c.textContent ?? ''))
}
const onlyRow = async () => {
  const all_ = await rows()
  expect(all_).toHaveLength(1)
  return all_[0]
}
const unchanged = () =>
  waitFor(
    () => {
      expect(flat(document.querySelector('main'))).toContain('旅程設定、節點、下一步都跟 v3 一樣。')
      expect(screen.queryByRole('table')).toBeNull()
    },
    { timeout: 10000 },
  )

const EV = 'cart_item_added'
const cart = (v: number) => leaf('properties.cart_total', 'GT', v)
const coupon = leaf('properties.coupon_code', 'EQ', 'X')
const gift = leaf('properties.gift', 'EQ', true)
const tier = (v = 'gold') => leaf('tier', 'EQ', v)
const trigger = leaf('trigger.properties.cart_total', 'GT', 500)
const or = (...children: unknown[]) => ({ op: 'OR', children })
const not = (child: unknown) => ({ op: 'NOT', children: [child] })
const source = (over: Record<string, unknown> = {}) => node('EventSourceNode', { event_name: EV, ...over })
const wait = (over: Record<string, unknown> = {}) => node('WaitForEventNode', { event_name: EV, timeout: 'P1D', ...over })
const cond = (condition: unknown) => node('ConditionNode', { condition })
const aud = (over: Record<string, unknown> = {}) => ({ ...audNode(over), id: 'x_1', name: '這一步', outputs: {} })
const variant = (port: string, label: string, weight: number, over: Record<string, unknown> = {}) => ({ port, label, weight, ...over })
const V1 = variant('v1', '對照組', 50)
const V2 = variant('v2', '', 50)
const split = (variants: unknown[] = [V1, V2], over: Record<string, unknown> = {}) => node('SplitTestNode', { variants, ...over })
const send = (over: Record<string, unknown> = {}) => node('SendMessageNode', { template_id: 'tpl', channel_id: 'a', ...over })

/* ---------- 逐字比對（仲裁第 4、5 節） ---------- */
describe('差異表的寫法', () => {
  const CASES: [string, N, N, string, string][] = [
    ['事件入口・兩項條件改值', source({ event_filter: all(cart(500), gift) }), source({ event_filter: all(cart(5000), gift) }),
      '事件「放入購物車」，條件：「車內總額」大於 500 且 「需要包裝」是', '事件「放入購物車」，條件：「車內總額」大於 5000 且 「需要包裝」是'],
    ['事件入口・加限定受眾', source(), source({ profile_filter: seg(SEG.vip) }),
      '事件「放入購物車」', `事件「放入購物車」；只限「${NAME.vip}」（第 2 版）`],
    ['事件入口・限定改排除', source({ profile_filter: seg(SEG.vip) }), source({ profile_filter: seg(SEG.vip, false) }),
      `事件「放入購物車」；只限「${NAME.vip}」（第 2 版）`, `事件「放入購物車」；排除「${NAME.vip}」（第 2 版）`],
    ['等事件・換事件', wait({ event_filter: all(coupon) }), wait({ event_name: 'order_completed', event_filter: all(coupon) }),
      '最多 1 天，事件「放入購物車」，條件：「折扣代號」等於 X', '最多 1 天，事件「完成訂單」，條件：「折扣代號」等於 X'],
    ['等事件・改成不逾時', wait(), wait({ timeout: null }), '最多 1 天，事件「放入購物車」', '不設時限，事件「放入購物車」'],
    ['條件・全部改任一、在改不在', cond(all(tier(), trigger, seg(SEG.vip))), cond(or(tier(), trigger, seg(SEG.vip, false))),
      `「會員分級」等於 gold 且 「車內總額」大於 500 且 在${VIP}`, `「會員分級」等於 gold 或 「車內總額」大於 500 或 不在${VIP}`],
    ['條件・根是單一條件（API 建立）', cond(tier()), cond(tier('silver')), '「會員分級」等於 gold', '「會員分級」等於 silver'],
    ['條件・巢狀與不是', cond(all(seg(SEG.vip), or(leaf('city', 'IN', ['台北', '高雄']), leaf('birthday', 'IS_NULL')))), cond(not(leaf('vip', 'EQ', true))),
      `在${VIP} 且 （「所在城市」是其中之一 台北、高雄 或 「生日」沒填）`, '不是（「是否貴賓」是）'],
    ['A/B 分流・改比例（第 2 組沒有組名）', split(), split([variant('v1', '對照組', 10), variant('v2', '', 90)]),
      '2 組：對照組 50%、第 2 組 50%', '2 組：對照組 10%、第 2 組 90%'],
    ['訊息・換管道', send(), send({ channel_id: 'b' }), '行銷訊息，範本 tpl・管道 a', '行銷訊息，範本 tpl・管道 b'],
    ['受眾入口・改多久', aud(), aud({ debounce: 'P30D' }),
      `進入受眾「${NAME.value}」時（第 3 版），1 天內再回來不算重新進入`, `進入受眾「${NAME.value}」時（第 3 版），30 天內再回來不算重新進入`],
    ['兩個沒啟用的事件', wait({ event_name: 'checkout_done' }), wait({ event_name: 'paid_done' }),
      '最多 1 天，事件（還沒啟用的事件 1）', '最多 1 天，事件（還沒啟用的事件 2）'],
  ]
  it.each(CASES)('%s', async (_t, a, b, before, after) => {
    openReview(withNode(b), withNode(a))
    expect(await onlyRow()).toEqual(['這一步', '修改', `這一步・${before}`, `這一步・${after}`])
  })

  it('兩份清單都讀不到、換了事件', async () => {
    const down = () => problem(500, 'INTERNAL_ERROR')
    openReview(
      withNode(wait({ event_filter: all(coupon) })),
      withNode(wait({ event_name: 'order_completed', event_filter: all(coupon) })),
      { 'GET /api/v1/fields': down, 'GET /api/v1/event-definitions': down },
    )
    const text = '最多 1 天，事件（名稱讀不到的事件），條件：（名稱讀不到的欄位）等於 X'
    expect((await onlyRow()).slice(2)).toEqual([`這一步・${text}`, `這一步・${text}${SAME}`])
    const box = document.querySelector('.rv-note')!
    expect(box.textContent).toContain('有些名稱現在讀不到。')
    expect(box.textContent).not.toContain('有些受眾現在讀不到')
    expect(screen.getAllByRole('button', { name: /重試/ })).toHaveLength(1)
  })

  it('第一次送審：受眾明細讀不到、清單讀得到，寫真的名稱', async () => {
    openReview(journey(audNode(), all(seg(SEG.active))), null, {
      [`GET /api/v1/audiences/${SEG.value}`]: () => problem(500, 'INTERNAL_ERROR'),
    })
    await waitFor(() => expect(flat(document.querySelector('main'))).toContain(`進入受眾「${NAME.value}」的客戶。`), { timeout: 10000 })
    // 第一次送審只有「節點｜v1（這次送審）」兩欄
    const after = (await rows()).map((r) => r[1])
    // 新增的節點另一行寫下一步（review-diff.md 3.2）
    expect(after).toContain(`進入受眾「${NAME.value}」時，1 天內再回來不算重新進入下一步：「等一下」`)
    expect(after).toContain(`在「${NAME.active}」裡（第 1 版）下一步是：「提醒信」否：「流程結束」`)
    expect(flat(document.querySelector('.rv-note'))).toContain('有些受眾現在讀不到')
    expect(flat(document.body)).not.toContain('名稱讀不到')
  })
})

/* ---------- 每種節點只改一個設定 ---------- */
/** 看得出 = 兩格寫法本身不同；寫不出 = 表上寫法沒有這個設定，接上「設定有改」 */
type Seen = '看得出' | '寫不出'
const ONE: [string, N, N, Seen][] = [
  // 事件入口
  ['事件入口・事件', source(), source({ event_name: 'order_completed' }), '看得出'],
  ['事件入口・有篩選時換事件', source({ event_filter: all(coupon) }), source({ event_name: 'order_completed', event_filter: all(coupon) }), '看得出'],
  ['事件入口・加篩選', source(), source({ event_filter: all(cart(500)) }), '看得出'],
  ['事件入口・拿掉篩選', source({ event_filter: all(cart(500)) }), source(), '看得出'],
  ['事件入口・篩選的值', source({ event_filter: all(cart(500)) }), source({ event_filter: all(cart(501)) }), '看得出'],
  ['事件入口・篩選的比較', source({ event_filter: all(cart(500)) }), source({ event_filter: all(leaf('properties.cart_total', 'GTE', 500)) }), '看得出'],
  ['事件入口・篩選的欄位', source({ event_filter: all(coupon) }), source({ event_filter: all(leaf('properties.utm_source', 'EQ', 'X')) }), '看得出'],
  ['事件入口・全部改任一', source({ event_filter: all(cart(500), gift) }), source({ event_filter: or(cart(500), gift) }), '看得出'],
  ['事件入口・加不是', source({ event_filter: all(gift) }), source({ event_filter: not(gift) }), '看得出'],
  ['事件入口・加限定受眾', source(), source({ profile_filter: seg(SEG.vip) }), '看得出'],
  ['事件入口・拿掉限定受眾', source({ profile_filter: seg(SEG.vip) }), source(), '看得出'],
  ['事件入口・換限定受眾', source({ profile_filter: seg(SEG.vip) }), source({ profile_filter: seg(SEG.active) }), '看得出'],
  ['事件入口・限定改排除', source({ profile_filter: seg(SEG.vip) }), source({ profile_filter: seg(SEG.vip, false) }), '看得出'],
  // 受眾入口
  ['受眾入口・受眾', aud(), aud({ segment_id: SEG.vip }), '看得出'],
  ['受眾入口・多久內再回來', aud(), aud({ debounce: 'PT2H' }), '看得出'],
  // 等待
  ['等待・時間', node('WaitDelayNode', { duration: 'PT1H' }), node('WaitDelayNode', { duration: 'PT2H' }), '看得出'],
  // 等事件
  ['等事件・事件', wait(), wait({ event_name: 'order_completed' }), '看得出'],
  ['等事件・有篩選時換事件', wait({ event_filter: all(coupon) }), wait({ event_name: 'order_completed', event_filter: all(coupon) }), '看得出'],
  ['等事件・等待上限', wait(), wait({ timeout: 'P2D' }), '看得出'],
  ['等事件・改成不逾時', wait(), wait({ timeout: null }), '看得出'],
  ['等事件・加篩選', wait(), wait({ event_filter: all(cart(500)) }), '看得出'],
  ['等事件・拿掉篩選', wait({ event_filter: all(cart(500)) }), wait(), '看得出'],
  ['等事件・篩選的值', wait({ event_filter: all(cart(500)) }), wait({ event_filter: all(cart(501)) }), '看得出'],
  ['等事件・兩項條件改一個值', wait({ event_filter: all(cart(500), gift) }), wait({ event_filter: all(cart(9), gift) }), '看得出'],
  // 條件
  ['條件・值', cond(all(tier())), cond(all(tier('silver'))), '看得出'],
  ['條件・比較', cond(all(tier())), cond(all(leaf('tier', 'NEQ', 'gold'))), '看得出'],
  ['條件・欄位', cond(all(tier())), cond(all(leaf('city', 'EQ', 'gold'))), '看得出'],
  ['條件・事件屬性的值', cond(all(trigger)), cond(all(leaf('trigger.properties.cart_total', 'GT', 501))), '看得出'],
  ['條件・清單的值', cond(all(leaf('city', 'IN', ['台北']))), cond(all(leaf('city', 'IN', ['台北', '高雄']))), '看得出'],
  ['條件・沒填改有填', cond(all(leaf('birthday', 'IS_NULL'))), cond(all(leaf('birthday', 'IS_NOT_NULL'))), '看得出'],
  ['條件・是改否', cond(all(leaf('vip', 'EQ', true))), cond(all(leaf('vip', 'EQ', false))), '看得出'],
  ['條件・全部改任一', cond(all(tier(), seg(SEG.vip))), cond(or(tier(), seg(SEG.vip))), '看得出'],
  ['條件・加不是', cond(all(tier())), cond(not(tier())), '看得出'],
  ['條件・多一項', cond(all(tier())), cond(all(tier(), seg(SEG.vip))), '看得出'],
  ['條件・換受眾', cond(all(seg(SEG.vip))), cond(all(seg(SEG.active))), '看得出'],
  ['條件・在改不在', cond(all(seg(SEG.vip))), cond(all(seg(SEG.vip, false))), '看得出'],
  ['條件・巢狀裡的值', cond(all(tier(), or(leaf('city', 'EQ', '台北')))), cond(all(tier(), or(leaf('city', 'EQ', '高雄')))), '看得出'],
  // A/B 分流
  ['A/B・組名', split(), split([variant('v1', '舊版', 50), V2]), '看得出'],
  ['A/B・比例', split(), split([variant('v1', '對照組', 30), variant('v2', '', 70)]), '看得出'],
  ['A/B・組數', split(), split([variant('v1', '對照組', 50), variant('v2', '', 25), variant('v3', '', 25)]), '看得出'],
  ['A/B・出口代碼', split(), split([V1, variant('v9', '', 50)]), '寫不出'],
  ['A/B・指定對照組', split(), split([variant('v1', '對照組', 50, { is_control: true }), V2]), '寫不出'],
  // 訊息
  ['訊息・範本', send(), send({ template_id: 'tpl2' }), '看得出'],
  ['訊息・管道', send(), send({ channel_id: 'b' }), '看得出'],
  ['訊息・類型', send(), send({ message_type: 'TRANSACTIONAL' }), '看得出'],
  // 達標、退出
  ['達標・目標', node('GoalNode', { goal_id: 'paid' }), node('GoalNode', { goal_id: 'signup' }), '看得出'],
  ['退出・原因', node('ExitNode', { reason: '不需要' }), node('ExitNode', { reason: '已完成' }), '看得出'],
]

describe('每種節點只改一個設定', () => {
  it.each(ONE)('%s', async (_t, a, b, seen) => {
    openReview(withNode(b), withNode(a))
    const [, change, before, after] = await onlyRow()
    expect(change).toBe('修改')
    if (seen === '寫不出') expect(after).toBe(`${before}${SAME}`)
    else {
      expect(after).not.toBe(before)
      expect(after).not.toContain(SAME)
    }
  })

  it('只改名稱：兩格名稱不同，不說寫出來一樣', async () => {
    openReview(withNode({ ...send(), name: '新名字' }), withNode(send()))
    expect(await onlyRow()).toEqual(['新名字', '修改', '這一步・行銷訊息，範本 tpl・管道 a', '新名字・行銷訊息，範本 tpl・管道 a'])
  })

  it('新增節點', async () => {
    openReview(withNode(cond(all(tier()))), withNode())
    expect(await onlyRow()).toEqual(['這一步', '新增', '—', '「會員分級」等於 gold'])
  })

  it('刪除節點', async () => {
    openReview(withNode(), withNode(wait({ event_filter: all(coupon) })))
    expect(await onlyRow()).toEqual(['這一步', '刪除', '最多 1 天，事件「放入購物車」，條件：「折扣代號」等於 X', '—'])
  })
})

/* ---------- 意思一樣的不列為修改 ---------- */
/** 第一格省略，第二格寫 null 或寫出預設值；兩個方向都比 */
const EQUAL: [string, N, N][] = [
  ['事件入口 event_filter：省略與 null', source(), source({ event_filter: null })],
  ['事件入口 profile_filter：省略與 null', source(), source({ profile_filter: null })],
  ['受眾入口 mode：省略與 ON_ENTER', aud({ mode: undefined }), aud()],
  ['受眾入口 debounce：省略與 P1D', aud({ debounce: undefined }), aud()],
  ['受眾入口 debounce：null 與 P1D', aud({ debounce: null }), aud()],
  ['等事件 timeout：省略與 null', node('WaitForEventNode', { event_name: EV }), wait({ timeout: null })],
  ['等事件 event_filter：省略與 null', wait(), wait({ event_filter: null })],
  ['A/B assignment_seed：省略與 STABLE', split(), split([V1, V2], { assignment_seed: 'STABLE' })],
  ['訊息 message_type：省略與 MARKETING', send(), send({ message_type: 'MARKETING' })],
  ['訊息 message_type：省略與 null', send(), send({ message_type: null })],
  ['名稱：空字串與沒有名稱', { ...send(), name: '' }, { ...send(), name: null }],
]

describe('意思一樣的不列為修改', () => {
  it.each(EQUAL.flatMap(([t, a, b]) => [[`${t}（前→後）`, a, b] as const, [`${t}（後→前）`, b, a] as const]))('%s', async (_t, a, b) => {
    openReview(withNode(b), withNode(a))
    await unchanged()
  })
})
