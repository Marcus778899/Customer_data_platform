// @vitest-environment jsdom
/**
 * A7-4：換進入事件清掉其他節點、退出屬性的條件時，說得出清了哪些。
 * 畫面用 StrictMode 掛載（更新函式會執行兩次），數字仍要正確。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  and, backendFor, cleanup, def, leaf, openNode, ready, resetEnv, saveDraftNow, screen, select, selectNode, teardown, userEvent, waitFor, within,
  type Leaf,
} from '../canvas-dictionary-ui/fixtures'
import { nowrapTexts } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const T = (key: string) => `trigger.properties.${key}`
const L = {
  total: leaf(T('cart_total'), 'GT', 500), // 數字；完成訂單沒有、瀏覽商品是文字
  coupon: leaf(T('coupon_code'), 'EQ', 'A1'), // 完成訂單也有同型別；瀏覽商品沒有
  gift: leaf(T('gift'), 'EQ', true), // 兩個新事件都沒有
  nothing: leaf(T('gift'), ''), // 沒有值可清
  isNull: leaf(T('gift'), 'IS_NULL'), // 不用填值
  profile: leaf('total_spent', 'GT', 1),
}
type Key = keyof typeof L
/** 換到該事件後哪些列會被清（fields.md：同名、同型別、使用中才留得住） */
const CLEARED: Record<'order_completed' | 'product_viewed', Key[]> = {
  order_completed: ['total', 'gift'],
  product_viewed: ['total', 'coupon', 'gift'],
}
type Event = keyof typeof CLEARED
const EVENT_LABEL: Record<string, string> = { order_completed: '完成訂單', product_viewed: '瀏覽商品', cart_item_added: '放入購物車' }

interface Shape { conds: { id: string; name: string | null; keys: Key[] }[]; exit: Key[] }
const count = (keys: Key[], to: Event) => keys.filter((k) => CLEARED[to].includes(k)).length
function expected(shape: Shape, to: Event): string | null {
  const parts: [string, number][] = shape.conds
    .map((c): [string, number] => [`「${c.name ?? '條件'}」`, count(c.keys, to)])
    .filter(([, n]) => n > 0)
  const exit = count(shape.exit, to)
  if (exit) parts.push(['旅程設定的退出條件 ', exit])
  const total = parts.reduce((sum, [, n]) => sum + n, 0)
  if (!total) return null
  return `已清空 ${total} 項不適用新事件的條件。${parts.map(([who, n]) => `${who}${n} 項`).join('、')}。請重新填寫；換回原本的事件也不會恢復。`
}

function build(shape: Shape, filter?: Leaf) {
  const d = def({
    filter: filter ? and(filter) : undefined,
    settings: shape.exit.length ? { global_exit: { on_match: 'EXITED', conditions: shape.exit.map((k) => L[k]) } } : {},
  })
  const at = d.nodes.findIndex((n) => n.id === 'cond_1')
  d.nodes.splice(at, 1, ...shape.conds.map((c, i) => ({
    id: c.id, type: 'ConditionNode', name: c.name, config: { condition: and(...c.keys.map((k) => L[k])) },
    outputs: { yes: shape.conds[i + 1]?.id ?? 'end_1', no: 'end_1' },
  })))
  if (!shape.conds.length) d.nodes.find((n) => n.id === 'wait_ev')!.outputs = { occurred: 'end_1', timeout: 'end_1' }
  return d
}

const statuses = (panel: HTMLElement) => within(panel).queryAllByRole('status').filter((s) => s.textContent?.includes('已清空'))
const eventBox = (panel: HTMLElement) => select(within(panel).getByRole('combobox', { name: '哪件事' }))
async function openEntry(d: ReturnType<typeof def>) {
  backendFor(d)
  const panel = await openNode('進入點')
  await ready(() => eventBox(panel))
  return panel
}
const change = (panel: HTMLElement, to: string) => userEvent.selectOptions(eventBox(panel), to)
function expectHint(panel: HTMLElement, want: string | null) {
  const got = statuses(panel)
  if (!want) return expect(got.map((s) => s.textContent)).toEqual([])
  expect(got.map((s) => s.textContent)).toEqual([want])
}

const one = (keys: Key[]): Shape['conds'] => [{ id: 'cond_1', name: '分流判斷', keys }]
const SHAPES: [string, Shape][] = [
  ['只有一個節點', { conds: one(['total']), exit: [] }],
  ['只有退出條件', { conds: [], exit: ['total'] }],
  ['節點兩項＋退出一項', { conds: one(['total', 'gift', 'coupon']), exit: ['total'] }],
  ['兩個節點（一個沒有名稱）＋退出兩項', {
    conds: [{ id: 'cond_1', name: '是大單嗎？', keys: ['total', 'coupon'] }, { id: 'cond_2', name: null, keys: ['gift', 'profile'] }],
    exit: ['coupon', 'gift'],
  }],
  ['兩個節點、其中一個沒有要清的', {
    conds: [{ id: 'cond_1', name: '只看客戶', keys: ['profile'] }, { id: 'cond_2', name: '看包裝', keys: ['gift'] }],
    exit: [],
  }],
  ['只有留得住的與沒有值可清的', { conds: one(['coupon', 'nothing', 'isNull', 'profile']), exit: ['nothing'] }],
  ['沒有任何事件屬性條件', { conds: one(['profile']), exit: ['profile'] }],
]
const CASES = SHAPES.flatMap(([title, shape]) => (Object.keys(CLEARED) as Event[]).map((to) => [title, EVENT_LABEL[to], shape, to] as const))

describe('換進入事件', () => {
  it.each(CASES)('%s → %s', async (_t, _l, shape, to) => {
    const panel = await openEntry(build(shape))
    await change(panel, to)
    await waitFor(() => expect(eventBox(panel).value).toBe(to))
    expectHint(panel, expected(shape, to))
  })

  it('自己的事件篩選看得到，不算進來', async () => {
    const shape: Shape = { conds: [], exit: [] }
    const panel = await openEntry(build(shape, leaf('properties.cart_total', 'GT', 1)))
    await change(panel, 'order_completed')
    await waitFor(() => expect(eventBox(panel).value).toBe('order_completed'))
    expectHint(panel, null)
  })

  it('自己的篩選加上別的節點：只數別的', async () => {
    const shape: Shape = { conds: one(['gift']), exit: [] }
    const panel = await openEntry(build(shape, leaf('properties.cart_total', 'GT', 1)))
    await change(panel, 'order_completed')
    await waitFor(() => expectHint(panel, expected(shape, 'order_completed')))
  })

  it('版面：第一句是醒目字、節點與退出的「N 項」不斷行', async () => {
    const shape: Shape = { conds: one(['total', 'gift']), exit: ['total'] }
    const panel = await openEntry(build(shape))
    await change(panel, 'order_completed')
    await waitFor(() => expect(statuses(panel)).toHaveLength(1))
    const hint = statuses(panel)[0]
    expect(hint.tagName).toBe('P')
    expect(hint.classList.contains('hint')).toBe(true)
    expect([...hint.querySelectorAll('b.warn-text')].map((b) => b.textContent)).toEqual(['已清空 3 項不適用新事件的條件。'])
    expect(nowrapTexts(hint).filter((t) => t !== '3 項')).toEqual(['2 項', '1 項'])
  })
})

/** 期望值函式的依據：草稿裡實際被清掉的列數（現有行為，不因這張單改變） */
describe('清掉的項數與存下的草稿一致', () => {
  it.each(CASES)('%s → %s', async (_t, _l, shape, to) => {
    const d = build(shape)
    const ed = backendFor(d)
    const panel = await openNode('進入點')
    await ready(() => eventBox(panel))
    await change(panel, to)
    await waitFor(() => expect(eventBox(panel).value).toBe(to))
    await saveDraftNow()
    await waitFor(() => expect(ed.state.definition.nodes.find((n) => n.id === 'src_1')!.config.event_name).toBe(to))
    const saved = ed.state.definition
    const operators = [
      ...shape.conds.map((c) => (saved.nodes.find((n) => n.id === c.id)!.config.condition as { children: Leaf[] }).children),
      ...(shape.exit.length ? [(saved.settings.global_exit as { conditions: Leaf[] }).conditions] : []),
    ].flat()
    const keys = [...shape.conds.flatMap((c) => c.keys), ...shape.exit]
    const lost = keys.filter((k, i) => L[k].operator !== '' && operators[i].operator === '')
    expect(lost).toEqual(keys.filter((k) => CLEARED[to].includes(k)))
  })
})

describe('說明留到下一次換事件或關閉面板', () => {
  const shape: Shape = { conds: one(['total', 'coupon']), exit: [] }

  it('改別的欄位還在', async () => {
    const panel = await openEntry(build(shape))
    await change(panel, 'order_completed')
    await waitFor(() => expectHint(panel, expected(shape, 'order_completed')))
    await userEvent.type(within(panel).getByRole('textbox', { name: '名稱' }), '改')
    expectHint(panel, expected(shape, 'order_completed'))
  })

  it('換回原本的事件：沒有東西可清，說明消失', async () => {
    const panel = await openEntry(build(shape))
    await change(panel, 'order_completed')
    await waitFor(() => expect(statuses(panel)).toHaveLength(1))
    // 完成訂單留下的折扣代號，換回購物車仍有同型別的屬性
    await change(panel, 'cart_item_added')
    await waitFor(() => expect(statuses(panel)).toEqual([]))
  })

  it('再換一次：只說這一次清掉的', async () => {
    const panel = await openEntry(build(shape))
    await change(panel, 'order_completed')
    await waitFor(() => expectHint(panel, expected(shape, 'order_completed')))
    await change(panel, 'product_viewed')
    await waitFor(() => expectHint(panel, expected({ conds: one(['coupon']), exit: [] }, 'product_viewed')))
  })

  it('換到別的節點再回來：不見了', async () => {
    const panel = await openEntry(build(shape))
    await change(panel, 'order_completed')
    await waitFor(() => expect(statuses(panel)).toHaveLength(1))
    await selectNode('分流判斷')
    await selectNode('進入點')
    const again = screen.getByRole('complementary', { name: /進入點/ })
    expect(statuses(again)).toEqual([])
  })
})
