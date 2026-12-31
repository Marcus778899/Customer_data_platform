// @vitest-environment jsdom
/** A7-1～A7-3、A7-5、A15-2：數字格式錯、換事件被擋、試算空狀態、移除分組後的焦點。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DRAFT_PATH, and, backendFor, cleanup, def, deferred, draftBody, json, leaf, openEditor, openNode, openSheet, problem, ready,
  resetEnv, screen, select, teardown, userEvent, waitFor, within,
} from '../canvas-dictionary-ui/fixtures'
import { groups, splitDef } from '../canvas-card-ui/fixtures'
import { dictionaryRoutes, flat, richDictionary } from './fixtures'
import { review } from '../journey-review-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const LOSE = '改好之前不會存，離開這個面板要重填。'
const bad = (op: string) => `「${op}」要填數字，例如 500。不要加單位，1,000 請寫 1000。${LOSE}`
const badItem = (i: number, text: string) => `第 ${i} 項『${text}』不是數字。多個值用逗號分隔，1,000 請寫 1000。${LOSE}`

describe('A7-1 數字格式不對', () => {
  it.each([['GT', '大於'], ['GTE', '至少'], ['LT', '小於'], ['LTE', '至多'], ['EQ', '等於'], ['NEQ', '不等於']])('條件節點 %s', async (op, label) => {
    const s = await openSheet('cond', leaf('total_spent', op, 5))
    const box = () => within(s.row()).getByLabelText('值') as HTMLInputElement
    await waitFor(() => expect(box().value).toBe('5'))
    await userEvent.clear(box())
    await userEvent.type(box(), '1,000')
    await waitFor(() => expect(flat(s.panel)).toContain(bad(label)))
  })

  it('事件篩選', async () => {
    const s = await openSheet('filter', leaf('properties.cart_total', 'GT', 5))
    const box = () => within(s.row()).getByLabelText('值') as HTMLInputElement
    await waitFor(() => expect(box().value).toBe('5'))
    await userEvent.clear(box())
    await userEvent.type(box(), '500元')
    await waitFor(() => expect(flat(s.panel)).toContain(bad('大於')))
  })

  it('退出屬性', async () => {
    backendFor(def({ settings: { global_exit: { on_match: 'EXITED', conditions: [leaf('total_spent', 'GT', 5)] } } }))
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
    await ready(() => screen.getByRole('combobox', { name: '退出屬性 1' }), 3)
    const box = screen.getByLabelText('退出值 1')
    await userEvent.clear(box)
    await userEvent.type(box, '500元')
    await waitFor(() => expect(flat()).toContain(bad('大於')))
  })
})

describe('A7-2 多個值裡有一項不是數字', () => {
  it.each(['IN', 'NOT_IN'])('%s（未登記的數字欄位）', async (op) => {
    const s = await openSheet('cond', leaf('referrer', op, [1, 2]))
    const box = () => within(s.row()).getByLabelText('值') as HTMLInputElement
    await waitFor(() => expect(box().value).toContain('1'))
    await userEvent.clear(box())
    await userEvent.type(box(), '1, x')
    await waitFor(() => expect(flat(s.panel)).toContain(badItem(2, 'x')))
  })
})

describe('A7-3 欄位清單還沒回來，事件下拉停用', () => {
  const WAIT = '欄位清單載入好之後才能換事件，因為要先確認哪些條件還能用。'
  const filter = and(leaf('properties.cart_total', 'GT', 5))
  const held = (d: ReturnType<typeof def>, routes: Parameters<typeof backendFor>[1] = {}) => {
    const gate = deferred<Response>()
    const real = dictionaryRoutes(richDictionary())['GET /api/v1/fields']
    backendFor(d, { ...routes, routes: { 'GET /api/v1/fields': (c) => gate.promise.then(() => real(c)), ...routes.routes } })
    return () => gate.resolve(json({}))
  }
  const waitNode = (filtered: boolean) => {
    const d = def()
    if (filtered) d.nodes.find((n) => n.id === 'wait_ev')!.config.event_filter = and(leaf('properties.order_total', 'GT', 5))
    return d
  }

  it.each([
    ['進入條件：自己有事件篩選', def({ filter }), '進入點', '哪件事'],
    ['進入條件：條件節點引用事件屬性', def({ condition: and(leaf('trigger.properties.cart_total', 'GT', 5)) }), '進入點', '哪件事'],
    ['等事件：自己有事件篩選', waitNode(true), '等下單', '等這個事件'],
  ] as const)('%s：停用並說明；載入好後可換、說明消失', async (_t, d, node, label) => {
    const release = held(d)
    const panel = await openNode(node)
    const box = () => select(within(panel).getByRole('combobox', { name: label }))
    await waitFor(() => expect(box().disabled).toBe(true))
    expect(flat(panel)).toContain(WAIT)
    release()
    await waitFor(() => expect(box().disabled).toBe(false))
    expect(flat(panel)).not.toContain(WAIT)
  })

  it.each([
    ['進入條件', def(), '進入點', '哪件事'],
    ['等事件', waitNode(false), '等下單', '等這個事件'],
  ] as const)('%s沒有要確認的條件：不寫', async (_t, d, node, label) => {
    held(d)
    const panel = await openNode(node)
    expect(within(panel).getByRole('combobox', { name: label })).toBeTruthy()
    expect(flat(panel)).not.toContain(WAIT)
  })

  it('唯讀（送審中）：不寫', async () => {
    const d = def({ filter })
    held(d, { routes: { [`GET ${DRAFT_PATH}`]: () => json(draftBody({ definition: d, latest_review: review() })) } })
    const panel = await openNode('進入點')
    await waitFor(() => expect(flat()).toContain('草稿已鎖定'))
    expect(select(within(panel).getByRole('combobox', { name: '哪件事' })).disabled).toBe(true)
    expect(flat(panel)).not.toContain(WAIT)
  })

  it('清單載入失敗：既有的警告與重試還在', async () => {
    backendFor(def({ filter }), { routes: { 'GET /api/v1/fields': () => problem(500, 'INTERNAL_ERROR') } })
    const panel = await openNode('進入點')
    await waitFor(() => expect(flat(panel)).toContain('欄位選單載入失敗'), { timeout: 10000 })
    expect(within(panel).getAllByRole('button', { name: '重試' }).length).toBeGreaterThan(0)
  })
})

describe('A7-5 試算的空狀態', () => {
  const EMPTY = '先加入條件並填完，就能在這裡試算。'
  it.each([
    ['沒有條件', and()],
    ['只有沒填完的條件', and(leaf('tier', ''))],
    ['受眾還沒選', and({ type: 'segment', segment_id: '', is_member: true })],
  ])('%s', async (_t, condition) => {
    backendFor(def({ condition }))
    const panel = await openNode('分流判斷')
    expect(flat(panel)).toContain(EMPTY)
    expect(flat(panel)).not.toContain('先加入條件並選好欄位或受眾')
  })
})

describe('A15-2 移除分組後的焦點', () => {
  const CASES = [3, 4, 5, 10].flatMap((n) => [...new Set([0, Math.floor(n / 2), n - 1])].map((i) => [n, i] as const))
  it.each(CASES)('%i 組移除第 %i 組（從 0 起）', async (n, i) => {
    backendFor(splitDef(groups(n)))
    const panel = await openNode('分流測試')
    const removes = () => within(panel).queryAllByRole('button', { name: /^移除/ })
    expect(removes()).toHaveLength(n)
    removes()[i].focus()
    await userEvent.keyboard('{Enter}')
    const left = n - 1
    await waitFor(() => expect(removes()).toHaveLength(left > 2 ? left : 0))
    const want = () => (left > 2 ? removes()[Math.min(i, left - 1)] : within(panel).getByRole('button', { name: '新增分組' }))
    await waitFor(() => expect(document.activeElement, `焦點在 ${document.activeElement?.outerHTML.slice(0, 80)}`).toBe(want()))
  })
})
