// @vitest-environment jsdom
/**
 * backlog-ui-fix：條件節點與事件篩選的欄位下拉（#263 F-22）與比較用語。
 * canvas-dictionary-ui（D-101，docs/ui/audience.md「沒有手動輸入」）起：原生 select＋optgroup「客戶資料」（條件節點才有）、「這個事件的屬性」，
 * 選項來自欄位管理、只寫顯示名稱，沒有手動輸入。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cleanup, editorBackend, openEditor, resetEnv, screen, selectNode, teardown, waitFor,
} from '../journey-canvas-ui/fixtures'
import { efBackend, open as openFilter, within, userEvent, bodyText } from '../event-filter-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const groups = (sel: HTMLElement) =>
  [...sel.querySelectorAll('optgroup')].map((g) => ({ label: g.label, texts: [...g.querySelectorAll('option')].map((o) => (o.textContent ?? '').trim()) }))
const allTexts = (sel: HTMLElement) => [...(sel as HTMLSelectElement).options].map((o) => (o.textContent ?? '').trim())
const EVENT_NAMES_SHOWN = ['購物車金額', '訂單金額', '商品數量', '金額', '優惠碼', '來源管道', '購物車編號'].sort()

describe('條件節點欄位下拉', () => {
  it('分「客戶資料」「這個事件的屬性」兩組；只寫顯示名稱；沒有手動輸入', async () => {
    editorBackend()
    await openEditor()
    await selectNode('是 VIP？')
    const sel = await screen.findByLabelText('欄位')
    await waitFor(() => expect(groups(sel).length).toBe(2))
    const g = groups(sel)
    expect(g.map((x) => x.label)).toEqual(['客戶資料', '這個事件的屬性'])
    expect([...g[0].texts].sort()).toEqual(['會員等級', '居住城市', '累積消費'].sort())
    expect([...g[1].texts].sort()).toEqual(EVENT_NAMES_SHOWN)
    expect(allTexts(sel).some((t) => t.includes('手動輸入'))).toBe(false)
  })
})

describe('事件篩選欄位下拉', () => {
  it('只有「這個事件的屬性」一組（沒有「客戶資料」）；只寫顯示名稱；沒有手動輸入', async () => {
    efBackend()
    const g = await openFilter('加入購物車')
    await userEvent.click(within(g).getByRole('button', { name: '加入第一個條件' }))
    const sel = await within(g).findByLabelText('欄位')
    await waitFor(() => expect(groups(sel).length).toBe(1))
    const gs = groups(sel)
    expect(gs.map((x) => x.label)).toEqual(['這個事件的屬性'])
    expect([...gs[0].texts].sort()).toEqual(EVENT_NAMES_SHOWN)
    expect(allTexts(sel).some((t) => t.includes('手動輸入'))).toBe(false)
  })
})

const FORBIDDEN = ['屬於其中之一', '有值', '沒有值', '手動輸入…']

const TEXT_VOCAB = ['等於', '不等於', '包含', '是其中之一', '不是其中任何一個', '有填', '沒填']

describe('比較用語定稿（兩處一致）', () => {
  it('條件節點：文字欄位的比較用語＝定稿；畫面沒有舊用語', async () => {
    editorBackend()
    await openEditor()
    await selectNode('是 VIP？')
    const field = await screen.findByLabelText('欄位')
    await waitFor(() => expect(groups(field).length).toBe(2))
    await userEvent.selectOptions(field, 'trigger.properties.cart_id')
    const cmp = screen.getByLabelText('比較')
    expect(allTexts(cmp).filter((t) => t && !t.startsWith('（'))).toEqual(TEXT_VOCAB)
    for (const w of FORBIDDEN) expect(bodyText(), w).not.toContain(w)
  })

  it('事件篩選：同一組比較用語；畫面沒有舊用語', async () => {
    efBackend()
    const g = await openFilter('加入購物車')
    await userEvent.click(within(g).getByRole('button', { name: '加入第一個條件' }))
    const field = await within(g).findByLabelText('欄位')
    await waitFor(() => expect(groups(field).length).toBe(1))
    await userEvent.selectOptions(field, 'properties.cart_id')
    const cmp = within(g).getByLabelText('比較')
    expect(allTexts(cmp).filter((t) => t && !t.startsWith('（'))).toEqual(TEXT_VOCAB)
    for (const w of FORBIDDEN) expect(bodyText(), w).not.toContain(w)
  })
})
