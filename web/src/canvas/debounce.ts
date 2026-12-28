// 受眾入口的重新進入間隔（journeys.md §4.2 第 3 條）：1 小時～365 天
import { buildDuration, type DurationUnit } from './model'

const HOURS: Record<DurationUnit, number> = { M: 1 / 60, H: 1, D: 24 }
export const MIN_HOURS = 1
export const MAX_HOURS = 365 * 24

export function debounceInRange(text: string, unit: DurationUnit): boolean {
  if (!/^\d+$/.test(text)) return false
  const hours = Number(text) * HOURS[unit]
  return hours >= MIN_HOURS && hours <= MAX_HOURS
}

/** 畫面值 → 草稿值。不是整數寫成空字串：送審驗證會擋，草稿不會留著跟畫面不同的值 */
export const debounceValue = (text: string, unit: DurationUnit) => (/^\d+$/.test(text) ? buildDuration(Number(text), unit) : '')
