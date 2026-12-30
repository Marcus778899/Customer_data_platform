// 旅程設定的比對（review-diff.md 2.3、2.4；窮舉表同驗收測試 settings、global-exit）
import { describe, expect, it } from 'vitest'
import type { Names } from '../../../src/canvas/dictionary'
import { exitsOf, goalOf, LOOKS_SAME, matchExits, readableLeaf, reentryOf, settingRows, unusedKeys } from '../../../src/pages/review/diffSettings'

const ev = (event: string, on_match?: string) => ({ type: 'event', event, on_match })
const at = (field: string, on_match?: string) => ({ type: 'attribute', field, operator: 'EQ', value: 1, on_match })
const odd = (on_match?: string) => ({ type: 'mystery', on_match })
const gx = (conditions: unknown, on_match?: string) => ({ global_exit: { conditions, on_match } })
const match = (a: unknown[], b: unknown[]) => matchExits(exitsOf(gx(a)), exitsOf(gx(b)))

describe('隨時退出：對調有沒有影響', () => {
  it.each([
    ['同一個事件、結果相同', ev('a'), ev('a', 'EXITED'), false],
    ['同一個事件、結果不同', ev('a'), ev('a', 'GOAL_MET'), true],
    ['不同的事件、結果相同', ev('a'), ev('b'), false],
    ['不同的事件、結果不同', ev('a'), ev('b', 'GOAL_MET'), false],
    ['都是屬性、結果相同', at('p'), at('q'), false],
    ['都是屬性、結果不同', at('p'), at('q', 'GOAL_MET'), true],
    ['事件與屬性、結果相同', ev('a'), at('q'), false],
    ['事件與屬性、結果不同', ev('a'), at('q', 'GOAL_MET'), false],
    ['有不認得的、結果相同', odd(), ev('a'), false],
    ['有不認得的、結果不同', odd('GOAL_MET'), at('p'), false],
  ])('%s', (_t, x, y, matters) => {
    expect(match([x, y], [y, x]).changed).toBe(matters)
    expect(match([x, y], [y, x, ev('z')]).reordered).toBe(matters)
    expect(match([x, y, ev('z')], [y, x]).reordered).toBe(matters)
  })

  it('一模一樣的兩條少一條：多的是後面那條', () => {
    expect(match([ev('a'), ev('a')], [ev('a')])).toMatchObject({ extraBefore: [false, true], extraAfter: [false], changed: true })
  })
})

describe('隨時退出：結果與形狀（跟 SettingsEvaluator 一樣）', () => {
  const goals = (s: unknown) => exitsOf(s).map((e) => e.goal)
  it.each([
    ['自己缺、用整組的', gx([ev('a')], 'GOAL_MET'), [true]],
    ['兩層都缺', gx([ev('a')]), [false]],
    ['自己不認得：不看整組', gx([ev('a', 'PAUSE')], 'GOAL_MET'), [false]],
    ['整組不認得', gx([ev('a')], 'PAUSE'), [false]],
    ['清單裡不是物件的略過', gx([null, 1, ev('a')]), [false]],
  ])('%s', (_t, s, want) => expect(goals(s)).toEqual(want))
  it.each([null, 'x', {}, gx(null), gx('x'), gx({}), { global_exit: [ev('a')] }])('沒有設定：%j', (s) => expect(exitsOf(s)).toEqual([]))
  it('since 沒寫＝ENROLLMENT、鍵順序不算', () => {
    expect(match([ev('a')], [{ since: 'ENROLLMENT', event: 'a', type: 'event' }]).changed).toBe(false)
  })
})

describe('再次進入、達標事件', () => {
  const re = (reentry: unknown) => reentryOf({ reentry })
  it.each([null, 'ONCE', [], {}, { mode: 'SOMETIMES' }, { mode: 'toString' }, { mode: 'DEDUP_KEY' }, { mode: 'DEDUP_KEY_WITH_COOLDOWN', dedup_key_path: 5 }])(
    '當成不限制：%j',
    (r) => expect(re(r)).toEqual({ mode: 'UNLIMITED', path: null, cooldown: null }),
  )
  it('用不到的欄位不看；要間隔卻沒有就沒有', () => {
    expect(re({ mode: 'ONCE', dedup_key_path: 'p', cooldown: 'P1D' })).toEqual({ mode: 'ONCE', path: null, cooldown: null })
    expect(re({ mode: 'COOLDOWN' })).toEqual({ mode: 'COOLDOWN', path: null, cooldown: null })
  })
  it('達標事件只看 condition.event 與 window', () => {
    expect([null, { goal_id: 'g' }, { condition: { type: 'attribute' } }].map((goal) => goalOf({ goal }))).toEqual([null, null, null])
    expect(goalOf({ goal: { condition: { type: 'event', event: 'e' }, window: 5 } })).toEqual({ event: 'e', window: null })
  })
})

describe('不使用的設定', () => {
  it('比對只列不同的，照字母順序；null＝沒寫；認得的三個鍵不列', () => {
    expect(unusedKeys({ z: 1, keep: 1, goal: 1 }, { z: 2, keep: 1, a: {}, n: null }, false)).toEqual(['a', 'z'])
  })
  it('第一次送審列全部值不是 null 的', () => expect(unusedKeys(undefined, { b: 0, a: false, n: null }, true)).toEqual(['a', 'b']))
})

type C = Record<string, unknown>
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
