import { describe, expect, it } from 'vitest'
import { inferType, pickField, pickOperator, readValue, setValue, viewOf, writeLeaf, type LeafView } from '../../../src/canvas/leaf'

const view = (operator: string, over: Partial<LeafView> = {}): LeafView => ({ field: 'f', operator, text: '', list: [], ...over })
const base = { type: 'attribute', field: 'f', operator: 'EQ', value: 'old' }

describe('viewOf', () => {
  it('是或否的 EQ 布林顯示成 TRUE／FALSE；字串照原樣', () => {
    expect(viewOf({ field: 'f', operator: 'EQ', value: false }, 'BOOLEAN').operator).toBe('FALSE')
    expect(viewOf({ field: 'f', operator: 'EQ', value: 'true' }, 'BOOLEAN')).toMatchObject({ operator: 'EQ', text: 'true' })
  })
  it('清單、缺值；型別由值推測', () => {
    expect(viewOf({ field: 'f', operator: 'IN', value: [1, 2] }, 'NUMBER').list).toEqual(['1', '2'])
    expect(viewOf({ field: 'f', operator: 'EQ' }, 'STRING').text).toBe('')
    expect([inferType(1), inferType([1]), inferType(true), inferType('1'), inferType(undefined)]).toEqual(['NUMBER', 'NUMBER', 'BOOLEAN', 'STRING', 'STRING'])
  })
})

describe('readValue：值的 JSON 型別依欄位型別', () => {
  it('數字欄位的等於送 number，文字欄位送 string 且不去空白', () => {
    expect(readValue(view('EQ', { text: '500' }), 'NUMBER')).toEqual({ ok: true, operator: 'EQ', value: 500 })
    expect(readValue(view('EQ', { text: ' 500 ' }), 'STRING')).toEqual({ ok: true, operator: 'EQ', value: ' 500 ' })
    expect(readValue(view('CONTAINS', { text: '5' }), 'NUMBER')).toEqual({ ok: true, operator: 'CONTAINS', value: 5 })
    expect(readValue(view('CONTAINS', { text: '5' }), 'ARRAY')).toEqual({ ok: true, operator: 'CONTAINS', value: '5' })
    expect(readValue(view('TRUE'), 'BOOLEAN')).toEqual({ ok: true, operator: 'EQ', value: true })
  })
  it('沒填完與格式錯', () => {
    for (const v of [view(''), view('EQ', { text: '  ' }), view('IN'), view('GT')]) expect(readValue(v, 'NUMBER')).toEqual({ ok: false })
    expect(readValue(view('GT', { text: '1,000' }), 'NUMBER')).toMatchObject({ ok: false, error: expect.stringContaining('要填數字') })
    expect(readValue(view('IN', { list: ['1', 'b'] }), 'NUMBER')).toMatchObject({ ok: false, error: expect.stringContaining('第 2 項『b』') })
  })
})

describe('換欄位、換比較、寫回', () => {
  it('換欄位清掉比較與值', () => {
    expect(pickField('g')).toEqual({ field: 'g', operator: '', text: '', list: [] })
  })
  it('清單換成單值只在剛好一個時帶過去', () => {
    const two = setValue(view('IN'), ['a', 'b'])
    expect(pickOperator(two, 'EQ', 'STRING').text).toBe('')
    expect(pickOperator(setValue(view('IN'), '台北,'), 'EQ', 'STRING').text).toBe('台北')
    expect(pickOperator(view('EQ', { text: '台北市，台中市' }), 'IN', 'STRING').list).toEqual(['台北市', '台中市'])
    expect(pickOperator(view('EQ', { text: '白金,黑卡' }), 'IN', 'ENUM').list).toEqual(['白金,黑卡'])
  })
  it('沒填完不帶值；格式錯連比較也不帶；完整才帶值', () => {
    expect(writeLeaf(base, view('GT'), 'NUMBER')).toEqual({ type: 'attribute', field: 'f', operator: 'GT' })
    expect(writeLeaf(base, view('GT', { text: 'x' }), 'NUMBER')).toEqual({ type: 'attribute', field: 'f', operator: '' })
    expect(writeLeaf(base, view('IS_NULL'), 'NUMBER')).toEqual({ type: 'attribute', field: 'f', operator: 'IS_NULL' })
    expect(writeLeaf(base, view('GT', { text: '5' }), 'NUMBER')).toEqual({ type: 'attribute', field: 'f', operator: 'GT', value: 5 })
  })
})
