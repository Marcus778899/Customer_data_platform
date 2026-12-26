import type { GroupOp } from './draft'

/** 條件怎麼組合；withNot = 組內才有「但不可以是」（只能放一個條件） */
export function Seg({
  value,
  onChange,
  withNot,
  notDisabled,
}: {
  value: GroupOp
  onChange: (op: GroupOp) => void
  withNot?: boolean
  notDisabled?: boolean
}) {
  const options: { op: GroupOp; label: string }[] = [
    { op: 'AND', label: '全部符合' },
    { op: 'OR', label: '任一符合' },
    ...(withNot ? [{ op: 'NOT' as const, label: '但不可以是' }] : []),
  ]
  return (
    <div className="seg" role="group" aria-label="條件怎麼組合">
      {options.map((o) => (
        <button
          key={o.op}
          type="button"
          className="btn secondary sm"
          aria-pressed={value === o.op}
          aria-disabled={o.op === 'NOT' && notDisabled && value !== 'NOT' ? true : undefined}
          onClick={() => !(o.op === 'NOT' && notDisabled) && onChange(o.op)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
