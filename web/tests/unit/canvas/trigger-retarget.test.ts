// 事件屬性說明的判斷順序、換事件清掉幾項（含 React 重複執行時不累加）
import { describe, expect, it } from 'vitest'
import type { Def } from '../../../src/canvas/model'
import { retargetTrigger } from '../../../src/canvas/retarget'
import { triggerContext, triggerNote } from '../../../src/canvas/triggerNote'

const leaf = (field: string) => ({ type: 'attribute', field, operator: 'GT', value: 1 })
const node = (id: string, type: string, config: Record<string, unknown>, name: string | null = null) => ({ id, type, name, config, outputs: {} })

describe('triggerNote', () => {
  it.each([
    ['已選事件（多個入口其中一個）', ['', 'a'], false, '進入旅程的事件'],
    ['已選事件又有受眾入口', ['a'], true, '進入旅程的事件'],
    ['只有受眾入口', [], true, '這是事件的屬性'],
    ['受眾＋還沒選事件的事件入口', [''], true, '先在進入條件'],
    ['沒有任何入口', [], false, '先在進入條件'],
  ])('%s', (_t, entryEvents, hasAudienceEntry, lead) => {
    expect(triggerNote({ entryEvents, hasAudienceEntry }).startsWith(lead)).toBe(true)
  })
  it('還沒選事件的入口也算事件入口', () => {
    const def = { nodes: [node('e', 'EventSourceNode', {})] } as unknown as Def
    expect(triggerContext(def)).toEqual({ entryEvents: [''], hasAudienceEntry: false })
  })
})

describe('retargetTrigger 清了哪些', () => {
  const def = (event: string): Def => ({
    name: 'x',
    description: null,
    settings: { global_exit: { conditions: [leaf('trigger.properties.k'), leaf('total_spent')] } },
    entry_node: 's',
    nodes: [
      node('src', 'EventSourceNode', { event_name: event }),
      node('c1', 'ConditionNode', { condition: { op: 'AND', children: [leaf('trigger.properties.k'), { op: 'OR', children: [leaf('trigger.properties.k')] }] } }),
      node('c2', 'ConditionNode', { condition: { op: 'AND', children: [leaf('total_spent')] } }, '只看客戶'),
    ],
  })
  const field = (ref: string, entry: readonly string[]) =>
    entry.includes('a') && ref.startsWith('trigger.') ? ({ field_id: 'f1', status: 'ACTIVE', data_type: 'NUMBER' } as never) : undefined

  it('巢狀條件一起數，沒有清到的節點不列；重跑結果相同', () => {
    const run = () => retargetTrigger(def('a'), def('b'), field).cleared
    expect(run()).toEqual({ nodes: [{ id: 'c1', name: '條件', count: 2 }], exit: 1 })
    expect(run()).toEqual(run())
  })
  it('換到同一個欄位：什麼都沒清', () => {
    expect(retargetTrigger(def('a'), def('a'), field).cleared).toEqual({ nodes: [], exit: 0 })
  })
})
