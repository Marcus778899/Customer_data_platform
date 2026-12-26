// 受眾頁、舊版的條件（唯讀）
import { Fragment } from 'react'
import { LucideIcon } from '../components/LucideIcon'
import { KIND } from './ConditionCard'
import { numbering, type Draft, type GroupDraft, type GroupOp } from './draft'
import { leafParts, plain, type Names } from './say'

function List({ items, op, names, numbers }: { items: Draft[]; op: GroupOp; names: Names; numbers: Map<string, string> }) {
  return (
    <ol className="cds">
      {items.map((item, i) => (
        <Fragment key={item.key}>
          {i > 0 && (
            <li className="cd-join" aria-hidden="true">
              <span>{op === 'OR' ? '或' : '而且'}</span>
            </li>
          )}
          {item.kind === 'group' ? (
            <li className="cd grp">
              <div className="au-h">
                <span className="cd-no">{numbers.get(item.key)}</span>
                <h3>這一組裡</h3>
                <span className="muted">{opText(item.op)}</span>
              </div>
              <List items={item.children} op={item.op} names={names} numbers={numbers} />
            </li>
          ) : (
            <li className="cd">
              <span className="cd-no">{numbers.get(item.key)}</span>
              <p className="cd-kind">
                <LucideIcon name={KIND[item.kind].icon} />
                {KIND[item.kind].label}
              </p>
              <div className="cd-body">{plain(leafParts(item, names))}</div>
            </li>
          )}
        </Fragment>
      ))}
    </ol>
  )
}

const opText = (op: GroupOp) => (op === 'AND' ? '全部都要符合' : op === 'OR' ? '符合任一個就算' : '不可以是')

export function ReadOnlyList({ root, names }: { root: GroupDraft; names: Names }) {
  return (
    <section>
      <div className="au-h">
        <h2>條件</h2>
        <span className="muted">{opText(root.op)}</span>
      </div>
      <List items={root.children} op={root.op} names={names} numbers={numbering(root)} />
    </section>
  )
}
