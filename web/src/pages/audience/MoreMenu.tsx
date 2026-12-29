import { useState } from 'react'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'

/** 「⋯」收不常用的動作 */
export function MoreMenu({ onDelete, exportsTo }: { onDelete: () => void; exportsTo?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className="au-menu"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        ;(e.currentTarget.firstElementChild as HTMLElement | null)?.focus()
        setOpen(false)
      }}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <button type="button" className="btn secondary icon" aria-label="更多" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <LucideIcon name="ellipsis" />
      </button>
      {open && (
        <div className="au-pop">
          {exportsTo && (
            <AppLink className="btn secondary" to={exportsTo}>
              匯出過的名單
            </AppLink>
          )}
          <button
            type="button"
            className="btn danger"
            onClick={(e) => {
              // 對話框關閉後焦點回到「⋯」
              ;(e.currentTarget.closest('.au-menu')?.firstElementChild as HTMLElement | null)?.focus()
              setOpen(false)
              onDelete()
            }}
          >
            刪除受眾
          </button>
        </div>
      )}
    </div>
  )
}
