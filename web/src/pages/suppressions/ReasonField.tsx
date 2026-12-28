// 解除原因（必填）：打開時焦點在這裡
import { useId } from 'react'

export function ReasonField({
  label,
  value,
  onChange,
  readOnly,
  error,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  readOnly?: boolean
  error?: string | null
}) {
  const id = useId()
  return (
    <div className="field dlg-field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={2}
        maxLength={200}
        value={value}
        readOnly={readOnly}
        data-autofocus=""
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="hint">{value.length} / 200</span>
      {error && (
        <span id={`${id}-err`} className="err-text" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
