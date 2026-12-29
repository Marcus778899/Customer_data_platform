// 審核頁讀取狀態與發佈前人數的純函式
import { describe, expect, it } from 'vitest'
import type { Dictionary } from '../../../src/audience/useDictionary'
import { entryLine, uncountedLine } from '../../../src/pages/review/entryLine'
import { noChangeText, quoted, repinnedIndirect, reviewNames } from '../../../src/pages/review/readState'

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
  const run = (direct: string[], to: number | undefined) =>
    repinnedIndirect(base, { direct: new Set(direct), versionOf: () => to, nameOf: () => undefined })
  it('版本不同才列，名稱沿用上一版', () => expect(run([], 2)).toEqual([{ id: 'a', name: '甲', from: 1, to: 2 }]))
  it.each([
    ['直接用到', ['a'], 2],
    ['版本相同', [], 1],
    ['現在的版本不明', [], undefined],
  ])('%s：不列', (_t, direct, to) => expect(run(direct, to)).toEqual([]))
  it('沒有上一版', () => expect(repinnedIndirect(null, { direct: new Set(), versionOf: () => 2, nameOf: () => undefined })).toEqual([]))
})

describe('noChangeText、quoted', () => {
  it('四種灰字互不相同', () => {
    expect(new Set([false, true].flatMap((f) => [false, true].map((m) => noChangeText(f, m)))).size).toBe(4)
  })
  it('替代字不加引號', () => {
    expect([quoted('甲'), quoted('（名稱讀不到的受眾）')]).toEqual(['「甲」', '（名稱讀不到的受眾）'])
  })
})

describe('reviewNames', () => {
  const dict = (failed: boolean) => ({ fields: failed ? undefined : [], events: failed ? undefined : [], fieldsError: failed, eventsError: failed }) as unknown as Dictionary
  it('清單讀到但沒有：記下代碼', () => {
    const { names, used } = reviewNames(dict(false), () => undefined)
    expect([names.event('e'), names.eventField('e', 'properties.k')]).toEqual(['（還沒啟用的事件）', '（還沒啟用的欄位）'])
    expect([used.unreadable, [...used.events], [...used.fields]]).toEqual([false, ['e'], ['k']])
  })
  it('清單讀不到：不記代碼', () => {
    const { names, used } = reviewNames(dict(true), () => undefined)
    expect([names.event('e'), names.condField('k', [])]).toEqual(['（名稱讀不到的事件）', '（名稱讀不到的欄位）'])
    expect([used.unreadable, used.events.size + used.fields.size]).toEqual([true, 0])
  })
})
