/**
 * F-6 白話句：docs/ui/uat-fix-v0.5.0.md 2.4「每一種沒填完怎麼寫」，一列至少一條。
 * 對象是 say.ts 匯出的 describe／summaryText（規格寫明名稱與參數不變，畫布、審核頁也在用）。
 * 期望值一律照規格抄字面，不呼叫實作去算。
 */
import { describe, expect, it } from 'vitest'
import type { AudienceNode, Definition, FieldDefinition } from '../../../src/api/types'
import { fromDefinition } from '../../../src/audience/draft'
import { describe as say, sentenceText, summaryText, type Names } from '../../../src/audience/say'

const FIELDS: Record<string, [string, string]> = {
  city: ['居住城市', 'STRING'],
  tags: ['興趣標籤', 'ARRAY'],
  spend: ['累積消費', 'NUMBER'],
  signup: ['註冊日期', 'DATE'],
  birthday: ['生日', 'DATE'],
  'properties.amount': ['訂單金額', 'NUMBER'],
  'properties.category': ['商品類別', 'STRING'],
}
const AUDIENCES: Record<string, string> = { a: '客訴處理中', b: '流失客戶' }
const names: Names = {
  field: (ref) => (FIELDS[ref] ? ({ display_name: FIELDS[ref][0], data_type: FIELDS[ref][1] } as FieldDefinition) : undefined),
  event: (name) => (name === 'order' ? ({ display_name: '完成訂單' } as never) : undefined),
  audience: (id) => AUDIENCES[id],
  zone: 'Asia/Taipei',
}

type Json = Record<string, unknown>
const attr = (field: string, operator: string, value?: unknown): Json =>
  ({ type: 'attribute', field, operator, ...(value === undefined ? {} : { value }) })
const beh = (occurrence: string, over: Json = {}): Json => ({ type: 'behavior', event: 'order', occurrence, ...over })
const seg = (segment_id: string, is_member = true): Json => ({ type: 'segment', segment_id, is_member })
const AND = (...children: Json[]): Json => ({ op: 'AND', children })
const agg = (fn: string, field: string, over: Json = {}) => beh('AGGREGATE', { aggregation: { function: fn, field }, ...over })
const ABS = (from: string, to: string) => ({ kind: 'ABSOLUTE', from, to })
const PROF = (anchor_field: string, offset: string) => ({ kind: 'PROFILE_RELATIVE', anchor_field, offset, direction: 'AFTER' })

const draft = (tree: Json, excluded: string[] = []) =>
  fromDefinition({ tree: tree as unknown as AudienceNode, exclusions: excluded.map((segment_id) => ({ type: 'segment', segment_id })) } as Definition)
const full = (tree: Json, excluded: string[] = []) => sentenceText(say(draft(tree, excluded), names))
const one = (tree: Json) => full(AND(tree))

/** 整句比對；每一列同時檢查沒有 undefined、沒有舊的寫法 */
function check(actual: string, want: string) {
  expect(actual).not.toContain('undefined')
  expect(actual).toBe(want)
}

describe('客戶資料', () => {
  it.each<[string, Json, string]>([
    ['欄位沒選', attr('', ''), '【還沒選欄位】。'],
    ['比較方式沒選', attr('city', ''), '「居住城市」【還沒選比較方式】。'],
    ['值：是', attr('city', 'EQ'), '「居住城市」是【還沒填值】。'],
    ['值：不是', attr('city', 'NEQ'), '「居住城市」不是【還沒填值】。'],
    ['值：包含', attr('city', 'CONTAINS'), '「居住城市」包含【還沒填值】。'],
    ['值：不包含', attr('city', 'NOT_CONTAINS'), '「居住城市」不包含【還沒填值】。'],
    ['值：開頭是', attr('city', 'STARTS_WITH'), '「居住城市」開頭是【還沒填值】。'],
    ['值：結尾是', attr('city', 'ENDS_WITH'), '「居住城市」結尾是【還沒填值】。'],
    ['多個值：是其中之一', attr('city', 'IN'), '「居住城市」是【還沒填值】其中之一。'],
    ['多個值：不是其中任何一個', attr('city', 'NOT_IN'), '「居住城市」不是【還沒填值】其中任何一個。'],
    ['多個值：包含任一個', attr('tags', 'CONTAINS_ANY'), '「興趣標籤」包含【還沒填值】任一個。'],
    ['多個值：全部包含', attr('tags', 'CONTAINS_ALL'), '「興趣標籤」全部包含【還沒填值】。'],
    ['數字：至少', attr('spend', 'GTE'), '「累積消費」至少【還沒填數字】。'],
    ['數字：大於', attr('spend', 'GT'), '「累積消費」大於【還沒填數字】。'],
    ['數字：小於', attr('spend', 'LT'), '「累積消費」小於【還沒填數字】。'],
    ['數字：至多', attr('spend', 'LTE'), '「累積消費」至多【還沒填數字】。'],
    ['數字：等於', attr('spend', 'EQ'), '「累積消費」等於【還沒填數字】。'],
    ['數字：不等於', attr('spend', 'NEQ'), '「累積消費」不等於【還沒填數字】。'],
    ['數字介於：兩個都缺', attr('spend', 'BETWEEN'), '「累積消費」介於【還沒填最小】和【還沒填最大】。'],
    ['數字介於：只缺最小', attr('spend', 'BETWEEN', ['', 20]), '「累積消費」介於【還沒填最小】和 20。'],
    ['數字介於：只缺最大', attr('spend', 'BETWEEN', [10, '']), '「累積消費」介於 10 和【還沒填最大】。'],
    ['日期早於', attr('signup', 'BEFORE'), '「註冊日期」早於【還沒選日期】。'],
    ['日期晚於', attr('signup', 'AFTER'), '「註冊日期」晚於【還沒選日期】。'],
    ['日期之間：兩個都缺', attr('signup', 'BETWEEN'), '「註冊日期」在【還沒選開始日】到【還沒選結束日】之間。'],
    ['日期之間：只缺開始', attr('signup', 'BETWEEN', ['', '2026-02-01']), '「註冊日期」在【還沒選開始日】到 2026-02-01 之間。'],
    ['日期之間：只缺結束', attr('signup', 'BETWEEN', ['2026-01-01', '']), '「註冊日期」在 2026-01-01 到【還沒選結束日】之間。'],
    ['最近多久', attr('signup', 'WITHIN_LAST'), '「註冊日期」在最近【還沒填多久】內。'],
    ['超過多久', attr('signup', 'MORE_THAN_AGO'), '「註冊日期」超過【還沒填多久】前。'],
    ['未來多久', attr('signup', 'WITHIN_NEXT'), '「註冊日期」在未來【還沒填多久】內。'],
    ['每年這天', attr('birthday', 'ANNIVERSARY_WITHIN_NEXT'), '每年的「生日」在未來【還沒填幾天】內。'],
  ])('%s', (_name, tree, want) => check(one(tree), want))
})

describe('做過的事', () => {
  it.each<[string, Json, string]>([
    ['事件沒選', beh('ANY', { event: '' }), '【還沒選事件】。'],
    ['事件沒選（有期間也不寫）', beh('ANY', { event: '', time_window: { kind: 'RELATIVE', last: 'P30D' } }), '【還沒選事件】。'],
    ['事件沒選（其他都填了也只寫這個）', beh('COUNT', { event: '', operator: 'GTE', value: 3 }), '【還沒選事件】。'],
    ['算什麼沒選', beh(''), '「完成訂單」【還沒選要算什麼】。'],
    ['次數沒填', beh('COUNT', { operator: 'GTE' }), '「完成訂單」至少【還沒填次數】次。'],
    ['次數介於：缺最大', beh('COUNT', { operator: 'BETWEEN', value: [1, ''] }), '「完成訂單」介於 1 到【還沒填最大】次。'],
    ['次數介於：缺最小', beh('COUNT', { operator: 'BETWEEN', value: ['', 5] }), '「完成訂單」介於【還沒填最小】到 5 次。'],
    ['次數介於：兩個都缺', beh('COUNT', { operator: 'BETWEEN' }), '「完成訂單」介於【還沒填最小】到【還沒填最大】次。'],
    ['加總的數值', agg('SUM', 'properties.amount', { operator: 'GTE' }), '「完成訂單」的訂單金額加總至少【還沒填數值】。'],
    ['平均的數值', agg('AVG', 'properties.amount', { operator: 'GTE' }), '「完成訂單」的訂單金額平均至少【還沒填數值】。'],
    ['最大的數值', agg('MAX', 'properties.amount', { operator: 'GTE' }), '「完成訂單」的訂單金額最大至少【還沒填數值】。'],
    ['最小的數值', agg('MIN', 'properties.amount', { operator: 'GTE' }), '「完成訂單」的訂單金額最小至少【還沒填數值】。'],
    ['數值介於：兩個都缺', agg('SUM', 'properties.amount', { operator: 'BETWEEN' }), '「完成訂單」的訂單金額加總介於【還沒填最小】到【還沒填最大】。'],
    ['數值介於：缺最小', agg('SUM', 'properties.amount', { operator: 'BETWEEN', value: ['', 20] }), '「完成訂單」的訂單金額加總介於【還沒填最小】到 20。'],
    ['數值介於：缺最大', agg('SUM', 'properties.amount', { operator: 'BETWEEN', value: [10, ''] }), '「完成訂單」的訂單金額加總介於 10 到【還沒填最大】。'],
    ['幾種：屬性沒選', agg('DISTINCT_COUNT', ''), '「完成訂單」的【還沒選哪個屬性】。'],
    ['幾種：數字沒填', agg('DISTINCT_COUNT', 'properties.category', { operator: 'GTE' }), '「完成訂單」的「商品類別」至少【還沒填種數】種。'],
    ['幾種介於：缺最大', agg('DISTINCT_COUNT', 'properties.category', { operator: 'BETWEEN', value: [1, ''] }), '「完成訂單」的「商品類別」介於 1 到【還沒填最大】種。'],
    ['最後一次距今', beh('LAST_OCCURRED', { operator: 'MORE_THAN_AGO' }), '最後一次「完成訂單」超過【還沒填多久】前。'],
    ['第一次距今', beh('FIRST_OCCURRED', { operator: 'MORE_THAN_AGO' }), '第一次「完成訂單」超過【還沒填多久】前。'],
    ['期間最近', beh('ANY', { time_window: { kind: 'RELATIVE', last: '' } }), '最近【還沒填多久】內做過「完成訂單」。'],
    ['期間兩個日期：都缺', beh('NEVER', { time_window: ABS('', '') }), '【還沒選開始日】到【還沒選結束日】之間沒做過「完成訂單」。'],
    ['期間某個日期：日期沒選', beh('ANY', { time_window: PROF('', 'P30D') }), '【還沒選哪個日期】之後 30 天內做過「完成訂單」。'],
    ['期間某個日期：多久沒填', beh('ANY', { time_window: PROF('signup', '') }), '「註冊日期」之後【還沒填多久】內做過「完成訂單」。'],
    ['只算某些事件：屬性沒選', beh('ANY', { event_filter: attr('', '') }), '做過「完成訂單」（只算【還沒選屬性】）。'],
    ['只算某些事件：值沒填', beh('ANY', { event_filter: attr('properties.category', 'EQ') }), '做過「完成訂單」（只算「商品類別」是【還沒填值】）。'],
  ])('%s', (_name, tree, want) => check(one(tree), want))

  // 表上只列「哪個數字」這一格；比較與數值要不要一起寫規格沒說，只比這一段
  it('哪個數字沒選', () => {
    const text = one(agg('SUM', '', { operator: 'GTE' }))
    expect(text).toContain('「完成訂單」的【還沒選哪個數字】')
    expect(text).not.toContain('undefined')
    expect(text).not.toContain('某個數字')
  })

  it('沒選事件的那一條不影響下一條寫期間', () => {
    const window = { time_window: { kind: 'RELATIVE', last: 'P30D' } }
    check(full(AND(beh('ANY', { event: '', ...window }), beh('ANY', window))), '【還沒選事件】，而且最近 30 天內做過「完成訂單」。')
  })

  it.each<[string, Json]>([
    ['次數', beh('COUNT')],
    ['最後一次', beh('LAST_OCCURRED')],
    ['第一次', beh('FIRST_OCCURRED')],
    ['加總', agg('SUM', 'properties.amount')],
    ['幾種', agg('DISTINCT_COUNT', 'properties.category')],
  ])('%s沒有比較方式：寫【還沒選比較方式】', (_name, tree) => {
    const text = one(tree)
    expect(text).toContain('【還沒選比較方式】')
    expect(text).not.toContain('undefined')
  })
})

describe('受眾、群組、排除、列表的一行', () => {
  it.each<[string, Json, string]>([
    ['在：沒選受眾', seg(''), '在【還沒選受眾】裡。'],
    ['不在：沒選受眾', seg('', false), '不在【還沒選受眾】裡。'],
    ['空的一組（前後的括號照留）', AND(attr('city', 'EQ', '台北市'), { op: 'OR', children: [] }), '「居住城市」是台北市，而且（【這一組還沒有條件】）。'],
  ])('%s', (_name, tree, want) => check(full(tree), want))

  it.each<[string, string[], string]>([
    ['只有一個、沒選', [''], '不包含在【還沒選受眾】裡的人。'],
    ['好幾個、有一個沒選', ['a', ''], '不包含在「客訴處理中」、【還沒選受眾】裡的人。'],
    ['好幾個、第一個沒選', ['', 'a'], '不包含在【還沒選受眾】、「客訴處理中」裡的人。'],
    ['好幾個、都沒選', ['', ''], '不包含在【還沒選受眾】、【還沒選受眾】裡的人。'],
    ['好幾個、都選好：中間有頓號', ['a', 'b'], '不包含在「客訴處理中」、「流失客戶」裡的人。'],
    ['一個、選好（不變）', ['a'], '不包含在「客訴處理中」裡的人。'],
  ])('排除：%s', (_name, excluded, want) => {
    const s = say(draft(AND(attr('city', 'EQ', '台北市')), excluded), names)
    check(s.ex.map((p) => p.t).join(''), want)
  })

  it('列表的一行：排除沒選', () => {
    check(summaryText(draft(AND(attr('city', 'EQ', '台北市')), ['a', '']), names), '「居住城市」是台北市；不包含「客訴處理中」、【還沒選受眾】。')
  })

  it.each<[string, Json, string]>([
    ['文字', attr('city', 'EQ', '台北市'), '「居住城市」是台北市。'],
    ['數字', attr('spend', 'GTE', 50000), '「累積消費」至少 50,000。'],
    ['日期', attr('signup', 'BEFORE', '2026-01-01'), '「註冊日期」早於 2026-01-01。'],
    ['次數', beh('COUNT', { operator: 'GTE', value: 3 }), '「完成訂單」至少 3 次。'],
  ])('填好的句子不變：%s', (_name, tree, want) => check(one(tree), want))

  it('任何組合都不會出現 undefined 或舊的「還沒填」空話', () => {
    const windows = [undefined, { kind: 'RELATIVE', last: '' }, ABS('', ''), PROF('', ''), { kind: 'ALL' }]
    const trees: Json[] = []
    for (const field of ['', 'city', 'tags', 'spend', 'signup', 'gone'])
      for (const op of ['', 'EQ', 'NEQ', 'IN', 'NOT_IN', 'CONTAINS', 'CONTAINS_ANY', 'CONTAINS_ALL', 'GT', 'BETWEEN', 'BEFORE', 'AFTER', 'WITHIN_LAST', 'MORE_THAN_AGO', 'WITHIN_NEXT', 'ANNIVERSARY_WITHIN_NEXT'])
        trees.push(attr(field, op))
    for (const event of ['', 'order', 'gone'])
      for (const m of ['', 'ANY', 'NEVER', 'COUNT', 'AGGREGATE', 'LAST_OCCURRED', 'FIRST_OCCURRED'])
        for (const operator of ['', 'GTE', 'BETWEEN', 'WITHIN_LAST'])
          for (const time_window of windows)
            for (const field of ['', 'properties.amount'])
              trees.push(beh(m, { event, operator, ...(time_window ? { time_window } : {}), ...(field ? { aggregation: { function: 'SUM', field } } : {}) }))
    for (const tree of trees) {
      const text = full(AND(tree), [''])
      expect(text, JSON.stringify(tree)).not.toContain('undefined')
      expect(text, JSON.stringify(tree)).not.toMatch(/某個|(?<!【)還沒(填|選)/)
    }
  })
})
