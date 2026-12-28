// @vitest-environment jsdom
/**
 * canvas-audience-ui：進入方式切換、受眾入口設定、事件入口限定受眾、受眾入口的畫布行為與送審（驗收條件 1、2、5）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DRAFT_PATH, NAME, SEG, all, audNode, card, choose, cleanup, combo, eventNode, journey, json, leaf, nodeButton, nodeById,
  open, openEditor, openNode, panelOf, pickAudience, radio, resetEnv, screen, selectNode, startOnly, teardown,
  userEvent, waitFor, waitForPut, within, bodyText, expectNoSegmentId, byType, seg, quoted,
} from './fixtures'
import type { Def, PutBody } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const config = (b: PutBody, id: string) => nodeById(b.definition, id)!.config
const DEBOUNCE = /多久內再回來/
const deb = () => screen.getByRole('group', { name: DEBOUNCE })

async function setDebounce(amount: string, unit: '天' | '小時') {
  await userEvent.selectOptions(within(deb()).getByLabelText('單位'), within(deb()).getByRole('option', { name: unit }))
  const box = within(deb()).getByLabelText('多久')
  await userEvent.clear(box)
  await userEvent.type(box, amount)
}

describe('新草稿的兩種進入方式', () => {
  it('空狀態問「客戶怎麼進入這個旅程？」，有「做了某件事」「進入某個受眾」兩顆鈕（附圖示），開始卡寫「還沒設定誰會進入」', async () => {
    open(startOnly())
    await openEditor()
    expect(await screen.findByText('客戶怎麼進入這個旅程？')).toBeTruthy()
    for (const name of ['做了某件事', '進入某個受眾']) expect(screen.getByRole('button', { name }).querySelector('svg'), name).toBeTruthy()
    expect(bodyText()).toContain('還沒設定誰會進入')
  })

  it('「進入某個受眾」→ 草稿多一個受眾入口接在開始後面；受眾用下拉選、間隔預設 1 天', async () => {
    const ed = open(startOnly())
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '進入某個受眾' }))
    await waitFor(() => expect(radio('進入某個受眾').checked).toBe(true))
    expect((within(deb()).getByLabelText('多久') as HTMLInputElement).value).toBe('1')
    expect((within(deb()).getByLabelText('單位') as HTMLSelectElement).selectedOptions[0].textContent).toBe('天')
    await pickAudience('哪個受眾', NAME.value)
    const put = await waitForPut((b) => byType(b.definition, 'AudienceSourceNode')[0]?.config.segment_id === SEG.value, ed)
    const entry = byType(put.definition, 'AudienceSourceNode')[0]
    expect([undefined, 'ON_ENTER']).toContain(entry.config.mode)
    expect([undefined, 'P1D']).toContain(entry.config.debounce)
    expect(byType(put.definition, 'EventSourceNode')).toEqual([])
    expect(put.definition.nodes[0].outputs.next).toBe(entry.id)
    expectNoSegmentId()
  })
})

describe('受眾入口的重新進入間隔（1 小時～365 天）', () => {
  it.each([
    ['1', '小時', 'PT1H'],
    ['36', '小時', 'PT36H'],
    ['8760', '小時', 'PT8760H'],
    ['365', '天', 'P365D'],
  ] as const)('%s %s → debounce = %s', async (amount, unit, iso) => {
    const ed = open(journey(audNode({ debounce: 'P2D' })))
    await openNode('進入沉睡客戶')
    await setDebounce(amount, unit)
    await waitForPut((b) => config(b, 'aud_1').debounce === iso, ed)
    expect(bodyText()).not.toContain('要在 1 小時到 365 天之間')
  })

  it.each([
    ['0', '天'],
    ['366', '天'],
    ['400', '天'],
    ['8761', '小時'],
  ] as const)('%s %s 超出範圍：欄位下方說明', async (amount, unit) => {
    open(journey(audNode()))
    await openNode('進入沉睡客戶')
    await setDebounce(amount, unit)
    await waitFor(() => expect(bodyText()).toContain('要在 1 小時到 365 天之間'))
  })

  it('已存的值照樣顯示', async () => {
    open(journey(audNode({ debounce: 'PT12H' })))
    await openNode('進入沉睡客戶')
    expect((within(deb()).getByLabelText('多久') as HTMLInputElement).value).toBe('12')
    expect((within(deb()).getByLabelText('單位') as HTMLSelectElement).selectedOptions[0].textContent).toBe('小時')
  })
})

describe('切換進入方式：保留另一種已填的內容', () => {
  const FILTER = all(leaf('properties.cart_total', 'GT', 500))
  it('事件 → 受眾 → 事件 → 受眾：事件、篩選、限定受眾、受眾、間隔都還在', async () => {
    const ed = open(journey(eventNode({ event_filter: FILTER, profile_filter: seg(SEG.vip) })))
    await openNode('進入點')
    await userEvent.click(radio('進入某個受眾'))
    await pickAudience('哪個受眾', NAME.value)
    await setDebounce('3', '天')
    let put = await waitForPut((b) => byType(b.definition, 'AudienceSourceNode').length === 1, ed)
    const aud = byType(put.definition, 'AudienceSourceNode')[0]
    expect(aud.config).toMatchObject({ segment_id: SEG.value, debounce: 'P3D' })
    expect(aud.config.event_name).toBeUndefined()
    expect(aud.config.event_filter).toBeUndefined()
    expect(aud.config.profile_filter).toBeUndefined()
    expect(aud.outputs.next).toBe('wait_1')
    expect(put.definition.nodes[0].outputs.next).toBe(aud.id)

    await userEvent.click(radio('做了某件事'))
    put = await waitForPut((b) => byType(b.definition, 'EventSourceNode').length === 1, ed)
    const ev = byType(put.definition, 'EventSourceNode')[0]
    expect(ev.config).toEqual({ event_name: 'cart_item_added', event_filter: FILTER, profile_filter: seg(SEG.vip) })
    expect(ev.outputs.next).toBe('wait_1')
    expect(byType(put.definition, 'AudienceSourceNode')).toEqual([])

    await userEvent.click(radio('進入某個受眾'))
    put = await waitForPut((b) => byType(b.definition, 'AudienceSourceNode').length === 1, ed)
    expect(byType(put.definition, 'AudienceSourceNode')[0].config).toMatchObject({ segment_id: SEG.value, debounce: 'P3D' })
  })

  it('改用受眾進入：條件節點引用觸發事件屬性的條件原樣保留；欄位選單不列「這個事件的屬性」', async () => {
    const cond = all(leaf('trigger.properties.cart_total', 'GT', 500))
    const ed = open(journey(eventNode(), cond))
    await openNode('進入點')
    await userEvent.click(radio('進入某個受眾'))
    await pickAudience('哪個受眾', NAME.value)
    const put = await waitForPut((b) => byType(b.definition, 'AudienceSourceNode').length === 1, ed)
    expect(config(put, 'cond_1').condition).toEqual(cond)

    await selectNode('分流判斷')
    const panel = panelOf('分流判斷')
    await userEvent.click(within(panel).getByRole('button', { name: /^加入(欄位)?條件$/ }))
    const fields = within(panel).getAllByLabelText('欄位').at(-1) as HTMLSelectElement
    await waitFor(() => expect([...fields.options].map((o) => o.value)).toContain('tier'))
    expect([...fields.querySelectorAll('optgroup')].map((g) => g.label)).not.toContain('這個事件的屬性')
  })
})

describe('用受眾進入時的重複進入規則', () => {
  const MODES = () => within(screen.getByRole('group', { name: '同一位客戶可以再次進入嗎？' })).getAllByRole('radio').map((r) => r.closest('label')!.textContent!.trim())
  const openSettings = async () => {
    await openEditor()
    await userEvent.click(screen.getByRole('button', { name: '旅程設定' }))
  }

  it('只剩「每位客戶只進入一次」「隔一段時間才可再進入」「不限制」，沒有「同一個值」', async () => {
    open(journey(audNode()))
    await openSettings()
    await waitFor(() => expect(MODES().length).toBe(3))
    const [once, cooldown, unlimited] = MODES()
    expect(once).toMatch(/^每位客戶只進入一次/)
    expect(cooldown).toMatch(/^隔一段時間才可再進入/)
    expect(unlimited).toMatch(/^不限制/)
  })

  it('原本選了「同一個值…」：要求重選；選了之後訊息消失、存新的規則', async () => {
    const ed = open(journey(audNode(), undefined, { reentry: { mode: 'DEDUP_KEY', dedup_key_path: '$.trigger.properties.cart_id' } }))
    await openSettings()
    await waitFor(() => expect(bodyText()).toContain('要看事件屬性，用受眾進入時不能用'))
    expect(MODES().join()).not.toContain('同一')
    await userEvent.click(screen.getByRole('radio', { name: /^每位客戶只進入一次/ }))
    expect(bodyText()).not.toContain('要看事件屬性')
    await waitForPut((b) => (b.definition.settings.reentry as { mode: string }).mode === 'ONCE', ed)
  })

  it('用事件進入時照舊有「同一個值」的選項', async () => {
    open(journey(eventNode()))
    await openSettings()
    await waitFor(() => expect(MODES().join()).toContain('同一'))
  })
})

describe('事件入口限定受眾（journeys.md §4.2 profile_filter）', () => {
  const limit = () => combo(/限定受眾/)
  const who = () => screen.queryByRole('combobox', { name: '哪個受眾' })

  it('預設「不限」、沒有受眾下拉；只讓在／不在受眾裡 → profile_filter；改回不限 → 清掉', async () => {
    const ed = open(journey(eventNode()))
    await openNode('進入點')
    expect(limit().selectedOptions[0].textContent).toBe('不限')
    expect([...limit().options].map((o) => o.textContent)).toEqual(expect.arrayContaining(['不限', '只讓在受眾裡的人進入', '只讓不在受眾裡的人進入']))
    expect(limit().options.length).toBe(3)
    expect(who()).toBeNull()

    await choose(limit(), ['只讓在受眾裡的人進入'])
    await pickAudience('哪個受眾', NAME.vip)
    let put = await waitForPut((b) => !!config(b, 'src_1').profile_filter, ed)
    expect(config(put, 'src_1').profile_filter).toEqual({ type: 'segment', segment_id: SEG.vip, is_member: true })

    await choose(limit(), ['只讓不在受眾裡的人進入'])
    put = await waitForPut((b) => (config(b, 'src_1').profile_filter as { is_member?: boolean })?.is_member === false, ed)
    expect(config(put, 'src_1').profile_filter).toEqual({ type: 'segment', segment_id: SEG.vip, is_member: false })
    expect(config(put, 'src_1').event_name).toBe('cart_item_added')

    await choose(limit(), ['不限'])
    await waitForPut((b) => !config(b, 'src_1').profile_filter, ed)
    expect(who()).toBeNull()
  })

  it.each([
    ['只限', true, {}, quoted('只限', NAME.vip)],
    ['排除', false, {}, quoted('排除', NAME.vip)],
    ['受眾＋篩選', true, { event_filter: all(leaf('properties.cart_total', 'GT', 500)) }, /符合 2 項條件/],
  ] as const)('節點卡摘要：%s', async (_t, member, extra, want) => {
    open(journey(eventNode({ profile_filter: seg(SEG.vip, member), ...extra })))
    await openEditor()
    await waitFor(() => expect(nodeButton('進入點').textContent).toMatch(want))
    expectNoSegmentId()
  })
})

describe('受眾入口在編輯畫布', () => {
  const nodeEl = () => document.querySelector<HTMLElement>('.react-flow__node[data-id="aud_1"]')!

  it('名稱、「來源」、摘要「進入這個受眾時」、一個出口；面板有「下一步」', async () => {
    open(journey(audNode()))
    await openEditor()
    await waitFor(() => expect(nodeButton('進入沉睡客戶')).toBeTruthy())
    expect(card('進入沉睡客戶')).toContain('來源')
    expect(card('進入沉睡客戶')).toContain('進入這個受眾時')
    expect(nodeEl().querySelectorAll('.out-btn').length).toBe(1)
    expect(nodeEl().textContent).not.toContain('AudienceSourceNode')
    const panel = await openNode('進入沉睡客戶')
    expect(panel.textContent).toContain('進入條件')
    expect(panel.textContent).not.toContain('AudienceSourceNode')
    expect((within(panel).getByLabelText('進入後') as HTMLSelectElement).value).toBe('wait_1')
    await waitFor(() => expect(combo('哪個受眾').selectedOptions[0].textContent).toBe(NAME.value))
  })

  it('沒有名稱時用白話名稱，不露程式型別', async () => {
    open(journey(audNode({}, null)))
    await openEditor()
    await waitFor(() => expect(nodeEl()).toBeTruthy())
    expect(nodeEl().textContent).toContain('進入這個受眾時')
    expect(document.body.textContent).not.toContain('AudienceSourceNode')
  })

  it('不能被連線指向：其他節點的「下一步」選單沒有它', async () => {
    for (const [name, label] of [['分流判斷', '否'], ['提醒信', '送出後']]) {
      cleanup()
      open(journey(audNode()))
      const panel = await openNode(name)
      const texts = [...(within(panel).getByLabelText(label) as HTMLSelectElement).options].map((o) => o.textContent)
      expect(texts, name).toContain('流程結束')
      expect(texts, name).not.toContain('進入沉睡客戶')
    }
  })

  it('不能刪除：沒有「刪除節點」鈕，按 Delete 也還在', async () => {
    open(journey(audNode()))
    const panel = await openNode('進入沉睡客戶')
    expect(within(panel).queryByRole('button', { name: '刪除節點' })).toBeNull()
    nodeButton('進入沉睡客戶').focus()
    await userEvent.keyboard('{Delete}')
    expect(nodeButton('進入沉睡客戶')).toBeTruthy()
    expect(bodyText()).not.toContain('已刪除節點')
  })
})

describe('只有受眾入口的旅程可以送審', () => {
  it('沒有「先設定…才能送審」與空狀態；送審對話框確認後 POST submit', async () => {
    const d: Def = journey(audNode())
    const ed = open(d, {
      routes: {
        [`POST ${DRAFT_PATH}/submit`]: () => json({
          review_id: '01JDREVIEW00000000000001', journey_id: 'x', action: 'PUBLISH', status: 'PENDING', revision: 4, base_version: null, note: null,
          submitted_by: null, submitted_at: '2026-12-20T02:00:00Z', decided_by: null, decided_at: null, reason: null, version: null,
        }, 201),
      },
    })
    await openEditor()
    await waitFor(() => expect(nodeButton('進入沉睡客戶')).toBeTruthy())
    expect(bodyText()).not.toMatch(/才能送審/)
    expect(screen.queryByText('客戶怎麼進入這個旅程？')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '送審' }))
    const dlg = await screen.findByRole('dialog', { name: /送審/ })
    await userEvent.click(within(dlg).getByRole('button', { name: '送審' }))
    await waitFor(() => expect(ed.api.calls.filter((c) => c.path === `${DRAFT_PATH}/submit`).length).toBe(1))
  })
})
