// 編輯中的條件（畫面值，可以只填一半）與契約 Definition 的互轉、檢查。不含畫面
import type { AudienceNode, BehaviorCondition, DataType, Definition, EventFilterNode, FieldDefinition } from '../api/types'
import type { Unit } from './operators'
import { toIso } from './zone'

export type GroupOp = 'AND' | 'OR' | 'NOT'

export interface Period {
  n: string
  unit: Unit
}
export interface AttributeDraft extends Period {
  kind: 'attribute'
  key: string
  field: string
  operator: string
  text: string
  max: string
  list: string[]
  date: string
  date2: string
  /** 載入時的原節點；沒被改過就原樣送回（不受字典是否載入影響） */
  orig?: AudienceNode
}
export interface TimeDraft extends Period {
  kind: 'RELATIVE' | 'ABSOLUTE' | 'ALL' | 'PROFILE'
  /** 帶時區的 ISO-8601；to 是開區間的結束（含當天 = 隔天 00:00） */
  from: string
  to: string
  anchor: string
  direction: 'BEFORE' | 'AFTER'
}
export interface BehaviorDraft extends Period {
  kind: 'behavior'
  key: string
  event: string
  measure: string
  fn: string
  aggField: string
  operator: string
  text: string
  max: string
  time: TimeDraft
  filter: GroupDraft | null
  orig?: AudienceNode
}
export interface SegmentDraft {
  kind: 'segment'
  key: string
  member: boolean
  segmentId: string
  orig?: AudienceNode
}
export interface GroupDraft {
  kind: 'group'
  key: string
  op: GroupOp
  children: Draft[]
}
export type LeafDraft = AttributeDraft | BehaviorDraft | SegmentDraft
export type Draft = GroupDraft | LeafDraft

export interface ExclusionDraft {
  key: string
  segmentId: string
}
export interface DefinitionDraft {
  root: GroupDraft
  exclusions: ExclusionDraft[]
  /** 載入的條件是單一節點（不是群組）：只剩一個時照樣送單一節點 */
  bare: boolean
}

export const MAX_LEAVES = 50
export const MAX_EXCLUSIONS = 20

let seq = 0
export const nextKey = () => `n${++seq}`

export const emptyAttribute = (): AttributeDraft => ({
  kind: 'attribute',
  key: nextKey(),
  field: '',
  operator: '',
  text: '',
  max: '',
  list: [],
  date: '',
  date2: '',
  n: '',
  unit: 'D',
})
const emptyTime = (): TimeDraft => ({ kind: 'ALL', n: '', unit: 'D', from: '', to: '', anchor: '', direction: 'AFTER' })
export const emptyBehavior = (): BehaviorDraft => ({
  kind: 'behavior',
  key: nextKey(),
  event: '',
  measure: '',
  fn: 'SUM',
  aggField: '',
  operator: '',
  text: '',
  max: '',
  n: '',
  unit: 'D',
  time: emptyTime(),
  filter: null,
})
export const emptySegment = (): SegmentDraft => ({ kind: 'segment', key: nextKey(), member: true, segmentId: '' })
export const emptyGroup = (op: GroupOp, children: Draft[] = []): GroupDraft => ({ kind: 'group', key: nextKey(), op, children })
export const emptyDefinition = (): DefinitionDraft => ({ root: emptyGroup('AND'), exclusions: [], bare: false })

// ---------- 比較方式與值 ----------
/** 多值比較的值：清單是唯一依據，text 是同一份清單的輸入框寫法。兩者只能一起改 */
export function listValue(input: string | string[]): { text: string; list: string[] } {
  return typeof input === 'string' ? { text: input, list: splitList(input) } : { text: input.join(', '), list: input }
}

/** 逗號分隔的輸入框寫得出這份清單：值本身含分隔符號或頭尾空白就寫不出來 */
export function writableAsText(d: Pick<AttributeDraft, 'text' | 'list'>): boolean {
  const read = splitList(d.text)
  return read.length === d.list.length && read.every((v, i) => v === d.list[i])
}

/** 一種比較在畫面上用哪些欄位 */
type Shape = 'none' | 'one' | 'many' | 'number' | 'numbers' | 'date' | 'dates' | 'period' | 'days'
function shapeOf(operator: string, type: DataType): Shape {
  if (['IS_NULL', 'IS_NOT_NULL', 'IS_EMPTY', 'TRUE', 'FALSE', ''].includes(operator)) return 'none'
  if (type === 'NUMBER') return operator === 'BETWEEN' ? 'numbers' : 'number'
  if (type === 'DATE' || type === 'DATETIME') {
    if (operator === 'ANNIVERSARY_WITHIN_NEXT') return 'days'
    if (operator === 'WITHIN_LAST' || operator === 'MORE_THAN_AGO' || operator === 'WITHIN_NEXT') return 'period'
    return operator === 'BETWEEN' ? 'dates' : 'date'
  }
  return ['IN', 'NOT_IN', 'CONTAINS_ANY', 'CONTAINS_ALL'].includes(operator) ? 'many' : 'one'
}

const NO_VALUE = { text: '', max: '', list: [] as string[], date: '', date2: '', n: '', unit: 'D' as Unit }

/**
 * 換比較方式：新比較的輸入格看得到的值才留下，其餘全部清掉，畫面與送出的內容才會一致。
 * 所有換比較都要走這裡。
 */
export function switchOperator(d: AttributeDraft, operator: string, type: DataType) {
  const from = shapeOf(d.operator, type)
  const to = shapeOf(operator, type)
  const next = { ...NO_VALUE, operator }
  if (to === 'one') return { ...next, text: from === 'one' ? d.text : from === 'many' && d.list.length === 1 ? d.list[0] : '' }
  if (to === 'many') {
    if (from === 'many') return { ...next, text: d.text, list: d.list }
    if (from !== 'one' || !d.text) return next
    // 固定選項整個值就是一個選項；其他照輸入框的寫法切開，跟重打一次同樣的字結果一樣
    return { ...next, ...listValue(type === 'ENUM' ? [d.text] : d.text) }
  }
  if (to === 'number' || to === 'numbers') {
    if (from !== 'number' && from !== 'numbers') return next
    return { ...next, text: d.text, max: from === to ? d.max : '' }
  }
  if (to === 'date' || to === 'dates') {
    if (from !== 'date' && from !== 'dates') return next
    return { ...next, date: d.date, date2: from === to ? d.date2 : '' }
  }
  if ((to === 'period' || to === 'days') && from === to) return { ...next, n: d.n, unit: d.unit }
  return next
}

// ---------- Definition → 畫面值 ----------
export function parsePeriod(value: unknown): Period {
  const m = /^P(?:(\d+)D|T(\d+)H)$/.exec(String(value ?? ''))
  if (!m) return { n: '', unit: 'D' }
  return m[1] ? { n: m[1], unit: 'D' } : { n: m[2], unit: 'H' }
}

function fromNode(node: AudienceNode): Draft {
  if ('op' in node) return emptyGroup(node.op, node.children.map(fromNode))
  if (node.type === 'segment') return { ...emptySegment(), member: node.is_member, segmentId: node.segment_id, orig: node }
  if (node.type === 'attribute') {
    const d: AttributeDraft = { ...emptyAttribute(), field: node.field, operator: node.operator, orig: node }
    const v = node.value
    if (typeof v === 'boolean') d.operator = v ? 'TRUE' : 'FALSE'
    else if (Array.isArray(v)) {
      if (node.operator === 'BETWEEN') {
        d.text = d.date = String(v[0] ?? '')
        d.max = d.date2 = String(v[1] ?? '')
      } else Object.assign(d, listValue(v.map(String)))
    } else if (v !== undefined) {
      d.text = d.date = String(v)
      Object.assign(d, parsePeriod(v))
    }
    return d
  }
  const d: BehaviorDraft = { ...emptyBehavior(), event: node.event, orig: node }
  d.measure = node.occurrence
  if (node.aggregation) {
    d.aggField = node.aggregation.field
    if (node.aggregation.function === 'DISTINCT_COUNT') d.measure = 'DISTINCT'
    else d.fn = node.aggregation.function
  }
  d.operator = node.operator ?? ''
  if (Array.isArray(node.value)) {
    d.text = String(node.value[0] ?? '')
    d.max = String(node.value[1] ?? '')
  } else if (node.value !== undefined) {
    d.text = String(node.value)
    Object.assign(d, parsePeriod(node.value))
  }
  const w = node.time_window
  if (w?.kind === 'RELATIVE') d.time = { ...emptyTime(), kind: 'RELATIVE', ...parsePeriod(w.last) }
  else if (w?.kind === 'ABSOLUTE') d.time = { ...emptyTime(), kind: 'ABSOLUTE', from: w.from, to: w.to }
  else if (w?.kind === 'PROFILE_RELATIVE') {
    d.time = { ...emptyTime(), kind: 'PROFILE', ...parsePeriod(w.offset), anchor: w.anchor_field, direction: w.direction }
  }
  if (node.event_filter) {
    const f = fromNode(node.event_filter)
    d.filter = f.kind === 'group' ? f : emptyGroup('AND', [f])
  }
  return d
}

export function fromDefinition(definition: Definition): DefinitionDraft {
  const node = fromNode(definition.tree)
  const plain = node.kind === 'group' && node.op !== 'NOT'
  return {
    root: plain ? node : emptyGroup('AND', [node]),
    exclusions: definition.exclusions.map((e) => ({ key: nextKey(), segmentId: e.segment_id })),
    bare: !plain,
  }
}

// ---------- 畫面值 → Definition ----------
export interface Problem {
  kind: 'todo' | 'bad'
  message: string
}
export interface Lookup {
  /** 客戶屬性用 ref；事件屬性另帶事件代碼 */
  field: (ref: string, event?: string) => FieldDefinition | undefined
  zone: string | undefined
}

type Result<T> = { ok: T } | { problem: Problem }
const todo = { problem: { kind: 'todo', message: '' } as Problem }
const bad = (message: string) => ({ problem: { kind: 'bad', message } as Problem })

export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/,/g, '')
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null
}
const NUMBER_HELP = '要填數字，例如 50000。不要加單位。'
function number(text: string): Result<number> {
  if (!text.trim()) return todo
  const n = parseNumber(text)
  return n === null ? bad(NUMBER_HELP) : { ok: n }
}
function wholeNumber(text: string): Result<number> {
  const r = number(text)
  if ('ok' in r && (!Number.isInteger(r.ok) || r.ok < 0)) return bad('要填 0 以上的整數。')
  return r
}
function between<T extends number>(a: Result<T>, b: Result<T>): Result<[T, T]> {
  if ('problem' in a) return a.problem.kind === 'bad' || !('problem' in b) ? a : b
  if ('problem' in b) return b
  return a.ok > b.ok ? bad('前面的數字不能大於後面的。') : { ok: [a.ok, b.ok] }
}

/** 期間字串；月、年換算成 30、365 天 */
export function duration(p: Period, maxDays = 3650): Result<string> {
  if (!p.n.trim()) return todo
  const n = parseNumber(p.n)
  if (n === null || !Number.isInteger(n) || n < 1) return bad('要填 1 以上的整數。')
  if (p.unit === 'H') return n > 8760 ? bad('最多 8760 小時。') : { ok: `PT${n}H` }
  const days = n * (p.unit === 'M' ? 30 : p.unit === 'Y' ? 365 : 1)
  return days > maxDays ? bad(`最多 ${maxDays} 天。`) : { ok: `P${days}D` }
}

export const splitList = (text: string) =>
  text
    .split(/[,，、]/)
    .map((v) => v.trim())
    .filter(Boolean)

function attributeValue(d: AttributeDraft, type: DataType): Result<unknown> {
  const op = d.operator
  if (op === 'IS_NULL' || op === 'IS_NOT_NULL' || op === 'IS_EMPTY') return { ok: undefined }
  if (op === 'TRUE' || op === 'FALSE') return { ok: op === 'TRUE' }
  if (type === 'NUMBER') return op === 'BETWEEN' ? between(number(d.text), number(d.max)) : number(d.text)
  if (type === 'DATE' || type === 'DATETIME') {
    if (op === 'WITHIN_LAST' || op === 'MORE_THAN_AGO' || op === 'WITHIN_NEXT') return duration(d)
    if (op === 'ANNIVERSARY_WITHIN_NEXT') return duration({ n: d.n, unit: 'D' }, 366)
    if (op !== 'BETWEEN') return d.date ? { ok: d.date } : todo
    if (!d.date || !d.date2) return todo
    return Date.parse(d.date) > Date.parse(d.date2) ? bad('結束早於開始。') : { ok: [d.date, d.date2] }
  }
  const many = op === 'IN' || op === 'NOT_IN' || op === 'CONTAINS_ANY' || op === 'CONTAINS_ALL'
  if (many) {
    if (!d.list.length) return todo
    return d.list.length > 100 ? bad('最多 100 個。') : { ok: d.list }
  }
  if (!d.text) return todo
  return d.text.length > 200 ? bad('最多 200 個字。') : { ok: d.text }
}

function attribute(d: AttributeDraft, look: Lookup, event?: string): Result<AudienceNode> {
  if (d.orig) return { ok: d.orig }
  const field = d.field ? look.field(d.field, event) : undefined
  if (!field || !d.operator) return todo
  const value = attributeValue(d, field.data_type)
  if ('problem' in value) return value
  const operator = d.operator === 'TRUE' || d.operator === 'FALSE' ? 'EQ' : d.operator
  return {
    ok: { type: 'attribute', field: d.field, operator, ...(value.ok === undefined ? {} : { value: value.ok }) } as AudienceNode,
  }
}

function filterNode(d: Draft, look: Lookup, event: string): Result<EventFilterNode> {
  if (d.kind !== 'group') return attribute(d as AttributeDraft, look, event) as Result<EventFilterNode>
  const children: EventFilterNode[] = []
  for (const child of d.children) {
    const r = filterNode(child, look, event)
    if ('problem' in r) return r
    children.push(r.ok)
  }
  if (!children.length) return todo
  return { ok: children.length === 1 && d.op !== 'NOT' ? children[0] : { op: d.op, children } }
}

function behavior(d: BehaviorDraft, look: Lookup): Result<AudienceNode> {
  if (d.orig) return { ok: d.orig }
  if (!d.event || !d.measure) return todo
  const node: BehaviorCondition = {
    type: 'behavior',
    event: d.event,
    occurrence: d.measure === 'DISTINCT' ? 'AGGREGATE' : (d.measure as BehaviorCondition['occurrence']),
  }
  const last = d.measure === 'LAST_OCCURRED' || d.measure === 'FIRST_OCCURRED'
  if (last) {
    if (!d.operator) return todo
    const value = duration(d)
    if ('problem' in value) return value
    node.operator = d.operator as BehaviorCondition['operator']
    node.value = value.ok
  } else if (d.measure === 'COUNT' || d.measure === 'AGGREGATE' || d.measure === 'DISTINCT') {
    if (d.measure !== 'COUNT') {
      if (!d.aggField) return todo
      node.aggregation = { function: d.measure === 'DISTINCT' ? 'DISTINCT_COUNT' : (d.fn as 'SUM'), field: d.aggField }
    }
    if (!d.operator) return todo
    const one = d.measure === 'AGGREGATE' ? number : wholeNumber
    const value = d.operator === 'BETWEEN' ? between(one(d.text), one(d.max)) : one(d.text)
    if ('problem' in value) return value
    node.operator = d.operator as BehaviorCondition['operator']
    node.value = value.ok
  }
  const t = d.time
  if (!last && t.kind === 'RELATIVE') {
    const r = duration(t)
    if ('problem' in r) return r
    node.time_window = { kind: 'RELATIVE', last: r.ok }
  } else if (!last && t.kind === 'ABSOLUTE') {
    if (!t.from || !t.to) return todo
    if (Date.parse(t.from) >= Date.parse(t.to)) return bad('結束早於開始。')
    node.time_window = { kind: 'ABSOLUTE', from: t.from, to: t.to }
  } else if (!last && t.kind === 'PROFILE') {
    if (!t.anchor) return todo
    const r = duration(t)
    if ('problem' in r) return r
    node.time_window = { kind: 'PROFILE_RELATIVE', anchor_field: t.anchor, offset: r.ok, direction: t.direction }
  }
  if (d.filter) {
    const r = filterNode(d.filter, look, d.event)
    if ('problem' in r) return r
    node.event_filter = r.ok
  }
  return { ok: node }
}

function leaf(d: LeafDraft, look: Lookup): Result<AudienceNode> {
  if (d.kind === 'attribute') return attribute(d, look)
  if (d.kind === 'behavior') return behavior(d, look)
  if (d.orig) return { ok: d.orig }
  return d.segmentId ? { ok: { type: 'segment', segment_id: d.segmentId, is_member: d.member } } : todo
}

export interface Built {
  /** null = 沒有任何填完的條件 */
  definition: Definition | null
  /** 契約路徑（definition.tree…）→ 卡片 key */
  paths: Map<string, string>
  /** 沒填完或填錯的卡片（含空的組），依畫面順序 */
  problems: Map<string, Problem>
}

export function build(draft: DefinitionDraft, look: Lookup): Built {
  const problems = new Map<string, Problem>()
  const paths = new Map<string, string>()

  // 先挑出可送的節點，再依實際送出的位置編路徑
  interface Ready {
    key: string
    node?: AudienceNode
    op?: GroupOp
    children?: Ready[]
  }
  function ready(d: Draft, isRoot: boolean): Ready | null {
    if (d.kind !== 'group') {
      const r = leaf(d, look)
      if ('problem' in r) {
        problems.set(d.key, r.problem)
        return null
      }
      return { key: d.key, node: r.ok }
    }
    if (!isRoot && !d.children.length) problems.set(d.key, { kind: 'todo', message: '' })
    const children = d.children.map((c) => ready(c, false)).filter((c): c is Ready => c !== null)
    // NOT 恰好一個子節點
    if (!children.length || (d.op === 'NOT' && children.length !== 1)) return null
    return { key: d.key, op: d.op, children }
  }
  function emit(r: Ready, path: string): AudienceNode {
    paths.set(path, r.key)
    if (r.node) return r.node
    return { op: r.op!, children: r.children!.map((c, i) => emit(c, `${path}.children[${i}]`)) }
  }

  const root = ready(draft.root, true)
  const top = root && draft.bare && root.children!.length === 1 ? root.children![0] : root
  const tree = top ? emit(top, 'definition.tree') : null
  const exclusions: Definition['exclusions'] = []
  for (const e of draft.exclusions) {
    if (!e.segmentId) {
      problems.set(e.key, { kind: 'todo', message: '' })
      continue
    }
    paths.set(`definition.exclusions[${exclusions.length}]`, e.key)
    exclusions.push({ type: 'segment', segment_id: e.segmentId })
  }
  return { definition: tree ? { tree, exclusions } : null, paths, problems }
}

/** errors[].field → 卡片 key：取最長的路徑前綴 */
export function keyForPath(paths: Map<string, string>, field: string): string | undefined {
  let best = ''
  for (const path of paths.keys()) {
    const hit = field === path || field.startsWith(`${path}.`) || field.startsWith(`${path}[`)
    if (hit && path.length > best.length) best = path
  }
  return paths.get(best)
}

/** 路徑對回送出的節點（樣本的 columns[].path） */
export function nodeAt(definition: Definition, path: string): AudienceNode | undefined {
  let node: AudienceNode | undefined = definition.tree
  for (const m of path.matchAll(/\.children\[(\d+)\]/g)) node = node && 'op' in node ? node.children[Number(m[1])] : undefined
  return node
}

// ---------- 修改 ----------
type Fields<T> = Partial<Omit<T, 'kind' | 'key' | 'orig'>>
type AnyPatch = Fields<AttributeDraft> & Fields<BehaviorDraft> & Fields<SegmentDraft> & Fields<GroupDraft>

/** 換掉某個節點（null = 移除）；被改到的葉節點丟掉 orig */
function replace(d: Draft, key: string, change: (d: Draft) => Draft | null): Draft | null {
  if (d.key === key) return change(d)
  if (d.kind === 'group') {
    let dirty = false
    const children = d.children.flatMap((c) => {
      const next = replace(c, key, change)
      if (next !== c) dirty = true
      return next ? [next] : []
    })
    return dirty ? { ...d, children } : d
  }
  if (d.kind === 'behavior' && d.filter) {
    const filter = replace(d.filter, key, change) as GroupDraft | null
    if (filter !== d.filter) return { ...d, filter: filter?.children.length ? filter : null, orig: undefined }
  }
  return d
}

export function patchNode(root: GroupDraft, key: string, patch: AnyPatch): GroupDraft {
  return replace(root, key, (d) => ({ ...d, ...patch, ...(d.kind === 'group' ? {} : { orig: undefined }) }) as Draft) as GroupDraft
}
export function removeNode(root: GroupDraft, key: string): GroupDraft {
  return replace(root, key, () => null) as GroupDraft
}

export function countLeaves(d: Draft): number {
  if (d.kind === 'group') return d.children.reduce((n, c) => n + countLeaves(c), 0)
  return 1 + (d.kind === 'behavior' && d.filter ? countLeaves(d.filter) : 0)
}

/** 卡片編號：1、2、3a… */
export function numbering(root: GroupDraft): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (g: GroupDraft, prefix: string, depth: number) =>
    g.children.forEach((c, i) => {
      // 第一層數字，往下字母、數字交替
      const own = depth % 2 === 0 ? String(i + 1) : String.fromCharCode(97 + (i % 26)) + (i >= 26 ? String(i) : '')
      out.set(c.key, prefix + own)
      if (c.kind === 'group') walk(c, prefix + own, depth + 1)
    })
  walk(root, '', 0)
  return out
}

/** 與順序無關的比較字串（判斷條件有沒有改） */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined && o[k] !== null)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** 表單有沒有改：不看 key、orig */
export const snapshot = (value: unknown) => JSON.stringify(value, (k, v) => (k === 'key' || k === 'orig' ? undefined : v))

/** 依平台時區把日期換成 ISO；時區未知回空字串 */
export const dateToIso = (local: string, zone: string | undefined) => (zone && local ? toIso(local, zone) : '')
