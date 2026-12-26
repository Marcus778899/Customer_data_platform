// @vitest-environment jsdom
/**
 * qa FAIL 1 的回歸（驗收條件 3、4、5）：換進入事件後，條件節點與退出屬性引用的觸發事件屬性型別不同時，
 * 不適用的值要清空並標「還沒填」；舊草稿存的值型別跟欄位管理不同時，畫面不可以把它說成另一種型別
 * （docs/ui/journey-builder.md「值與型別」：進階資訊寫「（數字）」「（文字）」「（是或否）」；顯示 = 實際存的）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  and, backendFor, choose, cleanup, def, expectSame, fieldDef, leaf, notDirty, openEditor, openNode, openSheet, ready, resetEnv,
  richDictionary, rowsIn, saveDraftNow, screen, select, selectNode, shown, sleep, teardown, userEvent, waitFor, within, savedLeaf,
  type Editor, type Leaf,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

/** 「瀏覽商品」有跟「放入購物車」同名、型別或選項不同的屬性（cart_total 在 richDictionary 已是文字） */
const clashing = () => {
  const d = richDictionary()
  const at = { event: 'product_viewed' }
  d.fields.push(
    fieldDef('coupon_code', '折扣代號', 'NUMBER', at),
    fieldDef('channel', '下單方案', 'ENUM', { ...at, allowed: ['甲', '乙'] }),
    fieldDef('gift', '需要包裝', 'STRING', at),
    fieldDef('items', '商品類別', 'NUMBER', at),
  )
  return d
}
const CASES: [string, Leaf][] = [
  ['數字 → 文字', leaf('trigger.properties.cart_total', 'EQ', 500)],
  ['文字 → 數字', leaf('trigger.properties.coupon_code', 'EQ', 'ABC')],
  ['固定選項裡沒有原值', leaf('trigger.properties.channel', 'EQ', '金卡')],
  ['是或否 → 文字', leaf('trigger.properties.gift', 'EQ', true)],
  ['多選清單 → 數字', leaf('trigger.properties.items', 'CONTAINS', 'shoe')],
]
const eventSelect = () => screen.getByRole('combobox', { name: /哪件事|事件名稱/ })
const switchEntry = async (to: string) => {
  await openNode('進入點')
  await choose(await ready(eventSelect, 4), [to])
}
const noValue = (v: unknown) => v === undefined || v === '' || (Array.isArray(v) && v.length === 0)
const exitSettings = (first: unknown) => ({ global_exit: { on_match: 'EXITED', conditions: [first] } })
const exitOf = (ed: Editor) => (ed.state.definition.settings.global_exit as { conditions: Leaf[] }).conditions[0]
const openSettings = async () => {
  await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
  await ready(() => screen.getByRole('combobox', { name: '退出屬性 1' }), 4)
}
const save = async () => {
  await saveDraftNow()
  await sleep(150)
}

describe('換進入事件：條件節點引用的屬性型別不同', () => {
  it.each(CASES)('%s：草稿不留舊值，打開條件節點是空的並標「還沒填」', async (_n, first) => {
    const ed = backendFor(def({ condition: and(first) }), { dictionary: clashing() })
    await switchEntry('product_viewed')
    await save()
    expect(noValue(savedLeaf(ed.state.definition, 'cond')?.value), JSON.stringify(savedLeaf(ed.state.definition, 'cond'))).toBe(true)

    await selectNode('分流判斷')
    const panel = await screen.findByRole('complementary', { name: /分流判斷/ })
    await ready(() => within(panel).getByLabelText('欄位'), 3)
    expect(shown(rowsIn(panel)[0]).values).toEqual([])
    expectSame(rowsIn(panel)[0], savedLeaf(ed.state.definition, 'cond'))
    expect(panel.textContent).toContain('還沒填')
  })

  it('新事件的同名屬性型別相同：值保留', async () => {
    const first = leaf('trigger.properties.coupon_code', 'EQ', 'ABC')
    const ed = backendFor(def({ condition: and(first) }))
    await switchEntry('完成訂單')
    await save()
    expect(savedLeaf(ed.state.definition, 'cond')).toEqual(first)
  })
})

describe('換進入事件：退出屬性引用的屬性型別不同', () => {
  it.each(CASES)('%s：草稿不留舊值，旅程設定裡是空的並標「還沒填」', async (_n, first) => {
    const ed = backendFor(def({ settings: exitSettings(first) }), { dictionary: clashing() })
    await switchEntry('product_viewed')
    await save()
    expect(noValue(exitOf(ed).value), JSON.stringify(exitOf(ed))).toBe(true)

    await openSettings()
    const row = screen.getByRole('combobox', { name: '退出屬性 1' }).closest('li')!
    const box = within(row).queryByLabelText('退出值 1') as HTMLInputElement | HTMLSelectElement | null
    expect(box?.value ?? '').toBe('')
    expect(row.textContent).toContain('還沒填')
  })

  it('新事件的同名屬性型別相同：值保留', async () => {
    const first = leaf('trigger.properties.coupon_code', 'EQ', 'ABC')
    const ed = backendFor(def({ settings: exitSettings(first) }))
    await switchEntry('完成訂單')
    await save()
    expect(exitOf(ed)).toEqual(first)
  })
})

// ---------- 舊草稿存的型別跟欄位管理不同 ----------
type Stored = '數字' | '文字'
const advText = (row: HTMLElement) => within(row).getByText('進階資訊').closest('details')!.textContent ?? ''
const expectKind = (row: HTMLElement, stored: Stored) => {
  expect(advText(row)).toContain(stored)
  expect(advText(row)).not.toContain(stored === '數字' ? '文字' : '數字')
}
const OLD: [string, Stored, (ref: (k: 'num' | 'str' | 'arr') => string) => Leaf][] = [
  ['數字欄位存了文字 "500"', '文字', (r) => leaf(r('num'), 'GT', '500')],
  ['文字欄位存了數字 500', '數字', (r) => leaf(r('str'), 'EQ', 500)],
  ['多選清單 CONTAINS 存了數字 5', '數字', (r) => leaf(r('arr'), 'CONTAINS', 5)],
]
const PROFILE = { num: 'total_spent', str: 'tier', arr: 'tags' }
const EVENT = { num: 'properties.cart_total', str: 'properties.coupon_code', arr: 'properties.items' }

describe('舊草稿存的型別跟欄位管理不同：只打開不改', () => {
  describe.each([
    ['條件節點', 'cond', PROFILE],
    ['事件篩選', 'filter', EVENT],
  ] as const)('%s', (_s, surface, refs) => {
    it.each(OLD)('%s：進階資訊照實際存的型別寫，草稿不動', async (_n, stored, make) => {
      const first = make((k) => refs[k])
      const s = await openSheet(surface, first)
      expectKind(s.row(), stored)
      expect(await s.saved()).toEqual(first)
      expect(s.ed.puts().length).toBe(0)
      notDirty()
    })
  })

  it.each(OLD)('退出屬性・%s：進階資訊照實際存的型別寫，草稿不動', async (_n, stored, make) => {
    const first = make((k) => PROFILE[k])
    const ed = backendFor(def({ settings: exitSettings(first) }))
    await openEditor()
    await openSettings()
    const sel = screen.getByRole('combobox', { name: '退出屬性 1' })
    await waitFor(() => expect(select(sel).value).toBe(first.field))
    expectKind(sel.closest('li')!, stored)
    await save()
    expect(exitOf(ed)).toEqual(first)
    expect(ed.puts().length).toBe(0)
    notDirty()
  })
})
