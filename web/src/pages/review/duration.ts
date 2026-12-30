// 審核頁的時間（docs/ui/review-diff.md 2.4、3.2）：換成秒再比、寫成白話；讀不懂的照原字串

/** 受眾入口省略 debounce 時的值（journeys.md §4.2） */
export const DEFAULT_DEBOUNCE = 'P1D'

const ISO = /^P(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/

/** 只讀得懂大寫、不帶正負號、天／小時／分鐘／秒都是整數的寫法；讀不懂回 null */
export function durationSeconds(v: unknown): number | null {
  const m = typeof v === 'string' ? ISO.exec(v) : null
  if (!m || m.slice(1).every((x) => x === undefined)) return null
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0))
  return d * 86400 + h * 3600 + min * 60 + s
}

/** 比較用：讀得懂的換成秒，其他照原值 */
export const durationKey = (v: unknown): unknown => durationSeconds(v) ?? v

export function durationWords(v: unknown): string {
  const total = durationSeconds(v)
  if (total === null) return typeof v === 'string' && v ? v : '未設定'
  const parts = (
    [
      [Math.floor(total / 86400), '天'],
      [Math.floor((total % 86400) / 3600), '小時'],
      [Math.floor((total % 3600) / 60), '分鐘'],
      [total % 60, '秒'],
    ] as const
  ).flatMap(([n, unit]) => (n ? [`${n} ${unit}`] : []))
  return parts.join(' ') || '0 秒'
}
