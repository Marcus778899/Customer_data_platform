import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/api/client'
import type { DataType, Definition, FieldDefinition } from '../../src/api/types'
import { build, duration, emptyAttribute, fromDefinition, keyForPath, listValue, nodeAt, numbering, patchNode, stable, switchOperator, writableAsText } from '../../src/audience/draft'
import { rangeText, summaryText } from '../../src/audience/say'
import { serverErrors } from '../../src/audience/serverErrors'
import { anyOf, usesRestricted } from '../../src/audience/why'
import { addDays, toIso, toLocal, zoneLabel } from '../../src/audience/zone'

const look = {
  field: (ref: string) => ({ ref, data_type: ref === 'points' ? 'NUMBER' : 'STRING' }) as FieldDefinition,
  zone: 'Asia/Taipei',
}
const attr = (field: string, value: unknown = 'x', operator = 'EQ') => ({ type: 'attribute' as const, field, operator: operator as 'EQ', value: value as string })

describe('平台時區換算', () => {
  it('帶偏移、可反推；跨日光節約依當下偏移', () => {
    expect(toIso('2026-11-01', 'Asia/Kolkata')).toBe('2026-11-01T00:00:00+05:30')
    expect(toLocal('2026-10-31T18:30:00Z', 'Asia/Kolkata')).toBe('2026-11-01T00:00')
    expect(toIso('2026-07-01T09:00', 'America/New_York')).toBe('2026-07-01T09:00:00-04:00')
    expect(toIso('2026-12-01T09:00', 'America/New_York')).toBe('2026-12-01T09:00:00-05:00')
    expect(toIso('不是日期', 'Asia/Taipei')).toBe('')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(zoneLabel('Asia/Kolkata')).toBe('Asia/Kolkata，GMT+5:30')
  })

  it('區間讀回：結束是隔天 0 點就顯示前一天，不是整天則帶時間', () => {
    expect(rangeText('2026-11-01T00:00:00+08:00', '2026-11-12T00:00:00+08:00', 'Asia/Taipei')).toEqual({ from: '2026-11-01', to: '2026-11-11' })
    expect(rangeText('2026-11-01T09:30:00+08:00', '2026-11-12T18:00:00+08:00', 'Asia/Taipei')).toEqual({
      from: '2026-11-01T09:30',
      to: '2026-11-12T18:00',
    })
  })
})

describe('期間', () => {
  it('月、年換成天數；超出範圍與非整數標錯', () => {
    expect(duration({ n: '3', unit: 'M' })).toEqual({ ok: 'P90D' })
    expect(duration({ n: '10', unit: 'Y' })).toEqual({ ok: 'P3650D' })
    expect(duration({ n: '11', unit: 'Y' })).toMatchObject({ problem: { kind: 'bad' } })
    expect(duration({ n: '8761', unit: 'H' })).toMatchObject({ problem: { kind: 'bad' } })
    expect(duration({ n: '1.5', unit: 'D' })).toMatchObject({ problem: { kind: 'bad' } })
    expect(duration({ n: '', unit: 'D' })).toMatchObject({ problem: { kind: 'todo' } })
  })
})

describe('條件與 Definition 互轉', () => {
  const single: Definition = { tree: attr('city'), exclusions: [] }

  it('單一節點的條件照樣送單一節點；NOT 群組往返不變', () => {
    expect(build(fromDefinition(single), look).definition).toEqual(single)
    const not: Definition = { tree: { op: 'NOT', children: [attr('city')] }, exclusions: [] }
    expect(build(fromDefinition(not), look).definition).toEqual(not)
  })

  it('改過的節點重新產生；路徑依實際送出的位置', () => {
    const def: Definition = { tree: { op: 'AND', children: [attr('points', 1, 'GT'), attr('city')] }, exclusions: [] }
    const draft = fromDefinition(def)
    const [first, second] = draft.root.children
    const changed = { ...draft, root: patchNode(draft.root, first.key, { text: '' }) }
    const built = build(changed, look)
    expect(built.problems.get(first.key)?.kind).toBe('todo')
    expect(built.definition?.tree).toEqual({ op: 'AND', children: [attr('city')] })
    expect(keyForPath(built.paths, 'definition.tree.children[0].value')).toBe(second.key)
    expect(keyForPath(built.paths, 'definition')).toBeUndefined()
    expect(nodeAt(def, 'definition.tree.children[1]')).toEqual(attr('city'))
  })

  it('編號：第一層數字、組內字母', () => {
    const def: Definition = {
      tree: { op: 'AND', children: [attr('city'), { op: 'OR', children: [attr('city'), attr('city')] }] },
      exclusions: [],
    }
    expect([...numbering(fromDefinition(def).root).values()]).toEqual(['1', '2', '2a', '2b'])
  })

  it('比較字串不受鍵的順序影響', () => {
    expect(stable({ b: 1, a: [2] })).toBe(stable({ a: [2], b: 1 }))
  })
})

describe('後端錯誤對到卡片', () => {
  const def: Definition = { tree: { op: 'AND', children: [attr('city')] }, exclusions: [] }
  const paths = build(fromDefinition(def), look).paths
  const error = (issues: { field: string; message: string }[], detail: string | null = null) =>
    new ApiError(400, 'VALIDATION_FAILED', null, undefined, null, issues as never, detail)

  it('field = definition（引用它的受眾超過上限）對不到卡片，留作整體訊息', () => {
    const out = serverErrors(error([{ field: 'definition', message: '引用它的受眾會超過上限。' }]), def, paths)
    expect(out.byKey.size).toBe(0)
    expect(out.detail).toBe('引用它的受眾會超過上限。')
  })

  it('沒帶 errors[] 退回 detail；對得到卡片就不重複', () => {
    expect(serverErrors(error([], '互相引用'), def, paths).detail).toBe('互相引用')
    const out = serverErrors(error([{ field: 'definition.tree.children[0].value', message: '不能用' }]), def, paths)
    expect([...out.byKey.values()]).toEqual(['不能用'])
    expect(out.detail).toBeNull()
  })
})

describe('列表的一行說法', () => {
  const names = { field: () => ({ display_name: '居住城市', data_type: 'STRING' }) as FieldDefinition, event: () => undefined, audience: (id: string) => ({ a: '客訴處理中', b: '黑名單' })[id], zone: 'Asia/Taipei' }
  const say = (exclusions: Definition['exclusions']) => summaryText(fromDefinition({ tree: attr('city', '台北市'), exclusions }), names)

  it('排除接在分號後面；沒有排除只收句號', () => {
    expect(say([])).toBe('「居住城市」是台北市。')
    expect(say([{ type: 'segment', segment_id: 'a' }, { type: 'segment', segment_id: 'b' }])).toBe('「居住城市」是台北市；不包含「客訴處理中」、「黑名單」。')
  })
})

describe('換比較方式', () => {
  const draft = (over: Partial<ReturnType<typeof emptyAttribute>>) => ({ ...emptyAttribute(), field: 'x', ...over })

  it('清單的兩種寫法永遠一起改', () => {
    expect(listValue('甲, 乙，丙')).toEqual({ text: '甲, 乙，丙', list: ['甲', '乙', '丙'] })
    expect(listValue(['甲', '乙'])).toEqual({ text: '甲, 乙', list: ['甲', '乙'] })
  })

  it('不同形狀不留看不到的舊值', () => {
    const recent = draft({ operator: 'WITHIN_LAST', n: '30', text: 'P30D', date: 'P30D' })
    for (const op of ['BEFORE', 'AFTER', 'BETWEEN']) expect(switchOperator(recent, op, 'DATE')).toMatchObject({ date: '', date2: '', n: '', text: '' })
    const range = draft({ operator: 'BETWEEN', date: '2026-01-01', date2: '2026-01-31' })
    expect(switchOperator(range, 'BEFORE', 'DATE')).toMatchObject({ date: '2026-01-01', date2: '' })
    expect(switchOperator(range, 'ANNIVERSARY_WITHIN_NEXT', 'DATE')).toMatchObject({ date: '', n: '' })
    expect(switchOperator(draft({ operator: 'BETWEEN', text: '1', max: '5' }), 'GT', 'NUMBER')).toMatchObject({ text: '1', max: '' })
    expect(switchOperator(draft({ operator: 'EQ', text: '1' }), 'IS_NULL', 'NUMBER')).toMatchObject({ text: '' })
  })
})

// 仲裁 audience-builder-ui 的規則表：每個型別的「來源 × 目標」全部組合
describe('換比較方式：來源 × 目標', () => {
  const NONE = ['IS_NULL', 'IS_NOT_NULL']
  const MANY = ['IN', 'NOT_IN', 'CONTAINS_ANY', 'CONTAINS_ALL']
  const PERIOD = ['WITHIN_LAST', 'MORE_THAN_AGO', 'WITHIN_NEXT']
  const OPS: Partial<Record<DataType, string[]>> = {
    STRING: ['EQ', 'NEQ', 'CONTAINS', 'NOT_CONTAINS', 'STARTS_WITH', 'ENDS_WITH', 'IN', 'NOT_IN', ...NONE],
    ARRAY: ['CONTAINS_ANY', 'CONTAINS_ALL', 'NOT_CONTAINS', 'IS_EMPTY', ...NONE],
    ENUM: ['EQ', 'NEQ', 'IN', 'NOT_IN', ...NONE],
    BOOLEAN: ['TRUE', 'FALSE', ...NONE],
    NUMBER: ['GT', 'GTE', 'LT', 'LTE', 'EQ', 'NEQ', 'BETWEEN', ...NONE],
    DATE: ['BEFORE', 'AFTER', 'BETWEEN', ...PERIOD, 'ANNIVERSARY_WITHIN_NEXT', ...NONE],
    DATETIME: ['BEFORE', 'AFTER', 'BETWEEN', ...PERIOD, ...NONE],
  }
  const TEXTS = ['台北市', '台北市, 台中市', '台北市，台中市', '台北市、台中市', '台北,', ',']
  const LISTS = [['台北市'], ['台北市', '台中市'], ['台北,市'], ['台北,市', '台中市']]
  const split = (v: string) => v.split(/[,，、]/).map((x) => x.trim()).filter(Boolean)
  const blank = { text: '', max: '', list: [] as string[], date: '', date2: '', n: '', unit: 'D' as 'D' | 'H' }

  type Values = Partial<typeof blank>
  function sources(type: DataType, op: string): Values[] {
    if (NONE.includes(op) || ['IS_EMPTY', 'TRUE', 'FALSE'].includes(op)) return [{}]
    if (type === 'NUMBER') return [op === 'BETWEEN' ? { text: '1', max: '5' } : { text: '1' }]
    if (type === 'DATE' || type === 'DATETIME') {
      if (PERIOD.includes(op)) return [{ n: '3', unit: 'H' }]
      if (op === 'ANNIVERSARY_WITHIN_NEXT') return [{ n: '7' }]
      return [op === 'BETWEEN' ? { date: '2026-01-01', date2: '2026-01-31' } : { date: '2026-01-01' }]
    }
    if (MANY.includes(op)) return LISTS.map((l) => listValue(l))
    return (type === 'ENUM' ? ['金卡', '金卡,白金'] : TEXTS).map((text) => ({ text }))
  }

  function expected(type: DataType, from: string, to: string, v: Values): Values {
    const single = (op: string) => (type === 'NUMBER' ? op !== 'BETWEEN' : ['BEFORE', 'AFTER'].includes(op))
    if (NONE.includes(from) || NONE.includes(to) || [from, to].some((op) => ['IS_EMPTY', 'TRUE', 'FALSE'].includes(op))) return {}
    if (type === 'NUMBER') return { text: v.text, max: from === 'BETWEEN' && to === 'BETWEEN' ? v.max : '' }
    if (type === 'DATE' || type === 'DATETIME') {
      const day = (op: string) => single(op) || op === 'BETWEEN'
      if (day(from) && day(to)) return { date: v.date, date2: from === 'BETWEEN' && to === 'BETWEEN' ? v.date2 : '' }
      const period = PERIOD.includes(from) && PERIOD.includes(to)
      return period ? { n: v.n, unit: v.unit } : {}
    }
    if (MANY.includes(to)) {
      if (MANY.includes(from)) return { text: v.text, list: v.list }
      return type === 'ENUM' ? listValue([v.text!]) : { text: v.text, list: split(v.text!) }
    }
    if (!MANY.includes(from)) return { text: v.text }
    return v.list!.length === 1 ? { text: v.list![0] } : {}
  }

  const rows = Object.entries(OPS).flatMap(([type, ops]) =>
    ops.flatMap((from) =>
      sources(type as DataType, from).flatMap((v) =>
        ops.filter((to) => to !== from).map((to) => [type as DataType, from, JSON.stringify(v), to, v] as const),
      ),
    ),
  )

  it.each(rows)('%s %s %s → %s', (type, from, _label, to, v) => {
    const out = switchOperator({ ...emptyAttribute(), field: 'x', operator: from, ...v }, to, type)
    expect(out).toEqual({ ...blank, operator: to, ...expected(type, from, to, v) })
  })

  it('輸入框寫不寫得出清單', () => {
    expect(writableAsText(listValue(['甲', '乙']))).toBe(true)
    expect(writableAsText(listValue('甲,'))).toBe(true)
    expect(writableAsText(listValue([]))).toBe(true)
    expect(writableAsText(listValue(['台北,市']))).toBe(false)
    expect(writableAsText(listValue([' 甲 ']))).toBe(false)
  })
})

describe('不用全部符合、用到高度敏感', () => {
  const def = (tree: unknown) => ({ tree, exclusions: [] }) as Definition
  const g = (op: string, ...children: unknown[]) => ({ op, children })

  it.each<[string, unknown, boolean]>([
    ['不可以是裡面的不可以是裡面的任一', g('NOT', g('AND', g('NOT', g('OR', attr('a'), attr('b'))))), true],
    ['不可以是裡面深一層的全部', g('NOT', g('AND', g('AND', attr('a'), attr('b')))), true],
    ['任一裡只有一組全部', g('OR', g('AND', attr('a'), attr('b'))), false],
    ['全部包任一', g('AND', g('AND', g('OR', attr('a'), attr('b')))), true],
  ])('%s', (_name, tree, want) => {
    expect(anyOf(def(tree))).toBe(want)
  })

  const field = (ref: string, event?: string) =>
    ({ sensitivity: ref === 'secret' || (ref === 'properties.secret' && event === 'paid') ? 'RESTRICTED' : 'PII' }) as FieldDefinition
  const paid = (over: object) => ({ type: 'behavior', event: 'paid', occurrence: 'ANY', ...over })

  it.each<[string, unknown, boolean]>([
    ['很深的群組裡', g('AND', attr('a'), g('NOT', g('OR', attr('secret')))), true],
    ['事件屬性要對事件：同名屬性在別的事件不算', paid({ event: 'other', aggregation: { function: 'SUM', field: 'properties.secret' } }), false],
    ['篩選裡的群組', paid({ event_filter: g('AND', attr('properties.a'), g('OR', attr('properties.secret'))) }), true],
    ['受眾引用不看', { type: 'segment', segment_id: 'secret', is_member: true }, false],
    ['期間不是某個日期', paid({ time_window: { kind: 'RELATIVE', last: 'P30D' } }), false],
  ])('%s', (_name, tree, want) => {
    expect(usesRestricted(def(tree), field)).toBe(want)
  })

  it('字典還沒回來（查不到欄位）不算', () => {
    expect(usesRestricted(def(attr('secret')), () => undefined)).toBe(false)
  })
})
