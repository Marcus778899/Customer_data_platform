// 比較、算法、單位的用語與順序（docs/ui/audience.md「比較選單」、設計稿 ae-ops）
import type { DataType, FieldDefinition } from '../api/types'

export interface Choice {
  value: string
  label: string
}

const FILLED: Choice[] = [
  { value: 'IS_NOT_NULL', label: '有填' },
  { value: 'IS_NULL', label: '沒填' },
]
const c = (value: string, label: string): Choice => ({ value, label })
const EQUALITY = [c('EQ', '等於'), c('NEQ', '不等於')]
const ONE_OF = [c('IN', '是其中之一'), c('NOT_IN', '不是其中任何一個')]
export const NUMBER_COMPARE: Choice[] = [
  c('GT', '大於'),
  c('GTE', '至少'),
  c('LT', '小於'),
  c('LTE', '至多'),
  c('BETWEEN', '介於'),
  ...EQUALITY,
]
const DATE_COMPARE = [
  c('BEFORE', '早於'),
  c('AFTER', '晚於'),
  c('BETWEEN', '介於'),
  c('WITHIN_LAST', '在最近'),
  c('MORE_THAN_AGO', '超過（多久以前）'),
  c('WITHIN_NEXT', '在未來'),
]

const BY_TYPE: Record<DataType, Choice[]> = {
  STRING: [...EQUALITY, c('CONTAINS', '包含'), c('NOT_CONTAINS', '不包含'), c('STARTS_WITH', '開頭是'), c('ENDS_WITH', '結尾是'), ...ONE_OF],
  NUMBER: NUMBER_COMPARE,
  // TRUE／FALSE 是畫面值：送出時是 EQ true／false
  BOOLEAN: [c('TRUE', '是'), c('FALSE', '否')],
  DATE: [...DATE_COMPARE, c('ANNIVERSARY_WITHIN_NEXT', '每年這天在未來')],
  DATETIME: DATE_COMPARE,
  ENUM: [...EQUALITY, ...ONE_OF],
  ARRAY: [c('CONTAINS_ANY', '包含任一個'), c('CONTAINS_ALL', '全部包含'), c('NOT_CONTAINS', '不包含'), c('IS_EMPTY', '是空的')],
}

/** 依欄位帶回來的 operators 列選項 */
export function compareChoices(field: Pick<FieldDefinition, 'data_type' | 'operators'>): Choice[] {
  return [...BY_TYPE[field.data_type], ...FILLED].filter((o) =>
    field.operators.includes((o.value === 'TRUE' || o.value === 'FALSE' ? 'EQ' : o.value) as never),
  )
}

export const AGO_COMPARE: Choice[] = [c('MORE_THAN_AGO', '超過'), c('WITHIN_LAST', '不到')]

export const MEASURES: Choice[] = [
  c('ANY', '有沒有做過'),
  c('NEVER', '從來沒做過'),
  c('COUNT', '做了幾次'),
  c('AGGREGATE', '金額或數量'),
  c('DISTINCT', '有幾種不同的'),
  c('LAST_OCCURRED', '最後一次距今'),
  c('FIRST_OCCURRED', '第一次距今'),
]
export const FUNCTIONS: Choice[] = [c('SUM', '加總'), c('AVG', '平均'), c('MAX', '最大'), c('MIN', '最小')]
export const PERIODS: Choice[] = [
  c('RELATIVE', '最近'),
  c('ABSOLUTE', '指定日期區間'),
  c('ALL', '從以前到現在'),
  c('PROFILE', '從客戶的某個日期算起'),
]
export type Unit = 'H' | 'D' | 'M' | 'Y'
export const UNITS: Choice[] = [c('D', '天'), c('H', '小時'), c('M', '個月'), c('Y', '年')]
export const UNIT_DAYS: Record<Unit, number> = { H: 0, D: 1, M: 30, Y: 365 }
export const DIRECTIONS: Choice[] = [c('AFTER', '之後'), c('BEFORE', '之前')]

export const labelOf = (list: Choice[], value: string) => list.find((o) => o.value === value)?.label ?? ''
