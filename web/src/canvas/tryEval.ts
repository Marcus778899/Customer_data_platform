// 條件「試試看」試算的純邏輯：判斷規則同契約 docs/contracts/journeys.md §4「比較語意」與 §4.1 測試向量（引擎 ConditionEvaluator 同一套）。
// 純前端：只用使用者輸入的樣本，不讀客戶、不呼叫 API。
import type { DataType } from '../api/types'
import { COMPARE_OPS, opNoValue, opValueText } from './eventFilter'
import { asNumber } from './leaf'
import { condValueText, eventFieldLabel, fieldLabel, isGroup, isSegLeaf, type Cond, type CondGroup, type CondLeaf, type Leaf } from './model'

export type FieldNamer = (field: string) => string
/** 欄位型別（fields.md）；查不到回 undefined，改由值推測 */
export interface FieldKindInfo {
  type: DataType
  allowed: string[]
}
export type KindOf = (field: string) => FieldKindInfo | undefined

/** 欄位條件的葉節點（attribute） */
export const isAttrLeaf = (c: unknown): c is CondLeaf =>
  typeof c === 'object' && c !== null && !('op' in c) && (c as { type?: unknown }).type === 'attribute'

const SEGMENT_KEY = 'segment:'
/** 試算的樣本鍵：欄位用欄位寫法，受眾判斷用 segment:<id> */
export const keyOf = (l: Leaf) => (isSegLeaf(l) ? `${SEGMENT_KEY}${l.segment_id}` : l.field)
export const segmentOfKey = (key: string) => (key.startsWith(SEGMENT_KEY) ? key.slice(SEGMENT_KEY.length) : null)
export const memberText = (member: boolean) => (member ? '在裡面' : '不在裡面')

/** 樹裡有沒有試算不支援的葉節點（behavior、其他） */
export function hasUnsupported(c: unknown): boolean {
  if (typeof c !== 'object' || c === null) return true
  if ('op' in c) return ((c as CondGroup).children ?? []).some(hasUnsupported)
  return !isAttrLeaf(c) && !isSegLeaf(c)
}

// ---------- 判斷（§4 比較語意） ----------
const isMissing = (v: unknown) => v === undefined || v === null
const sameJson = (a: unknown, b: unknown): boolean => {
  if (typeof a !== typeof b) return false
  return typeof a === 'object' ? JSON.stringify(a) === JSON.stringify(b) : a === b
}

/** actual = undefined 或 null 代表欄位不存在 */
export function evalLeaf(actual: unknown, operator: string, value: unknown): boolean {
  if (operator === 'IS_NULL') return isMissing(actual)
  if (isMissing(actual)) return false
  switch (operator) {
    case 'IS_NOT_NULL':
      return true
    case 'GT':
    case 'GTE':
    case 'LT':
    case 'LTE': {
      if (typeof actual !== 'number' || typeof value !== 'number') return false
      return operator === 'GT' ? actual > value : operator === 'GTE' ? actual >= value : operator === 'LT' ? actual < value : actual <= value
    }
    case 'EQ':
      return sameJson(actual, value)
    case 'NEQ':
      return !sameJson(actual, value)
    case 'IN':
      return Array.isArray(value) && value.some((x) => sameJson(actual, x))
    case 'NOT_IN':
      return Array.isArray(value) && !value.some((x) => sameJson(actual, x))
    case 'CONTAINS':
      if (typeof actual === 'string') return typeof value === 'string' && actual.includes(value)
      // 元素是數字時，字串的數字寫法依數值比（journeys.md §4.1 向量 26～29）
      return Array.isArray(actual) && actual.some((x) => sameJson(x, value) || (typeof x === 'number' && typeof value === 'string' && asNumber(value) === x))
    default:
      return false
  }
}

/** 一個葉節點對某個實際值成不成立；受眾判斷的實際值是「在不在」 */
const evalOne = (l: Leaf, actual: unknown) => (isSegLeaf(l) ? (actual === true) === l.is_member : evalLeaf(actual, l.operator, l.value))

/** 整棵條件樹；getActual 取每個葉節點的實際值 */
export function evalTree(c: Cond, getActual: (leaf: Leaf) => unknown): boolean {
  if (isGroup(c)) {
    // 同引擎 ConditionEvaluator：空群組不成立；NOT 恰好一個子條件才可能成立
    if (c.children.length === 0) return false
    if (c.op === 'NOT') return c.children.length === 1 && !evalTree(c.children[0], getActual)
    return c.op === 'OR' ? c.children.some((x) => evalTree(x, getActual)) : c.children.every((x) => evalTree(x, getActual))
  }
  return evalOne(c, getActual(c))
}

// ---------- 樣本轉型 ----------
const NUMBER_RE = /^-?\d+(\.\d+)?$/
/** 樣本文字 → JSON 值：空白 = 欄位不存在；要當數字時數字樣子的文字轉 number，否則字串 */
export function parseSample(text: string, asNumber: boolean): unknown {
  const t = text.trim()
  if (!t) return undefined
  if (asNumber && NUMBER_RE.test(t)) return Number(t)
  return text
}
/** 依欄位型別把樣本文字轉成 JSON 值；型別不明時 asNumberHint 決定要不要當數字 */
export function sampleValue(text: string, type: DataType | undefined, asNumberHint = false): unknown {
  const t = text.trim()
  if (!t) return undefined
  if (type === 'BOOLEAN') return t === 'true'
  if (type === 'ARRAY') {
    const items = t.split(/[,，、]/).map((v) => v.trim()).filter(Boolean)
    return items.map((v) => (NUMBER_RE.test(v) ? Number(v) : v))
  }
  return parseSample(text, type ? type === 'NUMBER' : asNumberHint)
}

const numberish = (v: unknown) => typeof v === 'number' || (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number'))

/** 欄位白話名：常見欄位用對照；事件屬性（trigger.properties.<鍵>）有白話名寫白話名、沒有就寫代碼 */
export const nameOf = (field: string, namer?: FieldNamer): string => {
  if (namer) return namer(field)
  if (segmentOfKey(field) !== null) return '指定的受眾'
  const named = fieldLabel(field)
  return named === field && field.startsWith('trigger.properties.') ? eventFieldLabel(field.slice('trigger.properties.'.length)) : named
}

// ---------- 整理條件 ----------
const hasSubject = (l: Leaf) => (isSegLeaf(l) ? !!l.segment_id : !!l.field)

/** 去掉不符合 keep 的葉節點（預設：還沒選欄位或受眾）與因此清空的群組；草稿本身照原樣寫入。全空回 null */
export function prune(c: Cond, keep: (leaf: Leaf) => boolean = hasSubject): Cond | null {
  if (isGroup(c)) {
    const children = c.children.map((x) => prune(x, keep)).filter((x): x is Cond => x !== null)
    return children.length ? { ...c, children } : null
  }
  return (isAttrLeaf(c) || isSegLeaf(c)) && keep(c) ? c : null
}

/** 欄位、比較、值都有了：試算只看填完的條件，沒填完的不能當成「不成立」 */
export const isFilled = (l: Leaf) =>
  isSegLeaf(l)
    ? !!l.segment_id
    : !!l.field && !!l.operator && (opNoValue(l.operator) || !(l.value === undefined || l.value === null || l.value === '' || (Array.isArray(l.value) && l.value.length === 0)))

export function leavesOf(c: Cond): Leaf[] {
  return isGroup(c) ? c.children.flatMap(leavesOf) : [c]
}

/** 每個欄位一個樣本輸入；值是 number（或全數字陣列）的條件，該欄位的樣本當數字 */
export function sampleFields(leaves: Leaf[], namer?: FieldNamer, kindOf?: KindOf): { field: string; name: string; asNumber: boolean }[] {
  const out = new Map<string, { field: string; name: string; asNumber: boolean }>()
  for (const l of leaves) {
    const key = keyOf(l)
    const cur = out.get(key)
    const type = isSegLeaf(l) ? 'BOOLEAN' : kindOf?.(key)?.type
    out.set(key, { field: key, name: nameOf(key, namer), asNumber: type ? type === 'NUMBER' : (cur?.asNumber ?? false) || numberish((l as CondLeaf).value) })
  }
  return [...out.values()]
}

// ---------- 句子 ----------
/** 一個條件的白話片段：「大於 500」「有填」「是」；還沒選比較或填值用「…」 */
export function fragment(l: Leaf): string {
  if (isSegLeaf(l)) return memberText(l.is_member)
  if (!l.operator) return '…'
  const text = opValueText(l.operator, l.value ?? '')
  return text.endsWith(' ') ? `${text}…` : text
}

const LEAD: Record<CondGroup['op'], string> = { AND: '全部符合', OR: '任一符合', NOT: '都不符合' }

/** 面板頂端的句子：「客戶要全部符合：『購物車金額』大於 500；『會員等級』等於 gold。」 */
export function conditionSentence(root: Cond, namer?: FieldNamer): string {
  const part = (c: Cond, nested: boolean): string => {
    if (isSegLeaf(c)) return `${c.is_member ? '在' : '不在'}『${nameOf(keyOf(c), namer)}』裡`
    if (!isGroup(c)) return `『${nameOf(c.field, namer)}』${fragment(c)}`
    const body = c.children.map((x) => part(x, true)).join('；')
    return nested ? `（${LEAD[c.op]}：${body}）` : body
  }
  const p = prune(root)
  if (!p) return '還沒有可判斷的條件。'
  const lead = isGroup(p) ? LEAD[p.op] : LEAD.AND
  return `客戶要${lead}：${part(p, false)}。`
}

// ---------- 範例客戶 ----------
export interface ExampleValue {
  /** undefined = 沒填 */
  value: unknown
  shown: string
  note: string
  /** 這一條不合 */
  bad?: boolean
}
const TIERS = ['silver', 'gold', 'bronze']
const altText = (v: unknown) => TIERS.find((t) => t !== String(v).trim()) ?? '其他值'
const OUTSIDE = '清單以外的值'

const shownValue = (v: unknown) =>
  v === undefined ? '沒填' : typeof v === 'boolean' ? (v ? '是' : '否') : Array.isArray(v) ? v.join('、') : condValueText(v)

/** 讓這個條件成立（ok）或不成立的樣本值（附說明）；比大小時剛好等於的邊界會寫「剛好等於不算／也算」 */
export function exampleFor(l: Leaf, ok: boolean, kind?: FieldKindInfo): ExampleValue {
  if (isSegLeaf(l)) {
    const member = ok ? l.is_member : !l.is_member
    return { value: member, shown: memberText(member), note: '' }
  }
  const v = l.value
  const out = (value: unknown, note = ''): ExampleValue => ({ value, shown: shownValue(value), note })
  const op = l.operator
  if (kind?.type === 'BOOLEAN' || typeof v === 'boolean') {
    const want = typeof v === 'boolean' ? v : true
    if (op === 'IS_NULL') return out(ok ? undefined : want)
    if (op === 'IS_NOT_NULL') return out(ok ? want : undefined)
    if (op === 'EQ') return out(ok ? want : !want)
    if (op === 'NEQ') return out(ok ? !want : want)
  }
  if (kind?.type === 'ARRAY') {
    const other = v === '其他值' ? '其他值2' : '其他值'
    if (op === 'IS_NULL') return out(ok ? undefined : [other])
    if (op === 'IS_NOT_NULL') return out(ok ? [other] : undefined)
    if (op === 'CONTAINS') return v === undefined ? out(undefined) : out(ok ? [v] : [other])
  }
  if (COMPARE_OPS.includes(op)) {
    if (typeof v !== 'number') return { value: undefined, shown: '—', note: '請先填數字' }
    const step = Math.max(1, Math.round(Math.abs(v) * 0.2))
    const by: Record<string, [ExampleValue, ExampleValue]> = {
      GT: [out(v + step), out(v, '剛好等於不算')],
      GTE: [out(v, '剛好等於也算'), out(v - step)],
      LT: [out(v - step), out(v, '剛好等於不算')],
      LTE: [out(v, '剛好等於也算'), out(v + step)],
    }
    return by[op][ok ? 0 : 1]
  }
  const dates = kind?.type === 'DATE' ? ['2026-01-15', '2025-06-30'] : kind?.type === 'DATETIME' ? ['2026-01-15T09:00:00+08:00', '2025-06-30T18:00:00+08:00'] : null
  const some = dates ? dates[0] : kind?.type === 'NUMBER' ? 100 : (kind?.allowed[0] ?? 'gold')
  const first = Array.isArray(v) ? v[0] : v
  const outside = Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number') ? Math.max(...(v as number[])) + 1 : OUTSIDE
  const listed = Array.isArray(v) ? v : [v]
  const other = typeof first === 'number' ? first + 1 : (dates?.find((d) => d !== first) ?? kind?.allowed.find((a) => !listed.includes(a)) ?? altText(first))
  switch (op) {
    case 'EQ':
      return out(ok ? first : other)
    case 'NEQ':
      return out(ok ? other : first)
    case 'CONTAINS':
      return out(ok ? `${condValueText(v)}_plus` : other)
    case 'IN':
      return out(ok ? first : outside)
    case 'NOT_IN':
      return out(ok ? outside : first)
    case 'IS_NOT_NULL':
      return ok ? out(some) : out(undefined)
    case 'IS_NULL':
      return ok ? out(undefined) : out(some)
    default:
      return out(undefined)
  }
}

/** 範例客戶的一個欄位：每個欄位一個值（引擎也是每個欄位取一個值） */
export interface ExampleRow {
  field: string
  name: string
  /** undefined = 沒填 */
  value: unknown
  shown: string
  /** 補充說明（例：剛好等於也算） */
  notes: string[]
  /** 這個欄位不合的原因（例：要大於 500（剛好等於不算）） */
  bads: string[]
}
export interface Examples {
  /** null = 沒有客戶能符合（條件互相矛盾） */
  yes: ExampleRow[] | null
  /** null = 每位客戶都會符合 */
  no: ExampleRow[] | null
  /** 條件太多、組合太多：不產生範例 */
  tooMany?: boolean
}

const boundary = (l: Leaf, v: unknown): string => {
  if (isSegLeaf(l) || typeof v !== 'number' || v !== l.value) return ''
  return l.operator === 'GT' || l.operator === 'LT' ? '剛好等於不算' : l.operator === 'GTE' || l.operator === 'LTE' ? '剛好等於也算' : ''
}
const MAX_COMBOS = 20000

/** 巢狀的 NOT 不是恰好一個子條件時，引擎不會讓它成立 */
export function hasBadNot(c: Cond): boolean {
  return isGroup(c) && ((c.op === 'NOT' && c.children.length !== 1) || c.children.some(hasBadNot))
}

/**
 * 一位會符合、一位不會符合的客戶：每個欄位一個值，候選值取該欄位各條件的範例值（成立、不成立、沒填），
 * 用 evalTree 搜尋組合；不會符合的那位盡量只讓一個欄位跟會符合那位不同。
 * 找不到會符合（條件互斥）或不會符合（永遠成立）的客戶時該側回 null。條件太多組合爆炸時整個回 null。
 */
export function buildExamples(root: Cond, namer?: FieldNamer, kindOf?: KindOf): Examples | null {
  const leaves = leavesOf(root)
  const fields = sampleFields(leaves, namer, kindOf)
  if (!fields.length) return null
  const cands = fields.map((f) => {
    const seen = new Set<string>()
    const out: unknown[] = []
    const add = (v: unknown) => {
      const k = v === undefined ? 'undef' : JSON.stringify(v)
      if (!seen.has(k)) {
        seen.add(k)
        out.push(v)
      }
    }
    const mine = leaves.filter((l) => keyOf(l) === f.field)
    if (segmentOfKey(f.field) !== null) {
      mine.forEach((l) => add(exampleFor(l, true).value))
      ;[true, false].forEach(add)
      return out
    }
    const attrs = mine as CondLeaf[]
    const kind = kindOf?.(f.field)
    // 是或否、多選清單的樣本只能是布林、清單
    if (kind?.type === 'BOOLEAN' || kind?.type === 'ARRAY') {
      mine.forEach((l) => add(exampleFor(l, true, kind).value))
      mine.forEach((l) => add(exampleFor(l, false, kind).value))
      if (kind.type === 'BOOLEAN') [true, false].forEach(add)
      else {
        const items = [...new Set(attrs.flatMap((l) => (l.operator === 'CONTAINS' && l.value !== undefined ? [l.value] : [])))]
        items.forEach((v) => add([v]))
        if (items.length > 1) add(items)
        add(['其他值'])
      }
      add(undefined)
      return out
    }
    // 先放各條件的成立／不成立範例值（決定預設呈現），再補上涵蓋每個判斷區間的代表值
    mine.forEach((l) => add(exampleFor(l, true, kind).value))
    mine.forEach((l) => add(exampleFor(l, false, kind).value))
    const consts = attrs.flatMap((l) => (Array.isArray(l.value) ? l.value : l.value === undefined ? [] : [l.value]))
    const nums = [...new Set(consts.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)))].sort((x, y) => x - y)
    nums.forEach(add)
    nums.slice(1).forEach((n, i) => add((nums[i] + n) / 2))
    if (nums.length) {
      add(nums[0] - 1)
      add(nums[nums.length - 1] + 1)
    }
    const strs = [...new Set(consts.filter((v): v is string => typeof v === 'string'))]
    strs.forEach(add)
    strs.forEach((t) => add(`${t}_plus`))
    // 同欄位多個「包含」：要有同時包含各常數的字串，也要有「少幾個常數」的字串（讓不會符合那位只差一條）。
    // 2–4 個常數時取每個至少 2 個常數的子集、每種順序的串接（最多 60 個）；超過 4 個只串正序與倒序（已知限制）
    const subs = [...new Set(attrs.filter((l) => l.operator === 'CONTAINS' && typeof l.value === 'string').map((l) => l.value as string))]
    if (subs.length > 1) {
      const perms = (xs: string[]): string[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])))
      if (subs.length <= 4) {
        for (let mask = 1; mask < 1 << subs.length; mask++) {
          const pick = subs.filter((_, i) => mask & (1 << i))
          if (pick.length >= 2) perms(pick).forEach((o) => add(o.join('')))
        }
      } else {
        add(subs.join(''))
        add([...subs].reverse().join(''))
      }
    }
    // 只有數字常數的欄位不放文字代表值，避免範例出現不相干的文字
    if (kind?.type !== 'DATE' && kind?.type !== 'DATETIME' && (strs.length || !nums.length)) {
      let other = '其他值'
      for (let i = 2; strs.includes(other); i++) other = `其他值${i}`
      add(other)
    }
    add(undefined)
    return out
  })
  const total = cands.reduce((n, c) => n * c.length, 1)
  if (total > MAX_COMBOS) return { yes: null, no: null, tooMany: true }
  const combos: unknown[][] = []
  const walk = (i: number, cur: unknown[]) => {
    if (i === cands.length) return void combos.push(cur)
    for (const v of cands[i]) walk(i + 1, [...cur, v])
  }
  walk(0, [])
  const underNot = new Set<Leaf>()
  const markNot = (c: Cond, inNot: boolean) => {
    if (isGroup(c)) c.children.forEach((x) => markNot(x, inNot || c.op === 'NOT'))
    else if (inNot) underNot.add(c)
  }
  markNot(root, false)
  const valueOf = (vals: unknown[], l: Leaf) => vals[fields.findIndex((f) => f.field === keyOf(l))]
  const passOf = (vals: unknown[]) => evalTree(root, (l) => valueOf(vals, l))
  const results = combos.map((vals) => ({ vals, pass: passOf(vals) }))
  const yes = results.find((r) => r.pass)
  const diff = (a: unknown[], b: unknown[]) => a.filter((v, i) => JSON.stringify(v) !== JSON.stringify(b[i])).length
  const noList = results.filter((r) => !r.pass)
  // 不會符合那位：先比有幾個欄位跟會符合那位不同，再比有幾條不合（同分取候選順序在前者）
  const badCount = (vals: unknown[]) => leaves.filter((l) => evalOne(l, valueOf(vals, l)) === underNot.has(l)).length
  const key = (r: (typeof noList)[number]) => (yes ? diff(r.vals, yes.vals) : 0) * 1000 + badCount(r.vals)
  const no = noList.reduce<(typeof noList)[number] | undefined>((best, r) => (!best || key(r) < key(best) ? r : best), undefined)
  const rows = (vals: unknown[], base: unknown[] | null): ExampleRow[] =>
    fields.map((f, i) => {
      const mine = leaves.filter((l) => keyOf(l) === f.field)
      const v = vals[i]
      const changed = base !== null && JSON.stringify(v) !== JSON.stringify(base[i])
      const reasons = mine.flatMap((l) => {
        const ok = evalOne(l, v)
        if (underNot.has(l)) return ok ? [`不合：不可以是${fragment(l)}`] : []
        if (ok) return []
        const b = boundary(l, v)
        return [`不合：要${fragment(l)}${b ? `（${b}）` : ''}`]
      })
      return {
        field: f.field,
        name: f.name,
        value: v,
        shown: segmentOfKey(f.field) !== null ? memberText(v === true) : shownValue(v),
        notes: base === null ? [...new Set(mine.map((l) => boundary(l, v)).filter(Boolean))] : [],
        bads: changed ? [...new Set(reasons)] : [],
      }
    })
  return { yes: yes ? rows(yes.vals, null) : null, no: no ? rows(no.vals, yes ? yes.vals : null) : null }
}
