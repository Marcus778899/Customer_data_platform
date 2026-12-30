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
    ['GoalNode', { goal_id: 'g' }, '客戶在這裡達標，目標 g'],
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
    const [row] = run(node('ExitNode', { reason: 'a', note: 1 }), node('ExitNode', { reason: 'a', note: 2 }))
    expect(row.after).toBe(`${row.before}；設定有改，但寫出來跟上一版一樣`)
  })
})

type C = Record<string, unknown>

describe('節點算不算修改（2.1）', () => {
  const node = (type: string, config: C = {}, over: C = {}) => ({ id: 'x', type, name: null, config, outputs: {}, ...over }) as unknown as JourneyNode
  const changes = (a: JourneyNode | null, b: JourneyNode | null, repinned = false) =>
    diffNodes({ nodes: a ? [a] : [] }, { nodes: b ? [b] : [] } as never, undefined, () => repinned).map((c) => c.change)

  const wait = (c: C, over?: C) => node('WaitDelayNode', c, over)
  const send = (c: C) => node('SendMessageNode', { template_id: 't', channel_id: 'c', ...c })
  const entry = (c: C) => node('AudienceSourceNode', { segment_id: 'v', ...c })
  const split = (group: C = {}, rest: C = {}) => node('SplitTestNode', { variants: [{ port: 'a', label: 'A', weight: 100, ...group }], ...rest })
  const amount = (value: unknown) => node('ConditionNode', { condition: { type: 'attribute', field: 'f', operator: 'EQ', value } })
  const two = (x: string, y: string) =>
    node('ConditionNode', { condition: { op: 'AND', children: [x, y].map((field) => ({ type: 'attribute', field, operator: 'IS_NULL' })) } })

  it('只在後＝新增；只在前＝刪除', () => {
    expect(changes(null, wait({}))).toEqual(['added'])
    expect(changes(wait({}), null)).toEqual(['removed'])
  })

  it.each<[string, JourneyNode, JourneyNode]>([
    ['名稱不同', wait({}, { name: '甲' }), wait({}, { name: '乙' })],
    ['種類不同、設定都空', node('EndNode'), node('MergeNode')],
    ['500 與 "500"', amount(500), amount('500')],
    ['條件的先後', two('a', 'b'), two('b', 'a')],
    ['is_control 改成 true', split(), split({ is_control: true })],
    ['mode 寫出不是預設的值', entry({}), entry({ mode: 'DAILY' })],
    ['debounce 寫出不是預設的值', entry({}), entry({ debounce: 'P2D' })],
    ['assignment_seed 寫出不是預設的值', split(), split({}, { assignment_seed: 'RANDOM' })],
    ['message_type 寫出不是預設的值', send({}), send({ message_type: 'TRANSACTIONAL' })],
    ['duration 不一樣長', wait({ duration: 'P1D' }), wait({ duration: 'PT25H' })],
    ['timeout 不一樣長', node('WaitForEventNode', { timeout: 'P1D' }), node('WaitForEventNode', { timeout: 'P2D' })],
    ['讀不懂的時間照原字串', wait({ duration: 'p1d' }), wait({ duration: 'P1D' })],
    ['範本換了', send({}), send({ template_id: 'u' })],
    ['管道換了', send({}), send({ channel_id: 'u' })],
    ['其他欄位的前後空白', node('GoalNode', { goal_id: 'g' }), node('GoalNode', { goal_id: 'g ' })],
  ])('算：%s', (_t, a, b) => expect(changes(a, b)).toEqual(['modified']))

  it.each<[string, JourneyNode, JourneyNode]>([
    ['名稱前後空白', wait({}, { name: '甲' }), wait({}, { name: ' 甲 ' })],
    ['名稱 null、空字串', wait({}, { name: null }), wait({}, { name: '' })],
    ['名稱沒寫', wait({}, { name: undefined }), wait({}, { name: null })],
    ['沒有名稱 ↔ 名稱剛好是種類名', node('EndNode'), node('EndNode', {}, { name: '結束' })],
    ['鍵的順序', wait({ duration: 'P1D', a: 1 }), wait({ a: 1, duration: 'P1D' })],
    ['沒寫＝null', wait({}), wait({ note: null })],
    ['mode 預設', entry({}), entry({ mode: 'ON_ENTER' })],
    ['debounce 預設', entry({}), entry({ debounce: 'P1D' })],
    ['debounce 預設的另一種寫法', entry({}), entry({ debounce: 'PT24H' })],
    ['assignment_seed 預設', split(), split({}, { assignment_seed: 'STABLE' })],
    ['message_type 預設', send({}), send({ message_type: 'MARKETING' })],
    ['is_control false', split(), split({ is_control: false })],
    ['is_control null', split(), split({ is_control: null })],
    ['duration 一樣長', wait({ duration: 'P7D' }), wait({ duration: 'PT168H' })],
    ['timeout 一樣長', node('WaitForEventNode', { timeout: 'P1D' }), node('WaitForEventNode', { timeout: 'PT1440M' })],
    ['debounce 一樣長', entry({ debounce: 'PT1H' }), entry({ debounce: 'PT3600S' })],
    ['template_id 前後空白', send({}), send({ template_id: ' t ' })],
    ['channel_id 前後空白', send({}), send({ channel_id: ' c ' })],
    ['接到哪裡（在下一步）', wait({}, { outputs: { next: 'a' } }), wait({}, { outputs: { next: 'b' } })],
  ])('不算：%s', (_t, a, b) => expect(changes(a, b)).toEqual([]))

  it('直接用到的受眾換版（由呼叫端判斷查不查得到）', () => {
    expect(changes(entry({}), entry({}), true)).toEqual(['modified'])
    expect(changes(entry({}), entry({}), false)).toEqual([])
  })
})
