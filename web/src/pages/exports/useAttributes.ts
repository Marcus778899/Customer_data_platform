// 可以附上的客戶欄位與勾了哪些；每次重讀成功都取消不能匯出的並點名（定案 1.1）
import { useCallback, useState } from 'react'
import { listFields } from '../../api/client'
import type { FieldDefinition } from '../../api/types'
import { useFetch } from '../../useFetch'
import { dropUnusable, fieldName, groupFields, type Dropped } from './create'
import type { PageStay } from './useStay'

export function useAttributes({ stay }: PageStay) {
  const load = useCallback(() => listFields({ scope: 'PROFILE', status: ['ACTIVE'] }, { ...stay, timeoutMs: 30_000 }), [stay])
  const fields = useFetch(load)
  const [picked, setPicked] = useState<string[]>([])
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map())
  const [processed, setProcessed] = useState<FieldDefinition[]>()
  const [dropped, setDropped] = useState<Dropped | null>(null)
  const items = fields.data?.items
  if (items && items !== processed) {
    setProcessed(items)
    const next = dropUnusable(picked, items, names)
    if (next.dropped) {
      setPicked(next.keep)
      setDropped(next.dropped)
    }
    setNames(new Map([...names, ...items.map((f) => [f.field_id, fieldName(f)] as const)]))
  }
  const list = items ?? (fields.loading ? fields.last?.items : undefined)
  const groups = groupFields(list ?? [])
  /** 依畫面順序，不依勾的順序 */
  const ordered = processed ? [...groupFields(processed).plain, ...groupFields(processed).pii].filter((f) => picked.includes(f.field_id)) : []

  const toggle = useCallback(
    (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id])),
    [],
  )
  const reload = fields.reload
  const clearDropped = useCallback(() => setDropped(null), [])
  return {
    list,
    groups,
    loading: fields.loading,
    error: fields.error,
    picked,
    ordered,
    toggle,
    dropped,
    clearDropped,
    reload,
  }
}
