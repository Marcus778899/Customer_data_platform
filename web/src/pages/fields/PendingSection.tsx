import type { ReactNode } from 'react'
import { LucideIcon } from '../../components/LucideIcon'
import { Code } from './Code'

export interface PendingItem {
  id: string
  code: string
  note: ReactNode
  onIgnore: () => void
  onConfirm: () => void
}

/** 「等你確認」清單；沒有待確認時整塊不顯示 */
export function PendingSection({ what, items, busy }: { what: '欄位' | '事件' | '屬性'; items: PendingItem[]; busy: boolean }) {
  if (items.length === 0) return null
  return (
    <section className="fm-new">
      <h2>
        <LucideIcon name="circle-dot" />
        {items.length} 個新{what}等你確認
      </h2>
      <ul>
        {items.map((p) => (
          <li key={p.id}>
            <div>
              <p className="fm-code">
                <Code value={p.code} />
              </p>
              <p className="muted">{p.note}</p>
            </div>
            <div className="fm-act">
              <button type="button" className="btn ghost-dark sm" aria-disabled={busy} onClick={() => !busy && p.onIgnore()}>
                不使用
              </button>
              <button type="button" className="btn sm" onClick={p.onConfirm}>
                確認並啟用
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
