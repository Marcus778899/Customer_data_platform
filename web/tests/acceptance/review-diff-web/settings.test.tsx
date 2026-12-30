// @vitest-environment jsdom
/** 旅程設定表：名稱、描述、再次進入、達標事件（review-diff.md 2.3、2.4、3.4；review.md 6.3 第 3、7 列） */
import { describe, expect, it } from 'vitest'
import { SAME, card, captions, expectNothing, heading, line, overview, rowOf, says, setup, show, texts } from './fixtures'
import { screen } from './fixtures'

setup()

const AGAIN = '同一位客戶可以再次進入嗎？'
const compare = (a: unknown, b: unknown) => show({ base: line({ settings: a }), draft: line({ settings: b }) })
const rows = () => texts('旅程設定')
const one = (label: string) => {
  expect(overview()).toEqual(['改了 1 項', '沒有改', '沒有改'])
  expect(rows().map((r) => r[0])).toEqual([label])
  return rows()[0].slice(1)
}

describe('名稱、描述', () => {
  it('改名稱：表裡寫「X」，頁首維持現在上線的名稱', async () => {
    await show({ base: line(), draft: line({ name: '週年慶棄單挽回' }) })
    expect(one('旅程名稱')).toEqual(['「棄單挽回」', '「週年慶棄單挽回」'])
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('棄單挽回：審核 v4')
    expect(heading().textContent).toBe('跟 v3 比，這次改了什麼')
  })

  it('名稱只差前後空白：不算', async () => {
    await show({ base: line(), draft: line({ name: '  棄單挽回 ' }) })
    expectNothing()
  })

  const DESC: [string, unknown, unknown, string, string][] = [
    ['改了', '舊的', '新的', '舊的', '新的'],
    ['清空', '舊的', '', '舊的', '沒有填'],
    ['新填', null, '新的', '沒有填', '新的'],
    ['含換行', '第一行 第二行', '第一行\n第二行', '第一行 第二行', '第一行\n第二行'],
    ['全文不截斷', 'a', '很長的說明'.repeat(80), 'a', '很長的說明'.repeat(80)],
  ]
  it.each(DESC)('描述%s', async (_t, a, b, before, after) => {
    await show({ base: line({ description: a }), draft: line({ description: b }) })
    expect(one('描述')).toEqual([before, after])
    // 使用者自己寫的不包，保留原來的換行
    expect(rowOf('旅程設定', '描述')[2].querySelector('.rv-keep, .nw, b')).toBeNull()
  })

  it.each([
    ['前後空白', 'x', ' x\n'], ['null 與空字串', null, ''], ['沒寫與 null', undefined, null],
  ])('描述%s：不算', async (_t, a, b) => {
    await show({ base: line({ description: a }), draft: line({ description: b }) })
    expectNothing()
  })

  it('五項都改：固定順序，改了 5 項', async () => {
    const settings = (n: number) => ({
      reentry: { mode: n === 1 ? 'ONCE' : 'UNLIMITED' },
      goal: n === 1 ? undefined : { condition: { type: 'event', event: 'order_completed' } },
      global_exit: { conditions: n === 1 ? [] : [{ type: 'event', event: 'order_completed' }] },
    })
    await show({ base: line({ settings: settings(1) }), draft: line({ settings: settings(2), name: '新名', description: '新' }) })
    expect(rows().map((r) => r[0])).toEqual(['旅程名稱', AGAIN, '達標事件', '隨時退出', '描述'])
    expect(overview()?.[0]).toBe('改了 5 項')
    // 6.3 第 3 列
    expect([...rowOf('旅程設定', AGAIN)[0].querySelectorAll('.rv-keep')].map((e) => e.textContent)).toEqual(['再次進入嗎？'])
  })
})

/* ---------- 再次進入 ---------- */
const KEY = '$.trigger.properties.cart_id'
const MODES = {
  UNLIMITED: [{ mode: 'UNLIMITED' }, '不限制'],
  ONCE: [{ mode: 'ONCE' }, '每位客戶只進入一次'],
  DEDUP_KEY: [{ mode: 'DEDUP_KEY', dedup_key_path: KEY }, '同一筆購物車只進入一次，用「購物車編號」判斷'],
  COOLDOWN: [{ mode: 'COOLDOWN', cooldown: 'P30D' }, '隔一段時間才可再進入，上一次旅程結束後隔 30 天'],
  DEDUP_KEY_WITH_COOLDOWN: [{ mode: 'DEDUP_KEY_WITH_COOLDOWN', dedup_key_path: KEY, cooldown: 'P7D' }, '同一筆只進入一次，且要隔一段時間，用「購物車編號」判斷，上一次旅程結束後隔 7 天'],
} as const
type Mode = keyof typeof MODES
const PAIRS = (Object.keys(MODES) as Mode[]).flatMap((a) => (Object.keys(MODES) as Mode[]).filter((b) => b !== a).map((b) => [a, b] as const))
const re = (r: unknown) => ({ reentry: r })
const both = (over: Record<string, unknown> = {}) => re({ ...MODES.DEDUP_KEY_WITH_COOLDOWN[0], ...over })

describe('再次進入', () => {
  it.each(PAIRS)('%s → %s', async (a, b) => {
    await compare(re(MODES[a][0]), re(MODES[b][0]))
    expect(one(AGAIN)).toEqual([MODES[a][1], MODES[b][1]])
  })

  it('換間隔', async () => {
    await compare(both(), both({ cooldown: 'PT36H' }))
    expect(one(AGAIN)[1]).toBe('同一筆只進入一次，且要隔一段時間，用「購物車編號」判斷，上一次旅程結束後隔 1 天 12 小時')
  })

  it('換判斷欄位', async () => {
    await compare(both(), both({ dedup_key_path: '$.trigger.properties.coupon_code' }))
    expect(one(AGAIN)[1]).toContain('用「折扣代號」判斷')
  })

  it('兩個欄位同名：寫出來一樣，接「設定有改…」', async () => {
    await compare(both(), both({ dedup_key_path: '$.trigger.properties.cart_no' }))
    const [before, after] = one(AGAIN)
    expect(after).toBe(`${before}${SAME}`)
  })

  it.each([
    ['沒寫與 UNLIMITED', {}, re({ mode: 'UNLIMITED' })],
    ['null 與 UNLIMITED', re(null), re({ mode: 'UNLIMITED' })],
    ['mode null', re({ mode: null }), {}],
    ['一樣長的間隔', re({ mode: 'COOLDOWN', cooldown: 'P30D' }), re({ mode: 'COOLDOWN', cooldown: 'PT720H' })],
    ['ONCE 用不到的欄位留著', re({ mode: 'ONCE' }), re({ mode: 'ONCE', dedup_key_path: KEY, cooldown: 'P1D' })],
    ['DEDUP_KEY 用不到的間隔', re(MODES.DEDUP_KEY[0]), re({ ...MODES.DEDUP_KEY[0], cooldown: 'P9D' })],
    ['COOLDOWN 用不到的欄位', re(MODES.COOLDOWN[0]), re({ ...MODES.COOLDOWN[0], dedup_key_path: KEY })],
  ])('不算：%s', async (_t, a, b) => {
    await compare(a, b)
    expectNothing()
  })

  it.each([
    ['mode 不認得', re({ mode: 'SOMETIMES' }), '不限制'],
    ['reentry 是字串', re('ONCE'), '不限制'],
    ['settings 是 null', null, '不限制'],
    ['settings 是字串', 'x', '不限制'],
    ['要判斷欄位卻沒有', re({ mode: 'DEDUP_KEY' }), '不限制'],
    ['判斷欄位不是字串', re({ mode: 'DEDUP_KEY_WITH_COOLDOWN', dedup_key_path: 5, cooldown: 'P1D' }), '不限制'],
  ])('上一版 %s：當成不限制', async (_t, a, before) => {
    await compare(a, re({ mode: 'ONCE' }))
    expect(one(AGAIN)).toEqual([before, '每位客戶只進入一次'])
  })

  it.each([re({ mode: 'SOMETIMES' }), re('x'), re([]), null, 'x', re({ mode: 'DEDUP_KEY' })])('%j 跟沒寫比：不算', async (a) => {
    await compare(a, {})
    expectNothing()
  })

  it.each([
    [{ mode: 'COOLDOWN' }, '隔一段時間才可再進入'],
    [{ mode: 'DEDUP_KEY_WITH_COOLDOWN', dedup_key_path: KEY }, '同一筆只進入一次，且要隔一段時間，用「購物車編號」判斷'],
  ])('上一版要間隔卻沒有 %j：只寫前半句', async (a, before) => {
    await compare(re(a), {})
    expect(one(AGAIN)).toEqual([before, '不限制'])
  })
})

/* ---------- 達標事件 ---------- */
const goal = (event: string, window?: string, over: Record<string, unknown> = {}) => ({ goal: { condition: { type: 'event', event }, ...(window ? { window } : {}), ...over } })
describe('達標事件', () => {
  const DONE = '「完成訂單」'
  it.each([
    ['新設', {}, goal('order_completed'), '沒有設定', DONE],
    ['拿掉', goal('order_completed'), {}, DONE, '沒有設定'],
    ['換一個', goal('order_completed'), goal('product_viewed'), DONE, '「瀏覽商品」'],
    ['期限加上', goal('order_completed'), goal('order_completed', 'P7D'), DONE, `${DONE}，進入旅程後 7 天內才算`],
    ['期限拿掉', goal('order_completed', 'P7D'), goal('order_completed'), `${DONE}，進入旅程後 7 天內才算`, DONE],
    ['期限換', goal('order_completed', 'P7D'), goal('order_completed', 'PT36H'), `${DONE}，進入旅程後 7 天內才算`, `${DONE}，進入旅程後 1 天 12 小時內才算`],
    ['上一版 condition 不是事件', { goal: { condition: { type: 'attribute', field: 'tier' } } }, goal('order_completed'), '沒有設定', DONE],
    ['上一版 goal 是字串', { goal: 'paid' }, goal('order_completed'), '沒有設定', DONE],
    ['兩個事件同名', goal('paid_a'), goal('paid_b'), '「付款」', `「付款」${SAME}`],
  ])('%s', async (_t, a, b, before, after) => {
    await compare(a, b)
    expect(one('達標事件')).toEqual([before, after])
  })

  it.each([
    ['只剩 goal_id', {}, { goal: { goal_id: 'paid' } }],
    ['goal null 與沒寫', { goal: null }, {}],
    ['goal_id 換了', goal('order_completed', undefined, { goal_id: 'a' }), goal('order_completed', undefined, { goal_id: 'b' })],
    ['一樣長的期限', goal('order_completed', 'P7D'), goal('order_completed', 'PT168H')],
  ])('不算：%s', async (_t, a, b) => {
    await compare(a, b)
    expectNothing()
  })

  it('旅程設定表放最前面', async () => {
    await show({ base: line(), draft: line({ settings: goal('order_completed'), nodes: line().nodes.slice(0, 4) } as never) })
    expect(captions()).toEqual(['旅程設定', '節點'])
    expect(says()).toEqual([])
    expect(card().querySelector('dl')).toBeTruthy()
  })
})
