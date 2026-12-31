// 對話框裡的欄位：文字、型別、選項、敏感等級
import { useId, type ReactNode } from 'react'
import type { DataType, Sensitivity } from '../../api/types'
import { FieldError } from './FieldError'
import { DATA_TYPES, SENSITIVITIES, SENSITIVITY, TYPE_LABEL } from './model'

interface FieldProps {
  label: string
  hint?: ReactNode
  error?: string | null
  /** 錯誤說明放在外面時，它的 id；欄位只標紅、指過去 */
  errorId?: string
}

function Frame({ label, hint, error, errorId, children }: FieldProps & { children: (a11y: Record<string, unknown>) => ReactNode }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? (errorId ?? `${id}-err`) : undefined })}
      {hint && <span className="hint">{hint}</span>}
      {!errorId && <FieldError id={`${id}-err`} message={error} />}
    </div>
  )
}

export function TextInput({
  value,
  onChange,
  maxLength,
  placeholder,
  disabled,
  code = false,
  ...frame
}: FieldProps & {
  value: string
  onChange: (v: string) => void
  maxLength?: number
  placeholder?: string
  disabled?: boolean
  code?: boolean
}) {
  return (
    <Frame {...frame}>
      {(a11y) => (
        <input
          {...a11y}
          type="text"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          disabled={disabled}
          spellCheck={code ? false : undefined}
          autoCapitalize={code ? 'none' : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Frame>
  )
}

export function TypeOptions() {
  return (
    <>
      {DATA_TYPES.map((t) => (
        <option key={t} value={t}>
          {TYPE_LABEL[t]}
        </option>
      ))}
    </>
  )
}

export function SensitivityOptions() {
  return (
    <>
      {SENSITIVITIES.map((s) => (
        <option key={s} value={s}>
          {SENSITIVITY[s].label}
        </option>
      ))}
    </>
  )
}

export function TypeSelect({
  value,
  onChange,
  ...frame
}: Omit<FieldProps, 'label'> & { value: DataType; onChange: (v: DataType) => void }) {
  return (
    <Frame label="型別" {...frame}>
      {(a11y) => (
        <select {...a11y} value={value} onChange={(e) => onChange(e.target.value as DataType)}>
          <TypeOptions />
        </select>
      )}
    </Frame>
  )
}

export function OptionsInput({
  value,
  onChange,
  disabled,
  ...frame
}: FieldProps & { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <Frame {...frame}>
      {(a11y) => <textarea {...a11y} rows={4} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />}
    </Frame>
  )
}

export function SensitivityRadios({ value, onChange }: { value: Sensitivity; onChange: (v: Sensitivity) => void }) {
  const name = useId()
  return (
    <fieldset className="opts">
      <legend>敏感等級</legend>
      {SENSITIVITIES.map((s) => (
        <label className="opt" key={s}>
          <input type="radio" name={name} checked={value === s} onChange={() => onChange(s)} />
          <b>{SENSITIVITY[s].label}</b>
          <small>{SENSITIVITY[s].help}</small>
        </label>
      ))}
    </fieldset>
  )
}
