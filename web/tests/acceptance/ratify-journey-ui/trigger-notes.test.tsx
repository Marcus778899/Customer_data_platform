// @vitest-environment jsdom
/**
 * A1-1～A1-4：條件用到事件屬性時說明真正的原因。入口的每一種組合 × 欄位啟用、停用、查不到 × 條件節點、退出屬性、判斷用的欄位。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ENTRIES, PROP, SAY, SEG, all, audNode, audienceRoutes, backendFor, cleanup, dictWithPing, eventNode, expectedNote, leaf, openEditor, openNode,
  ready, resetEnv, said, screen, selectNode, teardown, userEvent, waitFor, within,
  type Def, type Entries, type FieldState, type N,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

function build(e: Entries, condition: unknown, settings: Record<string, unknown> = {}): Def {
  const sources: N[] = e.events.map((event_name, i) => ({ ...eventNode(), id: `src_${i + 1}`, name: `事件入口 ${i + 1}`, config: { event_name }, outputs: { next: 'cond_1' } }))
  if (e.audience) sources.push(audNode({ segment_id: SEG.value }, '受眾進入', 'aud_1', 'cond_1'))
  const entry = sources.map((s) => s.id)
  return {
    name: '棄單挽回', description: null, settings, entry_node: 'start',
    nodes: [
      { id: 'start', type: 'StartNode', name: null, config: {}, outputs: entry.length === 0 ? { next: 'cond_1' } : { next: entry.length === 1 ? entry[0] : entry } },
      ...sources,
      { id: 'cond_1', type: 'ConditionNode', name: '分流判斷', config: { condition }, outputs: { yes: 'end_1', no: 'end_1' } },
      { id: 'end_1', type: 'EndNode', name: '流程結束', config: {}, outputs: {} },
    ],
  }
}
const run = (d: Def) => backendFor(d, { dictionary: dictWithPing(), routes: audienceRoutes() })
const openSettings = async () => {
  await openEditor()
  await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
  return screen.findByRole('complementary', { name: /旅程設定/ })
}
const STATES: FieldState[] = ['啟用', '停用', '查不到']
const CASES = ENTRIES.flatMap(([title, entries]) => STATES.map((state) => [title, state, entries] as const))
const oneOrNone = (s: string | null) => (s ? [s] : [])

describe('條件節點', () => {
  it.each(CASES)('%s × 欄位%s', async (_t, state, entries) => {
    run(build(entries, all(leaf(`trigger.properties.${PROP[state]}`, 'EQ', '1'))))
    const panel = await openNode('分流判斷')
    await ready(() => within(panel).getByLabelText('欄位'), 3)
    await waitFor(() => expect(said(panel)).toEqual(oneOrNone(expectedNote(entries, state))))
  })
})

describe('退出屬性', () => {
  it.each(CASES)('%s × 欄位%s', async (_t, state, entries) => {
    run(build(entries, all(), { global_exit: { on_match: 'EXITED', conditions: [leaf(`trigger.properties.${PROP[state]}`, 'EQ', '1')] } }))
    const panel = await openSettings()
    await ready(() => within(panel).getByRole('combobox', { name: '退出屬性 1' }), 3)
    await waitFor(() => expect(said(panel)).toEqual(oneOrNone(expectedNote(entries, state))))
  })
})

describe('判斷用的欄位（用受眾進入時沒有這個欄位）', () => {
  const dedup = (key: string) => ({ reentry: { mode: 'DEDUP_KEY', ...(key && { dedup_key_path: `$.trigger.properties.${key}` }) } })
  const byEvent = CASES.filter(([, , e]) => !e.audience)

  it.each(byEvent)('%s × 欄位%s', async (_t, state, entries) => {
    run(build(entries, all(), dedup(PROP[state])))
    const panel = await openSettings()
    await ready(() => within(panel).getByRole('combobox', { name: '判斷用的欄位' }), 1)
    const chosen = entries.events.some(Boolean)
    // 還沒選事件時，下拉下方再多一句「沒有欄位可以選」
    const want = [...oneOrNone(expectedNote(entries, state)), ...(chosen ? [] : [SAY.pickEventFirst])]
    await waitFor(() => expect(said(panel).sort()).toEqual(want.sort()))
  })

  it.each(ENTRIES.filter(([, e]) => !e.audience && !e.events.some(Boolean)))('%s、還沒選欄位：只說先選事件', async (_t, entries) => {
    run(build(entries, all(), dedup('')))
    const panel = await openSettings()
    await waitFor(() => expect(said(panel)).toEqual([SAY.pickEventFirst]))
  })

  it('已選事件而事件沒有任何屬性：原句不變', async () => {
    run(build({ events: ['ping'], audience: false }, all(), dedup('')))
    const panel = await openSettings()
    await waitFor(() => expect(said(panel)).toEqual([SAY.noProps]))
  })
})

describe('客戶資料的欄位查不到：原句不變', () => {
  it.each(ENTRIES)('%s', async (_t, entries) => {
    run(build(entries, all(leaf('ghost_attr', 'EQ', '1'))))
    const panel = await openNode('分流判斷')
    await ready(() => within(panel).getByLabelText('欄位'), 3)
    await waitFor(() => expect(said(panel)).toEqual([SAY.notEnabled]))
  })
})

describe('事件篩選裡查不到的屬性：原句不變', () => {
  it('進入點的事件篩選', async () => {
    const d = build({ events: ['cart_item_added'], audience: false }, all())
    d.nodes[1].config.event_filter = all(leaf('properties.ghost', 'EQ', '1'))
    run(d)
    const panel = await openNode('事件入口 1')
    await waitFor(() => expect(said(panel)).toEqual([SAY.notEnabled]))
  })
})

describe('剛換事件', () => {
  it('換成沒有這個屬性的事件：寫「進入旅程的事件沒有啟用這個屬性」', async () => {
    run(build({ events: ['cart_item_added'], audience: false }, all(leaf('trigger.properties.cart_total', 'GT', 1))))
    const panel = await openNode('事件入口 1')
    const event = () => within(panel).getByRole('combobox', { name: '哪件事' })
    await ready(event)
    await userEvent.selectOptions(event(), 'order_completed')
    await selectNode('分流判斷')
    const cond = await screen.findByRole('complementary', { name: /分流判斷/ })
    await waitFor(() => expect(said(cond)).toEqual([SAY.notOnEvent]))
  })
})
