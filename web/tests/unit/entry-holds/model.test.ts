import { describe, expect, it } from 'vitest'
import type { EntryHold } from '../../../src/api/types'
import { stopNote } from '../../../src/pages/entry-holds/JourneyHolds'
import { countMatches, excessText, gaugePercent, resolverName } from '../../../src/pages/entry-holds/model'

const hold = (over: Partial<EntryHold> = {}): EntryHold => ({
  hold_id: 'h1', journey_id: 'j1', journey_name: '旅程', node_id: 'n1', node_name: null, segment_id: 's1', segment_name: '受眾',
  segment_version: 1, status: 'OPEN', waiting_count: 12480, threshold: 1000, held_at: '2026-12-26T01:35:00Z',
  updated_at: '2026-12-26T01:35:00Z', resolved_by: null, resolved_at: null, note: null, ...over,
})

describe('countMatches', () => {
  it.each(['', ' ', '1248', '124800', '12.480', '-12480', '012480', '1.248e4'])('「%s」不算', (typed) => {
    expect(countMatches(typed, 12480)).toBe(false)
  })
  it('全形空白、全形逗號', () => {
    expect(countMatches('　１２，４８０　', 12480)).toBe(true)
  })
})

describe('量尺與超過多少', () => {
  it.each([
    [1001, 99.9, '這次多 1 人'],
    [1999, 50, '這次多 999 人'],
    [2000, 50, '這次約 2 倍'],
    [12480, 8, '這次約 12 倍'],
  ])('%i 人', (waiting_count, percent, text) => {
    expect(gaugePercent(hold({ waiting_count }))).toBe(percent)
    expect(excessText(hold({ waiting_count }))).toBe(text)
  })
  it('剛好等於上限算「不超過」，量尺全滿', () => {
    expect(gaugePercent(hold({ waiting_count: 1000 }))).toBe(100)
  })
})

describe('resolverName', () => {
  it('取消寫系統；沒有使用者寫管理金鑰', () => {
    expect(resolverName(hold({ status: 'CANCELLED' }))).toBe('系統')
    expect(resolverName(hold({ status: 'RELEASED' }))).toBe('管理金鑰')
  })
})

describe('stopNote', () => {
  it('沒有暫停不寫；讀不到用不含人數的句子；相加為 0 不寫', () => {
    expect(stopNote(false, [hold()])).toBeNull()
    expect(stopNote(true, undefined)).toBe('如果還有客戶在等待放行，他們不會進入')
    expect(stopNote(true, [])).toBeNull()
    expect(stopNote(true, [hold({ waiting_count: 1 }), hold({ waiting_count: 1000 })])).toBe('正在等待放行的 1,001 人不會進入')
  })
})
