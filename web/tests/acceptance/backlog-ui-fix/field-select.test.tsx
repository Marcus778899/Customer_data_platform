// @vitest-environment jsdom
/**
 * backlog-ui-fix：條件節點與事件篩選的欄位下拉（#263 F-22；docs/ui/backlog-ui.md「欄位下拉」「比較用語定稿」）。
 * 原生 select＋optgroup：「客戶資料」（條件節點才有）、「這個事件的屬性」；有白話名顯示「白話名（代碼）」，沒有的只顯示代碼，
 * 組內白話名在前、其餘照字母序；最後一項「手動輸入欄位代碼…」。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cleanup, editorBackend, openEditor, resetEnv, screen, selectNode, teardown, waitFor, json,
} from '../journey-canvas-ui/fixtures'
import { efBackend, efDef, open as openFilter, FK, within, userEvent, bodyText } from '../event-filter-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const groups = (sel: HTMLElement) =>
  [...sel.querySelectorAll('optgroup')].map((g) => ({ label: g.label, texts: [...g.querySelectorAll('option')].map((o) => (o.textContent ?? '').trim()) }))
const allTexts = (sel: HTMLElement) => [...(sel as HTMLSelectElement).options].map((o) => (o.textContent ?? '').trim())
/** 組內順序：有「（代碼）」的白話名在前、其餘在後且照字母序 */
function expectOrdered(texts: string[]) {
  const named = texts.filter((t) => /（.+）$/.test(t))
  const plain = texts.filter((t) => !/（.+）$/.test(t))
  expect(texts).toEqual([...named, ...plain])
  expect(plain).toEqual([...plain].sort())
}

describe('條件節點欄位下拉', () => {
  it('分「客戶資料」「這個事件的屬性」兩組；白話名（代碼）；沒有白話名只顯示代碼；最後一項「手動輸入欄位代碼…」', async () => {
    editorBackend()
    await openEditor()
    await selectNode('是 VIP？')
    const sel = await screen.findByLabelText('欄位')
    await waitFor(() => expect(groups(sel).length).toBe(2))
    const g = groups(sel)
    expect(g.map((x) => x.label)).toEqual(['客戶資料', '這個事件的屬性'])
    expect(g[0].texts).toEqual(expect.arrayContaining(['會員等級（tier）', '居住城市（city）']))
    expect(g[1].texts).toContain('購物車金額（cart_total）')
    expect(g[1].texts).toContain('cart_id')
    expectOrdered(g[0].texts)
    expectOrdered(g[1].texts)
    const all = allTexts(sel)
    expect(all.at(-1)).toBe('手動輸入欄位代碼…')
    expect(all.some((t) => /事件屬性 /.test(t))).toBe(false)
    expect(all).not.toContain('手動輸入…')
  })
})

describe('事件篩選欄位下拉', () => {
  it('只有「這個事件的屬性」一組（沒有「客戶資料」）；格式與條件節點相同；最後一項「手動輸入欄位代碼…」', async () => {
    efBackend(efDef(), {
      [`GET ${FK}`]: () => json({ profile_attributes: ['tier'], event_properties: ['cart_total', 'coupon_code', 'zzz_custom', 'aaa_custom', 'order_total'], as_of: '2026-11-02T01:41:00Z' }),
    })
    const g = await openFilter('加入購物車')
    await userEvent.click(within(g).getByRole('button', { name: '加入第一個條件' }))
    const sel = await within(g).findByLabelText('欄位')
    await waitFor(() => expect(groups(sel).length).toBe(1))
    const gs = groups(sel)
    expect(gs.map((x) => x.label)).toEqual(['這個事件的屬性'])
    expect(gs[0].texts).toEqual(expect.arrayContaining(['購物車金額（cart_total）', '訂單金額（order_total）', 'aaa_custom', 'zzz_custom']))
    expect(gs[0].texts).not.toContain('tier')
    expectOrdered(gs[0].texts)
    const all = allTexts(sel)
    expect(all.at(-1)).toBe('手動輸入欄位代碼…')
    expect(all.some((t) => /事件屬性 /.test(t))).toBe(false)
  })
})

const VOCAB = ['大於（>）', '至少（≥）', '小於（<）', '至多（≤）', '等於', '不等於', '包含', '是其中之一', '不是其中任何一個', '有填', '沒填']
const FORBIDDEN = ['屬於其中之一', '有值', '沒有值', '手動輸入…']

describe('比較用語定稿（兩處一致）', () => {
  it('條件節點：型別不明的欄位列出全部比較，用語＝定稿；畫面沒有舊用語', async () => {
    editorBackend()
    await openEditor()
    await selectNode('是 VIP？')
    const field = await screen.findByLabelText('欄位')
    await waitFor(() => expect(groups(field).length).toBe(2))
    await userEvent.selectOptions(field, 'trigger.properties.cart_id')
    const cmp = screen.getByLabelText('比較')
    expect(allTexts(cmp).filter((t) => t && !t.startsWith('（'))).toEqual(VOCAB)
    for (const w of FORBIDDEN) expect(bodyText(), w).not.toContain(w)
  })

  it('事件篩選：同一組比較用語；畫面沒有舊用語', async () => {
    efBackend(efDef(), { [`GET ${FK}`]: () => json({ profile_attributes: [], event_properties: ['cart_id'], as_of: '2026-11-02T01:41:00Z' }) })
    const g = await openFilter('加入購物車')
    await userEvent.click(within(g).getByRole('button', { name: '加入第一個條件' }))
    const field = await within(g).findByLabelText('欄位')
    await waitFor(() => expect(groups(field).length).toBe(1))
    await userEvent.selectOptions(field, 'properties.cart_id')
    const cmp = within(g).getByLabelText('比較')
    expect(allTexts(cmp).filter((t) => t && !t.startsWith('（'))).toEqual(VOCAB)
    for (const w of FORBIDDEN) expect(bodyText(), w).not.toContain(w)
  })
})
