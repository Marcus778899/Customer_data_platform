/** 白話句：不同的條件一定寫出不同的句子；樣本的日期差；年份打到一半的時區換算 */
import { describe, expect, it } from 'vitest'
import type { AudienceNode, Definition, FieldDefinition, SampleColumn } from '../../src/api/types'
import { fromDefinition } from '../../src/audience/draft'
import { describe as say, summaryText, type Names } from '../../src/audience/say'
import { anniversaryText, daysText, reasons } from '../../src/audience/why'
import { rangeText } from '../../src/audience/say'
import { toIso, toLocal } from '../../src/audience/zone'

const names: Names = {
  field: (ref) =>
    ({ display_name: { 'properties.amount': '訂單金額', 'properties.category': '商品類別', birthday: '生日', city: '城市' }[ref], data_type: 'STRING' }) as FieldDefinition,
  event: (name) => ({ display_name: name === 'a' ? '完成訂單' : '退貨' }) as never,
  audience: () => 'VIP',
  zone: 'Asia/Taipei',
}
const sentence = (tree: AudienceNode) => {
  const out = say(fromDefinition({ tree, exclusions: [] } as Definition), names)
  return out.main.map((p) => p.t).join('')
}

type Window = Record<string, unknown> | undefined
const WINDOWS: Window[] = [
  undefined,
  { kind: 'RELATIVE', last: 'P30D' },
  { kind: 'RELATIVE', last: 'P365D' },
  { kind: 'RELATIVE', last: 'PT24H' },
  { kind: 'RELATIVE', last: 'P1D' },
  { kind: 'ABSOLUTE', from: '2026-01-01T00:00:00+08:00', to: '2026-02-01T00:00:00+08:00' },
  { kind: 'PROFILE_RELATIVE', anchor_field: 'birthday', offset: 'P30D', direction: 'AFTER' },
  { kind: 'PROFILE_RELATIVE', anchor_field: 'birthday', offset: 'P30D', direction: 'BEFORE' },
]
const KINDS = [
  { occurrence: 'ANY' },
  { occurrence: 'NEVER' },
  { occurrence: 'COUNT', operator: 'GTE', value: 3 },
  { occurrence: 'AGGREGATE', aggregation: { function: 'SUM', field: 'properties.amount' }, operator: 'GTE', value: 3 },
  { occurrence: 'AGGREGATE', aggregation: { function: 'DISTINCT_COUNT', field: 'properties.category' }, operator: 'GTE', value: 3 },
]
const behavior = (event: string, kind: object, window: Window) =>
  ({ type: 'behavior', event, ...kind, ...(window ? { time_window: window } : {}) }) as unknown as AudienceNode
const group = (op: 'AND' | 'OR', ...children: AudienceNode[]) => ({ op, children }) as AudienceNode
const city = { type: 'attribute', field: 'city', operator: 'EQ', value: '台北市' } as AudienceNode
const last = { type: 'behavior', event: 'a', occurrence: 'LAST_OCCURRED', operator: 'MORE_THAN_AGO', value: 'P90D' } as AudienceNode

/** 每種排法放進兩、三個行為條件，全部定義的句子都要不一樣 */
const SHAPES: [string, (x: AudienceNode, y: AudienceNode, op: 'AND' | 'OR') => AudienceNode][] = [
  ['並排', (x, y, op) => group(op, x, y)],
  ['中間隔客戶資料', (x, y, op) => group(op, x, city, y)],
  ['中間隔最後一次距今', (x, y, op) => group(op, x, last, y)],
  ['第二個在組裡', (x, y, op) => group(op, x, group(op === 'AND' ? 'OR' : 'AND', y, city))],
  ['第一個在組裡', (x, y, op) => group(op, group(op === 'AND' ? 'OR' : 'AND', city, x), y)],
]

describe('期間 × 條件種類 × 且／或', () => {
  it.each(SHAPES)('%s：不同的條件寫出不同的句子', (_name, shape) => {
    const seen = new Map<string, string>()
    for (const op of ['AND', 'OR'] as const)
      for (const k1 of KINDS)
        for (const w1 of WINDOWS)
          for (const k2 of KINDS)
            for (const w2 of WINDOWS) {
              const tree = shape(behavior('a', k1, w1), behavior('b', k2, w2), op)
              const text = sentence(tree)
              expect(seen.get(text), text).toBeUndefined()
              seen.set(text, JSON.stringify(tree))
            }
    expect(seen.size).toBe(2 * (KINDS.length * WINDOWS.length) ** 2)
  })

  it('三個條件：期間 A、B、C 的每一種排列都分得出來', () => {
    const texts = new Set<string>()
    for (const w1 of WINDOWS)
      for (const w2 of WINDOWS)
        for (const w3 of WINDOWS)
          texts.add(sentence(group('AND', behavior('a', KINDS[0], w1), behavior('b', KINDS[0], w2), behavior('b', KINDS[2], w3))))
    expect(texts.size).toBe(WINDOWS.length ** 3)
  })

  it('前面寫過期間才明寫「從以前到現在」；相同期間仍省略', () => {
    const month = WINDOWS[1]
    expect(sentence(group('AND', behavior('a', KINDS[0], month), behavior('b', KINDS[0], undefined)))).toBe(
      '最近 30 天內做過「完成訂單」，而且從以前到現在做過「退貨」。',
    )
    expect(sentence(group('AND', behavior('a', KINDS[0], month), behavior('b', KINDS[0], month)))).toBe(
      '最近 30 天內做過「完成訂單」，而且做過「退貨」。',
    )
    expect(sentence(group('AND', behavior('a', KINDS[0], undefined), behavior('b', KINDS[0], undefined)))).toBe(
      '做過「完成訂單」，而且做過「退貨」。',
    )
  })

  it('清單的值含連接用的字時加引號', () => {
    const list = (value: string[]) => summaryText(fromDefinition({ tree: { ...city, operator: 'IN', value } as AudienceNode, exclusions: [] }), names)
    expect(list(['甲、乙', '丙'])).not.toBe(list(['甲', '乙', '丙']))
    expect(list(['甲或乙'])).not.toBe(list(['甲', '乙']))
  })
})

describe('樣本的日期差', () => {
  const taipei = (local: string) => Date.parse(`${local}+08:00`)
  it.each([
    ['2026-12-26T07:00:00', '2026-12-25', '1 天前'],
    ['2026-12-26T12:00:00', '2026-12-27', '1 天後'],
    ['2026-12-26T12:00:00', '2026-12-28', '2 天後'],
    ['2026-12-26T00:00:00', '2026-12-26', '今天'],
    ['2026-12-26T23:59:00', '2026-12-26', '今天'],
  ])('台北 %s 看 %s = %s', (now, value, text) => {
    expect(daysText(value, taipei(now), 'Asia/Taipei', true)).toBe(text)
  })

  it('UTC 以西：以該時區的今天計', () => {
    const now = Date.parse('2026-12-26T02:00:00Z') // 紐約 12-25 21:00
    expect(daysText('2026-12-25', now, 'America/New_York', true)).toBe('今天')
    expect(daysText('2026-12-24', now, 'America/New_York', true)).toBe('1 天前')
    expect(daysText('2026-12-26', now, 'America/New_York', true)).toBe('1 天後')
  })

  it('時區取不到顯示原日期；DATETIME 照經過的時間算', () => {
    expect(daysText('2026-12-25', Date.now(), undefined, true)).toBe('2026-12-25')
    const column: SampleColumn = { key: 'c', path: 'definition.tree', label: '生日', data_type: 'DATE', kind: 'ATTRIBUTE' as never }
    const row = { values: { c: { value: '2026-12-28', masked: false } } } as never
    const definition = { tree: city, exclusions: [] } as Definition
    expect(reasons(row, [column], definition, names, taipei('2026-12-26T12:00:00'))[0].value).toBe('2 天後')
    expect(daysText('2026-12-25T00:00:00+08:00', taipei('2026-12-26T07:00:00'))).toBe('1 天前')
  })
})

describe('年份打到一半的換算', () => {
  const ZONES = ['Asia/Taipei', 'Asia/Kolkata', 'America/New_York']
  const DAYS = ['0001-01-01', '0002-12-25', '0020-12-25', '0099-02-28', '0202-12-25', '1905-06-01', '2026-12-25']

  it.each(ZONES)('%s：日期、時間讀回原樣', (zone) => {
    for (const day of DAYS) {
      for (const local of [`${day}T00:00`, `${day}T10:30`]) {
        const iso = toIso(local, zone)
        expect(Number.isNaN(Date.parse(iso)), iso).toBe(false)
        expect(toLocal(iso, zone), local).toBe(local)
      }
      const from = toIso(day, zone)
      expect(rangeText(from, from, zone).from, day).toBe(day)
    }
  })
})

describe('每年這天：月日＋距離下一次幾天', () => {
  const at = (iso: string) => Date.parse(iso)
  it.each([
    ['今天', '1990-12-29', '2026-12-29T02:00:00Z', '12-29，今天'],
    ['明天', '1990-12-30', '2026-12-29T02:00:00Z', '12-30，1 天後'],
    ['昨天：下一次是明年', '2001-12-28', '2026-12-29T02:00:00Z', '12-28，364 天後'],
    ['跨年', '1985-01-03', '2026-12-29T02:00:00Z', '01-03，5 天後'],
    ['2/29 在平年算 2/28', '2000-02-29', '2027-02-28T02:00:00Z', '02-29，今天'],
    ['2/29 在閏年算 2/29', '2000-02-29', '2028-02-28T02:00:00Z', '02-29，1 天後'],
    ['2/29 過了平年的 2/28：等到閏年', '2000-02-29', '2027-03-01T02:00:00Z', '02-29，365 天後'],
  ])('%s', (_n, value, now, want) => {
    expect(anniversaryText(value, at(now), 'Asia/Taipei', true)).toBe(want)
  })

  it('日期時間照平台時區取月日', () => {
    expect(anniversaryText('1990-12-28T17:00:00Z', at('2026-12-29T02:00:00Z'), 'Asia/Taipei', false)).toBe('12-29，今天')
  })

  it('時區不知道只寫月日；不是日期照原樣', () => {
    expect(anniversaryText('1985-01-03', 0, undefined, true)).toBe('01-03')
    expect(anniversaryText('不是日期', 0, 'Asia/Taipei', true)).toBe('不是日期')
  })
})

describe('缺哪一格寫哪一格：兩格以上一起缺', () => {
  const behaviorOf = (over: object) => sentence(group('AND', behavior('a', over, undefined)))
  it.each<[string, object, string]>([
    ['次數：沒有比較方式、沒有次數', { occurrence: 'COUNT' }, '「完成訂單」【還沒選比較方式】【還沒填次數】次。'],
    ['次數：沒有比較方式、有次數', { occurrence: 'COUNT', value: 3 }, '「完成訂單」【還沒選比較方式】3 次。'],
    ['加總：數字欄位沒選、比較與數值照寫', { occurrence: 'AGGREGATE', aggregation: { function: 'AVG', field: '' }, operator: 'GTE', value: 3 }, '「完成訂單」的【還沒選哪個數字】平均至少 3。'],
    ['加總：數字欄位沒選、介於缺一邊', { occurrence: 'AGGREGATE', aggregation: { function: 'SUM', field: '' }, operator: 'BETWEEN', value: [1, ''] }, '「完成訂單」的【還沒選哪個數字】加總介於 1 到【還沒填最大】。'],
    ['幾種：屬性沒選、比較與種數照寫', { occurrence: 'AGGREGATE', aggregation: { function: 'DISTINCT_COUNT', field: '' }, operator: 'GTE' }, '「完成訂單」的【還沒選哪個屬性】至少【還沒填種數】種。'],
    ['最後一次：不到', { occurrence: 'LAST_OCCURRED', operator: 'WITHIN_LAST' }, '最後一次「完成訂單」不到【還沒填多久】前。'],
  ])('%s', (_name, over, want) => {
    expect(behaviorOf(over)).toBe(want)
  })

  it.each([
    ['只缺開始', '', '2026-02-01T00:00:00+08:00', '【還沒選開始日】到 2026-01-31 之間做過「完成訂單」。'],
    ['只缺結束', '2026-01-01T00:00:00+08:00', '', '2026-01-01 到【還沒選結束日】之間做過「完成訂單」。'],
  ])('指定日期區間%s', (_name, from, to, want) => {
    expect(sentence(group('AND', behavior('a', KINDS[0], { kind: 'ABSOLUTE', from, to })))).toBe(want)
  })

  const empty = { kind: 'RELATIVE', last: '' }
  const month = { kind: 'RELATIVE', last: 'P30D' }
  it.each<[string, Window, Window, string]>([
    ['兩條都沒填', empty, empty, '最近【還沒填多久】內做過「完成訂單」，而且最近【還沒填多久】內做過「退貨」。'],
    ['只有第一條沒填', empty, month, '最近【還沒填多久】內做過「完成訂單」，而且最近 30 天內做過「退貨」。'],
    ['只有第二條沒填', month, empty, '最近 30 天內做過「完成訂單」，而且最近【還沒填多久】內做過「退貨」。'],
    ['都填好', month, month, '最近 30 天內做過「完成訂單」，而且做過「退貨」。'],
  ])('連續兩條的期間：%s', (_name, first, second, want) => {
    expect(sentence(group('AND', behavior('a', KINDS[0], first), behavior('b', KINDS[0], second)))).toBe(want)
  })

  const bold = (tree: AudienceNode) =>
    say(fromDefinition({ tree, exclusions: [] } as Definition), names).main.filter((p) => p.b).map((p) => p.t).join('|')
  const attribute = (operator: string, value: string) => ({ type: 'attribute', field: 'birthday', operator, value }) as AudienceNode
  it.each<[string, AudienceNode, string]>([
    ['事件的期間', behavior('a', KINDS[0], month), '最近 |30 天'],
    ['在最近', attribute('WITHIN_LAST', 'P7D'), '最近 |7 天'],
    ['在未來', attribute('WITHIN_NEXT', 'P7D'), '未來 |7 天'],
    ['每年這天', attribute('ANNIVERSARY_WITHIN_NEXT', 'P7D'), '未來 |7 天'],
  ])('粗體：%s', (_name, leaf, want) => {
    expect(bold(group('AND', leaf))).toBe(want)
  })
})
