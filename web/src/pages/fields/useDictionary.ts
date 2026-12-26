// 字典的兩份清單（含全部狀態）；寫入後整份重抓，期間保留舊資料不閃骨架
import { useCallback } from 'react'
import { listEventDefinitions, listFields } from '../../api/client'
import { useFetch } from '../../useFetch'
import { ALL_STATUSES } from './model'

const loadFields = () => listFields({ status: [...ALL_STATUSES] })
const loadEvents = () => listEventDefinitions({ status: [...ALL_STATUSES] })

export function useDictionary() {
  const fields = useFetch(loadFields)
  const events = useFetch(loadEvents)
  const { reload: reloadFields } = fields
  const { reload: reloadEvents } = events
  const reload = useCallback(() => {
    reloadFields()
    reloadEvents()
  }, [reloadFields, reloadEvents])
  return {
    fields: fields.error ? undefined : (fields.data ?? fields.last)?.items,
    events: events.error ? undefined : (events.data ?? events.last)?.items,
    fieldsError: fields.error,
    eventsError: events.error,
    reloadFields,
    reloadEvents,
    reload,
  }
}
