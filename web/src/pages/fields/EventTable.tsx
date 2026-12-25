import type { EventDefinition, FieldDefinition } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { Badge } from '../../components/ui'
import { friendlyTime } from '../../canvas/Banners'
import { NameCell, RowActions, StatusCell, Usage } from './cells'
import { FilteredEmpty } from './FilteredEmpty'
import { matchesFilter, nameOfEvent, type Filter } from './model'
import { propsPath } from './paths'
import type { Actions } from './useActions'

export function EventTable({
  events,
  fields,
  filter,
  actions,
}: {
  events: EventDefinition[]
  fields: FieldDefinition[]
  filter: Filter
  actions: Actions
}) {
  const listed = events.filter((e) => e.status !== 'PENDING')
  const shown = listed.filter((e) => matchesFilter(e, filter))
  if (shown.length === 0) return <FilteredEmpty filter={filter} what="事件" />
  return (
    <div className="scroll">
      <table className="stack fm-list">
        <caption className="muted">使用中與已停用的事件，共 {listed.length} 個</caption>
        <thead>
          <tr>
            <th scope="col">事件</th>
            <th scope="col">屬性</th>
            <th scope="col">近 30 天</th>
            <th scope="col">用在</th>
            <th scope="col">狀態</th>
            <th scope="col">
              <span className="sr">動作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((e) => {
            const pending = fields.filter((f) => f.status === 'PENDING' && f.event_name === e.event_name).length
            return (
              <tr key={e.event_name}>
                <td>
                  <NameCell name={e.display_name} code={e.event_name} />
                </td>
                <td data-label="屬性">
                  <AppLink className="fm-more" to={propsPath(e.event_name)} aria-label={`管理${nameOfEvent(e)}的屬性`}>
                    {e.property_count} 個
                  </AppLink>
                  {pending > 0 && (
                    <>
                      {' '}
                      <Badge tone="warning">{pending} 待確認</Badge>
                    </>
                  )}
                </td>
                <td className="num" data-label="近 30 天">
                  <span className="nw">{e.recent_count.toLocaleString('en-US')} 次</span>
                  <span className="au-when nw">
                    {e.last_seen_at ? `最近 ${friendlyTime(e.last_seen_at)}` : '還沒收到'}
                  </span>
                </td>
                <td data-label="用在">
                  <Usage used={e.used_by_count} />
                </td>
                <td data-label="狀態">
                  <StatusCell status={e.status} review={e.needs_review} unnamed={e.display_name === null} />
                </td>
                <td>
                  <RowActions
                    name={e.display_name}
                    code={e.event_name}
                    status={e.status}
                    busy={actions.busy}
                    onEdit={() => actions.setOpen({ kind: 'event', event: e })}
                    onDisable={() => actions.setOpen({ kind: 'disableEvent', event: e })}
                    onEnable={() => actions.enableEvent(e)}
                  />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
