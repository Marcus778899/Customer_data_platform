// 換進入事件清掉了其他節點、旅程設定的條件時，說得出清了哪些
import { Fragment } from 'react'
import type { Cleared } from './retarget'

const Count = ({ n }: { n: number }) => <span className="nw">{n} 項</span>

export function ClearedHint({ cleared }: { cleared: Cleared }) {
  const parts = cleared.nodes.map((n) => ({ key: n.id, lead: `「${n.name}」`, count: n.count }))
  if (cleared.exit) parts.push({ key: '', lead: '旅程設定的退出條件 ', count: cleared.exit })
  if (parts.length === 0) return null
  return (
    <p className="hint" role="status">
      <b className="warn-text">
        已清空 <Count n={parts.reduce((sum, p) => sum + p.count, 0)} />
        不適用新事件的條件。
      </b>
      {parts.map((p, i) => (
        <Fragment key={p.key}>
          {i > 0 && '、'}
          {p.lead}
          <Count n={p.count} />
        </Fragment>
      ))}
      。請重新填寫；換回原本的事件也不會恢復。
    </p>
  )
}
