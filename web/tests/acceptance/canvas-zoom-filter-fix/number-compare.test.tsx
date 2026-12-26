// @vitest-environment jsdom
/**
 * canvas-zoom-filter-fix：F-33 數字比較（docs/ui/journey-builder.md「事件篩選」比較選項、值與型別、數字驗證錯誤；契約 journeys.md §4「比較語意」）。
 * canvas-dictionary-ui（D-101）起：欄位型別由欄位管理提供，沒有手動輸入、「型別不明」與「值當成」切換；
 * 數字欄位（金額 amount、cart_total）列比大小＋等於／不等於，值一律送 JSON number。
 *   - 數字驗證錯誤顯示在該條件列內 role=alert，值欄 aria-invalid=true；訊息含「要填數字」。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { saveDraftNow } from '../journey-canvas-ui/fixtures'
import {
  and, choose, cleanup, efBackend, filterOf, leaf, open, optionCount, putWith, resetEnv, rowsOf,
  screen, teardown, userEvent, waitFor, within,
} from '../event-filter-canvas-ui/fixtures'
import {
  editorBackend, openEditor, selectNode, waitForPut,
} from '../journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const ef = () => efBackend()

const OPS_NUM = ['GT', 'GTE', 'LT', 'LTE', 'EQ', 'NEQ', 'IS_NULL', 'IS_NOT_NULL']
const opValues = (row: HTMLElement) =>
  [...(within(row).getByLabelText('比較') as HTMLSelectElement).options].map((o) => o.value).filter(Boolean).sort()

async function newRow(g: HTMLElement): Promise<HTMLElement> {
  const first = within(g).queryByRole('button', { name: '加入第一個條件' })
  await userEvent.click(first ?? within(g).getByRole('button', { name: '加入條件' }))
  const row = await waitFor(() => {
    const r = rowsOf(g).at(-1)
    expect(r).toBeTruthy()
    return r!
  })
  await waitFor(() => expect(optionCount(within(row).getByLabelText('欄位'))).toBeGreaterThan(2))
  return row
}
async function fieldRow(g: HTMLElement, key: string) {
  const row = await newRow(g)
  await choose(within(row).getByLabelText('欄位'), [`properties.${key}`])
  return row
}
const typeValue = async (row: HTMLElement, v: string) => {
  const box = within(row).getByLabelText('值')
  await userEvent.clear(box)
  await userEvent.type(box, v)
}
const toggle = (row: HTMLElement) => within(row).queryByRole('group', { name: /值當成/ })

describe('事件篩選：數字欄位', () => {
  it('金額 大於 500 → PUT event_filter = AND[properties.amount GT 500（JSON number）]；進階資訊寫（數字）', async () => {
    const ed = ef()
    const g = await open('加入購物車')
    const row = await fieldRow(g, 'amount')
    await choose(within(row).getByLabelText('比較'), ['GT'])
    expect(within(row).getByLabelText('值').getAttribute('inputmode')).toBe('decimal')
    await typeValue(row, '500')
    const put = await putWith(ed, 'src_1', (f) => f !== null)
    expect(filterOf(put, 'src_1')).toEqual(and(leaf('properties.amount', 'GT', 500)))
    expect(typeof (filterOf(put, 'src_1')!.children[0] as { value: unknown }).value).toBe('number')
    expect(g.textContent).toContain('（數字）')
  })

  it('比大小可填小數與負數：-1.5、0.25 存成 number', async () => {
    const ed = ef()
    const g = await open('加入購物車')
    const row = await fieldRow(g, 'amount')
    await choose(within(row).getByLabelText('比較'), ['GTE'])
    await typeValue(row, '-1.5')
    const put = await putWith(ed, 'src_1', (f) => f !== null)
    expect(filterOf(put, 'src_1')).toEqual(and(leaf('properties.amount', 'GTE', -1.5)))
    await typeValue(row, '0.25')
    const put2 = await putWith(ed, 'src_1', (f) => JSON.stringify(f).includes('0.25'))
    expect(filterOf(put2, 'src_1')).toEqual(and(leaf('properties.amount', 'GTE', 0.25)))
  })
})

describe('事件篩選：各數字欄位', () => {
  it.each(['cart_total', 'order_total', 'item_count'])('%s 只列比大小＋等於／不等於＋有填／沒填；沒有「值當成」切換', async (key) => {
    ef()
    const g = await open('加入購物車')
    const row = await fieldRow(g, key)
    expect(opValues(row)).toEqual([...OPS_NUM].sort())
    expect(toggle(row)).toBeNull()
  })

  it('cart_total 等於 500 直接存 number（不需切換）', async () => {
    const ed = ef()
    const g = await open('加入購物車')
    const row = await fieldRow(g, 'cart_total')
    await choose(within(row).getByLabelText('比較'), ['EQ'])
    await typeValue(row, '500')
    const put = await putWith(ed, 'src_1', (f) => f !== null)
    expect(filterOf(put, 'src_1')).toEqual(and(leaf('properties.cart_total', 'EQ', 500)))
  })
})

describe('事件篩選：數字驗證錯誤（行內 role=alert、aria-invalid、不寫入草稿）', () => {
  it.each(['1,000', '500元', '1e3', '.5', '5 0', '１２'])('「大於」值 %s 不是數字：顯示「要填數字」與 1000 的寫法提示', async (bad) => {
    const ed = ef()
    const g = await open('加入購物車')
    const row = await fieldRow(g, 'amount')
    await choose(within(row).getByLabelText('比較'), ['GT'])
    await typeValue(row, bad)
    const alert = await within(row).findByRole('alert')
    expect(alert.textContent).toContain('要填數字')
    expect(alert.textContent).toContain('1000')
    expect(within(row).getByLabelText('值').getAttribute('aria-invalid')).toBe('true')
    await saveDraftNow() // 手動儲存：按儲存草稿後，不完整的值仍不可寫入
    await new Promise((r) => setTimeout(r, 500))
    const wrote = ed.puts().some((c) => JSON.stringify(c.body).includes('"operator":"GT"'))
    expect(wrote, '壞值不可寫入').toBe(false)
  })

  it('改成合法數字後錯誤消失並寫入', async () => {
    const ed = ef()
    const g = await open('加入購物車')
    const row = await fieldRow(g, 'amount')
    await choose(within(row).getByLabelText('比較'), ['GT'])
    await typeValue(row, '1,000')
    await within(row).findByRole('alert')
    await typeValue(row, '1000')
    await waitFor(() => expect(within(row).queryByRole('alert')).toBeNull())
    const put = await putWith(ed, 'src_1', (f) => f !== null)
    expect(filterOf(put, 'src_1')).toEqual(and(leaf('properties.amount', 'GT', 1000)))
    expect(within(row).getByLabelText('值').getAttribute('aria-invalid')).not.toBe('true')
  })

  it('等事件節點同一套：amount 大於 500 存 number', async () => {
    const ed = ef()
    const g = await open('等結帳 24h', /^只算符合條件的事件/)
    const row = await fieldRow(g, 'amount')
    await choose(within(row).getByLabelText('比較'), ['GT'])
    await typeValue(row, '500')
    const put = await putWith(ed, 'wait_ev', (f) => f !== null)
    expect(filterOf(put, 'wait_ev')).toEqual(and(leaf('properties.amount', 'GT', 500)))
  })
})

describe('條件節點同一套（欄位根 trigger.properties.）', () => {
  const condRow = async (field: string) => {
    const ed = editorBackend()
    await openEditor()
    await selectNode('是 VIP？')
    const sel = (await screen.findByLabelText('欄位')) as HTMLSelectElement
    await waitFor(() => expect([...sel.options].some((o) => o.value === field)).toBe(true))
    await userEvent.selectOptions(sel, field)
    return { ed, row: sel.closest('li, .cond-row') as HTMLElement }
  }

  it('數字事件屬性（cart_total）不列 CONTAINS／IN／NOT_IN', async () => {
    const { row } = await condRow('trigger.properties.cart_total')
    expect(opValues(row)).toEqual([...OPS_NUM].sort())
    expect(toggle(row)).toBeNull()
  })

  it('金額 大於 500 → 條件存 GT、value 500（number）', async () => {
    const { ed, row } = await condRow('trigger.properties.amount')
    await choose(within(row).getByLabelText('比較'), ['GT'])
    await typeValue(row, '500')
    const put = await waitForPut((b) => JSON.stringify(b.definition).includes('"field":"trigger.properties.amount"') && JSON.stringify(b.definition).includes('"value":500'), ed)
    const cond = (put.definition.nodes.find((n) => n.id === 'cond_vip')!.config as { condition: { children: unknown[] } }).condition
    expect(cond.children).toEqual([{ type: 'attribute', field: 'trigger.properties.amount', operator: 'GT', value: 500 }])
  })

  it('條件節點「大於」填 1,000：行內「要填數字」，不寫入', async () => {
    const { ed, row } = await condRow('trigger.properties.cart_total')
    await choose(within(row).getByLabelText('比較'), ['GT'])
    await typeValue(row, '1,000')
    const alert = await within(row).findByRole('alert')
    expect(alert.textContent).toContain('要填數字')
    expect(within(row).getByLabelText('值').getAttribute('aria-invalid')).toBe('true')
    await saveDraftNow() // 手動儲存：按儲存草稿後，不完整的值仍不可寫入
    await new Promise((r) => setTimeout(r, 500))
    expect(ed.puts().some((c) => JSON.stringify(c.body).includes('"operator":"GT"'))).toBe(false)
  })
})
