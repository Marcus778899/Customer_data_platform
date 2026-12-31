// 樣本的「為什麼符合」：依 columns 的 path 找回條件產生文字（audience.md §2）
import type { AudienceNode, Definition, EventFilterNode, SampleColumn, SampleRow } from '../api/types'
import { nodeAt } from './draft'
import { FUNCTIONS, labelOf } from './operators'
import { fieldName, type Names } from './say'
import { toLocal } from './zone'

export interface Reason {
  label: string
  value: string
}

const DAY = 86_400_000

/** 沒有時間的日期跟平台時區的今天做日曆日相減（audience.md §3.1）；時區不知道就照原日期寫 */
function calendarDays(date: string, now: number, zone: string | undefined): number {
  if (!zone) return Number.NaN
  const today = toLocal(new Date(now).toISOString(), zone).slice(0, 10)
  return (Date.parse(today) - Date.parse(date)) / DAY
}

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

/** 每年這天：寫月日＋距離下一次幾天（audience.md §3.1）；2/29 在平年算 2/28，時區不知道就只寫月日 */
export function anniversaryText(value: string, now: number, zone: string | undefined, dateOnly: boolean): string {
  if (Number.isNaN(Date.parse(value))) return value
  const date = dateOnly || !zone ? value.slice(0, 10) : toLocal(value, zone).slice(0, 10)
  const day = date.slice(5)
  if (!zone) return day
  const today = toLocal(new Date(now).toISOString(), zone).slice(0, 10)
  const inYear = (year: number) => Date.parse(`${year}-${day === '02-29' && !isLeap(year) ? '02-28' : day}`)
  const year = Number(today.slice(0, 4))
  const at = Date.parse(today)
  const next = inYear(year) >= at ? inYear(year) : inYear(year + 1)
  const days = (next - at) / DAY
  return `${day}，${days === 0 ? '今天' : `${days} 天後`}`
}

/** 日期換成「N 天前」 */
export function daysText(value: string, now: number, zone?: string, dateOnly = false): string {
  const at = Date.parse(value)
  if (Number.isNaN(at)) return value
  const days = dateOnly ? calendarDays(value.slice(0, 10), now, zone) : Math.trunc((now - at) / DAY)
  if (Number.isNaN(days)) return value
  if (days === 0) return '今天'
  return days > 0 ? `${days} 天前` : `${-days} 天後`
}

function valueText(value: unknown, column: SampleColumn, now: number, zone: string | undefined, anniversary: boolean): string {
  if (value === null || value === undefined || value === '') return '沒有填'
  if (anniversary) return anniversaryText(String(value), now, zone, column.data_type === 'DATE')
  if (column.data_type === 'DATE' || column.data_type === 'DATETIME') return daysText(String(value), now, zone, column.data_type === 'DATE')
  if (typeof value === 'number') return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (typeof value === 'boolean') return value ? '是' : '否'
  return Array.isArray(value) ? value.join('、') : String(value)
}

export function reasons(
  row: SampleRow,
  columns: SampleColumn[],
  definition: Definition,
  names: Pick<Names, 'field' | 'zone'>,
  now: number,
): Reason[] {
  return columns.flatMap((column) => {
    const cell = row.values[column.key]
    if (!cell) return []
    const node = nodeAt(definition, column.path)
    let label = column.label
    let suffix = ''
    const anniversary = !!node && 'operator' in node && node.operator === 'ANNIVERSARY_WITHIN_NEXT'
    if (node && 'type' in node && node.type === 'behavior') {
      if (node.occurrence === 'LAST_OCCURRED') label = `最後一次${column.label}`
      else if (node.occurrence === 'FIRST_OCCURRED') label = `第一次${column.label}`
      else if (node.occurrence === 'COUNT') suffix = ' 次'
      else if (node.aggregation) {
        const fn = node.aggregation.function
        // columns[].label 是事件名稱；寫「哪個數字怎麼算」才看得出為什麼符合
        const field = fieldName(names.field(node.aggregation.field, node.event))
        label = `${field}${fn === 'DISTINCT_COUNT' ? '種類' : labelOf(FUNCTIONS, fn)}`
      }
    }
    const value = cell.masked ? '已遮罩' : valueText(cell.value, column, now, names.zone, anniversary) + (cell.value === null ? '' : suffix)
    return [{ label, value }]
  })
}

/** 樣本說明用：有兩個以上條件、不用全部符合的一組。奇數層「不可以是」時「全部」跟「任一」對調；不看「只算某些事件」裡面 */
export function anyOf(definition: Definition): boolean {
  const walk = (node: AudienceNode, negated: boolean): boolean => {
    if (!('op' in node)) return false
    if (node.op === 'NOT') return node.children.some((c) => walk(c, !negated))
    if (node.children.length > 1 && (node.op === 'OR') !== negated) return true
    return node.children.some((c) => walk(c, negated))
  }
  return walk(definition.tree, false)
}

/**
 * 條件裡看得到的部分（客戶資料、加總的數字、期間用的日期、只算某些事件的屬性）有沒有用到高度敏感欄位。
 * 引用的受眾裡面用了什麼，契約沒有回，不猜。
 */
export function usesRestricted(definition: Definition, field: Names['field']): boolean {
  const restricted = (ref: string, event?: string) => field(ref, event)?.sensitivity === 'RESTRICTED'
  const filtered = (node: EventFilterNode, event: string): boolean =>
    'op' in node ? node.children.some((c) => filtered(c, event)) : restricted(node.field, event)
  const walk = (node: AudienceNode): boolean => {
    if ('op' in node) return node.children.some(walk)
    if (node.type === 'attribute') return restricted(node.field)
    if (node.type !== 'behavior') return false
    return (
      (!!node.aggregation && restricted(node.aggregation.field, node.event)) ||
      (node.time_window?.kind === 'PROFILE_RELATIVE' && restricted(node.time_window.anchor_field)) ||
      (!!node.event_filter && filtered(node.event_filter, node.event))
    )
  }
  return walk(definition.tree)
}
