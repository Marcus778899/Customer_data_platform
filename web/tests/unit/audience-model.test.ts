import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/api/client'
import type { Definition, FieldDefinition } from '../../src/api/types'
import { build, duration, emptyAttribute, fromDefinition, keyForPath, listValue, nodeAt, numbering, patchNode, stable, switchOperator } from '../../src/audience/draft'
import { rangeText, summaryText } from '../../src/audience/say'
import { serverErrors } from '../../src/audience/serverErrors'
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

  it('單值與清單：剛好一個才帶得過去', () => {
    expect(switchOperator(draft({ operator: 'EQ', text: '甲' }), 'IN', 'STRING')).toMatchObject({ list: ['甲'], text: '甲' })
    expect(switchOperator(draft({ operator: 'IN', ...listValue(['甲']) }), 'EQ', 'STRING')).toMatchObject({ text: '甲', list: [] })
    expect(switchOperator(draft({ operator: 'IN', ...listValue(['甲', '乙']) }), 'EQ', 'STRING')).toMatchObject({ text: '', list: [] })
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
