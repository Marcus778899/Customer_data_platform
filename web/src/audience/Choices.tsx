import type { Choice } from './operators'

/** 原生下拉；placeholder 給了才有「還沒選」的空項目 */
export function Choices({
  label,
  value,
  options,
  onChange,
  placeholder,
  disabled,
  invalid,
}: {
  label: string
  value: string
  options: (Choice & { disabled?: boolean })[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
}) {
  return (
    <select aria-label={label} value={value} disabled={disabled} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  )
}
