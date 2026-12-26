import { LucideIcon } from '../../components/LucideIcon'

export function EmptyState({
  title,
  lines,
  addLabel,
  onAdd,
}: {
  title: string
  lines: string[]
  addLabel: string
  onAdd: () => void
}) {
  return (
    <div className="card msg">
      <h2 className="sec">{title}</h2>
      {lines.map((l) => (
        <p key={l}>{l}</p>
      ))}
      <button type="button" className="btn secondary" onClick={onAdd}>
        <LucideIcon name="plus" />
        {addLabel}
      </button>
    </div>
  )
}
