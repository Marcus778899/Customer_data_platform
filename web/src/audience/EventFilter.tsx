// 「只算某些事件」：事件屬性的條件；API 建立的巢狀組照樣顯示
import { LucideIcon } from '../components/LucideIcon'
import { AttributeRow } from './AttributeRow'
import { useEditor } from './context'
import { emptyAttribute, type AttributeDraft, type GroupDraft } from './draft'
import { Seg } from './Seg'

export function EventFilter({ group, event, onClear }: { group: GroupDraft; event: string; onClear?: () => void }) {
  const { patch, remove } = useEditor()
  return (
    <fieldset className="cd-sub" data-card={group.key}>
      <legend className="sr">只算符合這些的事件</legend>
      {group.children.length > 1 && <Seg value={group.op} onChange={(op) => patch(group.key, { op })} />}
      {group.children.map((child) =>
        child.kind === 'group' ? (
          <EventFilter key={child.key} group={child} event={event} />
        ) : (
          <div key={child.key} className="cd-filter" data-card={child.key}>
            <AttributeRow draft={child as AttributeDraft} event={event} />
            {group.children.length > 1 && (
              <button type="button" className="btn link sm" onClick={() => remove(child.key, '篩選')}>
                移除這一項
              </button>
            )}
          </div>
        ),
      )}
      <div className="au-add">
        <button type="button" className="btn link sm" onClick={() => patch(group.key, { children: [...group.children, emptyAttribute()] })}>
          <LucideIcon name="plus" />
          再加一項
        </button>
        {onClear && (
          <button type="button" className="btn link sm" onClick={onClear}>
            不篩選了
          </button>
        )}
      </div>
    </fieldset>
  )
}
