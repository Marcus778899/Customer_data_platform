// 白話句：依條件與顯示名稱產生（audience.md：API 不回，前端自己寫）。缺哪一格就在那一格寫【還沒…】，前後文照留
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
const gap = (what: string): Part => ({ t: `【${what}】`, gap: true })
const fill = (text: string, what: string, wrap: (s: string) => Part = b) => (text ? wrap(text) : gap(what))
/** 夾在兩格中間的字：只有填好的值旁邊才空一格，【】旁邊不空 */
const mid = (word: string, left: string, right: string) => `${left ? ' ' : ''}${word}${right ? ' ' : ''}`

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
  if (!d.field) return [gap(event ? '還沒選屬性' : '還沒選欄位')]
  const name = `「${fieldName(field)}」`
  const op = d.operator
  const numeric = field?.data_type === 'NUMBER'
  const value = numeric ? numberText(d.text) : d.text
  const list = d.list.map(quoted)
  const date = d.date ? dateText(d.date, names.zone) : ''
  const period = periodText(d)
  const one = (word: string) => [t(`${name}${word}`), fill(value, '還沒填值')]
  const many = (word: string, values: string, after?: string) => [
    t(`${name}${word}`),
    fill(values, '還沒填值'),
    ...(after ? [t(after)] : []),
  ]
  const compare = (word: string) => [t(name), b(mid(word, '', value)), fill(value, '還沒填數字')]
  const day = (word: string) => [t(`${name}${mid(word, '', date)}`), fill(date, '還沒選日期')]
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
      return numeric ? compare('等於') : one('是')
    case 'NEQ':
      return numeric ? compare('不等於') : one('不是')
    case 'CONTAINS':
      return one('包含')
    case 'NOT_CONTAINS':
      return one('不包含')
    case 'STARTS_WITH':
      return one('開頭是')
    case 'ENDS_WITH':
      return one('結尾是')
    case 'IN':
      return many('是', either(list), '其中之一')
    case 'NOT_IN':
      return many('不是', either(list), '其中任何一個')
    case 'CONTAINS_ANY':
      return many('包含', either(list), '任一個')
    case 'CONTAINS_ALL':
      return many('全部包含', list.join('、'))
    case 'GT':
    case 'GTE':
    case 'LT':
    case 'LTE':
      return compare(labelOf(NUMBER_COMPARE, op))
    case 'BEFORE':
      return day('早於')
    case 'AFTER':
      return day('晚於')
    case 'BETWEEN': {
      if (numeric) {
        const max = numberText(d.max)
        return [t(`${name}${mid('介於', '', value)}`), fill(value, '還沒填最小'), t(mid('和', value, max)), fill(max, '還沒填最大')]
      }
      const to = d.date2 ? dateText(d.date2, names.zone) : ''
      return [t(`${name}${mid('在', '', date)}`), fill(date, '還沒選開始日'), t(mid('到', date, to)), fill(to, '還沒選結束日'), t(mid('之間', to, ''))]
    }
    case 'WITHIN_LAST':
      return [t(`${name}在`), b(mid('最近', '', period)), fill(period, '還沒填多久'), t('內')]
    case 'MORE_THAN_AGO':
      return [t(name), b(mid('超過', '', period)), fill(period, '還沒填多久'), b('前')]
    case 'WITHIN_NEXT':
      return [t(`${name}在`), b(mid('未來', '', period)), fill(period, '還沒填多久'), t('內')]
    case 'ANNIVERSARY_WITHIN_NEXT': {
      const days = d.n && `${d.n} 天`
      return [t(`每年的${name}在`), b(mid('未來', '', days)), fill(days, '還沒填幾天'), t('內')]
    }
    default:
      return [t(name), gap('還沒選比較方式')]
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
  if (w.kind === 'RELATIVE') {
    const last = periodText(w)
    return [b(mid('最近', '', last)), fill(last, '還沒填多久'), t('內')]
  }
  if (w.kind === 'ABSOLUTE') {
    const r = names.zone ? rangeText(w.from, w.to, names.zone) : { from: w.from.slice(0, 10), to: w.to.slice(0, 10) }
    const from = r.from.replace('T', ' ')
    const to = r.to.replace('T', ' ')
    return [fill(from, '還沒選開始日'), t(mid('到', from, to)), fill(to, '還沒選結束日'), t(mid('之間', to, ''))]
  }
  const anchor = w.anchor ? `「${fieldName(names.field(w.anchor))}」` : ''
  const offset = periodText(w)
  const direction = w.direction === 'AFTER' ? '之後' : '之前'
  return [fill(anchor, '還沒選哪個日期', t), b(mid(direction, '', offset)), fill(offset, '還沒填多久'), t('內')]
}

/** 「至少 3 次」「介於 1 到 5」這一段；缺哪一格寫哪一格 */
function compareParts(d: BehaviorDraft, unit: string, empty: string): Part[] {
  const value = numberText(d.text)
  const tail = (last: string) => (unit ? [b(mid(unit, last, ''))] : [])
  if (d.operator === 'BETWEEN') {
    const max = numberText(d.max)
    return [b(mid('介於', '', value)), fill(value, '還沒填最小'), b(mid('到', value, max)), fill(max, '還沒填最大'), ...tail(max)]
  }
  const word = d.operator ? b(mid(labelOf(NUMBER_COMPARE, d.operator), '', value)) : gap('還沒選比較方式')
  return [word, fill(value, empty), ...tail(value)]
}

function behaviorParts(d: BehaviorDraft, names: Names, skipWindow: boolean, seen: Seen): Part[] {
  // 事件沒選：整條只寫這一格
  if (!d.event) return [gap('還沒選事件')]
  const event = t(`「${eventName(names.event(d.event))}」`)
  const filter = d.filter ? [t('（只算'), ...groupParts(d.filter, names, d.event), t('）')] : []
  const target = [event, ...filter]
  const window = skipWindow ? [] : windowParts(d, names, seen)
  const field = d.aggField ? fieldName(names.field(d.aggField, d.event)) : ''
  /** 欄位、比較、數值都還沒有：只寫缺欄位那一格 */
  const untouched = !field && !d.operator && !d.text
  switch (d.measure) {
    case 'ANY':
      return [...window, t('做過'), ...target]
    case 'NEVER':
      return [...window, t('沒做過'), ...target]
    case 'COUNT':
      return [...window, ...target, ...compareParts(d, '次', '還沒填次數')]
    case 'AGGREGATE':
      return [
        ...window,
        ...target,
        t('的'),
        fill(field, '還沒選哪個數字'),
        ...(untouched ? [] : [b(labelOf(FUNCTIONS, d.fn)), ...compareParts(d, '', '還沒填數值')]),
      ]
    case 'DISTINCT':
      return [
        ...window,
        ...target,
        t('的'),
        fill(field && `「${field}」`, '還沒選哪個屬性'),
        ...(untouched ? [] : compareParts(d, '種', '還沒填種數')),
      ]
    case 'LAST_OCCURRED':
    case 'FIRST_OCCURRED': {
      const value = periodText(d)
      const word = d.operator === 'WITHIN_LAST' ? '不到' : '超過'
      return [
        t(d.measure === 'LAST_OCCURRED' ? '最後一次' : '第一次'),
        ...target,
        d.operator ? b(mid(word, '', value)) : gap('還沒選比較方式'),
        fill(value, '還沒填多久'),
        b('前'),
      ]
    }
    default:
      return [...target, gap('還沒選要算什麼')]
  }
}

export function leafParts(d: Draft, names: Names, skipWindow = false, event?: string, seen: Seen = { window: false }): Part[] {
  if (d.kind === 'group') return [t('（'), ...groupParts(d, names, event, seen), t('）')]
  if (d.kind === 'attribute') return attributeParts(d, names, event)
  if (d.kind === 'behavior') return behaviorParts(d, names, skipWindow, seen)
  return [t(d.member ? '在' : '不在'), fill(d.segmentId && `「${audienceName(names, d.segmentId)}」`, '還沒選受眾'), t('裡')]
}

function groupParts(g: GroupDraft, names: Names, event?: string, seen: Seen = { window: false }): Part[] {
  if (!g.children.length) return [gap('這一組還沒有條件')]
  const out: Part[] = g.op === 'NOT' ? [t('不可以是：')] : []
  let previous = ''
  g.children.forEach((c, i) => {
    if (i) out.push(t(g.op === 'OR' ? '，或' : '，而且'))
    // 跟前一個同一個期間就不重複寫
    // 事件沒選的那一條不寫期間，也不影響下一條
    const parts = c.kind === 'behavior' && c.event ? windowParts(c, names, seen) : []
    const window = plain(parts)
    // 期間還沒填完的每一條都要寫，不然看起來像這一條不用填
    const same = window !== '' && window === previous && !parts.some((p) => p.gap)
    out.push(...leafParts(c, names, same, event, seen))
    if (window) seen.window = true
    previous = window
  })
  return out
}

/** 一行的說法（列表用）：排除接在分號後面 */
export function summaryText(draft: DefinitionDraft, names: Names): string {
  const main = draft.root.children.length ? plain(groupParts(draft.root, names)) : ''
  const excluded = draft.exclusions.map((e) => (e.segmentId ? `「${audienceName(names, e.segmentId)}」` : gap('還沒選受眾').t))
  return `${main}${excluded.length ? `；不包含${excluded.join('、')}` : ''}。`
}

export function describe(draft: DefinitionDraft, names: Names): Sentence {
  const main = draft.root.children.length ? [...groupParts(draft.root, names), t('。')] : []
  const ex: Part[] = []
  if (draft.exclusions.length) {
    ex.push(t('不包含在'))
    draft.exclusions.forEach((e, i) => {
      if (i) ex.push(t('、'))
      if (e.segmentId) ex.push(t('「'), b(audienceName(names, e.segmentId)), t('」'))
      else ex.push(gap('還沒選受眾'))
    })
    ex.push(t('裡的人。'))
  }
  return { main, ex }
}
