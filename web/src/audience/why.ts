// 樣本的「為什麼符合」：依 columns 的 path 找回條件產生文字（audience.md §2）
import type { Definition, SampleColumn, SampleRow } from '../api/types'
import { nodeAt } from './draft'
import { FUNCTIONS, labelOf } from './operators'
import { fieldName, type Names } from './say'

export interface Reason {
  label: string
  value: string
}

const DAY = 86_400_000

/** 日期換成「N 天前」（以瀏覽器當天計） */
export function daysText(value: string, now: number): string {
  const at = Date.parse(value)
  if (Number.isNaN(at)) return value
  const days = Math.trunc((now - at) / DAY)
  if (days === 0) return '今天'
  return days > 0 ? `${days} 天前` : `${-days} 天後`
}

function valueText(value: unknown, column: SampleColumn, now: number): string {
  if (value === null || value === undefined || value === '') return '沒有填'
  if (column.data_type === 'DATE' || column.data_type === 'DATETIME') return daysText(String(value), now)
  if (typeof value === 'number') return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (typeof value === 'boolean') return value ? '是' : '否'
  return Array.isArray(value) ? value.join('、') : String(value)
}

export function reasons(
  row: SampleRow,
  columns: SampleColumn[],
  definition: Definition,
  names: Pick<Names, 'field'>,
  now: number,
): Reason[] {
  return columns.flatMap((column) => {
    const cell = row.values[column.key]
    if (!cell) return []
    const node = nodeAt(definition, column.path)
    let label = column.label
    let suffix = ''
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
    const value = cell.masked ? '已遮罩' : valueText(cell.value, column, now) + (cell.value === null ? '' : suffix)
    return [{ label, value }]
  })
}
