// 事件篩選（event_filter）的純邏輯：編輯用的樹、與契約（journeys.md §4）的互轉、白話摘要、驗證錯誤路徑對應。
// 這個檔不 import model.ts（model.ts 要用這裡的摘要函式）。
import type { DataType } from '../api/types'
import { COMPARE_OPS, inferType, readValue, viewOf, type LeafView, type WireLeaf } from './leaf'

export { COMPARE_OPS, type WireLeaf }

export const MAX_DEPTH = 5
export const FIELD_PREFIX = 'properties.'
const FIELD_RE = /^properties\.[a-z][a-z0-9_]*$/

export interface WireGroup {
  op: 'AND' | 'OR' | 'NOT'
  children: unknown[]
}

export interface FLeaf extends LeafView {
  kind: 'leaf'
  id: string
  /** 值依此型別寫回；欄位管理查得到時用它的型別，否則由值推測 */
  type: DataType
  /** 載入時的原樣；沒動過就原樣寫回，避免悄悄改掉伺服器上的內容 */
  raw?: WireLeaf
}
export interface FUnsup {
  kind: 'unsup'
  id: string
  raw: unknown
}
export interface FGroup {
  kind: 'group'
  id: string
  op: 'AND' | 'OR' | 'NOT'
  children: FNode[]
}
export type FNode = FLeaf | FUnsup | FGroup

let seq = 0
export const newFid = () => `f${++seq}`

// ---------- 名稱與比較用語 ----------
/** 沒有欄位管理資料的地方（審核頁）用的內建名稱 */
const KEY_LABEL: Record<string, string> = {
  cart_total: '購物車金額',
  order_total: '訂單金額',
  item_count: '商品數量',
  coupon_code: '優惠碼',
  utm_source: '來源管道',
  payment_method: '付款方式',
}
const keyOf = (field: string) => (field.startsWith(FIELD_PREFIX) ? field.slice(FIELD_PREFIX.length) : field)
export const keyLabel = (key: string) => KEY_LABEL[key] ?? key
export const filterFieldLabel = (field: string) => keyLabel(keyOf(field))
export type FieldNamer = (field: string) => string

export const FILTER_OPS: { value: string; label: string; menu: string; noValue?: boolean }[] = [
  { value: 'GT', label: '大於', menu: '大於（>）' },
  { value: 'GTE', label: '至少', menu: '至少（≥）' },
  { value: 'LT', label: '小於', menu: '小於（<）' },
  { value: 'LTE', label: '至多', menu: '至多（≤）' },
  { value: 'EQ', label: '等於', menu: '等於' },
  { value: 'NEQ', label: '不等於', menu: '不等於' },
  { value: 'CONTAINS', label: '包含', menu: '包含' },
  { value: 'IN', label: '是其中之一', menu: '是其中之一' },
  { value: 'NOT_IN', label: '不是其中任何一個', menu: '不是其中任何一個' },
  { value: 'IS_NOT_NULL', label: '有填', menu: '有填', noValue: true },
  { value: 'IS_NULL', label: '沒填', menu: '沒填', noValue: true },
  // 是或否欄位的畫面值（送出為 EQ true／false）
  { value: 'TRUE', label: '是', menu: '是', noValue: true },
  { value: 'FALSE', label: '否', menu: '否', noValue: true },
]
const opMeta = (op: string) => FILTER_OPS.find((o) => o.value === op)
export const opNoValue = (op: string) => !!opMeta(op)?.noValue
export const opLabel = (op: string) => opMeta(op)?.label ?? op
/** 比較選單的選項文字（只寫比較方式，符號放括號） */
export const opMenuLabel = (op: string) => opMeta(op)?.menu ?? op

/** 比較的分組（條件節點與事件篩選同一套） */
export const OP_GROUPS: { label: string; ops: string[] }[] = [
  { label: '數字比大小', ops: COMPARE_OPS },
  { label: '比對內容', ops: ['EQ', 'NEQ', 'CONTAINS', 'IN', 'NOT_IN', 'TRUE', 'FALSE'] },
  { label: '有沒有填', ops: ['IS_NOT_NULL', 'IS_NULL'] },
]

/** 一個比較與值的白話：「大於 500」「有填」「是」 */
export function opValueText(operator: string, value: unknown): string {
  if (operator === 'EQ' && typeof value === 'boolean') return value ? '是' : '否'
  if (opNoValue(operator)) return opLabel(operator)
  return `${opLabel(operator)} ${Array.isArray(value) ? value.join('、') : valueText(value)}`
}

export const valueText = (v: unknown): string => (Array.isArray(v) ? v.join(',') : v === undefined || v === null ? '' : String(v))

export function leafWire(l: FLeaf): WireLeaf | null {
  if (l.raw) return l.raw
  if (!FIELD_RE.test(l.field)) return null
  const p = readValue(l, l.type)
  if (!p.ok) return null
  return p.value === undefined ? { type: 'attribute', field: l.field, operator: p.operator } : { type: 'attribute', field: l.field, operator: p.operator, value: p.value }
}

/** 即時可判斷的行內錯誤（沒填完不算錯誤，只是「尚未完成」） */
export function leafInlineError(l: FLeaf): string | undefined {
  if (l.raw) return undefined
  const p = readValue(l, l.type)
  return p.ok ? undefined : p.error
}

// ---------- 樹與契約互轉 ----------
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isWireGroup = (v: unknown): v is WireGroup => isObj(v) && ['AND', 'OR', 'NOT'].includes(v.op as string) && Array.isArray(v.children)

function nodeFromWire(w: unknown): FNode {
  if (isWireGroup(w)) return { kind: 'group', id: newFid(), op: w.op, children: w.children.map(nodeFromWire) }
  if (isObj(w) && w.type === 'attribute' && typeof w.field === 'string' && typeof w.operator === 'string') {
    const type = inferType(w.value)
    return { kind: 'leaf', id: newFid(), type, ...viewOf(w as unknown as WireLeaf, type), raw: w as unknown as WireLeaf }
  }
  return { kind: 'unsup', id: newFid(), raw: w }
}

export function treeFromWire(filter: unknown): FGroup {
  if (isWireGroup(filter)) return { kind: 'group', id: newFid(), op: filter.op, children: filter.children.map(nodeFromWire) }
  return { kind: 'group', id: newFid(), op: 'AND', children: filter ? [nodeFromWire(filter)] : [] }
}

export const emptyLeaf = (): FLeaf => ({ kind: 'leaf', id: newFid(), field: '', operator: '', text: '', list: [], type: 'STRING' })
export const emptyGroup = (): FGroup => ({ kind: 'group', id: newFid(), op: 'AND', children: [] })

/** 換事件：不適用的條件清成空白列（還沒填）；都適用時回傳原本的樹 */
export function resetLeaves(g: FGroup, keeps: (leaf: FLeaf) => boolean): FGroup {
  let changed = false
  const children = g.children.map((c): FNode => {
    const next = c.kind === 'group' ? resetLeaves(c, keeps) : c.kind === 'leaf' && c.field && !keeps(c) ? { ...emptyLeaf(), id: c.id } : c
    if (next !== c) changed = true
    return next
  })
  return changed ? { ...g, children } : g
}

const included = (n: FNode): boolean => (n.kind === 'unsup' ? true : n.kind === 'leaf' ? leafWire(n) !== null : n.children.some(included))

/** 寫進草稿的樣子（沒填完的條件與空群組不寫）與每個節點在其中的路徑（event_filter.children[0]…） */
export function toWire(root: FGroup): { filter: WireGroup | null; paths: Map<string, string> } {
  const paths = new Map<string, string>([[root.id, 'event_filter']])
  const walk = (g: FGroup, path: string): WireGroup => {
    const children: unknown[] = []
    for (const c of g.children) {
      if (!included(c)) continue
      const p = `${path}.children[${children.length}]`
      paths.set(c.id, p)
      children.push(c.kind === 'group' ? walk(c, p) : c.kind === 'unsup' ? c.raw : leafWire(c))
    }
    return { op: g.op, children }
  }
  const w = walk(root, 'event_filter')
  return { filter: w.children.length ? w : null, paths }
}

export const wireKey = (v: unknown) => JSON.stringify(v ?? null)

export function countLeaves(n: FNode): number {
  return n.kind === 'group' ? n.children.reduce((s, c) => s + countLeaves(c), 0) : 1
}
export function countIncomplete(n: FNode): number {
  if (n.kind === 'group') return n.children.reduce((s, c) => s + countIncomplete(c), 0)
  return n.kind === 'leaf' && leafWire(n) === null ? 1 : 0
}
export const depthOf = (g: FGroup): number => 1 + Math.max(0, ...g.children.map((c) => (c.kind === 'group' ? depthOf(c) : 0)))

/** 不可變更新：以 id 找到節點，fn 回傳 null 代表移除 */
export function mapTree(g: FGroup, id: string, fn: (n: FNode) => FNode | null): FGroup {
  const children: FNode[] = []
  for (const c of g.children) {
    if (c.id === id) {
      const r = fn(c)
      if (r) children.push(r)
    } else children.push(c.kind === 'group' ? mapTree(c, id, fn) : c)
  }
  return { ...g, children }
}

// ---------- 白話句 ----------
/** 條件樹的一句話：群組的接法固定，一個條件怎麼寫由 leaf 決定（回 undefined = 畫面無法編輯） */
export function treeSentence(w: unknown, leaf: (l: Record<string, unknown>) => string | undefined, nested = false): string {
  if (isWireGroup(w)) {
    const parts = w.children.map((c) => treeSentence(c, leaf, true))
    if (w.op === 'NOT') return `不是（${parts.join('、')}）`
    const s = parts.join(w.op === 'AND' ? ' 且 ' : ' 或 ')
    return nested && parts.length > 1 ? `（${s}）` : s
  }
  return (isObj(w) && leaf(w)) || '（畫面無法編輯的條件）'
}
export const filterSentence = (filter: unknown, name: FieldNamer = filterFieldLabel) =>
  treeSentence(filter, (l) =>
    l.type === 'attribute' && typeof l.field === 'string' ? `「${name(l.field)}」${opValueText(String(l.operator), l.value)}` : undefined,
  )

export function filterLeafCount(filter: unknown): number {
  if (isWireGroup(filter)) return filter.children.reduce<number>((s, c) => s + filterLeafCount(c), 0)
  return filter ? 1 : 0
}

/** 節點卡第三行用：沒有篩選回 null（維持原摘要） */
export function cardFilterSummary(kind: 'source' | 'wait', filter: unknown, lead = '', nameOf: FieldNamer = filterFieldLabel): string | null {
  const k = filterLeafCount(filter)
  if (k === 0) return null
  if (kind === 'wait') return `${lead}・${k} 項條件`
  if (k === 1) {
    const leaf = singleLeaf(filter)
    if (leaf) {
      const op = String(leaf.operator)
      const name = nameOf(String(leaf.field))
      return `${opValueText(op, leaf.value)}・${name}`
    }
  }
  return `符合 ${k} 項條件`
}

/** 只有一個條件、且沒有 NOT 包著時，回傳那個條件；否則 null */
function singleLeaf(w: unknown): Record<string, unknown> | null {
  if (isWireGroup(w)) return w.op !== 'NOT' && w.children.length === 1 ? singleLeaf(w.children[0]) : null
  return isObj(w) && w.type === 'attribute' && typeof w.field === 'string' ? w : null
}

/** 面板上方的一句話（aria-live）。event 是事件名稱，未填時用提示字 */
export function blockSummary(opts: { kind: 'source' | 'wait'; event: string; unlimited: boolean; filter: WireGroup | null; incomplete: number; fieldName?: FieldNamer }): {
  text: string
  tone: 'ok' | 'todo'
} {
  const ev = `「${opts.event || '尚未填事件名稱'}」`
  const tail = opts.unlimited ? '其他事件不算等到，繼續等下去。' : '其他事件不算等到，繼續等到逾時。'
  const pending = opts.incomplete > 0 ? `另有 ${opts.incomplete} 項條件尚未完成，還不會寫入草稿。` : ''
  if (!opts.filter) {
    const base = opts.kind === 'source' ? `沒有篩選時，所有 ${ev} 事件都會讓客戶進入這個旅程。` : `沒有篩選時，所有 ${ev} 事件都算等到。`
    return { text: opts.incomplete > 0 ? `條件尚未完成，還不會寫入草稿。${base}` : base, tone: 'todo' }
  }
  const cond = filterSentence(opts.filter, opts.fieldName)
  const main = opts.kind === 'source' ? `只有 ${cond} 的 ${ev} 事件，才會讓客戶進入這個旅程。` : `只有 ${cond} 的 ${ev} 事件才算等到；${tail}`
  return { text: `${main}${pending}`, tone: 'ok' }
}

// ---------- 驗證錯誤對應 ----------
export interface IssueLike {
  field: string
  message: string
}
export interface RowIssues {
  row: string[]
  field: string[]
  operator: string[]
  value: string[]
}

/** 取出屬於這個節點的篩選錯誤：path 相對於 config（例 event_filter.children[0].value） */
export function filterIssues(issues: readonly IssueLike[], nodeIndex: number): { path: string; message: string }[] {
  const head = `definition.nodes[${nodeIndex}].config.`
  return issues.filter((i) => i.field.startsWith(`${head}event_filter`)).map((i) => ({ path: i.field.slice(head.length), message: i.message }))
}

export function issuesAt(list: { path: string; message: string }[], path: string | undefined): RowIssues {
  const out: RowIssues = { row: [], field: [], operator: [], value: [] }
  if (!path) return out
  for (const i of list) {
    if (i.path === path || i.path === `${path}.type` || i.path === `${path}.op`) out.row.push(i.message)
    else if (i.path === `${path}.field`) out.field.push(i.message)
    else if (i.path === `${path}.operator`) out.operator.push(i.message)
    else if (i.path === `${path}.value`) out.value.push(i.message)
  }
  return out
}
