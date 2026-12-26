// 受眾畫面的短時間寫法：今天 14:32、12-23 17:05、2025-12-30 15:12（瀏覽器時區，D-016）
import { formatLocal } from '../format'

export function shortTime(iso: string, now = new Date()): string {
  const full = formatLocal(iso)
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return full
  if (d.toDateString() === now.toDateString()) return `今天 ${full.slice(11)}`
  return d.getFullYear() === now.getFullYear() ? full.slice(5) : full
}
