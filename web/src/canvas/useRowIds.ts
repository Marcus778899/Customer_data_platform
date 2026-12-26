// 條件列、退出條件沒有 id（草稿格式沒有）；畫面自己配一組跟著列走的 key，移除時一起移掉，
// 列的編輯中狀態才不會沾到別列。
import { useState } from 'react'

let seq = 0

export function useRowIds(length: number) {
  const [ids, setIds] = useState<number[]>(() => Array.from({ length }, () => ++seq))
  const current = ids.length === length ? ids : ids.length > length ? ids.slice(0, length) : [...ids, ...Array.from({ length: length - ids.length }, () => ++seq)]
  if (current !== ids) setIds(current)
  return { ids: current, remove: (index: number) => setIds(current.filter((_, i) => i !== index)) }
}
