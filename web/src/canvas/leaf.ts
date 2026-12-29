// 旅程畫布一列條件（條件節點、事件篩選、退出屬性共用）的唯一轉換處：讀成畫面值、換欄位、換比較、打值、寫回草稿。
// 規則：畫面上看得到的值才存在，寫進草稿的就是照目前控制項讀出來的值（契約 journeys.md §4「比較語意」）。
import { emptyAttribute, listValue, switchOperator } from '../audience/draft'
import type { DataType } from '../api/types'

export interface LeafView {
  field: string
  /** 是或否欄位的「是」「否」是畫面值 TRUE／FALSE，寫回時為 EQ true／false */
  operator: string
  text: string
  list: string[]
}
export interface WireLeaf {
  type: 'attribute'
  field: string
  operator: string
  value?: unknown
}

export const COMPARE_OPS = ['GT', 'GTE', 'LT', 'LTE']
const LIST_OPS = ['IN', 'NOT_IN']
const NO_VALUE_OPS = ['IS_NULL', 'IS_NOT_NULL', 'TRUE', 'FALSE']
export const isListOp = (op: string) => LIST_OPS.includes(op)
export const isNoValueOp = (op: string) => NO_VALUE_OPS.includes(op)

/** 字典查不到的欄位（未登記）：由現有的值推測型別，只用來決定怎麼顯示與寫回 */
export function inferType(value: unknown): DataType {
  const first = Array.isArray(value) ? value[0] : value
  if (typeof first === 'number') return 'NUMBER'
  return typeof first === 'boolean' ? 'BOOLEAN' : 'STRING'
}

export function viewOf(leaf: { field: string; operator: string; value?: unknown }, type: DataType): LeafView {
  const { field, operator, value } = leaf
  if (type === 'BOOLEAN' && operator === 'EQ' && typeof value === 'boolean') return { field, operator: value ? 'TRUE' : 'FALSE', text: '', list: [] }
  if (Array.isArray(value)) return { field, operator, ...listValue(value.map(String)) }
  const text = value === undefined || value === null ? '' : String(value)
  return { field, operator, text, list: isListOp(operator) && text ? [text] : [] }
}

/** 換欄位：比較與值全部清掉 */
export const pickField = (field: string): LeafView => ({ field, operator: '', text: '', list: [] })

/** 換比較：只留新比較的控制項寫得出的值 */
export function pickOperator(view: LeafView, operator: string, type: DataType): LeafView {
  const next = switchOperator({ ...emptyAttribute(), operator: view.operator, text: view.text, list: view.list }, operator, type)
  return { field: view.field, operator, text: next.text ?? '', list: next.list ?? [] }
}

/** 打字（字串）或點選清單（陣列） */
export function setValue(view: LeafView, input: string | string[]): LeafView {
  if (isListOp(view.operator)) return { ...view, ...listValue(input) }
  return { ...view, text: Array.isArray(input) ? (input[0] ?? '') : input, list: [] }
}

/** 只接受 -?\d+(\.\d+)?，最多 15 位數字（不含單位、千分位、科學記號、全形、空白） */
const NUMBER_RE = /^-?\d+(\.\d+)?$/
export const asNumber = (s: string) => (NUMBER_RE.test(s) && s.replace(/\D/g, '').length <= 15 ? Number(s) : null)

const COMPARE_LABEL: Record<string, string> = { GT: '大於', GTE: '至少', LT: '小於', LTE: '至多', EQ: '等於', NEQ: '不等於', CONTAINS: '包含' }
/** 格式錯的值不寫進草稿，離開面板就沒了 */
const NOT_SAVED = '改好之前不會存，離開這個面板要重填。'
const numberError = (op: string) => `「${COMPARE_LABEL[op] ?? op}」要填數字，例如 500。不要加單位，1,000 請寫 1000。${NOT_SAVED}`

export type Read = { ok: true; operator: string; value?: unknown } | { ok: false; error?: string }

/** 畫面值 → 要送的比較與 JSON 值；沒填完回 { ok:false }，格式錯另帶 error */
export function readValue(view: Omit<LeafView, 'field'>, type: DataType): Read {
  const op = view.operator
  if (!op) return { ok: false }
  if (op === 'TRUE' || op === 'FALSE') return { ok: true, operator: 'EQ', value: op === 'TRUE' }
  if (isNoValueOp(op)) return { ok: true, operator: op }
  if (isListOp(op)) {
    if (!view.list.length) return { ok: false }
    if (type !== 'NUMBER') return { ok: true, operator: op, value: view.list }
    const nums = view.list.map(asNumber)
    const bad = nums.findIndex((n) => n === null)
    return bad < 0 ? { ok: true, operator: op, value: nums } : { ok: false, error: `第 ${bad + 1} 項『${view.list[bad]}』不是數字。多個值用逗號分隔，1,000 請寫 1000。${NOT_SAVED}` }
  }
  const trimmed = view.text.trim()
  if (!trimmed) return { ok: false }
  if (COMPARE_OPS.includes(op) || type === 'NUMBER') {
    const n = asNumber(trimmed)
    return n === null ? { ok: false, error: numberError(op) } : { ok: true, operator: op, value: n }
  }
  // 文字比對不去空白（audience.md §3）
  return { ok: true, operator: op, value: view.text }
}

/**
 * 條件節點與退出屬性寫回草稿的樣子：沒填完的列不帶值；格式錯的列連比較也不帶，
 * 送審驗證會擋下，草稿裡不會留著跟畫面不同的條件。
 */
export function writeLeaf<T extends { field?: string; operator?: string; value?: unknown }>(base: T, view: LeafView, type: DataType): T {
  const read = readValue(view, type)
  const rest = { ...base }
  delete rest.value
  if (!read.ok) return { ...rest, field: view.field, operator: read.error ? '' : view.operator }
  return { ...rest, field: view.field, operator: read.operator, ...(read.value === undefined ? {} : { value: read.value }) }
}
