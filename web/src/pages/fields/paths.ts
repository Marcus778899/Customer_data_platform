import type { Filter } from './model'

export type FieldsTab = 'profile' | 'events'

export function listPath(tab: FieldsTab, filter: Filter = 'all'): string {
  const q = [tab === 'events' ? 'tab=events' : '', filter === 'all' ? '' : `status=${filter}`].filter(Boolean)
  return `/fields${q.length ? `?${q.join('&')}` : ''}`
}
export const propsPath = (eventName: string, filter: Filter = 'all') =>
  `/fields/events/${encodeURIComponent(eventName)}${filter === 'all' ? '' : `?status=${filter}`}`
