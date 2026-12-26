// @vitest-environment jsdom
/**
 * qa FAIL 3（一個欄位都沒啟用時，旅程設定沒有說明）與 FAIL 6（事件停用時，它的屬性看不出原因）的回歸
 * （驗收條件 2、5；docs/ui/audience.md「停用與再啟用」：停用事件的屬性一起選不到，仍被用到的放
 * 「這個旅程之前就在用」並標「（已停用）」）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  and, backendFor, chosenText, cleanup, def, fieldDef, groupOfChosen, leaf, notDirty, openEditor, openNode, ready, resetEnv, richDictionary,
  rowsIn, screen, select, teardown, userEvent, waitFor, within,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const openSettings = async () => {
  await openEditor()
  await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
  return screen.findByRole('complementary', { name: /旅程設定/ })
}

describe('一個欄位都沒啟用：旅程設定要說明', () => {
  const dictionaries = [
    ['一個欄位都沒有', () => ({ ...richDictionary(), fields: [] })],
    ['欄位全部停用', () => ({ ...richDictionary(), fields: [fieldDef('store_code', '門市代碼', 'STRING', { status: 'DISABLED' })] })],
  ] as const
  const places = [
    ['判斷用的欄位', { reentry: { mode: 'DEDUP_KEY' } }, '判斷用的欄位'],
    ['退出屬性', { global_exit: { on_match: 'EXITED', conditions: [{ type: 'attribute', field: '', operator: '' }] } }, '退出屬性 1'],
  ] as const

  describe.each(dictionaries)('%s', (_d, dictionary) => {
    it.each(places)('%s：說明要請管理員到「欄位管理」啟用', async (_n, settings, label) => {
      backendFor(def({ settings }), { dictionary: dictionary() })
      const panel = await openSettings()
      expect(within(panel).getByRole('combobox', { name: label })).toBeTruthy()
      await waitFor(() => expect(panel.textContent).toMatch(/還沒啟用|沒有啟用|沒有可選|沒有可用/))
      expect(panel.textContent).toContain('欄位管理')
    })
  })
})

describe('事件停用：引用它屬性的地方看得出原因', () => {
  const disabled = () => {
    const d = richDictionary()
    d.events = d.events.map((e) => (e.event_name === 'cart_item_added' ? { ...e, status: 'DISABLED' as const } : e))
    return d
  }
  const expectMarked = (menu: HTMLElement, value: string, where: HTMLElement) => {
    expect(select(menu).value).toBe(value)
    expect(groupOfChosen(menu)).toBe('這個旅程之前就在用')
    expect(chosenText(menu)).toContain('車內總額')
    expect(chosenText(menu)).toContain('停用')
    expect(where.textContent).toContain('停用')
    expect(where.textContent).toContain('欄位管理')
  }

  it('條件節點', async () => {
    const ed = backendFor(def({ condition: and(leaf('trigger.properties.cart_total', 'GT', 5)) }), { dictionary: disabled() })
    const panel = await openNode('分流判斷')
    await ready(() => within(panel).getByLabelText('欄位'), 3)
    const row = rowsIn(panel)[0]
    await waitFor(() => expectMarked(within(row).getByLabelText('欄位'), 'trigger.properties.cart_total', row))
    expect((within(row).getByLabelText('值') as HTMLInputElement).value).toBe('5')
    notDirty()
    expect(ed.puts().length).toBe(0)
  })

  it('事件篩選', async () => {
    const ed = backendFor(def({ filter: and(leaf('properties.cart_total', 'GT', 5)) }), { dictionary: disabled() })
    const panel = await openNode('進入點')
    await waitFor(() => expect(rowsIn(panel)[0]).toBeTruthy())
    const row = rowsIn(panel)[0]
    await waitFor(() => expectMarked(within(row).getByLabelText('欄位'), 'properties.cart_total', row))
    notDirty()
    expect(ed.puts().length).toBe(0)
  })

  it('退出屬性', async () => {
    const settings = { global_exit: { on_match: 'EXITED', conditions: [leaf('trigger.properties.cart_total', 'GT', 5)] } }
    const ed = backendFor(def({ settings }), { dictionary: disabled() })
    const panel = await openSettings()
    const menu = () => within(panel).getByRole('combobox', { name: '退出屬性 1' })
    await waitFor(() => expectMarked(menu(), 'trigger.properties.cart_total', menu().closest('li')!))
    notDirty()
    expect(ed.puts().length).toBe(0)
  })

  it('判斷用的欄位', async () => {
    const settings = { reentry: { mode: 'DEDUP_KEY', dedup_key_path: '$.trigger.properties.cart_total' } }
    const ed = backendFor(def({ settings }), { dictionary: disabled() })
    const panel = await openSettings()
    await waitFor(() => expectMarked(within(panel).getByRole('combobox', { name: '判斷用的欄位' }), 'trigger.properties.cart_total', panel))
    notDirty()
    expect(ed.puts().length).toBe(0)
  })
})
