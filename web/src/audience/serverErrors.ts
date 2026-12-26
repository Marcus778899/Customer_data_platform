// 後端的 400／409 errors[] 對到條件卡（audience.md §5、§6）
import type { ApiError } from '../api/client'
import type { Definition } from '../api/types'
import { keyForPath, stable } from './draft'

export interface ServerErrors {
  /** 是哪個條件算出來的；畫面上的條件改過就不再顯示 */
  definition: string
  byKey: Map<string, string>
  /** 對不到任何卡片的整體訊息（頁首顯示） */
  detail: string | null
}

export function serverErrors(error: ApiError, definition: Definition, paths: Map<string, string>): ServerErrors {
  const byKey = new Map<string, string>()
  const rest: string[] = []
  for (const issue of error.issues) {
    // 例：field = definition（引用它的受眾會超過上限）不屬於任何一張卡
    const key = issue.field ? keyForPath(paths, issue.field) : undefined
    if (key) byKey.set(key, byKey.has(key) ? `${byKey.get(key)} ${issue.message}` : issue.message)
    else rest.push(issue.message)
  }
  // 沒帶 errors[] 就顯示 detail
  const detail = rest.join(' ') || (byKey.size ? null : error.detail || '請檢查條件。')
  return { definition: stable(definition), byKey, detail }
}
