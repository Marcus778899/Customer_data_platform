// 審核頁讀取狀態與發佈前人數的純函式
import { describe, expect, it } from 'vitest'
import type { Dictionary } from '../../../src/audience/useDictionary'
import { entryLine, uncountedLine } from '../../../src/pages/review/entryLine'
import { repinnedIndirect } from '../../../src/pages/review/audienceSummary'
import { quoted, reviewNames } from '../../../src/pages/review/readState'

describe('entryLine', () => {
  const base = { count: 3, cancelled: false, name: '受眾' }
  it.each([
    ['yes', false, true],
    ['unknown', false, true],
    ['no', false, false],
    ['yes', true, false],
  ] as const)('等待 %s、取消 %s', (hold, cancelled, held) => {
    expect(entryLine({ ...base, hold, cancelled }).title.includes('不會因為這次發佈進入')).toBe(held)
  })
  it('0 人不受等待影響', () => {
    expect(entryLine({ ...base, count: 0, hold: 'yes' }).title).toBe('目前沒有人在這個受眾裡')
    expect(entryLine({ ...base, count: 0, hold: 'no', name: '「X」' }).title).toBe('目前沒有人在「X」裡')
  })
  it('算不出人數', () => {
    expect(uncountedLine('發佈', '受眾', 'no')).toBe('發佈時已經在受眾裡的人，一樣不會進入。')
    expect(uncountedLine('核准', '「X」', 'unknown')).toBe('核准時已經在「X」裡的人，不會因為這次發佈進入。')
  })
})

describe('repinnedIndirect', () => {
  const base = { audiences: [{ segment_id: 'a', name: '甲', version: 1 }] }
  const run = (direct: string[], both: string[], to: number | undefined) =>
    repinnedIndirect(base, { direct: new Set(direct), both: new Set(both), versionOf: () => to, nameOf: () => undefined })
  const moved = { id: 'a', name: '甲', from: 1, to: 2 }
  it('版本不同才列，名稱沿用上一版', () => expect(run([], [], 2)).toEqual([{ ...moved, indirect: true }]))
  it('這次有節點直接用到、但沒有一列寫出新舊兩版：照列，不寫「間接用到的」', () =>
    expect(run(['a'], [], 2)).toEqual([{ ...moved, indirect: false }]))
  it.each([
    ['同一個節點前後兩版都直接用到', ['a'], 2],
    ['版本相同', [], 1],
    ['現在的版本不明', [], undefined],
  ])('%s：不列', (_t, both, to) => expect(run(both, both, to)).toEqual([]))
  it('沒有上一版', () =>
    expect(repinnedIndirect(null, { direct: new Set(), both: new Set(), versionOf: () => 2, nameOf: () => undefined })).toEqual([]))
})

describe('quoted', () => {
  it('替代字不加引號，編號過的也認得', () => {
    expect(['甲', '（名稱讀不到的受眾）', '（還沒啟用的事件 2）', '（還沒啟用的欄位 1）'].map(quoted)).toEqual([
      '「甲」', '（名稱讀不到的受眾）', '（還沒啟用的事件 2）', '（還沒啟用的欄位 1）',
    ])
  })
})

describe('reviewNames', () => {
  const dict = (failed: boolean) => ({ fields: failed ? undefined : [], events: failed ? undefined : [], fieldsError: failed, eventsError: failed }) as unknown as Dictionary
  it('清單讀到但沒有：記下代碼', () => {
    const { names, used } = reviewNames(dict(false))
    expect([names.event('e'), names.eventField('e', 'properties.k')]).toEqual(['（還沒啟用的事件）', '（還沒啟用的欄位）'])
    expect([used.unreadable, [...used.events], [...used.fields]]).toEqual([false, ['e'], ['k']])
  })
  it('清單讀不到：不記代碼', () => {
    const { names, used } = reviewNames(dict(true))
    expect([names.event('e'), names.condField('k', [])]).toEqual(['（名稱讀不到的事件）', '（名稱讀不到的欄位）'])
    expect([used.unreadable, used.events.size + used.fields.size]).toEqual([true, 0])
  })
})

describe('reviewNames 編號', () => {
  const dict = { fields: [], events: [], fieldsError: false, eventsError: false } as unknown as Dictionary
  const prior = (events: string[], fields: string[] = []) => ({ events: new Set(events), fields: new Set(fields) })
  it('兩個以上才編號，照第一次出現的順序；事件與欄位分開編', () => {
    const { names } = reviewNames(dict, prior(['b', 'a'], ['k']))
    expect([names.event('a'), names.event('b'), names.condField('k', [])]).toEqual([
      '（還沒啟用的事件 2）', '（還沒啟用的事件 1）', '（還沒啟用的欄位）',
    ])
  })
  it('只有一個不編號', () => expect(reviewNames(dict, prior(['a'])).names.event('a')).toBe('（還沒啟用的事件）'))
})
