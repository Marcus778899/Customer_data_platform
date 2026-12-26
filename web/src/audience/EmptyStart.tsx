import { LucideIcon } from '../components/LucideIcon'
import { KINDS, NEW_LEAF } from './AddButtons'
import { KIND } from './ConditionCard'
import type { LeafDraft } from './draft'

const EXAMPLES: Record<LeafDraft['kind'], string> = {
  behavior: '例：最近一年買滿 5 萬、超過 90 天沒買、從來沒開過訊息',
  attribute: '例：會員等級是金卡、生日在未來 7 天內',
  segment: '例：在「近期活躍客戶」裡',
}

export function EmptyStart({ onAdd }: { onAdd: (leaf: LeafDraft) => void }) {
  return (
    <div className="efempty">
      <h4>你想找哪一群人？</h4>
      <p>選一種開始。之後可以一直加，也可以改成「任一符合」。</p>
      <div className="opts au-starts">
        {KINDS.map((kind) => (
          <button key={kind} type="button" className="au-start" onClick={() => onAdd(NEW_LEAF[kind]())}>
            <LucideIcon name={KIND[kind].icon} />
            <b>{KIND[kind].label}</b>
            <small>{EXAMPLES[kind]}</small>
          </button>
        ))}
      </div>
    </div>
  )
}
