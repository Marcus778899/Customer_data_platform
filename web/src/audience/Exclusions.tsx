// 要排除的人：獨立區塊，不用「不可以是」去想
import { LucideIcon } from '../components/LucideIcon'
import { AudienceSelect } from './AudienceSelect'
import { useEditor } from './context'
import { MAX_EXCLUSIONS, nextKey, type ExclusionDraft } from './draft'
import { ErrorLine } from './FieldError'
import { audienceName } from './say'

export function Exclusions({ items, onChange }: { items: ExclusionDraft[]; onChange: (items: ExclusionDraft[]) => void }) {
  const { dict, names, errors, problems, asked } = useEditor()
  const full = items.length >= MAX_EXCLUSIONS
  return (
    <section className="au-ex">
      <div className="au-h">
        <LucideIcon name="user-round-x" />
        <h2>要排除的人</h2>
      </div>
      <p>在這些受眾裡的人，就算符合上面的條件也不會圈到。</p>
      {items.length > 0 && (
        <ul>
          {items.map((item) => {
            const remove = item.segmentId ? `不排除${audienceName(names, item.segmentId)}` : '移除這個排除'
            const description = dict.audiences?.find((a) => a.segment_id === item.segmentId)?.description
            const message = errors.get(item.key) ?? (asked && problems.has(item.key) ? '請選一個受眾，或移除這一列。' : null)
            return (
              <li key={item.key} data-card={item.key}>
                <AudienceSelect
                  label="要排除的受眾"
                  value={item.segmentId}
                  invalid={!!message}
                  onChange={(segmentId) => onChange(items.map((x) => (x.key === item.key ? { ...x, segmentId } : x)))}
                />
                <button type="button" className="btn ghost-dark cd-x" aria-label={remove} title={remove} onClick={() => onChange(items.filter((x) => x.key !== item.key))}>
                  <LucideIcon name="x" />
                </button>
                {description && <p className="cd-ref">{description}</p>}
                {message && (
                  <div className="cd-ref">
                    <ErrorLine message={message} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="au-add">
        <button
          type="button"
          className="btn secondary"
          aria-disabled={full || undefined}
          onClick={() => !full && onChange([...items, { key: nextKey(), segmentId: '' }])}
        >
          <LucideIcon name="plus" />
          排除一個受眾
        </button>
      </div>
      {full && <p className="hint">最多排除 {MAX_EXCLUSIONS} 個受眾。</p>}
    </section>
  )
}
