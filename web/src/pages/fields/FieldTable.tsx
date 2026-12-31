import type { FieldDefinition } from '../../api/types'
import { LucideIcon } from '../../components/LucideIcon'
import { NameCell, RowActions, StatusCell, Usage } from './cells'
import { FilteredEmpty } from './FilteredEmpty'
import { matchesFilter, SENSITIVITY, TYPE_LABEL, type Filter } from './model'
import type { Actions } from './useActions'

export function FieldTable({
  fields,
  what,
  filter,
  actions,
  optOut,
}: {
  fields: FieldDefinition[]
  what: '欄位' | '屬性'
  filter: Filter
  actions: Actions
  /** 退訂欄位的 field_id；事件屬性不傳 */
  optOut?: ReadonlySet<string> | 'loading' | 'unknown'
}) {
  const listed = fields.filter((f) => f.status !== 'PENDING')
  const shown = listed.filter((f) => matchesFilter(f, filter))
  if (shown.length === 0) return <FilteredEmpty filter={filter} what={what} />
  return (
    <div className="scroll">
      {/* 有退訂欄位的表「用在」欄寬固定，讀完不跳動 */}
      <table className={`stack fm-list${optOut ? ' with-optout' : ''}`}>
        <caption className="muted">
          使用中與已停用的{what}，共 {listed.length} 個
        </caption>
        <thead>
          <tr>
            <th scope="col">{what}</th>
            <th scope="col">型別</th>
            <th scope="col">敏感等級</th>
            <th scope="col">用在</th>
            <th scope="col">狀態</th>
            <th scope="col">
              <span className="sr">動作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((f) => (
            <tr key={f.field_id}>
              <td>
                <NameCell name={f.display_name} code={f.key} />
              </td>
              <td className="nw" data-label="型別">
                {TYPE_LABEL[f.data_type]}
              </td>
              <td data-label="敏感等級">
                <span className="fm-sens">
                  <LucideIcon name={SENSITIVITY[f.sensitivity].icon} />
                  {SENSITIVITY[f.sensitivity].label}
                </span>
              </td>
              <td data-label="用在">
                <Usage
                  used={f.used_by_count}
                  optOut={typeof optOut === 'object' ? optOut.has(f.field_id) : optOut}
                />
              </td>
              <td data-label="狀態">
                <StatusCell status={f.status} review={f.needs_review} unnamed={f.display_name === null} />
              </td>
              <td>
                <RowActions
                  name={f.display_name}
                  code={f.key}
                  status={f.status}
                  busy={actions.busy}
                  onEdit={() => actions.setOpen({ kind: 'field', target: { mode: 'edit', field: f } })}
                  onDisable={() => actions.setOpen({ kind: 'disableField', field: f })}
                  onEnable={() => actions.enableField(f)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
