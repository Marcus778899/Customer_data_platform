// 算不算修改：review-diff.md 2.1（節點）、2.3（旅程設定）逐格，正反兩邊
import { describe, expect, it } from 'vitest'
import type { JourneyNode } from '../../../src/api/types'
import type { Names } from '../../../src/canvas/dictionary'
import { LOOKS_SAME, readableLeaf, settingRows } from '../../../src/pages/review/diffSettings'
import { diffNodes } from '../../../src/pages/review/model'

type C = Record<string, unknown>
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

describe('節點算不算修改（2.1）', () => {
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

const names: Names = { event: (e) => e, eventField: (_e, r) => r, condField: (r) => r, audience: () => undefined }
const def = (settings: unknown = {}, over: C = {}) => ({ name: '旅程', description: null, settings, nodes: [], ...over }) as never
const rows = (a: unknown, b: unknown) => settingRows(a as never, b as never, names).rows
const keys = (a: unknown, b: unknown) => rows(a, b).map((r) => r.key)
const reentry = (r: unknown) => def({ reentry: r })
const goal = (g: unknown) => def({ goal: g })
const event = { type: 'event', event: 'e' }
const exits = (conditions: unknown, on_match?: unknown) => def({ global_exit: { conditions, on_match } })

describe('旅程設定算不算修改（2.3）', () => {
  it.each<[string, string, unknown, unknown]>([
    ['旅程名稱不同', 'name', def(), def({}, { name: '新' })],
    ['描述不同', 'description', def({}, { description: '甲' }), def({}, { description: '乙' })],
    ['描述多一個換行', 'description', def({}, { description: '甲乙' }), def({}, { description: '甲\n乙' })],
    ['描述清空', 'description', def({}, { description: '甲' }), def()],
    ['再次進入的 mode', 'reentry', reentry({ mode: 'ONCE' }), reentry(null)],
    [
      '判斷欄位（用得到時）',
      'reentry',
      reentry({ mode: 'DEDUP_KEY', dedup_key_path: 'a' }),
      reentry({ mode: 'DEDUP_KEY', dedup_key_path: 'b' }),
    ],
    ['間隔（用得到時）', 'reentry', reentry({ mode: 'COOLDOWN', cooldown: 'P1D' }), reentry({ mode: 'COOLDOWN', cooldown: 'P2D' })],
    ['達標事件換了', 'goal', goal({ condition: event }), goal({ condition: { ...event, event: 'f' } })],
    ['達標期限換了', 'goal', goal({ condition: event, window: 'P1D' }), goal({ condition: event, window: 'P2D' })],
    ['退出多一條', 'global_exit', exits([]), exits([event])],
    ['退出少一條', 'global_exit', exits([event, event]), exits([event])],
    ['退出換一條', 'global_exit', exits([event]), exits([{ ...event, event: 'f' }])],
    ['退出結果不同', 'global_exit', exits([event]), exits([{ ...event, on_match: 'GOAL_MET' }])],
    ['整組的結果改了而有影響', 'global_exit', exits([event]), exits([event], 'GOAL_MET')],
    [
      '換順序而且有影響',
      'global_exit',
      exits([event, { ...event, on_match: 'GOAL_MET' }]),
      exits([{ ...event, on_match: 'GOAL_MET' }, event]),
    ],
  ])('算：%s', (_t, key, a, b) => expect(keys(a, b)).toEqual([key]))

  it.each<[string, unknown, unknown]>([
    ['名稱前後空白', def(), def({}, { name: ' 旅程 ' })],
    ['描述前後空白', def({}, { description: '甲' }), def({}, { description: ' 甲\n' })],
    ['描述 null ＝ 空字串', def({}, { description: null }), def({}, { description: '' })],
    ['描述沒寫', def({}, { description: undefined }), def()],
    ['reentry 沒寫＝UNLIMITED', def(), reentry({ mode: 'UNLIMITED' })],
    ['reentry null', reentry(null), reentry({ mode: 'UNLIMITED' })],
    ['間隔一樣長', reentry({ mode: 'COOLDOWN', cooldown: 'P7D' }), reentry({ mode: 'COOLDOWN', cooldown: 'PT168H' })],
    [
      '用不到的判斷欄位、間隔',
      reentry({ mode: 'ONCE' }),
      reentry({ mode: 'ONCE', dedup_key_path: 'a', cooldown: 'P1D' }),
    ],
    ['達標沒寫＝null', def(), goal(null)],
    ['期限一樣長', goal({ condition: event, window: 'P1D' }), goal({ condition: event, window: 'PT24H' })],
    ['goal_id 不看', goal({ condition: event, goal_id: 'a' }), goal({ condition: event, goal_id: 'b' })],
    ['退出沒寫＝null＝空清單', def(), exits([], 'GOAL_MET')],
    ['since 沒寫＝ENROLLMENT', exits([event]), exits([{ ...event, since: 'ENROLLMENT' }])],
    ['整組的結果改了但每條都自己寫', exits([{ ...event, on_match: 'EXITED' }]), exits([{ ...event, on_match: 'EXITED' }], 'GOAL_MET')],
    ['換順序沒有影響', exits([event, { ...event, event: 'f' }]), exits([{ ...event, event: 'f' }, event])],
  ])('不算：%s', (_t, a, b) => expect(keys(a, b)).toEqual([]))

  it('多項一起：照固定順序一項一列', () => {
    const after = def({ reentry: { mode: 'ONCE' }, goal: { condition: event }, global_exit: { conditions: [event] } }, { name: '新', description: '新' })
    expect(keys(def(), after)).toEqual(['name', 'reentry', 'goal', 'global_exit', 'description'])
  })

  it.each<[string, unknown, unknown]>([
    ['再次進入', reentry({ mode: 'DEDUP_KEY', dedup_key_path: 'a' }), reentry({ mode: 'DEDUP_KEY', dedup_key_path: 'b' })],
    ['隨時退出', exits([{ type: 'mystery', n: 1 }]), exits([{ type: 'mystery', n: 2 }])],
    ['事件屬性的值', exits([{ type: 'attribute', field: 'f', operator: 'GT', value: { n: 1 } }]), exits([{ type: 'attribute', field: 'f', operator: 'GT', value: { n: 2 } }])],
  ])('設定有改但寫出來一樣：%s 後面接一句', (_t, a, b) => {
    const [row] = rows(a, b)
    expect(row.after[0].segs.at(-1)?.text).toBe(LOOKS_SAME)
    expect(row.before[0].segs.map((s) => s.text)).not.toContain(LOOKS_SAME)
  })

  it('判斷欄位是空字串：進階資訊不列，仍算有改', () => {
    const r = settingRows(reentry({ mode: 'DEDUP_KEY', dedup_key_path: '' }), reentry({ mode: 'DEDUP_KEY', dedup_key_path: 'a' }), names)
    expect(r.paths).toEqual([{ side: 'after', path: 'a' }])
  })

  it('退出事件是空字串：寫不出來', () => {
    expect(rows(exits([{ type: 'event', event: '' }]), exits([]))[0].before[0].segs[0].text).toBe('（畫面無法編輯的條件）：退出')
  })
})

describe('readableLeaf（2.4）', () => {
  const leaf = (over: C) => readableLeaf({ field: 'f', operator: 'EQ', value: 'x', ...over })
  it.each<C>([{}, { value: 0 }, { value: false }, { value: ['a', 1, true] }, { operator: 'IS_NULL', value: undefined }])('寫得出來 %j', (o) =>
    expect(leaf(o)).toBe(true),
  )
  it.each<C>([
    { value: undefined },
    { value: null },
    { value: '' },
    { value: {} },
    { value: [] },
    { value: [{ a: 1 }] },
    { value: [null] },
    { value: Infinity },
    { operator: '' },
    { operator: 3 },
    { field: '' },
    { field: 3 },
  ])('寫不出來 %j', (o) => expect(leaf(o)).toBe(false))
})
