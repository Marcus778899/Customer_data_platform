// 完成提示：留到關閉或離開頁面；出現時接手焦點
import { useEffect, useRef, type ReactNode } from 'react'

export function StayFlash({
  tone = 'success',
  action,
  onClose,
  children,
}: {
  tone?: 'success' | 'warn'
  action?: { label: string; run: () => void }
  onClose: () => void
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.focus()
  }, [])
  return (
    <div className={`msg ${tone} flash`} role="status" tabIndex={-1} ref={box}>
      <p>{children}</p>
      <button type="button" className="btn secondary sm" onClick={action?.run ?? onClose}>
        {action?.label ?? '關閉'}
      </button>
    </div>
  )
}
