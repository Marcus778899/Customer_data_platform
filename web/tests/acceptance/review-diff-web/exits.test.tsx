// @vitest-environment jsdom
/** 下一步表（review-diff.md 2.2、3.3、第 6 節） */
import { describe, expect, it } from 'vitest'
import { add, def, expectNothing, heads, msg, nd, overview, patch, setup, show, table, texts, card, type Def, type N } from './fixtures'

setup()

/** 兩版都有的目標；「提醒信」「結束」各有兩張同名的 */
const TARGETS: N[] = [
  nd('t_a', 'SendMessageNode', msg(), {}, '提醒信'),
  nd('t_a2', 'SendMessageNode', msg(), {}, '提醒信'),
  nd('t_sms', 'SendMessageNode', msg(), {}, '簡訊通知'),
  nd('t_vip', 'SendMessageNode', msg(), {}, 'VIP 信'),
  nd('t_end', 'EndNode', {}, {}, '結束'),
  nd('t_end2', 'EndNode', {}, {}, '結束'),
]
const graph = (...x: N[]): Def =>
  def([
    nd('start', 'StartNode', {}, { next: 'src_1' }),
    nd('src_1', 'EventSourceNode', { event_name: 'cart_item_added' }, { next: 'x_1' }, '加入購物車'),
    ...x,
    ...TARGETS,
  ])
const x = (type: string, config: Record<string, unknown>, outputs: Record<string, unknown>) => nd('x_1', type, config, outputs, '這一步')
const send = (outputs: Record<string, unknown>) => x('SendMessageNode', msg(), outputs)
const wait = (next: unknown) => x('WaitDelayNode', { duration: 'PT1H' }, { next })
const waitEv = (timeout: string | null, outputs: Record<string, unknown>) => x('WaitForEventNode', { event_name: 'order_completed', timeout }, outputs)
const cond = (yes: string, no: string) => x('ConditionNode', { condition: { op: 'AND', children: [] } }, { yes, no })
const variant = (port: string, label: string) => ({ port, label, weight: 50 })
const split = (variants: unknown[], outputs: Record<string, unknown>) => x('SplitTestNode', { variants }, outputs)

const compare = (a: N, b: N) => show({ base: graph(a), draft: graph(b) })
const next = () => texts('下一步').map((r) => r.slice(1))
const FOLLOW = (name: string) => `沒有另外接，跟「送出後」一樣，走${name}`

describe('2.2 算不算換', () => {
  it('接 A → 接 A：不算；A 只改名稱也不算', async () => {
    const base = graph(wait('t_a'))
    await show({ base, draft: patch(base, 't_a', { name: '改過名的信' }) })
    expect(table('下一步')).toBeUndefined()
    expect(overview()).toEqual(['沒有改', '修改 1 個', '沒有改'])
  })

  it('沒接 → 沒接、「送出後」換了：只寫送出後', async () => {
    await compare(send({ sent: 't_a' }), send({ sent: 't_sms' }))
    expect(next()).toEqual([['送出後', '「提醒信」', '「簡訊通知」']])
    expect(overview()?.[2]).toBe('改了 1 處')
  })

  it('沒有這個情況 → 沒接（改成有期限但沒接）：不算', async () => {
    await compare(waitEv(null, { occurred: 't_a' }), waitEv('P1D', { occurred: 't_a' }))
    expect(table('下一步')).toBeUndefined()
    expect(overview()?.[2]).toBe('沒有改')
  })

  it('有這個情況 → 沒有（改成不逾時）：不算、不寫', async () => {
    await compare(waitEv('P1D', { occurred: 't_a', timeout: 't_end' }), waitEv(null, { occurred: 't_a' }))
    expect(table('下一步')).toBeUndefined()
  })

  it.each([
    ['沒寫', {}], ['null', { skipped: null }], ['空字串', { skipped: '' }], ['空陣列', { skipped: [] }],
  ])('沒接 ＝ %s', async (_t, empty) => {
    await compare(send({ sent: 't_a' }), send({ sent: 't_a', ...empty }))
    expectNothing()
  })

  it('字串 ＝ 只有一個的陣列', async () => {
    await compare(wait('t_a'), wait(['t_a']))
    expectNothing()
  })

  it('鍵的順序不算', async () => {
    await compare(cond('t_a', 't_end'), x('ConditionNode', { condition: { op: 'AND', children: [] } }, { no: 't_end', yes: 't_a' }))
    expectNothing()
  })

  it.each([
    ['不逾時還留著 timeout 連線', waitEv(null, { occurred: 't_a', timeout: 't_sms' }), waitEv(null, { occurred: 't_a' })],
    ['分流多出來的出口', split([variant('v1', 'A')], { v1: 't_a', v9: 't_sms' }), split([variant('v1', 'A')], { v1: 't_a' })],
    ['訊息節點的舊鍵', send({ sent: 't_a', next: 't_sms' }), send({ sent: 't_a', next: 't_end' })],
  ])('留在資料裡的舊連線不看：%s', async (_t, a, b) => {
    await compare(a, b)
    expectNothing()
  })

  it('開始節點接到哪些進入條件不寫', async () => {
    const two = (next: string[]) => add(graph(wait('t_a')), nd('src_2', 'EventSourceNode', { event_name: 'order_completed' }, { next: 'x_1' }, '下單'))
      .nodes.map((n) => (n.id === 'start' ? { ...n, outputs: { next } } : n))
    await show({ base: def(two(['src_1', 'src_2'])), draft: def(two(['src_2', 'src_1'])) })
    expectNothing()
  })
})

describe('3.3 怎麼寫', () => {
  const CASES: [string, N, N, string, string, string][] = [
    ['接 A → 接 B', wait('t_a'), wait('t_end'), '等完之後', '「提醒信」', '「結束」'],
    ['接 A → 接同名的 B', wait('t_a'), wait('t_a2'), '等完之後', '「提醒信」', '另一個「提醒信」'],
    ['沒接 → 接 B（被略過時）', send({ sent: 't_end' }), send({ sent: 't_end', skipped: 't_sms' }), '被略過時', FOLLOW('「結束」'), '「簡訊通知」'],
    ['沒接 → 接同名的另一個', send({ sent: 't_end' }), send({ sent: 't_end', skipped: 't_end2' }), '被略過時', FOLLOW('「結束」'), '另一個「結束」'],
    ['沒接 → 明接「送出後」那一個：會走到的是同一個，不加「另一個」', send({ sent: 't_end' }), send({ sent: 't_end', skipped: 't_end' }), '被略過時', FOLLOW('「結束」'), '「結束」'],
    ['接 A → 沒接', send({ sent: 't_end', skipped: 't_sms' }), send({ sent: 't_end' }), '被略過時', '「簡訊通知」', FOLLOW('「結束」')],
    ['接 A → 沒接，走到同名的另一個', send({ sent: 't_end2', skipped: 't_end' }), send({ sent: 't_end2' }), '被略過時', '「結束」', FOLLOW('另一個「結束」')],
    ['接 A → 沒接，本來就走同一個', send({ sent: 't_end', skipped: 't_end' }), send({ sent: 't_end' }), '被略過時', '「結束」', FOLLOW('「結束」')],
  ]
  it.each(CASES)('%s', async (_t, a, b, port, before, after) => {
    await compare(a, b)
    expect(texts('下一步')).toEqual([['這一步', port, before, after]])
    expect(overview()).toEqual(['沒有改', '沒有改', '改了 1 處'])
    expect(heads('下一步')).toEqual(['節點', '什麼情況', 'v3', 'v4（這次送審）'])
  })

  it('「走「X」」的 X 是同一版「送出後」接到的節點', async () => {
    await compare(send({ sent: 't_sms' }), send({ sent: 't_vip', skipped: 't_a' }))
    expect(next()).toEqual([['送出後', '「簡訊通知」', '「VIP 信」'], ['被略過時', FOLLOW('「簡訊通知」'), '「提醒信」']])
  })

  it('沒有這個情況 → 接 B：「這次才有」，一律不加「另一個」', async () => {
    await compare(waitEv(null, { occurred: 't_end' }), waitEv('P1D', { occurred: 't_end', timeout: 't_end2' }))
    expect(next()).toEqual([['逾時沒等到', '這次才有', '「結束」']])
    expect(overview()).toEqual(['沒有改', '修改 1 個', '改了 1 處'])
    expect([...card().querySelectorAll('.rv-say')].map((e) => e.textContent)).toContain('這次才有')
  })

  it('目標用各自那一版的名稱；節點欄用這次的名稱', async () => {
    const base = graph(wait('t_a'))
    const draft = patch(patch(patch(base, 'x_1', { name: '新的這一步', outputs: { next: 't_sms' } }), 't_sms', { name: '簡訊再提醒' }), 't_a', { name: '舊信改名' })
    await show({ base, draft })
    expect(texts('下一步')).toEqual([['新的這一步', '等完之後', '「提醒信」', '「簡訊再提醒」']])
  })

  it('對調「是」「否」算 2 處，照出口順序', async () => {
    await compare(cond('t_a', 't_end'), cond('t_end', 't_a'))
    expect(next()).toEqual([['是', '「提醒信」', '「結束」'], ['否', '「結束」', '「提醒信」']])
    expect(overview()?.[2]).toBe('改了 2 處')
  })

  it('等事件兩個出口名稱', async () => {
    await compare(waitEv('P1D', { occurred: 't_a', timeout: 't_end' }), waitEv('P1D', { timeout: 't_a', occurred: 't_end' }))
    expect(next().map((r) => r[0])).toEqual(['事件發生時', '逾時沒等到'])
  })

  it('A/B：用這次的組名原字；加的組「這次才有」；沒有組名寫第 N 組', async () => {
    await compare(
      split([variant('v1', '舊名'), variant('v2', '')], { v1: 't_a', v2: 't_a' }),
      split([variant('v1', 'B 組（八折）'), variant('v2', ''), variant('v3', '')], { v1: 't_sms', v2: 't_vip', v3: 't_end' }),
    )
    expect(next()).toEqual([
      ['B 組（八折）', '「提醒信」', '「簡訊通知」'],
      ['第 2 組', '「提醒信」', '「VIP 信」'],
      ['第 3 組', '這次才有', '「結束」'],
    ])
  })

  it('A/B 減組、只改組名：不寫', async () => {
    await compare(split([variant('v1', 'A'), variant('v2', 'B')], { v1: 't_a', v2: 't_sms' }), split([variant('v1', '改名')], { v1: 't_a' }))
    expect(table('下一步')).toBeUndefined()
  })

  it('照草稿的節點順序', async () => {
    const y = (to: string) => nd('y_1', 'MergeNode', {}, { next: to }, '會合')
    const base = graph(wait('t_a'), y('t_a'))
    const draft = graph(y('t_end'), wait('t_end'))
    await show({ base, draft })
    expect(texts('下一步').map((r) => r.slice(0, 2))).toEqual([['會合', '會合後'], ['這一步', '等完之後']])
  })
})

describe('種類互換（同 ID）', () => {
  it('出口變多', async () => {
    await compare(wait('t_a'), cond('t_a', 't_end'))
    expect(next()).toEqual([['是', '這次才有', '「提醒信」'], ['否', '這次才有', '「結束」']])
  })

  it('出口變少', async () => {
    await compare(cond('t_a', 't_end'), wait('t_a'))
    expect(next()).toEqual([['等完之後', '這次才有', '「提醒信」']])
  })

  it('一樣多、同一個出口代碼接同一個：不算', async () => {
    await compare(wait('t_a'), x('MergeNode', {}, { next: 't_a' }))
    expect(table('下一步')).toBeUndefined()
    expect(overview()?.[2]).toBe('沒有改')
  })

  it('一樣多、接到別的：寫這次的出口名稱', async () => {
    await compare(wait('t_a'), x('MergeNode', {}, { next: 't_end' }))
    expect(next()).toEqual([['會合後', '「提醒信」', '「結束」']])
  })

  it('換成開始節點：不看', async () => {
    await compare(wait('t_a'), x('StartNode', {}, { next: 't_end' }))
    expect(table('下一步')).toBeUndefined()
  })

  it('從開始節點換掉：照看', async () => {
    await compare(x('StartNode', {}, { next: 't_a' }), wait('t_end'))
    expect(next()).toEqual([['等完之後', '「提醒信」', '「結束」']])
  })
})
