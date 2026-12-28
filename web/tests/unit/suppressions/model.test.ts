/** 封鎖名單的純邏輯：重讀比較、整批解除用哪一句、CSV 解析與列號、退訂值 */
import { describe, expect, it } from 'vitest'
import type { FieldDefinition, Suppression, SuppressionRule } from '../../../src/api/types'
import { ruleValues, sameValues } from '../../../src/pages/fields/SetRuleDialog'
import { detectEncoding, fileRow, guessType, looksLikeHeader, parseCsv } from '../../../src/pages/suppressions/csv'
import { changeNotice, describeChange, fieldNotInUse, hasFieldSentence, type Snapshot } from '../../../src/pages/suppressions/model'

const s = (id: string, source = 'MANUAL') => ({ suppression_id: id, source }) as Suppression
const snap = (ids: string[], count = ids.length): Snapshot => ({ list: ids.map((i) => s(i)), count, asOf: 'T' })

describe('describeChange', () => {
  it.each([
    [['a'], ['a', 'b'], { kind: 'added', count: 1, ids: ['b'] }],
    [['a', 'b'], ['a'], { kind: 'removed', count: 1 }],
    [['a', 'b'], ['a', 'c'], { kind: 'changed', ids: ['c'] }],
    [['a'], ['a'], { kind: 'none' }],
  ])('%j → %j', (before, after, want) => {
    expect(describeChange(snap(before), snap(after))).toEqual(want)
  })
  it('超過清單上限比不出來', () => {
    expect(describeChange(snap(['a'], 2), snap(['a', 'b']))).toEqual({ kind: 'changed', ids: [] })
  })
})

describe('changeNotice', () => {
  const prev = snap(['a', 'b'])
  it('打開時沒有提示', () => expect(changeNotice('open', null, prev, false)).toBeNull())
  it('查結果且沒變：沒有提示', () => expect(changeNotice('check', prev, prev, true)).toBeNull())
  it('409 卻讀到一樣的：寫有變動', () =>
    expect(changeNotice('changed', prev, prev, false)).toEqual({ change: { kind: 'changed', ids: [] }, lead: '還沒有解除。' }))
  it('有過結果不明就不寫沒有解除', () => expect(changeNotice('changed', prev, snap(['a']), true)?.lead).toBe(''))
  it('少了幾筆寫還沒有全部解除', () => expect(changeNotice('lifted', prev, snap(['a']), false)?.lead).toBe('還沒有全部解除。'))
})

describe('整批解除與說明用哪一句', () => {
  const rule = (field_id: string) => ({ field_id }) as SuppressionRule
  it('清單讀取中或讀失敗（undefined）：不寫「已經不是退訂欄位」', () => {
    expect(fieldNotInUse(undefined, 'f')).toBe(false)
  })
  it('同一欄位還在用：false；沒在用：true', () => {
    expect(fieldNotInUse([rule('f')], 'f')).toBe(false)
    expect(fieldNotInUse([rule('g')], 'f')).toBe(true)
    expect(fieldNotInUse([], 'f')).toBe(true)
  })
  it('有退訂欄位來源，或筆數超過拿到的清單', () => {
    expect(hasFieldSentence(snap(['a']))).toBe(false)
    expect(hasFieldSentence(snap(['a'], 101))).toBe(true)
    expect(hasFieldSentence({ list: [s('a', 'FIELD')], count: 1, asOf: 'T' })).toBe(true)
  })
})

describe('CSV', () => {
  it('引號內的逗號、換行、雙引號；一筆紀錄算一列', () => {
    expect(parseCsv('a,b\r\n"x,y","p\nq"\r\n"he said ""hi""",\r\n')).toEqual([['a', 'b'], ['x,y', 'p\nq'], ['he said "hi"', '']])
  })
  it('引號沒收尾：讀不懂', () => {
    expect(parseCsv('a\n"b\nc\n')).toBeNull()
  })
  it('中間的空白列保留（列號要對得上），檔尾空行不算', () => {
    expect(parseCsv('a\n\nb\n\n\n')).toEqual([['a'], [''], ['b']])
  })
  it('欄名判斷與類型猜測', () => {
    expect(looksLikeHeader(['email', '退訂日期'])).toBe(true)
    expect(looksLikeHeader(['a@b.com'])).toBe(false)
    expect(looksLikeHeader(['0912345678'])).toBe(false)
    expect(guessType('E-mail')).toBe('EMAIL')
    expect(guessType('手機號碼')).toBe('PHONE')
    expect(guessType('備註')).toBe('')
  })
  it('列號：有欄名時加一', () => {
    expect(fileRow(3, true)).toBe(4)
    expect(fileRow(3, false)).toBe(3)
  })
  it('編碼：不是合法 UTF-8 就當 Big5', () => {
    expect(detectEncoding(new TextEncoder().encode('名單').buffer)).toBe('utf-8')
    expect(detectEncoding(new Uint8Array([0xa6, 0x57]).buffer)).toBe('big5')
  })
})

describe('ruleValues', () => {
  const field = (data_type: string) => ({ data_type }) as FieldDefinition
  const none = { mode: null, bool: null, values: [] }
  it('沒選欄位或值 = 還不能算', () => {
    expect(ruleValues(undefined, none)).toBeNull()
    expect(ruleValues(field('BOOLEAN'), none)).toBeNull()
    expect(ruleValues(field('STRING'), none)).toBeNull()
    expect(ruleValues(field('ENUM'), { ...none, mode: 'values' })).toBeNull()
  })
  it('日期與有填就算是 null；其他帶值', () => {
    expect(ruleValues(field('DATE'), none)).toEqual({ values: null })
    expect(ruleValues(field('NUMBER'), { ...none, mode: 'any' })).toEqual({ values: null })
    expect(ruleValues(field('BOOLEAN'), { ...none, bool: 'false' })).toEqual({ values: ['false'] })
    expect(ruleValues(field('STRING'), { ...none, mode: 'values', values: ['N'] })).toEqual({ values: ['N'] })
  })
})

describe('sameValues', () => {
  it('不分順序與大小寫；null 只跟 null 一樣', () => {
    expect(sameValues(['退訂', 'N'], ['n', '退訂'])).toBe(true)
    expect(sameValues(['true'], ['false'])).toBe(false)
    expect(sameValues(['a'], null)).toBe(false)
    expect(sameValues(null, null)).toBe(true)
  })
})
