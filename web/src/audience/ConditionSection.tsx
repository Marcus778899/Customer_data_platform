// 「要符合的條件」：最外層的組合、卡片清單、加條件與復原
import { LucideIcon } from '../components/LucideIcon'
import { AddButtons } from './AddButtons'
import { ConditionList } from './ConditionGroup'
import { useEditor } from './context'
import { emptyGroup, MAX_LEAVES, type Draft, type GroupDraft } from './draft'
import { EmptyStart } from './EmptyStart'
import { Seg } from './Seg'

export function ConditionSection({
  root,
  onAdd,
  undo,
  onUndo,
}: {
  root: GroupDraft
  onAdd: (item: Draft) => void
  /** 剛移除的東西；null = 沒有可復原的 */
  undo: string | null
  onUndo: () => void
}) {
  const { patch, full, dict } = useEditor()
  const failed = dict.fieldsError ? '欄位選單' : dict.eventsError ? '事件選單' : dict.audiencesError ? '受眾選單' : null
  return (
    <section>
      {root.children.length > 0 && (
        <div className="au-h">
          <h2>要符合的條件</h2>
          <Seg value={root.op} onChange={(op) => patch(root.key, { op })} />
        </div>
      )}
      {failed && (
        <p className="ef-warn au-warn" role="alert">
          <LucideIcon name="triangle-alert" />
          <span>{failed}載入失敗，暫時不能新增條件。已填的條件不受影響。</span>
          <button type="button" className="btn secondary sm" onClick={dict.reload}>
            重試
          </button>
        </p>
      )}
      {root.children.length === 0 && !failed && <EmptyStart onAdd={onAdd} />}
      <ConditionList items={root.children} op={root.op} />
      {undo !== null && (
        <div className="undo au-undo" role="status">
          <span>已移除{undo}</span>
          <button type="button" className="btn sm" onClick={onUndo}>
            復原
          </button>
        </div>
      )}
      {root.children.length > 0 && (
        <div className="au-add">
          <AddButtons disabled={full || !!failed} onAdd={onAdd} />
          <button
            type="button"
            className="btn ghost-dark"
            aria-disabled={full || !!failed || undefined}
            onClick={() => !full && !failed && onAdd(emptyGroup('OR'))}
          >
            <LucideIcon name="plus" />
            一組條件
          </button>
        </div>
      )}
      {full && <p className="hint">一個受眾最多 {MAX_LEAVES} 個條件。可以先把一部分存成另一個受眾，再用「在不在某個受眾」帶進來。</p>}
    </section>
  )
}
