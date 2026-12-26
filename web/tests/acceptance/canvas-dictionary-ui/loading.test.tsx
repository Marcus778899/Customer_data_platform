// @vitest-environment jsdom
/**
 * qa FAIL 2 的回歸（驗收條件 5）：字典載入中要有說明、不可以把原本選的當成「之前就在用」的舊項目；
 * 3 秒未回顯示警告＋重試，保留原本選的（docs/ui/journey-builder.md「載入與失敗」、audience.md「狀態」選單列：停用＋骨架）。
 * 骨架用 role="status"（journey-builder.md「無障礙」），名稱含「載入」。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  and, backendFor, chosenText, cleanup, def, dictionaryRoutes, groupOfChosen, leaf, notDirty, openEditor, openNode, resetEnv,
  richDictionary, screen, select, sleep, teardown, userEvent, waitFor, within, type Call, type Editor,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const EVENTS = 'GET /api/v1/event-definitions'
const FIELDS = 'GET /api/v1/fields'
const LEGACY = '這個旅程之前就在用'
const hang = () => new Promise<Response>(() => {})
const real = (key: string) => (c: Call) => dictionaryRoutes(richDictionary())[key](c)

const skeletons = (panel: HTMLElement) =>
  within(panel).queryAllByRole('status').filter((e) => /載入/.test(`${e.getAttribute('aria-label') ?? ''}${e.textContent}`))
const warnings = (panel: HTMLElement) =>
  within(panel).queryAllByRole('alert').filter((e) => /載不到|載入失敗|無法載入|沒有載入|還沒回應|沒有回應|逾時|太久/.test(e.textContent ?? ''))

const settings = () => ({
  reentry: { mode: 'DEDUP_KEY', dedup_key_path: '$.trigger.properties.coupon_code' },
  goal: { goal_id: 'g', condition: { type: 'event', event: 'order_completed' } },
  global_exit: { on_match: 'EXITED', conditions: [leaf('tier', 'EQ', 'VIP')] },
})

interface Spot {
  name: string
  route: string
  open: () => Promise<HTMLElement>
  menu: (panel: HTMLElement) => HTMLElement
  value: string
  label: string
  build: () => ReturnType<typeof def>
}
const openSettings = async () => {
  await openEditor()
  await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
  return screen.findByRole('complementary', { name: /旅程設定/ })
}
const SPOTS: Spot[] = [
  { name: '進入點的事件', route: EVENTS, open: () => openNode('進入點'), menu: (p) => within(p).getByRole('combobox', { name: /哪件事|事件名稱/ }), value: 'cart_item_added', label: '放入購物車', build: () => def() },
  { name: '等事件的事件', route: EVENTS, open: () => openNode('等下單'), menu: (p) => within(p).getByRole('combobox', { name: '等這個事件' }), value: 'order_completed', label: '完成訂單', build: () => def() },
  { name: '達標事件', route: EVENTS, open: openSettings, menu: (p) => within(p).getByRole('combobox', { name: '達標事件' }), value: 'order_completed', label: '完成訂單', build: () => def({ settings: settings() }) },
  { name: '事件篩選的欄位', route: FIELDS, open: () => openNode('進入點'), menu: (p) => within(p).getByLabelText('欄位'), value: 'properties.coupon_code', label: '折扣代號', build: () => def({ filter: and(leaf('properties.coupon_code', 'EQ', 'A')) }) },
  { name: '條件節點的欄位', route: FIELDS, open: () => openNode('分流判斷'), menu: (p) => within(p).getByLabelText('欄位'), value: 'tier', label: '會員分級', build: () => def({ condition: and(leaf('tier', 'EQ', 'VIP')) }) },
  { name: '退出屬性', route: FIELDS, open: openSettings, menu: (p) => within(p).getByRole('combobox', { name: '退出屬性 1' }), value: 'tier', label: '會員分級', build: () => def({ settings: settings() }) },
  { name: '判斷用的欄位', route: FIELDS, open: openSettings, menu: (p) => within(p).getByRole('combobox', { name: '判斷用的欄位' }), value: 'trigger.properties.coupon_code', label: '折扣代號', build: () => def({ settings: settings() }) },
]

describe.each(SPOTS)('$name', (spot) => {
  const start = async (handler: (c: Call) => Response | Promise<Response>) => {
    const ed: Editor = backendFor(spot.build(), { routes: { [spot.route]: handler } })
    const panel = await spot.open()
    await waitFor(() => expect(spot.menu(panel)).toBeTruthy())
    return { ed, panel }
  }

  it('清單載入中：選單停用、有載入骨架，原本選的不被當成舊項目', async () => {
    const { ed, panel } = await start(hang)
    await waitFor(() => expect(skeletons(panel).length).toBeGreaterThan(0))
    const menu = spot.menu(panel)
    expect(select(menu).disabled).toBe(true)
    expect(select(menu).value).toBe(spot.value)
    expect(groupOfChosen(menu)).not.toBe(LEGACY)
    expect(panel.textContent).not.toMatch(/已停用|還沒啟用/)
    expect(warnings(panel)).toEqual([])
    notDirty()
    expect(ed.puts().length).toBe(0)
  })

  it('3 秒未回：警告＋重試，保留原本選的；重試成功後顯示名稱', async () => {
    let stuck = true
    const { ed, panel } = await start((c) => (stuck ? hang() : real(spot.route)(c)))
    await sleep(1000)
    expect(warnings(panel)).toEqual([])
    await waitFor(() => expect(warnings(panel).length).toBeGreaterThan(0), { timeout: 5000 })
    expect(select(spot.menu(panel)).value).toBe(spot.value)
    expect(groupOfChosen(spot.menu(panel))).not.toBe(LEGACY)
    stuck = false
    await userEvent.click(within(panel).getAllByRole('button', { name: /重試/ })[0])
    await waitFor(() => expect(chosenText(spot.menu(panel))).toBe(spot.label))
    expect(warnings(panel)).toEqual([])
    expect(skeletons(panel)).toEqual([])
    expect(select(spot.menu(panel)).disabled).toBe(false)
    expect(groupOfChosen(spot.menu(panel))).not.toBe(LEGACY)
    notDirty()
    expect(ed.puts().length).toBe(0)
  })
})
