// 審核頁差異表的寫法與「算不算修改」
import { describe, expect, it } from 'vitest'
import type { JourneyNode } from '../../../src/api/types'
import { filterSentence, treeSentence } from '../../../src/canvas/eventFilter'
import type { Names } from '../../../src/canvas/dictionary'
import { audienceSummarize } from '../../../src/pages/review/audienceSummary'
import { diffNodes } from '../../../src/pages/review/model'

const node = (type: string, config: Record<string, unknown>, name: string | null = null) =>
  ({ id: 'x', type, name, config, outputs: {} }) as unknown as JourneyNode
const names: Names = {
  event: (e) => `事件${e}`,
  eventField: (_e, ref) => ref,
  condField: (ref) => ref,
  audience: () => undefined,
}
const summarize = audienceSummarize('j', null, { nodes: [] }, new Map(), names, (id) => `受眾${id}`)
const text = (type: string, config: Record<string, unknown>) => summarize(node(type, config), 'after')
const attr = (field: string, value: unknown) => ({ type: 'attribute', field, operator: 'EQ', value })
const seg = (segment_id: string, is_member = true) => ({ type: 'segment', segment_id, is_member })

describe('treeSentence', () => {
  const leaf = (l: Record<string, unknown>) => (typeof l.field === 'string' ? l.field : undefined)
  it('接法：且、或、巢狀加括號、不是；寫不出的葉節點明講', () => {
    const tree = { op: 'AND', children: [attr('a', 1), { op: 'OR', children: [attr('b', 1), attr('c', 1)] }, { op: 'NOT', children: [attr('d', 1)] }] }
    expect(treeSentence(tree, leaf)).toBe('a 且 （b 或 c） 且 不是（d）')
    expect(treeSentence({ type: 'behavior' }, leaf)).toBe('（畫面無法編輯的條件）')
  })
  it('畫布的篩選句不變', () => {
    expect(filterSentence({ op: 'AND', children: [attr('k', 'X')] }, (f) => f)).toBe('「k」等於 X')
  })
})

describe('audienceSummarize：每種節點', () => {
  it.each([
    ['EventSourceNode', { event_name: 'e', event_filter: attr('k', 1), profile_filter: seg('v', false) }, '事件「事件e」，條件：「k」等於 1；排除「受眾v」'],
    ['AudienceSourceNode', { segment_id: 'v' }, '進入受眾「受眾v」時，1 天內再回來不算重新進入'],
    ['WaitForEventNode', { event_name: 'e', timeout: null }, '不設時限，事件「事件e」'],
    ['ConditionNode', { condition: seg('v') }, '在「受眾v」裡'],
    ['ConditionNode', {}, '尚未設定條件'],
    ['SplitTestNode', { variants: [{ port: 'a', label: '', weight: 100 }] }, '1 組：第 1 組 100%'],
    ['SendMessageNode', { template_id: 't', channel_id: 'c', message_type: 'TRANSACTIONAL' }, '交易通知，範本 t・管道 c'],
    ['WaitDelayNode', { duration: 'PT1H' }, '等 1 小時'],
    ['MergeNode', {}, '兩條路在此會合'],
    ['GoalNode', { goal_id: 'g' }, 'g'],
    ['ExitNode', { reason: 'r' }, 'r'],
  ])('%s %#', (type, config, expected) => expect(text(type, config)).toBe(expected))
})

describe('diffNodes', () => {
  const run = (a: JourneyNode, b: JourneyNode) => diffNodes({ nodes: [a] }, { nodes: [b] } as never, summarize)
  const variants = (over = {}) => [{ port: 'a', weight: 100, ...over }]
  it('意思一樣不算修改', () => {
    expect(run(node('SplitTestNode', { variants: variants({ is_control: false }) }), node('SplitTestNode', { variants: variants(), assignment_seed: 'STABLE' }))).toEqual([])
    expect(run(node('ConditionNode', { condition: { ...attr('k', null), operator: 'IS_NULL' } }), node('ConditionNode', { condition: { type: 'attribute', field: 'k', operator: 'IS_NULL' } }))).toEqual([])
    expect(run(node('WaitForEventNode', { event_name: 'e' }), node('WaitForEventNode', { event_name: 'e', timeout: null }, ''))).toEqual([])
  })
  it('寫出來看得出改了什麼', () => {
    const [row] = run(node('ExitNode', { reason: 'a' }), node('ExitNode', { reason: 'b' }))
    expect([row.before, row.after]).toEqual(['退出・a', '退出・b'])
  })
  it('寫出來一樣時明講', () => {
    const [row] = run(node('SplitTestNode', { variants: variants() }), node('SplitTestNode', { variants: variants({ is_control: true }) }))
    expect(row.after).toBe(`${row.before}；設定有改，但寫出來跟上一版一樣`)
  })
})
