// 白話句：依條件與顯示名稱產生（audience.md：API 不回，前端自己寫）。沒填的地方寫「還沒填」
import type { EventDefinition, FieldDefinition } from '../api/types'
import type { AttributeDraft, BehaviorDraft, DefinitionDraft, Draft, GroupDraft, Period } from './draft'
import { parseNumber } from './draft'
import { labelOf, NUMBER_COMPARE, FUNCTIONS, UNIT_DAYS } from './operators'
import { addDays, toLocal } from './zone'

export interface Part {
  t: string
  b?: boolean
  gap?: boolean
}
export interface Sentence {
  main: Part[]
  /** 排除的部分；空 = 沒有 */
  ex: Part[]
}
export interface Names {
  field: (ref: string, event?: string) => FieldDefinition | undefined
  event: (name: string) => EventDefinition | undefined
  audience: (id: string) => string | undefined
  zone: string | undefined
}

export const plain = (parts: Part[]) => parts.map((p) => p.t).join('')
export const sentenceText = (s: Sentence) => plain(s.main) + plain(s.ex)

const t = (text: string): Part => ({ t: text })
const b = (text: string): Part => ({ t: text, b: true })
const GAP: Part = { t: '還沒填', gap: true }
const fill = (text: string, wrap: (s: string) => Part = b) => (text ? wrap(text) : GAP)

export const fieldName = (f: FieldDefinition | undefined) => f?.display_name ?? '（未知欄位）'
export const eventName = (e: EventDefinition | undefined) => e?.display_name ?? '（未知事件）'
export const audienceName = (names: Pick<Names, 'audience'>, id: string) => names.audience(id) ?? '（已刪除的受眾）'

export function numberText(text: string): string {
  const n = parseNumber(text)
  return n === null ? text : n.toLocaleString('en-US', { maximumFractionDigits: 10 })
}
/** 清單裡的值本身含連接用的字時加引號，["甲、乙","丙"] 才不會寫得跟三個值一樣 */
const quoted = (v: string) => (/[,，、或]|^\s|\s$/.test(v) ? `「${v}」` : v)

/** 期間的說法：月、年一律寫天數 */
export function periodText(p: Period): string {
  if (!p.n) return ''
  if (p.unit === 'H') return `${p.n} 小時`
  const n = parseNumber(p.n)
  return n === null ? p.n : `${n * UNIT_DAYS[p.unit]} 天`
}
const either = (list: string[]) =>
  list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join('、')}或${list[list.length - 1]}`

export function dateText(value: string, zone: string | undefined): string {
  if (!value.includes('T')) return value
  return zone ? toLocal(value, zone).replace('T', ' ') : value.slice(0, 16).replace('T', ' ')
}
/** ABSOLUTE 區間的起訖（結束日含當天） */
export function rangeText(from: string, to: string, zone: string): { from: string; to: string } {
  const day = (local: string) => (local.endsWith('T00:00') ? local.slice(0, 10) : local)
  const end = to ? toLocal(to, zone) : ''
  return {
    from: from ? day(toLocal(from, zone)) : '',
    to: end.endsWith('T00:00') ? addDays(end.slice(0, 10), -1) : end,
  }
}

function attributeParts(d: AttributeDraft, names: Names, event?: string): Part[] {
  const field = d.field ? names.field(d.field, event) : undefined
  if (!d.field) return [t('某個欄位'), GAP]
  const name = `「${fieldName(field)}」`
  const op = d.operator
  const numeric = field?.data_type === 'NUMBER'
  const value = numeric ? numberText(d.text) : d.text
  const list = d.list.map(quoted)
  const date = d.date ? dateText(d.date, names.zone) : ''
  switch (op) {
    case 'IS_NOT_NULL':
      return [t(name), b('有填')]
    case 'IS_NULL':
      return [t(name), b('沒填')]
    case 'IS_EMPTY':
      return [t(name), b('是空的')]
    case 'TRUE':
    case 'FALSE':
      return [t(`${name}是`), b(op === 'TRUE' ? '「是」' : '「否」')]
    case 'EQ':
      return [t(`${name}${numeric ? '' : '是'}`), ...(numeric ? [b('等於 '), fill(value)] : [fill(value)])]
    case 'NEQ':
      return [t(`${name}${numeric ? '' : '不是'}`), ...(numeric ? [b('不等於 '), fill(value)] : [fill(value)])]
    case 'CONTAINS':
      return [t(`${name}包含`), fill(value)]
    case 'NOT_CONTAINS':
      return [t(`${name}不包含`), fill(value)]
    case 'STARTS_WITH':
      return [t(`${name}開頭是`), fill(value)]
    case 'ENDS_WITH':
      return [t(`${name}結尾是`), fill(value)]
    case 'IN':
      return [t(`${name}是`), fill(either(list)), t('其中之一')]
    case 'NOT_IN':
      return [t(`${name}不是`), fill(either(list)), t('其中任何一個')]
    case 'CONTAINS_ANY':
      return [t(`${name}包含`), fill(either(list)), t('任一個')]
    case 'CONTAINS_ALL':
      return [t(`${name}全部包含`), fill(list.join('、'))]
    case 'GT':
    case 'GTE':
    case 'LT':
    case 'LTE':
      return [t(name), b(`${labelOf(NUMBER_COMPARE, op)} `), fill(value)]
    case 'BEFORE':
      return [t(`${name}早於 `), fill(date)]
    case 'AFTER':
      return [t(`${name}晚於 `), fill(date)]
    case 'BETWEEN':
      return numeric
        ? [t(`${name}介於 `), fill(value), t(' 和 '), fill(numberText(d.max))]
        : [t(`${name}在 `), fill(date), t(' 到 '), fill(d.date2 ? dateText(d.date2, names.zone) : ''), t(' 之間')]
    case 'WITHIN_LAST':
      return [t(`${name}在`), fill(periodText(d) && `最近 ${periodText(d)}`), t('內')]
    case 'MORE_THAN_AGO':
      return [t(name), fill(periodText(d) && `超過 ${periodText(d)}前`)]
    case 'WITHIN_NEXT':
      return [t(`${name}在`), fill(periodText(d) && `未來 ${periodText(d)}`), t('內')]
    case 'ANNIVERSARY_WITHIN_NEXT':
      return [t(`每年的${name}在`), fill(d.n && `未來 ${d.n} 天`), t('內')]
    default:
      return [t(name), GAP]
  }
}

/** 整句讀到目前為止是否寫過期間 */
interface Seen {
  window: boolean
}
const WINDOWED = ['ANY', 'NEVER', 'COUNT', 'AGGREGATE', 'DISTINCT']

/**
 * 「從以前到現在」平常不寫；但前面寫過期間時一定要寫，
 * 否則跟「期間相同所以省略」分不出來，兩個不同的受眾會是同一句話。
 */
function windowParts(d: BehaviorDraft, names: Names, seen: Seen): Part[] {
  const w = d.time
  if (!WINDOWED.includes(d.measure)) return []
  if (w.kind === 'ALL') return seen.window ? [t('從以前到現在')] : []
  if (w.kind === 'RELATIVE') return [fill(periodText(w) && `最近 ${periodText(w)}`), t('內')]
  if (w.kind === 'ABSOLUTE') {
    const r = names.zone ? rangeText(w.from, w.to, names.zone) : { from: w.from.slice(0, 10), to: w.to.slice(0, 10) }
    return [fill(r.from.replace('T', ' ')), t(' 到 '), fill(r.to.replace('T', ' ')), t(' 之間')]
  }
  const anchor = w.anchor ? `「${fieldName(names.field(w.anchor))}」` : ''
  return [fill(anchor, t), fill(periodText(w) && `${w.direction === 'AFTER' ? '之後' : '之前'} ${periodText(w)}`), t('內')]
}

function behaviorParts(d: BehaviorDraft, names: Names, skipWindow: boolean, seen: Seen): Part[] {
  const event = fill(d.event && `「${eventName(names.event(d.event))}」`, t)
  const filter = d.filter ? [t('（只算'), ...groupParts(d.filter, names, d.event), t('）')] : []
  const target = [event, ...filter]
  const window = skipWindow ? [] : windowParts(d, names, seen)
  const compare = () => {
    if (d.operator === 'BETWEEN') return `介於 ${numberText(d.text) || '？'} 到 ${numberText(d.max) || '？'}`
    return d.operator && d.text ? `${labelOf(NUMBER_COMPARE, d.operator)} ${numberText(d.text)}` : ''
  }
  const field = d.aggField ? fieldName(names.field(d.aggField, d.event)) : ''
  switch (d.measure) {
    case 'ANY':
      return [...window, t('做過'), ...target]
    case 'NEVER':
      return [...window, t('沒做過'), ...target]
    case 'COUNT': {
      const c = compare()
      return [...window, ...target, c ? b(`${c} 次`) : GAP]
    }
    case 'AGGREGATE': {
      const head = `${field}${labelOf(FUNCTIONS, d.fn)}`
      const c = compare()
      return [...window, ...target, t('的'), ...(field && c ? [b(`${head}${c}`)] : [b(field ? head : '某個數字'), GAP])]
    }
    case 'DISTINCT': {
      const c = compare()
      return [...window, ...target, t('的'), ...(field && c ? [b(`「${field}」${c} 種`)] : [b(field || '某個屬性'), GAP])]
    }
    case 'LAST_OCCURRED':
    case 'FIRST_OCCURRED': {
      const value = periodText(d)
      const word = d.operator === 'WITHIN_LAST' ? '不到' : '超過'
      return [
        t(d.measure === 'LAST_OCCURRED' ? '最後一次' : '第一次'),
        ...target,
        fill(d.operator && value ? `${word} ${value}前` : ''),
      ]
    }
    default:
      return [...target, GAP]
  }
}

export function leafParts(d: Draft, names: Names, skipWindow = false, event?: string, seen: Seen = { window: false }): Part[] {
  if (d.kind === 'group') return [t('（'), ...groupParts(d, names, event, seen), t('）')]
  if (d.kind === 'attribute') return attributeParts(d, names, event)
  if (d.kind === 'behavior') return behaviorParts(d, names, skipWindow, seen)
  return [
    t(d.member ? '在' : '不在'),
    fill(d.segmentId && `「${audienceName(names, d.segmentId)}」`),
    t('裡'),
  ]
}

function groupParts(g: GroupDraft, names: Names, event?: string, seen: Seen = { window: false }): Part[] {
  if (!g.children.length) return [GAP]
  const out: Part[] = g.op === 'NOT' ? [t('不可以是：')] : []
  let previous = ''
  g.children.forEach((c, i) => {
    if (i) out.push(t(g.op === 'OR' ? '，或' : '，而且'))
    // 跟前一個同一個期間就不重複寫
    const window = c.kind === 'behavior' ? plain(windowParts(c, names, seen)) : ''
    out.push(...leafParts(c, names, window !== '' && window === previous, event, seen))
    if (window) seen.window = true
    previous = window
  })
  return out
}

/** 一行的說法（列表用）：排除接在分號後面 */
export function summaryText(draft: DefinitionDraft, names: Names): string {
  const main = draft.root.children.length ? plain(groupParts(draft.root, names)) : ''
  const excluded = draft.exclusions.map((e) => `「${e.segmentId ? audienceName(names, e.segmentId) : '還沒填'}」`)
  return `${main}${excluded.length ? `；不包含${excluded.join('、')}` : ''}。`
}

export function describe(draft: DefinitionDraft, names: Names): Sentence {
  const main = draft.root.children.length ? [...groupParts(draft.root, names), t('。')] : []
  const ex: Part[] = []
  if (draft.exclusions.length) {
    ex.push(t('不包含在'))
    for (const e of draft.exclusions) ex.push(t('「'), fill(e.segmentId && audienceName(names, e.segmentId)), t('」'))
    ex.push(t('裡的人。'))
  }
  return { main, ex }
}
