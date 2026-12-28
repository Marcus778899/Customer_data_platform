import { describe, expect, it } from 'vitest'
import { debounceInRange, debounceValue } from '../../../src/canvas/debounce'
import { layoutAll, summaryOf, type Cond, type Def, type DefNode } from '../../../src/canvas/model'
import { buildExamples, conditionSentence, evalTree, exampleFor, isFilled, keyOf, leavesOf, prune, sampleFields } from '../../../src/canvas/tryEval'
import { diffNodes } from '../../../src/pages/review/model'
import { segmentsOf } from '../../../src/pages/review/audienceRefs'

const seg = (segment_id: string, is_member = true) => ({ type: 'segment' as const, segment_id, is_member })
const tier = { type: 'attribute' as const, field: 'tier', operator: 'EQ', value: 'gold' }
const names = { event: (n: string) => n, eventField: (k: string) => k, condField: (k: string) => k, audience: (id: string) => ({ a: 'VIP' })[id] }
const node = (type: string, config: Record<string, unknown>): DefNode => ({ id: 'n', type, name: null, config, outputs: {} })

describe('受眾判斷的試算', () => {
  const tree: Cond = { op: 'AND', children: [seg('a', false), tier] }
  it('在／不在依 is_member 判斷', () => {
    const run = (member: boolean) => evalTree(tree, (l) => (keyOf(l) === 'tier' ? 'gold' : member))
    expect(run(false)).toBe(true)
    expect(run(true)).toBe(false)
  })
  it('沒選受眾的列不參與試算', () => {
    expect(prune({ op: 'AND', children: [seg('')] })).toBeNull()
    expect(isFilled(seg(''))).toBe(false)
    expect(leavesOf(prune({ op: 'AND', children: [seg(''), tier] })!)).toEqual([tier])
  })
  it('句子與範例用「在裡面／不在裡面」', () => {
    expect(conditionSentence(tree, (k) => (k === 'tier' ? '等級' : 'VIP'))).toContain('不在『VIP』裡')
    expect(sampleFields(leavesOf(tree)).map((f) => f.field)).toEqual(['segment:a', 'tier'])
    const examples = buildExamples(tree)!
    expect(examples.yes!.map((r) => r.shown)).toContain('不在裡面')
    expect(examples.no).not.toBeNull()
  })
})

describe('日期欄位的範例值像日期', () => {
  it.each(['DATE', 'DATETIME'])('%s', (type) => {
    const leaf = { type: 'attribute' as const, field: 'd', operator: 'EQ', value: '2026-01-15' }
    const miss = exampleFor(leaf, false, { type, allowed: [] } as never)
    expect(String(miss.value)).toMatch(/^\d{4}-\d{2}-\d{2}/)
  })
})

describe('受眾入口的重新進入間隔', () => {
  it('1 小時到 365 天', () => {
    expect(debounceInRange('1', 'H')).toBe(true)
    expect(debounceInRange('8760', 'H')).toBe(true)
    expect(debounceInRange('8761', 'H')).toBe(false)
    expect(debounceInRange('0', 'D')).toBe(false)
    expect(debounceInRange('366', 'D')).toBe(false)
    expect(debounceInRange('59', 'M')).toBe(false)
    expect(debounceInRange('1.5', 'D')).toBe(false)
    expect(debounceValue('2', 'D')).toBe('P2D')
    expect(debounceValue('', 'D')).toBe('')
  })
})

describe('節點卡摘要與排版', () => {
  it('受眾名稱；查不到用替代句，不露 ID', () => {
    expect(summaryOf(node('ConditionNode', { condition: { op: 'AND', children: [seg('a')] } }), names)).toBe('在「VIP」裡')
    expect(summaryOf(node('ConditionNode', { condition: { op: 'AND', children: [seg('zz', false)] } }), names)).toBe('不在「指定的受眾」裡')
    expect(summaryOf(node('EventSourceNode', { event_name: 'x', profile_filter: seg('a', false) }), names)).toBe('排除「VIP」')
  })
  it('outputs 鍵順序不影響排版', () => {
    const def = (outputs: Record<string, string>): Def => ({
      nodes: [
        { id: 's', type: 'StartNode', name: null, config: {}, outputs: { next: 'c' } },
        { id: 'c', type: 'ConditionNode', name: null, config: {}, outputs },
        { id: 'y', type: 'EndNode', name: null, config: {}, outputs: {} },
        { id: 'z', type: 'EndNode', name: null, config: {}, outputs: {} },
      ],
      start: 's',
    }) as unknown as Def
    expect(layoutAll(def({ no: 'z', yes: 'y' }))).toEqual(layoutAll(def({ yes: 'y', no: 'z' })))
  })
})

describe('審核頁差異', () => {
  it('summarize 只換用到受眾的節點摘要；segmentsOf 取出所有受眾', () => {
    const n = node('ConditionNode', { condition: { op: 'OR', children: [seg('a'), { op: 'NOT', children: [seg('b')] }, seg('a')] } })
    expect(segmentsOf(n)).toEqual(['a', 'b'])
    const [row] = diffNodes(null, { nodes: [n] } as never, () => '改寫過')
    expect(row.after).toBe('改寫過')
  })
})
