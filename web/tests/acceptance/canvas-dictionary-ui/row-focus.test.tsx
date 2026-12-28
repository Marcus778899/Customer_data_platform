// @vitest-environment jsdom
/**
 * qa 第 2 輪 FAIL 的回歸（仲裁 canvas-dictionary-ui.ruling.md「焦點規則」）：用鍵盤按「移除」後，焦點不掉到 body。
 * 移除第一、中間列 → 遞補上來的那一列；最後一列 → 上一列；唯一一列 → 該清單的加入鈕。
 * 「落在那一列」＝該列 DOM 順序第一個沒停用的 select、input 或 button。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  and, backendFor, cleanup, def, leaf, openEditor, openNode, problem, ready, resetEnv, rowsIn, screen, select,
  teardown, userEvent, waitFor, within, NODE_OF, REFS, type Leaf, type Surface,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const REMOVE = '移除這個條件'
const REMOVE_EXIT = '移除這個退出條件'
const FIELDS_DOWN = { routes: { 'GET /api/v1/fields': () => problem(500, 'INTERNAL_ERROR') } }
// 受眾列自 canvas-audience-ui 起可編輯；不支援的條件改用行為葉節點
const UNSUPPORTED = { type: 'behavior', event: 'order_completed' }

const describeEl = (el: Element | null) =>
  !el || el === document.body
    ? 'body'
    : `${el.tagName.toLowerCase()}「${el.getAttribute('aria-label') ?? (el instanceof HTMLButtonElement ? el.textContent?.trim() : (el as HTMLInputElement).labels?.[0]?.textContent?.trim()) ?? ''}」${el instanceof HTMLSelectElement ? `=${el.value}` : ''}`

/** target 每次重找：移除後的重畫可能換掉元素 */
const expectFocus = (target: () => Element) =>
  waitFor(() => {
    const want = target()
    expect(document.activeElement === want, `焦點在 ${describeEl(document.activeElement)}，應在 ${describeEl(want)}`).toBe(true)
  })

async function pressEnterOn(button: HTMLElement) {
  button.focus()
  expect(document.activeElement).toBe(button)
  await userEvent.keyboard('{Enter}')
}

const firstEnabled = (row: Element) => {
  const hit = [...row.querySelectorAll<HTMLSelectElement | HTMLInputElement | HTMLButtonElement>('select, input, button')].find((el) => !el.matches(':disabled'))
  expect(hit, '這一列沒有可操作的控制項').toBeTruthy()
  return hit!
}

async function openRows(surface: Surface, children: unknown[], extra: Parameters<typeof backendFor>[1] = {}) {
  backendFor(surface === 'filter' ? def({ filter: and(...children) }) : def({ condition: and(...children) }), extra)
  return openNode(NODE_OF[surface])
}
/** 根清單的第 i 列（屬性條件、群組、不支援的條件都算一列）；群組的切換鈕名稱兩處不同 */
const itemsOf = (panel: HTMLElement) => {
  const seg = within(panel).getAllByRole('group', { name: /^(符合方式|組合方式)$/ })[0]
  const list = seg.parentElement!.querySelector('ul')!
  return [...list.children] as HTMLElement[]
}
const loaded = async (panel: HTMLElement) => {
  await waitFor(() => expect(rowsIn(panel).length).toBeGreaterThan(0))
  await ready(() => within(rowsIn(panel)[0]).getByLabelText('欄位'), 3)
}
const fieldOf = (row: HTMLElement) => within(row).getByLabelText('欄位')

describe.each([
  ['條件節點', 'cond'],
  ['事件篩選', 'filter'],
] as const)('%s：移除一列後的焦點', (_name, surface) => {
  const R = REFS[surface]
  const three: Leaf[] = [leaf(R.STRING, 'EQ', 'a'), leaf(R.STRING2, 'EQ', 'b'), leaf(R.NUMBER, 'GT', 1)]

  it.each([
    ['第一列 → 遞補上來的原第 2 列', 0, 0, R.STRING2],
    ['中間列 → 遞補上來的下一列', 1, 1, R.NUMBER],
    ['最後一列 → 上一列', 2, 1, R.STRING2],
  ])('移除%s', async (_t, removed, landing, ref) => {
    const panel = await openRows(surface, three)
    await loaded(panel)
    await pressEnterOn(within(rowsIn(panel)[removed]).getByRole('button', { name: REMOVE }))
    await waitFor(() => expect(rowsIn(panel).length).toBe(2))
    await expectFocus(() => fieldOf(rowsIn(panel)[landing]))
    expect(select(document.activeElement as HTMLElement).value).toBe(ref)
  })

  it('移除唯一一列 → 加入鈕', async () => {
    const panel = await openRows(surface, [three[0]])
    await loaded(panel)
    await pressEnterOn(within(rowsIn(panel)[0]).getByRole('button', { name: REMOVE }))
    await waitFor(() => expect(rowsIn(panel).length).toBe(0))
    await expectFocus(() => within(panel).getByRole('button', { name: surface === 'filter' ? '加入第一個條件' : /^加入(欄位)?條件$/ }))
  })

  it('巢狀群組清空（別處還有條件）→ 同一個群組的「加入條件」', async () => {
    const panel = await openRows(surface, [three[0], and(three[1])])
    await loaded(panel)
    await waitFor(() => expect(itemsOf(panel).length).toBe(2))
    const nested = () => itemsOf(panel)[1]
    await pressEnterOn(within(nested()).getByRole('button', { name: REMOVE }))
    await waitFor(() => expect(rowsIn(panel).length).toBe(1))
    await expectFocus(() => within(nested()).getByRole('button', { name: /^加入(欄位)?條件$/ }))
  })

  it('移除整個群組（後面還有）→ 遞補上來的那一列', async () => {
    const panel = await openRows(surface, [three[0], and(three[1]), three[2]])
    await loaded(panel)
    await waitFor(() => expect(itemsOf(panel).length).toBe(3))
    await pressEnterOn(within(itemsOf(panel)[1]).getByRole('button', { name: '移除群組' }))
    await waitFor(() => expect(itemsOf(panel).length).toBe(2))
    await expectFocus(() => fieldOf(itemsOf(panel)[1]))
    expect(select(document.activeElement as HTMLElement).value).toBe(R.NUMBER)
  })

  it('移除整個群組（最後一列）→ 上一列', async () => {
    const panel = await openRows(surface, [three[0], and(three[1])])
    await loaded(panel)
    await waitFor(() => expect(itemsOf(panel).length).toBe(2))
    await pressEnterOn(within(itemsOf(panel)[1]).getByRole('button', { name: '移除群組' }))
    await waitFor(() => expect(itemsOf(panel).length).toBe(1))
    await expectFocus(() => fieldOf(itemsOf(panel)[0]))
  })

  it('遞補的是群組 → 它的「全部符合」', async () => {
    const panel = await openRows(surface, [three[0], and(three[1])])
    await loaded(panel)
    await waitFor(() => expect(itemsOf(panel).length).toBe(2))
    await pressEnterOn(within(itemsOf(panel)[0]).getByRole('button', { name: REMOVE }))
    await waitFor(() => expect(itemsOf(panel).length).toBe(1))
    await expectFocus(() => within(itemsOf(panel)[0]).getByRole('button', { name: '全部符合' }))
  })

  it('遞補的是不支援的條件 → 它的移除鈕', async () => {
    const panel = await openRows(surface, [three[0], UNSUPPORTED])
    await loaded(panel)
    await waitFor(() => expect(itemsOf(panel).length).toBe(2))
    await pressEnterOn(within(itemsOf(panel)[0]).getByRole('button', { name: REMOVE }))
    await waitFor(() => expect(itemsOf(panel).length).toBe(1))
    await expectFocus(() => within(itemsOf(panel)[0]).getByRole('button', { name: REMOVE }))
  })

  it('欄位清單載入失敗、下拉停用 → 遞補列第一個可操作的控制項', async () => {
    const panel = await openRows(surface, three, FIELDS_DOWN)
    await screen.findAllByText(/載入失敗/, undefined, { timeout: 8000 })
    await waitFor(() => expect(rowsIn(panel).length).toBe(3))
    expect(select(fieldOf(rowsIn(panel)[1])).disabled).toBe(true)
    await pressEnterOn(within(rowsIn(panel)[0]).getByRole('button', { name: REMOVE }))
    await waitFor(() => expect(rowsIn(panel).length).toBe(2))
    await expectFocus(() => firstEnabled(rowsIn(panel)[0]))
  })
})

describe('退出條件：移除一列後的焦點', () => {
  type Exit = Leaf | { type: 'event'; event: string; since: string; on_match: string }
  const exitEvent = (event: string): Exit => ({ type: 'event', event, since: 'ENROLLMENT', on_match: 'EXITED' })
  const three = [leaf('tier', 'EQ', 'a'), leaf('city', 'EQ', 'b'), leaf('total_spent', 'GT', 1)]

  async function open(conditions: Exit[], extra: Parameters<typeof backendFor>[1] = {}) {
    backendFor(def({ settings: { global_exit: { on_match: 'EXITED', conditions } } }), extra)
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
    await waitFor(() => expect(screen.queryAllByRole('button', { name: REMOVE_EXIT }).length).toBe(conditions.length))
  }
  const attr = (i: number) => screen.getByRole('combobox', { name: `退出屬性 ${i}` })
  const count = () => screen.queryAllByRole('button', { name: REMOVE_EXIT }).length
  const remove = (i: number) => pressEnterOn(screen.getAllByRole('button', { name: REMOVE_EXIT })[i])

  it.each([
    ['第一列 → 遞補上來的原第 2 列', 0, 1, 'city'],
    ['中間列 → 遞補上來的下一列', 1, 2, 'total_spent'],
    ['最後一列 → 上一列', 2, 2, 'city'],
  ])('移除%s', async (_t, removed, landing, ref) => {
    await open(three)
    await ready(() => attr(1), 4)
    await remove(removed)
    await waitFor(() => expect(count()).toBe(2))
    await expectFocus(() => attr(landing))
    expect(select(document.activeElement as HTMLElement).value).toBe(ref)
  })

  it('移除唯一一列 → 「加入退出事件」', async () => {
    await open([three[0]])
    await ready(() => attr(1), 4)
    await remove(0)
    await waitFor(() => expect(count()).toBe(0))
    await expectFocus(() => screen.getByRole('button', { name: '加入退出事件' }))
  })

  it('遞補的是退出事件 → 「退出事件 1」下拉', async () => {
    await open([three[0], exitEvent('order_completed')])
    await ready(() => attr(1), 4)
    const event = () => screen.getByRole('combobox', { name: /^退出事件 \d+$/ })
    await ready(event)
    await remove(0)
    await waitFor(() => expect(count()).toBe(1))
    await expectFocus(event)
    expect(event().getAttribute('aria-label') ?? (event() as HTMLSelectElement).labels?.[0]?.textContent).toContain('退出事件 1')
  })

  it('欄位清單載入失敗、下拉停用 → 遞補列第一個可操作的控制項', async () => {
    await open(three, FIELDS_DOWN)
    await screen.findAllByText(/載入失敗/, undefined, { timeout: 8000 })
    expect(select(attr(2)).disabled).toBe(true)
    await remove(0)
    await waitFor(() => expect(count()).toBe(2))
    await expectFocus(() => firstEnabled(screen.getAllByRole('button', { name: REMOVE_EXIT })[0].closest('li')!))
  })
})
