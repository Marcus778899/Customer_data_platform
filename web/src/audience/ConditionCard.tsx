import { LucideIcon, type LucideName } from '../components/LucideIcon'
import { AttributeRow } from './AttributeRow'
import { AudienceSelect } from './AudienceSelect'
import { BehaviorBody } from './BehaviorBody'
import { Choices } from './Choices'
import { useEditor } from './context'
import type { LeafDraft } from './draft'
import { ErrorLine } from './FieldError'
import { Part } from './Part'

export const KIND: Record<LeafDraft['kind'], { label: string; icon: LucideName }> = {
  behavior: { label: '客戶做過的事', icon: 'activity' },
  attribute: { label: '客戶資料', icon: 'contact-round' },
  segment: { label: '在不在某個受眾', icon: 'target' },
}

export function ConditionCard({ draft }: { draft: LeafDraft }) {
  const { names, patch, remove, problems, errors, numbers, isAdmin, asked } = useEditor()
  const no = numbers.get(draft.key) ?? ''
  const problem = problems.get(draft.key)
  const field = draft.kind === 'attribute' && draft.field ? names.field(draft.field) : undefined
  const restricted =
    field?.sensitivity === 'RESTRICTED' && !isAdmin
      ? `「${field.display_name}」只有管理員能設定。請管理員來改這個受眾，或移除這個條件。`
      : undefined
  const message = errors.get(draft.key) ?? (problem?.kind === 'bad' ? problem.message : restricted)
  const state = message ? ' bad' : problem ? ' todo' : field?.status === 'DISABLED' ? ' legacy' : ''
  return (
    <li className={`cd${state}`} data-card={draft.key}>
      <span className="cd-no">{no}</span>
      <p className="cd-kind">
        <LucideIcon name={KIND[draft.kind].icon} />
        {KIND[draft.kind].label}
      </p>
      <button type="button" className="btn ghost-dark cd-x" aria-label={`移除條件 ${no}`} title={`移除條件 ${no}`} onClick={() => remove(draft.key, `條件 ${no}`)}>
        <LucideIcon name="x" />
      </button>
      <div className="cd-body">
        {draft.kind === 'attribute' && <AttributeRow draft={draft} />}
        {draft.kind === 'behavior' && <BehaviorBody draft={draft} />}
        {draft.kind === 'segment' && (
          <div className="cs">
            <Part label="是否">
              <Choices
                label="是否在裡面"
                value={draft.member ? 'IN' : 'OUT'}
                options={[
                  { value: 'IN', label: '在' },
                  { value: 'OUT', label: '不在' },
                ]}
                onChange={(v) => patch(draft.key, { member: v === 'IN' })}
              />
            </Part>
            <Part label="受眾">
              <AudienceSelect label="受眾" value={draft.segmentId} invalid={!!message} onChange={(segmentId) => patch(draft.key, { segmentId })} />
            </Part>
          </div>
        )}
        {!message && asked && problem && <p className="cd-ref">這個條件還沒填完。</p>}
        <ErrorLine message={message} />
      </div>
    </li>
  )
}
