import type { ReactNode } from 'react'

/** 句子的一段：窄螢幕時 label 放左邊（data-l），控制項放右邊 */
export function Part({ label, wrap, before, children }: { label: string; wrap?: boolean; before?: string; children: ReactNode }) {
  return (
    <span className="cs-p" data-l={label}>
      {before && <span className="cs-w wide">{before}</span>}
      <span className={wrap ? 'ctl wrap' : 'ctl'}>{children}</span>
    </span>
  )
}
