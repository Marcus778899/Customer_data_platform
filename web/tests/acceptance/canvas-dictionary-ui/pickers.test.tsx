// @vitest-environment jsdom
/**
 * 驗收條件 1：觸發事件、等待事件、事件篩選、條件節點、旅程設定的事件與欄位都用下拉選、顯示中文名稱，畫布沒有要手打代碼的地方。
 * 驗收條件 2（前半）：只列已啟用的。比較與值的控制項依欄位型別（fields.md §1、§3；journeys.md §4「比較語意」）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ADMIN, JOURNEY_OPS, REFS, SURFACES, addNode, backendFor, choose, chosenText, cleanup, def, expectNoTypingCodes, expectSame, leaf,
  openEditor, openNode, openSheet, optionTexts, optionValues, ready, resetEnv, screen, select, selectNode, shown, teardown, userEvent,
  waitFor, waitForPut, within, type DataType, type Kind, type Surface,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const ACTIVE_EVENTS = ['放入購物車', '完成訂單', '瀏覽商品'].sort()

describe('事件下拉', () => {
  it('進入條件：只列使用中的事件、寫顯示名稱；選了存代碼', async () => {
    const ed = backendFor(def())
    await openNode('進入點')
    const sel = await ready(() => screen.getByRole('combobox', { name: /哪件事|事件名稱/ }), 4)
    expect(optionTexts(sel).sort()).toEqual(ACTIVE_EVENTS)
    expect(select(sel).value).toBe('cart_item_added')
    await choose(sel, ['完成訂單'])
    const put = await waitForPut((b) => b.definition.nodes[1].config.event_name === 'order_completed', ed)
    expect(JSON.stringify(put.definition)).not.toContain('完成訂單')
    expectNoTypingCodes()
  })

  it('等事件：同一套下拉', async () => {
    const ed = backendFor(def())
    await openNode('等下單')
    const sel = await ready(() => screen.getByRole('combobox', { name: '等這個事件' }), 4)
    expect(optionTexts(sel).sort()).toEqual(ACTIVE_EVENTS)
    expect(chosenText(sel)).toBe('完成訂單')
    await choose(sel, ['瀏覽商品'])
    await waitForPut((b) => b.definition.nodes[2].config.event_name === 'product_viewed', ed)
    expectNoTypingCodes()
  })

  it('新草稿「設定進入事件」：只能從選單選', async () => {
    const ed = backendFor({ name: '新旅程', description: null, settings: {}, entry_node: 'start', nodes: [{ id: 'start', type: 'StartNode', name: null, config: {}, outputs: {} }] })
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '設定進入事件' }))
    const sel = await ready(() => screen.getByRole('combobox', { name: /哪件事|事件名稱/ }), 4)
    expectNoTypingCodes()
    await choose(sel, ['放入購物車'])
    await waitForPut((b) => b.definition.nodes.some((n) => n.type === 'EventSourceNode' && n.config.event_name === 'cart_item_added'), ed)
  })

  it('新加的「等事件」節點也是下拉', async () => {
    backendFor(def())
    await openEditor()
    await addNode('等事件')
    await ready(() => screen.getByRole('combobox', { name: '等這個事件' }), 4)
    expectNoTypingCodes()
  })

  it('不再呼叫 field-keys（journeys.md §4：v0.5.0 起前端不使用）', async () => {
    const ed = backendFor(def())
    await openNode('分流判斷')
    await userEvent.click(screen.getByRole('button', { name: /^加入(欄位)?條件$/ }))
    await ready(() => screen.getByLabelText('欄位'), 4)
    expect(ed.api.calls.filter((c) => c.path === '/api/v1/journeys/field-keys')).toEqual([])
  })
})

describe('欄位下拉', () => {
  it('條件節點：客戶資料＋觸發事件的屬性，只列使用中的、寫顯示名稱', async () => {
    const s = await openSheet('cond', null, { me: ADMIN })
    const sel = within(s.row()).getByLabelText('欄位')
    expect(optionValues(sel).sort()).toEqual([
      'birthday', 'city', 'id_card', 'level', 'tags', 'tier', 'total_spent', 'vip',
      ...['cart_total', 'channel', 'coupon_code', 'gift', 'items', 'pickup_day', 'utm_source'].map((k) => `trigger.properties.${k}`),
    ].sort())
    expect(optionTexts(sel)).toEqual(expect.arrayContaining(['會員分級', '車內總額', '身分證字號']))
    expect([...sel.querySelectorAll('optgroup')].map((g) => g.label)).toEqual(['客戶資料', '這個事件的屬性'])
  })

  it('等事件的篩選列的是「那個事件」的屬性', async () => {
    backendFor(def())
    const panel = await openNode('等下單')
    await userEvent.click(within(panel).getByRole('button', { name: '加入第一個條件' }))
    const sel = await ready(() => within(panel).getByLabelText('欄位'), 3)
    expect(optionValues(sel).sort()).toEqual(['properties.coupon_code', 'properties.order_total'])
  })

  it('高度敏感欄位：編輯者看得到、不能選', async () => {
    const s = await openSheet('cond', null)
    const o = [...select(within(s.row()).getByLabelText('欄位')).options].find((x) => x.value === 'id_card')!
    expect(o).toBeTruthy()
    expect(o.disabled).toBe(true)
    expect(o.textContent).toContain('只有管理員能用')
  })

  it('高度敏感欄位：管理員可以選', async () => {
    const s = await openSheet('cond', null, { me: ADMIN })
    const o = [...select(within(s.row()).getByLabelText('欄位')).options].find((x) => x.value === 'id_card')!
    expect(o.disabled).toBe(false)
  })
})

const KINDS: Array<[Kind, DataType]> = [['STRING', 'STRING'], ['NUMBER', 'NUMBER'], ['ENUM', 'ENUM'], ['BOOLEAN', 'BOOLEAN'], ['ARRAY', 'ARRAY'], ['DATE', 'DATE']]
const CASES = SURFACES.flatMap((s) => KINDS.map(([k, t]) => [s, k, t] as [Surface, Kind, DataType]))

describe('比較選單照欄位的 journey_operators', () => {
  it.each(CASES)('%s：%s 欄位', async (surface, kind, type) => {
    const s = await openSheet(surface, null)
    await s.pick('欄位', REFS[surface][kind])
    const cmp = await waitFor(() => within(s.row()).getByLabelText('比較'))
    if (type === 'BOOLEAN') await waitFor(() => expect(optionTexts(cmp).sort()).toEqual(['是', '否', '有填', '沒填'].sort()))
    else await waitFor(() => expect(optionValues(cmp).sort()).toEqual([...JOURNEY_OPS[type]].sort()))
    expect(within(s.row()).queryByRole('group', { name: /值當成/ })).toBeNull()
  })
})

describe('值的控制項與送出的型別依欄位型別', () => {
  it.each(SURFACES)('%s：固定選項從選項挑，送字串', async (surface) => {
    const s = await openSheet(surface, null)
    await s.pick('欄位', REFS[surface].ENUM)
    await s.pick('比較', 'EQ')
    const value = within(s.row()).getByLabelText('值')
    expect(value.tagName).toBe('SELECT')
    expect(optionValues(value)).toEqual(['金卡', '銀卡', '白金,黑卡'])
    await choose(value, ['白金,黑卡'])
    expect((await s.saved())?.value).toBe('白金,黑卡')
    expectSame(s.row(), await s.saved())
  })

  it.each(SURFACES)('%s：固定選項「是其中之一」可挑多個', async (surface) => {
    const s = await openSheet(surface, null)
    await s.pick('欄位', REFS[surface].ENUM)
    await s.pick('比較', 'IN')
    await userEvent.click(within(s.row()).getByRole('button', { name: '白金,黑卡' }))
    await userEvent.click(within(s.row()).getByRole('button', { name: '銀卡' }))
    const got = await s.saved()
    expect([...(got?.value as string[])].sort()).toEqual(['白金,黑卡', '銀卡'].sort())
    expectSame(s.row(), got)
  })

  it.each(SURFACES)('%s：是或否選「是」送 boolean true，沒有值欄', async (surface) => {
    const s = await openSheet(surface, null)
    await s.pick('欄位', REFS[surface].BOOLEAN)
    await s.pick('比較', '否')
    await s.pick('比較', '是')
    expect(within(s.row()).queryByRole('textbox', { name: '值' })).toBeNull()
    const got = await s.saved()
    expect(got).toEqual(leaf(REFS[surface].BOOLEAN, 'EQ', true))
  })

  it.each(SURFACES)('%s：數字欄「等於」送 number；文字欄「等於」打 500 送字串', async (surface) => {
    const s = await openSheet(surface, null)
    await s.pick('欄位', REFS[surface].NUMBER)
    await s.pick('比較', 'EQ')
    await userEvent.type(within(s.row()).getByLabelText('值'), '500')
    expect((await s.saved())?.value).toBe(500)
    await s.pick('欄位', REFS[surface].STRING)
    await s.pick('比較', 'EQ')
    const box = within(s.row()).getByLabelText('值')
    await userEvent.clear(box)
    await userEvent.type(box, '500')
    expect((await s.saved())?.value).toBe('500')
  })

  it.each(SURFACES)('%s：多選清單「包含」打 5 送字串 "5"', async (surface) => {
    const s = await openSheet(surface, null)
    await s.pick('欄位', REFS[surface].ARRAY)
    await s.pick('比較', 'CONTAINS')
    await userEvent.type(within(s.row()).getByLabelText('值'), '5')
    expect(await s.saved()).toEqual(leaf(REFS[surface].ARRAY, 'CONTAINS', '5'))
  })

  it('文字欄位給 /values 的建議值', async () => {
    const s = await openSheet('cond', leaf('tier', 'EQ', 'x'))
    await waitFor(() => expect(s.ed.api.calls.some((c) => c.path === '/api/v1/fields/F-p-tier/values')).toBe(true))
    await waitFor(() => expect(document.querySelector('option[value="一般客"]')).toBeTruthy())
    expect(shown(s.row()).values).toEqual(['x'])
  })
})

describe('旅程設定：達標事件、退出事件、退出屬性、重複進入的判斷欄位', () => {
  const openSettings = async (settings: Record<string, unknown> = {}) => {
    const ed = backendFor(def({ settings }))
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
    return ed
  }
  const combo = (name: string) => ready(() => screen.getByRole('combobox', { name }), 2)

  it('達標事件與退出事件是下拉（只列使用中的事件），存代碼', async () => {
    const ed = await openSettings()
    const goal = await ready(() => screen.getByRole('combobox', { name: '達標事件' }), 4)
    expect(optionTexts(goal).sort()).toEqual(ACTIVE_EVENTS)
    await choose(goal, ['完成訂單'])
    await userEvent.click(screen.getByRole('button', { name: '加入退出事件' }))
    await choose(await combo('退出事件 1'), ['瀏覽商品'])
    const put = await waitForPut((b) => JSON.stringify(b.definition.settings).includes('product_viewed'), ed)
    expect(put.definition.settings.goal).toMatchObject({ condition: { type: 'event', event: 'order_completed' } })
    expect(put.definition.settings.global_exit).toMatchObject({ conditions: [{ type: 'event', event: 'product_viewed' }] })
    expectNoTypingCodes()
  })

  it('重複進入的判斷欄位：列觸發事件的屬性（顯示名稱），存 $.trigger.properties.<鍵>', async () => {
    const ed = await openSettings()
    await userEvent.click(screen.getByRole('radio', { name: /同一筆購物車只進入一次/ }))
    const sel = await ready(() => screen.getByRole('combobox', { name: '判斷用的欄位' }), 4)
    expect(optionTexts(sel)).toEqual(expect.arrayContaining(['折扣代號', '車內總額']))
    expect(optionTexts(sel)).not.toContain('舊單號')
    expect(optionTexts(sel)).not.toContain('會員分級')
    await choose(sel, ['折扣代號'])
    const put = await waitForPut((b) => JSON.stringify(b.definition.settings).includes('coupon_code'), ed)
    expect(put.definition.settings.reentry).toMatchObject({ mode: 'DEDUP_KEY', dedup_key_path: '$.trigger.properties.coupon_code' })
    expectNoTypingCodes()
  })

  it('退出屬性：欄位下拉，比較與值依型別（數字送 number）', async () => {
    const ed = await openSettings()
    await userEvent.click(screen.getByRole('button', { name: '加入客戶屬性條件' }))
    const field = await ready(() => screen.getByRole('combobox', { name: '退出屬性 1' }), 4)
    await choose(field, ['累積消費'])
    const cmp = screen.getByLabelText('退出比較 1')
    await waitFor(() => expect(optionValues(cmp).sort()).toEqual([...JOURNEY_OPS.NUMBER].sort()))
    await choose(cmp, ['GT'])
    await userEvent.type(screen.getByLabelText('退出值 1'), '500')
    const put = await waitForPut((b) => JSON.stringify(b.definition.settings).includes('"value":500'), ed)
    expect(put.definition.settings.global_exit).toMatchObject({ conditions: [leaf('total_spent', 'GT', 500)] })
    expectNoTypingCodes()
  })

  it('退出屬性是文字欄位：打 true、500 都存字串', async () => {
    const ed = await openSettings()
    await userEvent.click(screen.getByRole('button', { name: '加入客戶屬性條件' }))
    await choose(await ready(() => screen.getByRole('combobox', { name: '退出屬性 1' }), 4), ['會員分級'])
    await choose(screen.getByLabelText('退出比較 1'), ['EQ'])
    for (const text of ['true', '500']) {
      const box = screen.getByLabelText('退出值 1')
      await userEvent.clear(box)
      await userEvent.type(box, text)
      await waitForPut((b) => JSON.stringify(b.definition.settings).includes(`"value":"${text}"`), ed)
    }
  })

  it('進入點的事件篩選列：欄位下拉沒有手動輸入，面板沒有要打代碼的欄位', async () => {
    const s = await openSheet('filter', null)
    expectNoTypingCodes()
    await selectNode('分流判斷')
    expect(s.ed.puts().length).toBe(0)
  })
})
