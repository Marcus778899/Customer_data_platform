import { useEffect, useRef } from 'react'
import { LucideIcon } from '../../components/LucideIcon'

export function PageHead({
  title,
  lead,
  addLabel,
  onAdd,
  primary,
  off,
}: {
  title: string
  lead: string
  addLabel: string
  onAdd: () => void
  primary?: boolean
  off?: boolean
}) {
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])
  return (
    <div className="pagehead">
      <div>
        <h1 tabIndex={-1} ref={h1}>
          {title}
        </h1>
        <p className="muted">{lead}</p>
      </div>
      <div className="head-act">
        <button
          type="button"
          className={`btn${primary ? '' : ' secondary'}${off ? ' off' : ''}`}
          aria-disabled={off || undefined}
          onClick={onAdd}
        >
          <LucideIcon name="plus" />
          {addLabel}
        </button>
      </div>
    </div>
  )
}
