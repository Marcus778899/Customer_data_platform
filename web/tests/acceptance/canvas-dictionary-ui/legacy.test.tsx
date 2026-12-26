// @vitest-environment jsdom
/**
 * 驗收條件 2：只列已啟用的；舊旅程用到已停用或未登記的欄位、事件時看得出來、內容不遺失，也知道要去哪裡處理。
 * 驗收條件 4：只打開不改的舊草稿，內容原樣保留、不顯示未儲存。
 * 依 docs/ui/audience.md「沒有手動輸入」（停用中但仍被用到的放「這個旅程之前就在用」並標「（已停用）」）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  SURFACES, addNode, and, backendFor, chosenText, cleanup, def, groupOfChosen, leaf, notDirty, openEditor, openNode, openSheet, optionTexts,
  ready, resetEnv, saveDraftNow, screen, select, selectNode, shown, sleep, teardown, typeInto, userEvent, waitFor, waitForPut, within,
  type Def,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const UNAVAILABLE = /已停用|還沒啟用|未啟用|沒有啟用|未登記|還沒登記/
const OLD_GROUP = '這個旅程之前就在用'
const eventBox = (name: RegExp | string = /哪件事|事件名稱/) => ready(() => screen.getByRole('combobox', { name }), 4)

describe('已停用的事件', () => {
  it('進入事件：寫名稱＋「已停用」、放在「這個旅程之前就在用」、指到欄位管理；不算未儲存', async () => {
    const ed = backendFor(def({ event: 'old_checkout' }))
    const panel = await openNode('進入點')
    const sel = await eventBox()
    expect(select(sel).value).toBe('old_checkout')
    await waitFor(() => expect(chosenText(sel)).toBe('舊版結帳（已停用）'))
    expect(groupOfChosen(sel)).toBe(OLD_GROUP)
    expect(optionTexts(sel).join()).not.toContain('沒人用的舊事件')
    expect(panel.textContent).toContain('欄位管理')
    await sleep(300)
    notDirty()
    expect(ed.puts().length).toBe(0)
  })

  it('等事件節點同一套', async () => {
    backendFor(def({ waitEvent: 'old_checkout' }))
    const panel = await openNode('等下單')
    const sel = await eventBox('等這個事件')
    await waitFor(() => expect(chosenText(sel)).toBe('舊版結帳（已停用）'))
    expect(panel.textContent).toContain('欄位管理')
    notDirty()
  })

  it('達標事件、退出事件：寫名稱＋「已停用」', async () => {
    backendFor(def({
      settings: {
        goal: { goal_id: 'g', condition: { type: 'event', event: 'old_checkout' } },
        global_exit: { on_match: 'EXITED', conditions: [{ type: 'event', event: 'old_unused', since: 'ENROLLMENT' }] },
      },
    }))
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
    const goal = await eventBox('達標事件')
    await waitFor(() => expect(chosenText(goal)).toBe('舊版結帳（已停用）'))
    expect(chosenText(screen.getByRole('combobox', { name: '退出事件 1' }))).toBe('沒人用的舊事件（已停用）')
    notDirty()
  })
})

describe('未登記的事件', () => {
  it('選單保留代碼、看得出還沒啟用、指到欄位管理；不算未儲存', async () => {
    const ed = backendFor(def({ event: 'legacy_evt' }))
    const panel = await openNode('進入點')
    const sel = await eventBox()
    expect(select(sel).value).toBe('legacy_evt')
    await waitFor(() => expect(panel.textContent).toContain('欄位管理'))
    expect(panel.textContent).toMatch(UNAVAILABLE)
    await sleep(300)
    notDirty()
    expect(ed.puts().length).toBe(0)
  })
})

describe('已停用、未登記的欄位', () => {
  it.each(SURFACES)('%s：停用欄位寫名稱＋「已停用」，比較與值保留，指到欄位管理', async (surface) => {
    const first = surface === 'filter' ? leaf('properties.old_no', 'IN', ['A,1', 'B']) : leaf('store_code', 'IN', ['A,1', 'B'])
    const s = await openSheet(surface, first)
    const field = within(s.row()).getByLabelText('欄位')
    expect(chosenText(field)).toBe(surface === 'filter' ? '舊單號（已停用）' : '門市代碼（已停用）')
    expect(groupOfChosen(field)).toBe(OLD_GROUP)
    expect(optionTexts(field).join()).not.toContain('沒人用的舊欄位')
    const now = shown(s.row())
    expect(now.op).toBe('IN')
    expect([...now.values].sort()).toEqual(['A,1', 'B'])
    expect(s.panel.textContent).toContain('欄位管理')
    notDirty()
  })

  it.each(SURFACES)('%s：沒停用的那一列選單裡沒有停用欄位', async (surface) => {
    const s = await openSheet(surface, null)
    const texts = optionTexts(within(s.row()).getByLabelText('欄位')).join()
    expect(texts).not.toContain('已停用')
    expect(texts).not.toMatch(/舊單號|門市代碼|沒人用的舊欄位/)
  })

  it.each(SURFACES)('%s：未登記的欄位原樣保留、看得出來、指到欄位管理', async (surface) => {
    const ref = surface === 'filter' ? 'properties.referrer' : 'referrer'
    const s = await openSheet(surface, leaf(ref, 'EQ', '台北,市'))
    expect(shown(s.row())).toMatchObject({ field: ref, op: 'EQ', values: ['台北,市'] })
    expect(s.panel.textContent).toMatch(UNAVAILABLE)
    expect(s.panel.textContent).toContain('欄位管理')
    await sleep(200)
    notDirty()
    expect(s.ed.puts().length).toBe(0)
  })
})

// ---------- 原樣保留 ----------
const FILTER = and(
  leaf('properties.coupon_code', 'IN', ['A,1', 'B、2']),
  leaf('properties.coupon_code', 'EQ', 500),
  leaf('properties.cart_total', 'GT', '500'),
  leaf('properties.cart_total', 'CONTAINS', '5'),
  leaf('properties.channel', 'EQ', '已下架的方案'),
  leaf('properties.old_no', 'EQ', 'x'),
  leaf('properties.referrer', 'NOT_IN', [1, 2]),
  { op: 'OR', children: [leaf('properties.gift', 'EQ', 'true'), leaf('properties.pickup_day', 'EQ', '2026-01-01')] },
  { type: 'segment', segment_id: 's1' },
)
const CONDITION = and(
  leaf('tier', 'IN', [' 台北 ', '台中,市']),
  leaf('total_spent', 'EQ', '00500'),
  leaf('level', 'NOT_IN', ['白金,黑卡', '已下架']),
  leaf('vip', 'EQ', false),
  leaf('tags', 'CONTAINS', 5),
  leaf('birthday', 'IS_NOT_NULL'),
  leaf('store_code', 'NEQ', ''),
  leaf('trigger.properties.referrer', 'EQ', 'y'),
  { type: 'segment', segment_id: 's2', is_member: true },
)
const SETTINGS = {
  reentry: { mode: 'DEDUP_KEY', dedup_key_path: '$.trigger.properties.referrer' },
  goal: { goal_id: 'g', condition: { type: 'event', event: 'legacy_evt' } },
  global_exit: { on_match: 'EXITED', conditions: [leaf('tier', 'IN', ['A,1']), leaf('store_code', 'EQ', 'S1'), leaf('unknown_attr', 'GT', 3)] },
}
const heavy = (): Def => {
  const d = def({ filter: FILTER, condition: CONDITION, settings: SETTINGS })
  d.nodes[2].config.event_filter = and(leaf('properties.order_total', 'GTE', 500), leaf('properties.coupon_code', 'NEQ', 'A，B'))
  return d
}

describe('只打開不改', () => {
  it('每個節點面板與旅程設定都打開過：沒有 PUT、儲存鈕停用、不顯示未儲存', async () => {
    const ed = backendFor(heavy())
    await openEditor()
    for (const name of ['進入點', '等下單', '分流判斷']) {
      await selectNode(name)
      await sleep(400)
      notDirty()
    }
    await userEvent.click(screen.getByRole('button', { name: '旅程設定' }))
    await sleep(400)
    notDirty()
    await saveDraftNow()
    expect(ed.puts().length).toBe(0)
  })

  it('之後改了別的東西再儲存：原本的事件、欄位、比較、值一字不差', async () => {
    const ed = backendFor(heavy())
    await openEditor()
    for (const name of ['進入點', '等下單', '分流判斷']) {
      await selectNode(name)
      await sleep(200)
    }
    await userEvent.click(screen.getByRole('button', { name: '旅程設定' }))
    await sleep(200)
    await typeInto('旅程名稱', '改個名字')
    const put = await waitForPut((b) => b.definition.name === '改個名字', ed)
    const before = heavy()
    expect(put.definition.settings).toEqual(before.settings)
    for (const n of before.nodes) expect(put.definition.nodes.find((x) => x.id === n.id)!.config, n.id).toEqual(n.config)
  })

  it('條件節點改其中一列，其他列原樣', async () => {
    const two = and(leaf('tier', 'EQ', 'VIP'), leaf('level', 'NOT_IN', ['白金,黑卡', '金卡']), leaf('store_code', 'IN', ['A,1']))
    const ed = backendFor(def({ condition: two }))
    const panel = await openNode('分流判斷')
    await ready(() => within(panel).getAllByLabelText('欄位')[0], 4)
    const box = within(panel).getAllByLabelText('值')[0]
    await userEvent.clear(box)
    await userEvent.type(box, 'GOLD')
    const put = await waitForPut((b) => JSON.stringify(b.definition).includes('GOLD'), ed)
    expect(put.definition.nodes[3].config.condition).toEqual(and(leaf('tier', 'EQ', 'GOLD'), two.children[1], two.children[2]))
  })

  it('加新節點不影響舊節點的內容', async () => {
    const ed = backendFor(heavy())
    await openEditor()
    await addNode('等待')
    const put = await waitForPut((b) => b.definition.nodes.length === heavy().nodes.length + 1, ed)
    for (const n of heavy().nodes) expect(put.definition.nodes.find((x) => x.id === n.id)!.config, n.id).toEqual(n.config)
  })
})
