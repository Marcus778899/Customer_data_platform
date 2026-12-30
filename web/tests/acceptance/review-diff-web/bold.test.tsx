// @vitest-environment jsdom
/** 不同的那一段加粗、不拆開的包法（review-diff.md 3.6、第 6 節；review.md 6.3 第 6 列）。退出條件在 global-exit.test.tsx */
import { describe, expect, it } from 'vitest'
import { NAME, SEG, add, all, bold, boldIn, leaf, line, msg, nd, patch, problem, rowOf, seg, setup, show, type N, type Open } from './fixtures'

setup()

const x = (type: string, config: Record<string, unknown>, name = '這一步') => nd('x_1', type, config, {}, name)
/** 回傳 [之前那格的粗體, 這次那格的粗體] */
async function marks(a: N, b: N, extra: Partial<Open> = {}) {
  await show({ base: add(line(), a), draft: add(line(), b), ...extra })
  const r = rowOf('節點', b.name!)
  expect(bold(r[0])).toEqual([])
  return [bold(r[2]), bold(r[3])]
}
const PINS = { [SEG.value]: 3, [SEG.vip]: 2 }
const pinned = { pins: PINS, basePins: PINS }
const EV = 'cart_item_added'
const total = (v: unknown) => all(leaf('properties.cart_total', 'GT', v))
const source = (over: Record<string, unknown> = {}) => x('EventSourceNode', { event_name: EV, ...over })
const wait = (over: Record<string, unknown> = {}) => x('WaitForEventNode', { event_name: EV, timeout: 'P1D', ...over })
const g = (port: string, label: string, weight: number) => ({ port, label, weight })
const split = (...v: unknown[]) => x('SplitTestNode', { variants: v })

describe('一段一段比', () => {
  const vip = `只限「${NAME.vip}」（第 2 版）`
  const audienceIn = `進入受眾「${NAME.value}」時（第 3 版）`
  const CASES: [string, N, N, string[], string[]][] = [
    ['事件入口・換事件', source(), source({ event_name: 'order_completed' }), ['事件「放入購物車」'], ['事件「完成訂單」']],
    ['事件入口・條件的值', source({ event_filter: total(500) }), source({ event_filter: total(600) }), ['條件：「車內總額」大於 500'], ['條件：「車內總額」大於 600']],
    ['事件入口・加限定受眾', source(), source({ profile_filter: seg(SEG.vip) }), [], [vip]],
    ['受眾入口・間隔', x('AudienceSourceNode', { segment_id: SEG.value }), x('AudienceSourceNode', { segment_id: SEG.value, debounce: 'P30D' }), ['1 天內再回來不算重新進入'], ['30 天內再回來不算重新進入']],
    ['受眾入口・受眾', x('AudienceSourceNode', { segment_id: SEG.value }), x('AudienceSourceNode', { segment_id: SEG.vip }), [audienceIn], [`進入受眾「${NAME.vip}」時（第 2 版）`]],
    ['等待', x('WaitDelayNode', { duration: 'P1D' }), x('WaitDelayNode', { duration: 'P2D' }), ['等 1 天'], ['等 2 天']],
    ['等事件・上限', wait(), wait({ timeout: 'P2D' }), ['最多 1 天'], ['最多 2 天']],
    ['等事件・不逾時', wait(), wait({ timeout: null }), ['最多 1 天'], ['不設時限']],
    ['等事件・事件', wait(), wait({ event_name: 'order_completed' }), ['事件「放入購物車」'], ['事件「完成訂單」']],
    ['等事件・加條件', wait(), wait({ event_filter: total(1) }), [], ['條件：「車內總額」大於 1']],
    ['條件・整句是一段', x('ConditionNode', { condition: all(leaf('tier', 'EQ', 'a'), leaf('city', 'EQ', 'b')) }), x('ConditionNode', { condition: all(leaf('tier', 'EQ', 'a'), leaf('city', 'EQ', 'c')) }),
      ['「會員分級」等於 a 且 「所在城市」等於 b'], ['「會員分級」等於 a 且 「所在城市」等於 c']],
    ['條件・值裡有「・」「，」不被切開', x('ConditionNode', { condition: all(leaf('city', 'EQ', '甲・乙，丙')) }), x('ConditionNode', { condition: all(leaf('city', 'EQ', '甲・乙，丁')) }),
      ['「所在城市」等於 甲・乙，丙'], ['「所在城市」等於 甲・乙，丁']],
    ['A/B・改比例：只有那兩組', split(g('v1', 'A 組', 50), g('v2', 'B 組', 50)), split(g('v1', 'A 組', 10), g('v2', 'B 組', 90)), ['A 組 50%', 'B 組 50%'], ['A 組 10%', 'B 組 90%']],
    ['A/B・加一組', split(g('v1', 'A 組', 50), g('v2', 'B 組', 50)), split(g('v1', 'A 組', 50), g('v2', 'B 組', 25), g('v3', 'C 組', 25)), ['2 組', 'B 組 50%'], ['3 組', 'B 組 25%', 'C 組 25%']],
    ['A/B・只換先後：名稱以外每一段', split(g('v1', 'A 組', 40), g('v2', 'B 組', 60)), split(g('v2', 'B 組', 60), g('v1', 'A 組', 40)), ['2 組', 'A 組 40%', 'B 組 60%'], ['2 組', 'B 組 60%', 'A 組 40%']],
    ['A/B・組名裡有「・」「，」', split(g('v1', '甲・乙，丙', 100)), split(g('v1', '甲・乙，丁', 100)), ['甲・乙，丙 100%'], ['甲・乙，丁 100%']],
    ['同樣的字兩段：只有配不到的那一段', split(g('v1', 'A', 50), g('v2', 'A', 50)), split(g('v1', 'A', 50), g('v2', 'A', 40)), ['A 50%'], ['A 40%']],
    ['訊息・類型', x('SendMessageNode', msg()), x('SendMessageNode', msg({ message_type: 'TRANSACTIONAL' })), ['行銷訊息'], ['交易通知']],
    ['訊息・範本', x('SendMessageNode', msg()), x('SendMessageNode', msg({ template_id: 'tpl2' })), ['範本 tpl'], ['範本 tpl2']],
    ['訊息・管道', x('SendMessageNode', msg()), x('SendMessageNode', msg({ channel_id: 'b' })), ['管道 a'], ['管道 b']],
    ['達標・目標', x('GoalNode', { goal_id: 'a' }), x('GoalNode', { goal_id: 'b' }), ['目標 a'], ['目標 b']],
    ['名稱只跟名稱比', x('EndNode', {}, '甲・舊'), x('EndNode', {}, '甲・新'), ['甲・舊'], ['甲・新']],
    ['名稱剛好跟別段的字一樣', x('WaitDelayNode', { duration: 'P1D' }, '等 1 天'), x('WaitDelayNode', { duration: 'P1D' }, '新名'), ['等 1 天'], ['新名']],
    ['種類換了（中間沒有標點，兩段粗體相連）', x('EndNode', {}), x('MergeNode', {}), ['「結束」節點：旅程到這裡結束'], ['「合流」節點：兩條路在此會合']],
    ['兩格的字一樣：都不加粗', x('ExitNode', { reason: 'a', note: 1 }), x('ExitNode', { reason: 'a', note: 2 }), [], []],
    ['500 → "500"：後面那句也不加粗', x('ConditionNode', { condition: all(leaf('total_spent', 'GT', 500)) }), x('ConditionNode', { condition: all(leaf('total_spent', 'GT', '500')) }), [], []],
  ]
  it.each(CASES)('%s', async (_t, a, b, before, after) => {
    expect(await marks(a, b, pinned)).toEqual([before, after])
  })

  it('種類換了：段落間的「・」不加粗', async () => {
    const [before] = await marks(x('EndNode', {}), x('MergeNode', {}))
    expect(before.join('')).not.toContain('・')
  })

  it('只換受眾版本：帶版本的那一段', async () => {
    const n = x('AudienceSourceNode', { segment_id: SEG.value })
    expect(await marks(n, n, { basePins: { [SEG.value]: 1 }, pins: { [SEG.value]: 3 } })).toEqual([
      [`進入受眾「${NAME.value}」時（第 1 版）`], [audienceIn],
    ])
  })

  it('6.3 第 6 列：只改名稱、受眾讀不到，比對時不看版本號；只有名稱加粗', async () => {
    const n = (name: string) => x('ConditionNode', { condition: all(seg(SEG.vip)) }, name)
    const out = await marks(n('舊名'), n('新名'), {
      basePins: { [SEG.vip]: 2 }, routes: { [`GET /api/v1/audiences/${SEG.vip}`]: () => problem(500, 'INTERNAL_ERROR') },
    })
    expect(out).toEqual([['舊名'], ['新名']])
    expect(rowOf('節點', '新名')[2].textContent).toBe(`舊名・在「${NAME.vip}」裡（第 2 版）`)
    expect(rowOf('節點', '新名')[3].textContent).toBe(`新名・在「${NAME.vip}」裡`)
  })
})

describe('不加粗的地方', () => {
  it('新增、刪除的列；旅程名稱、描述；下一步表', async () => {
    const draft = patch(add(line({ name: '新名', description: '新' }), x('WaitDelayNode', { duration: 'P1D' })), 'wait_1', { outputs: { next: 'end_1' } })
    await show({ base: add(line(), nd('y_1', 'WaitDelayNode', { duration: 'P2D' }, {}, '要刪的')), draft })
    for (const caption of ['旅程設定', '節點', '下一步']) expect(boldIn(caption)).toEqual([])
    expect(rowOf('旅程設定', '旅程名稱')).toBeTruthy()
    expect(rowOf('節點', '要刪的')).toBeTruthy()
  })
})

describe('旅程設定', () => {
  const KEY = '$.trigger.properties.cart_id'
  const both = (cooldown: string) => ({ mode: 'DEDUP_KEY_WITH_COOLDOWN', dedup_key_path: KEY, cooldown })
  async function setting(label: string, a: unknown, b: unknown) {
    await show({ base: line({ settings: a }), draft: line({ settings: b }) })
    const r = rowOf('旅程設定', label)
    return [bold(r[1]), bold(r[2])]
  }
  const AGAIN = '同一位客戶可以再次進入嗎？'
  const tail = (n: number) => `上一次旅程結束後隔 ${n} 天`
  const goal = (window?: string) => ({ goal: { condition: { type: 'event', event: 'order_completed' }, window } })

  it.each([
    ['只改間隔', AGAIN, { reentry: both('P7D') }, { reentry: both('P9D') }, [tail(7)], [tail(9)]],
    ['判斷欄位相同不加粗', AGAIN, { reentry: { mode: 'DEDUP_KEY', dedup_key_path: KEY } }, { reentry: both('P7D') },
      ['同一筆購物車只進入一次'], ['同一筆只進入一次，且要隔一段時間', tail(7)]],
    ['前半句有「，」也是一段', AGAIN, { reentry: { mode: 'ONCE' } }, { reentry: both('P7D') },
      ['每位客戶只進入一次'], ['同一筆只進入一次，且要隔一段時間', '用「購物車編號」判斷', tail(7)]],
    ['不限制', AGAIN, {}, { reentry: { mode: 'ONCE' } }, ['不限制'], ['每位客戶只進入一次']],
    ['達標加期限', '達標事件', goal(), goal('P7D'), [], ['進入旅程後 7 天內才算']],
    ['達標新設', '達標事件', {}, goal(), ['沒有設定'], ['「完成訂單」']],
  ])('%s', async (_t, label, a, b, before, after) => {
    expect(await setting(label, a, b)).toEqual([before, after])
  })
})

describe('第一次送審', () => {
  it('不加粗', async () => {
    await show({ base: null, draft: line({ settings: { reentry: { mode: 'ONCE' } } }) })
    for (const caption of ['旅程設定', '節點（5 個）']) expect(boldIn(caption)).toEqual([])
  })
})

describe('不拆開的（第 6 節）', () => {
  const kept = (el: Element, cls: string) => [...el.querySelectorAll(`.${cls}`)].map((e) => e.textContent)

  it('數字和單位 .nw；名稱、範本、管道、A/B 一組 .rv-keep（連同後面的標點）', async () => {
    const a = add(line(), x('SplitTestNode', { variants: [g('v1', 'A 組', 50), g('v2', 'B 組', 50)] }, '分流'),
      nd('w', 'WaitForEventNode', { event_name: EV, timeout: 'P1D' }, {}, '等事件甲'), nd('s', 'SendMessageNode', msg(), {}, '信'))
    const b = patch(patch(patch(a, 'x_1', { config: { variants: [g('v1', 'A 組', 10), g('v2', 'B 組', 90)] } }), 'w', { config: { event_name: 'order_completed', timeout: 'P2D' } }),
      's', { config: msg({ channel_id: 'b' }) })
    await show({ base: a, draft: b })
    const w = rowOf('節點', '等事件甲')[3]
    expect(kept(w, 'nw')).toContain('2 天')
    expect(kept(w, 'rv-keep')).toContain('「完成訂單」')
    expect(kept(rowOf('節點', '信')[3], 'rv-keep')).toEqual(expect.arrayContaining(['範本 tpl・', '管道 b']))
    expect(kept(rowOf('節點', '分流')[3], 'rv-keep')).toEqual(expect.arrayContaining(['A 組 10%、', 'B 組 90%']))
  })

  it('用 X 判斷整段、「」名稱後面的標點一起包', async () => {
    const settings = (cooldown: string, event: string) => ({
      reentry: { mode: 'DEDUP_KEY_WITH_COOLDOWN', dedup_key_path: '$.trigger.properties.cart_id', cooldown },
      global_exit: { conditions: [{ type: 'event', event }] },
    })
    await show({ base: line({ settings: settings('P7D', 'order_completed') }), draft: line({ settings: settings('P30D', 'product_viewed') }) })
    expect(kept(rowOf('旅程設定', '同一位客戶可以再次進入嗎？')[2], 'rv-keep')).toContain('用「購物車編號」判斷，')
    expect(kept(rowOf('旅程設定', '同一位客戶可以再次進入嗎？')[2], 'nw')).toContain('30 天')
    expect(kept(rowOf('旅程設定', '隨時退出')[2], 'rv-keep')).toContain('「瀏覽商品」：')
  })
})
