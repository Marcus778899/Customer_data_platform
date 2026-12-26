// @vitest-environment jsdom
/**
 * 驗收條件 5（前半）：字典載入中、載入失敗、一個都沒啟用時都有說明，編輯中的內容不遺失（docs/ui/audience.md「狀態」選單列）。
 * 驗收條件 6：節點卡片與驗證訊息顯示名稱，查不到才顯示代碼；驗證訊息沒有規則編號時不顯示「undefined」。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DRAFT_PATH, and, backendFor, bodyText, card, chosenText, cleanup, def, deferred, dictionaryRoutes, json, leaf, notDirty, openEditor, openNode,
  problem, ready, resetEnv, richDictionary, saveDraftNow, screen, select, selectNode, teardown, typeInto, userEvent, waitFor, waitForPut, within,
  type Call,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const EVENTS = 'GET /api/v1/event-definitions'
const FIELDS = 'GET /api/v1/fields'
const real = (key: string) => (c: Call) => dictionaryRoutes(richDictionary())[key](c)
const entry = () => screen.getByRole('combobox', { name: /哪件事|事件名稱/ })

describe('載入中', () => {
  it('事件選單停用、原本的事件不遺失；回來後顯示名稱', async () => {
    const gate = deferred<Response>()
    let asked: Call | undefined
    const ed = backendFor(def(), { routes: { [EVENTS]: (c) => { asked = c; return gate.promise.then((r) => r.clone()) } } })
    await openNode('進入點')
    await waitFor(() => expect(asked).toBeTruthy())
    expect(select(entry()).disabled).toBe(true)
    await saveDraftNow()
    expect(ed.puts().length).toBe(0)
    gate.resolve(real(EVENTS)(asked!))
    await waitFor(() => expect(select(entry()).disabled).toBe(false))
    expect(select(entry()).value).toBe('cart_item_added')
    expect(chosenText(entry())).toBe('放入購物車')
    notDirty()
  })

  it('載入中改別的欄位再儲存：事件與條件原樣', async () => {
    const d = def({ filter: and(leaf('properties.coupon_code', 'IN', ['A,1'])) })
    const ed = backendFor(d, { routes: { [EVENTS]: () => new Promise<Response>(() => {}), [FIELDS]: () => new Promise<Response>(() => {}) } })
    await openNode('進入點')
    await typeInto('名稱', '新名稱')
    const put = await waitForPut((b) => b.definition.nodes[1].name === '新名稱', ed)
    expect(put.definition.nodes[1].config).toEqual(d.nodes[1].config)
  })
})

describe('載入失敗', () => {
  it('事件清單失敗：有說明與重試、原本選的保留；重試成功後可選', async () => {
    let fail = true
    const ed = backendFor(def(), { routes: { [EVENTS]: (c) => (fail ? problem(503, 'UNAVAILABLE') : real(EVENTS)(c)) } })
    const panel = await openNode('進入點')
    await waitFor(() => expect(panel.textContent).toMatch(/載不到|載入失敗|無法載入|沒有載入/))
    expect(select(entry()).value).toBe('cart_item_added')
    fail = false
    await userEvent.click(within(panel).getAllByRole('button', { name: /重試/ })[0])
    await waitFor(() => expect(chosenText(entry())).toBe('放入購物車'))
    await ready(entry, 4)
    expect(panel.textContent).not.toMatch(/載不到|載入失敗|無法載入|沒有載入/)
    notDirty()
    expect(ed.puts().length).toBe(0)
  })

  it('欄位清單失敗：條件節點有說明與重試，條件不遺失', async () => {
    let fail = true
    const first = leaf('tier', 'IN', ['台北,市', 'B'])
    const ed = backendFor(def({ condition: and(first) }), { routes: { [FIELDS]: (c) => (fail ? problem(500, 'INTERNAL_ERROR') : real(FIELDS)(c)) } })
    const panel = await openNode('分流判斷')
    await waitFor(() => expect(panel.textContent).toMatch(/載不到|載入失敗|無法載入|沒有載入/))
    await typeInto('名稱', '新名稱')
    const put = await waitForPut((b) => b.definition.nodes[3].name === '新名稱', ed)
    expect(put.definition.nodes[3].config.condition).toEqual(and(first))
    fail = false
    await userEvent.click(within(panel).getAllByRole('button', { name: /重試/ })[0])
    await waitFor(() => expect(chosenText(within(panel).getByLabelText('欄位'))).toBe('會員分級'))
  })
})

describe('一個都沒啟用', () => {
  const none = () => ({ events: [], fields: [] })

  it('沒有任何事件：「管理員還沒啟用任何事件」', async () => {
    backendFor(def({ event: '' }), { dictionary: none() })
    const panel = await openNode('進入點')
    await waitFor(() => expect(panel.textContent).toContain('管理員還沒啟用任何事件'))
  })

  it('沒有任何欄位：條件節點說明要請管理員啟用', async () => {
    backendFor(def(), { dictionary: none() })
    const panel = await openNode('分流判斷')
    const add = within(panel).getByRole('button', { name: /^加入(欄位)?條件$/ })
    if (!(add as HTMLButtonElement).disabled) await userEvent.click(add)
    await waitFor(() => expect(panel.textContent).toMatch(/啟用/))
    expect(panel.textContent).toContain('欄位管理')
  })
})

describe('節點卡顯示名稱', () => {
  it('進入、等事件卡寫事件名稱，不寫代碼', async () => {
    backendFor(def())
    await openEditor()
    await waitFor(() => expect(card('進入點')).toContain('放入購物車'))
    expect(card('進入點')).not.toContain('cart_item_added')
    expect(card('等下單')).toContain('完成訂單')
    expect(card('等下單')).not.toContain('order_completed')
  })

  it('一項篩選寫欄位的顯示名稱', async () => {
    backendFor(def({ filter: and(leaf('properties.cart_total', 'GT', 500)) }))
    await openEditor()
    await waitFor(() => expect(card('進入點')).toContain('車內總額'))
    expect(card('進入點')).not.toMatch(/cart_total|購物車金額/)
  })

  it('查不到的事件、欄位才寫代碼', async () => {
    backendFor(def({ event: 'legacy_evt' }))
    await openEditor()
    await waitFor(() => expect(card('等下單')).toContain('完成訂單'))
    expect(card('進入點')).toContain('legacy_evt')
    cleanup()
    backendFor(def({ filter: and(leaf('properties.referrer', 'EQ', 'x')) }))
    await openEditor()
    await waitFor(() => expect(card('進入點')).toContain('referrer'))
  })

  it('換事件後節點卡跟著換名稱', async () => {
    backendFor(def())
    await openNode('進入點')
    const sel = await ready(entry, 4)
    await userEvent.selectOptions(sel, 'product_viewed')
    await waitFor(() => expect(card('進入點')).toContain('瀏覽商品'))
  })

  it('條件面板的白話句用顯示名稱', async () => {
    backendFor(def({ condition: and(leaf('total_spent', 'GT', 500), leaf('trigger.properties.cart_total', 'LT', 9)) }))
    const panel = await openNode('分流判斷')
    await waitFor(() => expect(panel.textContent).toContain('『累積消費』'))
    expect(panel.textContent).toContain('『車內總額』')
  })
})

describe('驗證訊息', () => {
  const validate = async (rule: Record<string, unknown>) => {
    backendFor(def(), {
      routes: {
        [`POST ${DRAFT_PATH}/validate`]: () => json({
          valid: false,
          errors: [{ field: 'definition.nodes[1].config.event_name', message: '「進入點」用的事件已停用。', node_id: 'src_1', ...rule }],
          warnings: [{ field: 'definition.settings', message: '提醒一下。', node_id: null, ...rule }],
        }),
      },
    })
    await openEditor()
    await userEvent.click(screen.getByRole('button', { name: '驗證' }))
    await screen.findByRole('heading', { name: '驗證結果' })
    await selectNode('進入點').catch(() => {})
  }

  it.each([['沒有 rule 這個鍵', {}], ['rule 是 null', { rule: null }]])('%s：不顯示 undefined、null，也不顯示規則編號', async (_n, rule) => {
    await validate(rule)
    await waitFor(() => expect(bodyText()).toContain('用的事件已停用'))
    expect(bodyText()).not.toMatch(/undefined|規則 null|・規則/)
  })

  it('有規則編號照舊顯示', async () => {
    await validate({ rule: 7 })
    await waitFor(() => expect(bodyText()).toContain('規則 7'))
  })
})
