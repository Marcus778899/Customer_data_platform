// 一組條件（巢狀）；畫面只能在最外層加組，API 建立的更深結構照樣顯示
import { Fragment, useState } from 'react'
import { LucideIcon } from '../components/LucideIcon'
import { AddButtons } from './AddButtons'
import { ConditionCard } from './ConditionCard'
import { useEditor } from './context'
import type { Draft, GroupDraft, GroupOp } from './draft'
import { ErrorLine } from './FieldError'
import { Seg } from './Seg'

export function ConditionList({ items, op }: { items: Draft[]; op: GroupOp }) {
  return (
    <ol className="cds">
      {items.map((item, i) => (
        <Fragment key={item.key}>
          {i > 0 && (
            <li className="cd-join" aria-hidden="true">
              <span>{op === 'OR' ? '或' : '而且'}</span>
            </li>
          )}
          {item.kind === 'group' ? <ConditionGroup group={item} /> : <ConditionCard draft={item} />}
        </Fragment>
      ))}
    </ol>
  )
}

function ConditionGroup({ group }: { group: GroupDraft }) {
  const { patch, remove, numbers, problems, errors, asked, full } = useEditor()
  const [adding, setAdding] = useState(false)
  const no = numbers.get(group.key) ?? ''
  const oneOnly = group.op === 'NOT' && group.children.length >= 1
  const incomplete = asked && problems.has(group.key)
  return (
    <li className="cd grp" data-card={group.key}>
      <div className="au-h">
        <span className="cd-no">{no}</span>
        <h3>這一組裡</h3>
        <Seg value={group.op} withNot notDisabled={group.children.length > 1} onChange={(op) => patch(group.key, { op })} />
        <button type="button" className="btn ghost-dark sm" onClick={() => remove(group.key, `第 ${no} 組`)}>
          移除這組
        </button>
      </div>
      <ConditionList items={group.children} op={group.op} />
      {!oneOnly && (
        <div className="au-add">
          {adding || !group.children.length ? (
            <AddButtons
              small
              disabled={full}
              onAdd={(leaf) => {
                patch(group.key, { children: [...group.children, leaf] })
                setAdding(false)
              }}
            />
          ) : (
            <button type="button" className="btn secondary sm" onClick={() => setAdding(true)}>
              <LucideIcon name="plus" />
              加入這一組
            </button>
          )}
        </div>
      )}
      {group.op === 'NOT' && <p className="cd-ref">「但不可以是」只能放一個條件。沒有值的人會留下來。</p>}
      {incomplete && <p className="cd-ref">這一組裡還沒有條件。</p>}
      <ErrorLine message={errors.get(group.key)} />
    </li>
  )
}
