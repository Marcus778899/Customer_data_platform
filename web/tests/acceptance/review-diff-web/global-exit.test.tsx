// @vitest-environment jsdom
/** 隨時退出（review-diff.md 2.3、2.4、3.4、3.6；review.md 6.3 第 1、5 列） */
import { describe, expect, it } from 'vitest'
import { ORDER, SAME, bold, expectNothing, leaf, line, lines, overview, rowOf, setup, show, table } from './fixtures'

setup()

type C = Record<string, unknown>
const ev = (event: string, on_match?: string, over: C = {}): C => ({ type: 'event', event, ...(on_match ? { on_match } : {}), ...over })
const at = (field: string, value: unknown, on_match?: string): C => ({ ...leaf(field, 'EQ', value), ...(on_match ? { on_match } : {}) })
const gx = (conditions: unknown, on_match?: string) => ({ global_exit: { conditions, ...(on_match ? { on_match } : {}) } })
const compare = (a: unknown, b: unknown) => show({ base: line({ settings: a }), draft: line({ settings: b }) })
const cellsOf = () => {
  expect(overview()).toEqual(['改了 1 項', '沒有改', '沒有改'])
  const r = rowOf('旅程設定', '隨時退出')
  return [r[1], r[2]] as const
}
const both = () => cellsOf().map(lines)

const A = '做了「完成訂單」：退出'
const A_GOAL = '做了「完成訂單」：視為達標'
const B = '做了「瀏覽商品」：退出'
const B_GOAL = '做了「瀏覽商品」：視為達標'
const P = '「會員分級」等於 gold：退出'
const Q = '「所在城市」等於 台北：退出'
const Q_GOAL = '「所在城市」等於 台北：視為達標'
const a = ev('order_completed')
const aGoal = ev('order_completed', 'GOAL_MET')
const b = ev('product_viewed')
const bGoal = ev('product_viewed', 'GOAL_MET')
const p = at('tier', 'gold')
const q = at('city', '台北')
const qGoal = at('city', '台北', 'GOAL_MET')
const odd = { type: 'mystery' }
const oddGoal = { type: 'mystery', on_match: 'GOAL_MET' }
const EXTRA = ev('cart_item_added')
const EXTRA_TEXT = '做了「放入購物車」：退出'

/* [情況, 兩條（原順序）, 兩條寫出來, 對調有沒有影響] */
const SWAPS: [string, [C, C], [string, string], boolean][] = [
  ['同一個事件、結果相同', [a, ev('order_completed', 'EXITED')], [A, A], false],
  ['同一個事件、結果不同', [a, aGoal], [A, A_GOAL], true],
  ['不同的事件、結果相同', [a, b], [A, B], false],
  ['不同的事件、結果不同', [a, bGoal], [A, B_GOAL], false],
  ['都是客戶屬性、結果相同', [p, q], [P, Q], false],
  ['都是客戶屬性、結果不同', [p, qGoal], [P, Q_GOAL], true],
  ['事件與屬性、結果相同', [a, q], [A, Q], false],
  ['事件與屬性、結果不同', [a, qGoal], [A, Q_GOAL], false],
  ['有不認得的、結果相同', [odd, a], ['（畫面無法編輯的條件）：退出', A], false],
  ['有不認得的、結果不同', [oddGoal, p], ['（畫面無法編輯的條件）：視為達標', P], false],
]

describe('對調', () => {
  it.each(SWAPS)('只對調：%s', async (_t, [x, y], [sx, sy], matters) => {
    await compare(gx([x, y]), gx([y, x]))
    if (!matters) return expectNothing()
    const [before, after] = cellsOf()
    expect(lines(before)).toEqual([sx, sy])
    expect(lines(after)).toEqual([sy, sx, ORDER])
    // 6.3 第 1 列：這一行加粗；對調的兩條本身配得到，不加粗
    expect(bold(before)).toEqual([])
    expect(bold(after)).toEqual([ORDER])
  })

  it.each(SWAPS)('對調又多一條：%s', async (_t, [x, y], [sx, sy], matters) => {
    await compare(gx([x, y]), gx([y, x, EXTRA]))
    const [before, after] = cellsOf()
    const swapped = x === y || sx === sy ? [sx, sy] : [sy, sx]
    expect(lines(before)).toEqual([sx, sy])
    expect(lines(after)).toEqual([...swapped, EXTRA_TEXT, ...(matters ? [ORDER] : [])])
    expect(bold(before)).toEqual([])
    expect(bold(after)).toEqual(matters ? [EXTRA_TEXT + ORDER] : [EXTRA_TEXT])
  })

  it.each(SWAPS)('對調又少一條：%s', async (_t, [x, y], [sx, sy], matters) => {
    await compare(gx([x, y, EXTRA]), gx([y, x]))
    const [before, after] = cellsOf()
    expect(lines(before)).toEqual([sx, sy, EXTRA_TEXT])
    expect(lines(after).includes(ORDER)).toBe(matters)
    expect(bold(before)).toEqual([EXTRA_TEXT])
    expect(bold(after)).toEqual(matters ? [ORDER] : [])
  })

  it('不相鄰的兩條前後對調也算', async () => {
    await compare(gx([a, q, aGoal]), gx([aGoal, q, a]))
    expect(lines(cellsOf()[1])).toEqual([A_GOAL, Q, A, ORDER])
  })
})

describe('其他', () => {
  it('多一條：只有多的那條加粗', async () => {
    await compare(gx([a]), gx([a, p]))
    const [before, after] = cellsOf()
    expect([lines(before), lines(after)]).toEqual([[A], [A, P]])
    expect([bold(before), bold(after)]).toEqual([[], [P]])
  })

  it('換一條：兩邊各自加粗', async () => {
    await compare(gx([a, p]), gx([a, q]))
    const [before, after] = cellsOf()
    expect([bold(before), bold(after)]).toEqual([[P], [Q]])
  })

  it('結果不同：兩邊都加粗', async () => {
    await compare(gx([a, b]), gx([aGoal, b]))
    const [before, after] = cellsOf()
    expect([bold(before), bold(after)]).toEqual([[A], [A_GOAL]])
  })

  it('一模一樣的兩條少一條', async () => {
    await compare(gx([a, a]), gx([a]))
    const [before, after] = cellsOf()
    expect(lines(before)).toEqual([A, A])
    expect(bold(before)).toEqual([A])
    expect(before.querySelectorAll('li')[0].querySelector('b')).toBeNull()
    expect(bold(after)).toEqual([])
  })

  it.each([
    ['新設', {}, gx([a, p]), [['沒有設定'], [A, P]]],
    ['全部拿掉', gx([a, p]), gx([]), [[A, P], ['沒有設定']]],
  ])('有一邊沒有設定（%s）：兩格整格加粗', async (_t, x, y, want) => {
    await compare(x, y)
    const [before, after] = cellsOf()
    expect([lines(before), lines(after)]).toEqual(want)
    expect(bold(before).join('')).toBe(want[0].join(''))
    expect(bold(after).join('')).toBe(want[1].join(''))
  })

  it.each([
    ['空清單與沒寫', gx([]), {}],
    ['null 與空清單', gx(null), gx([])],
    ['整組 null', { global_exit: null }, {}],
    ['沒有條件、只有 on_match', gx([], 'GOAL_MET'), {}],
    ['since 沒寫與 ENROLLMENT', gx([a]), gx([ev('order_completed', undefined, { since: 'ENROLLMENT' })])],
    ['寫出預設結果', gx([a]), gx([ev('order_completed', 'EXITED')], 'EXITED')],
    ['只改整組預設、每條都自己寫了', gx([aGoal], 'EXITED'), gx([aGoal], 'GOAL_MET')],
    ['自己寫與用整組的同一個結果', gx([a], 'GOAL_MET'), gx([aGoal])],
  ])('不算：%s', async (_t, x, y) => {
    await compare(x, y)
    expectNothing()
  })

  it('只改整組預設，有一條因此變了：算', async () => {
    await compare(gx([a, bGoal], 'EXITED'), gx([a, bGoal], 'GOAL_MET'))
    expect(both()).toEqual([[A, B_GOAL], [A_GOAL, B_GOAL]])
  })

  it('條件比意思不比字：500 → "500" 寫出來一樣，那一條接「設定有改…」且加粗；後面那句不加粗', async () => {
    const amount = (v: unknown) => at('total_spent', v)
    const T = '「累積消費」等於 500：退出'
    await compare(gx([a, amount(500)]), gx([a, amount('500')]))
    const [before, after] = cellsOf()
    expect(lines(after)).toEqual([A, `${T}${SAME}`])
    expect([bold(before), bold(after)]).toEqual([[T], [T]])
  })

  it('6.3 第 5 列：第 k 條對第 k 條，兩條都接', async () => {
    const amount = (v: unknown, on?: string) => at('total_spent', v, on)
    const T = '「累積消費」等於 500：退出'
    await compare(gx([amount(500), amount(500)]), gx([amount('500'), amount('500')]))
    expect(both()).toEqual([[T, T], [`${T}${SAME}`, `${T}${SAME}`]])
  })

  it('寫出來一樣的配完了：多出來的那條不接', async () => {
    const amount = (v: unknown) => at('total_spent', v)
    const T = '「累積消費」等於 500：退出'
    await compare(gx([amount(500)]), gx([amount('500'), amount('500')]))
    expect(both()).toEqual([[T], [`${T}${SAME}`, T]])
  })

  it('事件屬性的名稱：前用上一版的進入事件、後用這次的', async () => {
    const x = gx([at('trigger.properties.cart_total', 1)])
    const y = gx([at('trigger.properties.cart_total', 2)])
    const draft = line({ settings: y })
    draft.nodes[1].config = { event_name: 'product_viewed' }
    await show({ base: line({ settings: x }), draft })
    const r = rowOf('旅程設定', '隨時退出')
    expect([lines(r[1]), lines(r[2])]).toEqual([['「車內總額」等於 1：退出'], ['「瀏覽備註」等於 2：退出']])
  })
})

describe('2.4 上一版讀不懂的', () => {
  it.each([
    ['on_match 不認得', gx([ev('order_completed', 'PAUSE')]), A],
    ['整組 on_match 不認得', gx([a], 'PAUSE'), A],
    ['自己的不認得：不看整組的', gx([ev('order_completed', 'PAUSE')], 'GOAL_MET'), A],
    ['自己缺：用整組的', gx([a], 'GOAL_MET'), A_GOAL],
    ['兩層都缺', gx([a]), A],
  ])('%s', async (_t, x, text) => {
    await compare(x, gx([a, p]))
    expect(lines(rowOf('旅程設定', '隨時退出')[1])).toEqual([text])
  })

  it.each([
    ['conditions 是字串', gx('x')],
    ['conditions 是物件', gx({ type: 'event' })],
    ['global_exit 是字串', { global_exit: 'x' }],
    ['global_exit 是陣列', { global_exit: [a] }],
    ['清單裡都不是物件', gx([null, 1, 'x'])],
  ])('%s：當成沒有設定', async (_t, x) => {
    await compare(x, {})
    expectNothing()
  })

  it('清單裡不是物件的那一項略過', async () => {
    await compare(gx([null, a, 'x']), gx([a, p]))
    expect(lines(rowOf('旅程設定', '隨時退出')[1])).toEqual([A])
  })

  it('條件種類不認得：仍算一條', async () => {
    await compare(gx([oddGoal, {}]), gx([a]))
    expect(lines(rowOf('旅程設定', '隨時退出')[1])).toEqual(['（畫面無法編輯的條件）：視為達標', '（畫面無法編輯的條件）：退出'])
    expect(table('旅程設定')).toBeTruthy()
  })
})
