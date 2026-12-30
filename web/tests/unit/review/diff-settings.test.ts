// 旅程設定的比對（review-diff.md 2.3、2.4；窮舉表同驗收測試 settings、global-exit）
import { describe, expect, it } from 'vitest'
import { exitsOf, goalOf, matchExits, reentryOf, unusedKeys } from '../../../src/pages/review/diffSettings'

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
