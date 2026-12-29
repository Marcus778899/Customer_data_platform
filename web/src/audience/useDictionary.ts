// 受眾畫面要用的清單：欄位、事件（含已停用，寫得出名稱）、受眾、平台時區
import { useCallback, useMemo, useState } from 'react'
import { getFieldValues, getSettings, listAudiences, listEventDefinitions, listFields, type Stay } from '../api/client'
import type { AudienceSummary, EventDefinition, FieldDefinition } from '../api/types'
import { useFetch } from '../useFetch'
import type { Names } from './say'

/** stay：401、403 留不留在原頁由呼叫端決定；有給時一併加時間上限 */
function loaders(stay: Stay | undefined) {
  const ask = stay && { ...stay, timeoutMs: 30_000 }
  return {
    fields: () => listFields({ status: ['ACTIVE', 'DISABLED'] }, ask),
    events: () => listEventDefinitions({ status: ['ACTIVE', 'DISABLED'] }, ask),
    settings: () => getSettings(ask),
  }
}
async function loadAudiences() {
  const items: AudienceSummary[] = []
  let cursor: string | undefined
  do {
    const page = await listAudiences({ cursor, limit: 100 })
    items.push(...page.items)
    cursor = page.next_cursor ?? undefined
  } while (cursor)
  return items
}

export function useDictionary({ audiences = true, stay }: { audiences?: boolean; stay?: Stay } = {}) {
  const load = useMemo(() => loaders(stay), [stay])
  const fields = useFetch(load.fields)
  const events = useFetch(load.events)
  const list = useFetch(audiences ? loadAudiences : null)
  const settings = useFetch(load.settings)
  const { reload: reloadFields } = fields
  const { reload: reloadEvents } = events
  const { reload: reloadList } = list
  const reload = useCallback(() => {
    reloadFields()
    reloadEvents()
    reloadList()
  }, [reloadFields, reloadEvents, reloadList])

  // 建議值同一欄位只查一次
  const [cache] = useState(() => new Map<string, Promise<string[]>>())
  const values = useCallback(
    (fieldId: string) => {
      let found = cache.get(fieldId)
      if (!found) {
        found = getFieldValues(fieldId).then(
          (r) => r.items,
          () => {
            cache.delete(fieldId)
            return []
          },
        )
        cache.set(fieldId, found)
      }
      return found
    },
    [cache],
  )

  const fieldItems = fields.data?.items
  const eventItems = events.data?.items
  return useMemo(
    () => ({
      fields: fieldItems,
      events: eventItems,
      audiences: list.data,
      zone: settings.data?.time_zone,
      zoneError: !!settings.error,
      retryZone: settings.reload,
      fieldsError: !!fields.error,
      eventsError: !!events.error,
      audiencesError: !!list.error,
      /** 欄位與事件都有結果（成功或失敗） */
      ready: !fields.loading && !events.loading,
      reload,
      values,
    }),
    [fieldItems, eventItems, list.data, list.error, settings.data, settings.error, settings.reload, fields.error, fields.loading, events.error, events.loading, reload, values],
  )
}

export type Dictionary = ReturnType<typeof useDictionary>

/** 白話句用的名稱查詢；extra = 回應本身帶的引用名稱（references） */
export function namesOf(dict: Dictionary, extra: { segment_id: string; name: string }[] = []): Names {
  const fields = new Map<string, FieldDefinition>()
  for (const f of dict.fields ?? []) fields.set(`${f.event_name ?? ''}|${f.ref}`, f)
  const events = new Map<string, EventDefinition>((dict.events ?? []).map((e) => [e.event_name, e]))
  const audiences = new Map<string, string>([...(dict.audiences ?? []), ...extra].map((a) => [a.segment_id, a.name]))
  return {
    field: (ref, event) => fields.get(`${event ?? ''}|${ref}`),
    event: (name) => events.get(name),
    audience: (id) => audiences.get(id),
    zone: dict.zone,
  }
}
