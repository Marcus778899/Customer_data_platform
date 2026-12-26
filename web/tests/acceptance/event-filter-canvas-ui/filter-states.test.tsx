// @vitest-environment jsdom
/** event-filter-canvas-ui：字典載入中／失敗／事件未選；驗證錯誤依 field 標到對應條件；不支援的條件。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { saveDraftNow } from '../journey-canvas-ui/fixtures'
import {
  DRAFT_PATH, and, baseDictionary, bodyText, cleanup, deferred, dictionaryRoutes, efBackend, efDef, filterOf, json, leaf, nodeButton, open,
  putWith, resetEnv, rowsOf, screen, SRC_LEGEND, teardown, userEvent, waitFor, within, optionCount,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const FIELDS = 'GET /api/v1/fields'
const fieldsOk = () => dictionaryRoutes(baseDictionary())[FIELDS]

describe('欄位清單的載入與失敗', () => {
  it('載入中：欄位選單停用，條件內容不遺失、不送 PUT；回來後可選', async () => {
    const gate = deferred<Response>()
    const ed = efBackend(efDef(and(leaf('properties.cart_total', 'GT', 500))), { [FIELDS]: () => gate.promise.then((r) => r.clone()) })
    const g = await open('加入購物車')
    expect((within(g).getByLabelText('欄位') as HTMLSelectElement).disabled).toBe(true)
    await new Promise((r) => setTimeout(r, 300))
    await saveDraftNow()
    expect(ed.puts().length).toBe(0)
    gate.resolve(fieldsOk()({ method: 'GET', path: '/api/v1/fields', search: '?status=ACTIVE,DISABLED', headers: {}, body: undefined }))
    await waitFor(() => expect((within(g).getByLabelText('欄位') as HTMLSelectElement).disabled).toBe(false))
    expect((within(g).getByLabelText('欄位') as HTMLSelectElement).value).toBe('properties.cart_total')
    expect((within(g).getByLabelText('值') as HTMLInputElement).value).toBe('500')
  })

  it('載入失敗：有說明與「重試」，已填的條件留著；重試成功後可以選欄位', async () => {
    let fail = true
    const ed = efBackend(efDef(and(leaf('properties.cart_total', 'GT', 500))), {
      [FIELDS]: (c) => (fail ? json({ type: 'about:blank', title: 'x', status: 503, code: 'UNAVAILABLE', detail: 'd', request_id: 'R1' }, 503) : fieldsOk()(c)),
    })
    const g = await open('加入購物車')
    await waitFor(() => expect(bodyText()).toMatch(/載不到|載入失敗|無法載入|沒有載入/))
    expect(bodyText()).not.toContain('手動輸入')
    expect(rowsOf(g).length).toBe(1)
    fail = false
    await userEvent.click(screen.getByRole('button', { name: /重試/ }))
    await waitFor(() => expect(optionCount(within(g).getByLabelText('欄位'))).toBeGreaterThan(2))
    expect(bodyText()).not.toMatch(/載不到|載入失敗|無法載入|沒有載入/)
    expect((within(g).getByLabelText('欄位') as HTMLSelectElement).value).toBe('properties.cart_total')
    await saveDraftNow()
    expect(ed.puts().length).toBe(0)
  })

  it('還沒選事件：沒有手動輸入欄位的入口', async () => {
    efBackend(efDef(null, null, ''))
    const g = await open('加入購物車')
    const add = within(g).queryByRole('button', { name: '加入第一個條件' })
    if (add && !(add as HTMLButtonElement).disabled) await userEvent.click(add)
    expect(g.textContent).not.toContain('手動輸入')
    expect(within(g).queryByRole('button', { name: /手動輸入/ })).toBeNull()
    expect(within(g).queryByLabelText('欄位代碼')).toBeNull()
  })
})

const VALIDATE = `POST ${DRAFT_PATH}/validate`
const THREE = and(leaf('properties.cart_total', 'GT', '五百'), leaf('tier', 'EQ', 'VIP'), { type: 'segment', segment_id: 's1' })
const report = () => ({
  valid: false,
  errors: [
    { field: 'definition.nodes[1].config.event_filter.children[0].value', message: '「大於」要填數字。', rule: null, node_id: 'src_1' },
    { field: 'definition.nodes[1].config.event_filter.children[1].field', message: '只能比對事件屬性。', rule: null, node_id: 'src_1' },
    { field: 'definition.nodes[2].config.event_filter', message: '篩選疊太深（最多 5 層）。', rule: null, node_id: 'wait_ev' },
  ],
  warnings: [],
})

describe('驗證錯誤依 field 標到對應條件', () => {
  it('children[0].value 的訊息出現在第 1 列且值欄 aria-invalid；children[1].field 出現在第 2 列且欄位欄 aria-invalid；兩者不串列', async () => {
    efBackend(efDef(THREE), { [VALIDATE]: () => json(report()) })
    const g = await open('加入購物車')
    await userEvent.click(screen.getByRole('button', { name: '驗證' }))
    await screen.findByRole('heading', { name: '驗證結果' })
    await waitFor(() => expect(nodeButton('加入購物車').textContent).toContain('有錯誤'))
    const [r1, r2] = rowsOf(g)
    await waitFor(() => expect(r1.textContent).toContain('「大於」要填數字。'))
    expect(within(r1).getByLabelText('值').getAttribute('aria-invalid')).toBe('true')
    expect(r1.textContent).not.toContain('只能比對事件屬性')
    expect(r2.textContent).toContain('只能比對事件屬性')
    expect(within(r2).getByLabelText('欄位').getAttribute('aria-invalid')).toBe('true')
    expect(r2.textContent).not.toContain('「大於」要填數字')
  })

  it('驗證結果按「定位節點」後，依 field 捲到對應條件列（scrollIntoView 或焦點落在該列內）', async () => {
    const scrolled: Element[] = []
    const orig = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this) }
    try {
      efBackend(efDef(THREE), { [VALIDATE]: () => json(report()) })
      const g = await open('加入購物車')
      await userEvent.click(screen.getByRole('button', { name: '驗證' }))
      await screen.findByRole('heading', { name: '驗證結果' })
      const locates = await screen.findAllByRole('button', { name: '定位節點' })
      scrolled.length = 0
      await userEvent.click(locates[1]) // children[1].field
      const r2 = rowsOf(screen.getByRole('group', { name: SRC_LEGEND }))[1]
      await waitFor(() => {
        const hit = scrolled.some((el) => r2.contains(el)) || r2.contains(document.activeElement)
        expect(hit).toBe(true)
      })
      const [r1] = rowsOf(g)
      expect(scrolled.some((el) => r1?.contains(el) && !r2.contains(el))).toBe(false)
    } finally {
      Element.prototype.scrollIntoView = orig
    }
  })

  it('整個篩選層級的錯誤（超過 5 層）顯示在等事件的篩選區塊內，節點卡「有錯誤」', async () => {
    efBackend(efDef(null, and(leaf('properties.order_total', 'GTE', 500))), { [VALIDATE]: () => json(report()) })
    await open('等結帳 24h', /^只算符合條件的事件/)
    await userEvent.click(screen.getByRole('button', { name: '驗證' }))
    await screen.findByRole('heading', { name: '驗證結果' })
    const g = screen.getByRole('group', { name: /^只算符合條件的事件/ })
    await waitFor(() => expect(g.textContent).toContain('篩選疊太深'))
    expect(nodeButton('等結帳 24h').textContent).toContain('有錯誤')
  })

  it('segment 葉節點：顯示「不支援的條件」「畫面無法編輯」，只能移除；移除後 PUT 不含該葉節點', async () => {
    const ed = efBackend(efDef(and(leaf('properties.cart_total', 'GT', 500), { type: 'segment', segment_id: 's1' })))
    const g = await open('加入購物車')
    expect(g.textContent).toContain('不支援的條件')
    expect(g.textContent).toContain('畫面無法編輯')
    const removes = within(g).getAllByRole('button', { name: '移除這個條件' })
    expect(removes.length).toBe(2)
    await userEvent.click(removes[1])
    const put = await putWith(ed, 'src_1', (f) => f !== null && !JSON.stringify(f).includes('segment'))
    expect(filterOf(put, 'src_1')).toEqual(and(leaf('properties.cart_total', 'GT', 500)))
  })
})
