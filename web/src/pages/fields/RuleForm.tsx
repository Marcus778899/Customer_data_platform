// 哪個值代表退訂：是否、一組值、或只要有填就算；不預選，避免按太快
import { useId, useState } from 'react'
import type { FieldDefinition } from '../../api/types'
import { LucideIcon } from '../../components/LucideIcon'

export interface Choice {
  mode: 'values' | 'any' | null
  bool: 'true' | 'false' | null
  values: string[]
}
const MAX_VALUES = 20

export function RuleForm({
  field,
  choice,
  disabled,
  onChange,
}: {
  field: FieldDefinition
  choice: Choice
  disabled: boolean
  onChange: (choice: Choice) => void
}) {
  const name = useId()
  const [draft, setDraft] = useState('')
  if (field.data_type === 'DATE' || field.data_type === 'DATETIME') return null

  if (field.data_type === 'BOOLEAN') {
    return (
      <fieldset className="sup-type" disabled={disabled}>
        <legend>哪個值代表退訂</legend>
        {(['true', 'false'] as const).map((v) => (
          <label key={v}>
            <input type="radio" name={name} checked={choice.bool === v} onChange={() => onChange({ ...choice, bool: v })} />
            <span>
              <b>{v === 'true' ? '是' : '否'}</b>
            </span>
          </label>
        ))}
      </fieldset>
    )
  }

  const full = choice.values.length >= MAX_VALUES
  const add = () => {
    const v = draft.trim()
    if (!v || full) return
    setDraft('')
    if (!choice.values.includes(v)) onChange({ ...choice, values: [...choice.values, v] })
  }
  return (
    <>
      <fieldset className="sup-type" disabled={disabled}>
        <legend>怎樣算退訂</legend>
        <label>
          <input type="radio" name={name} checked={choice.mode === 'values'} onChange={() => onChange({ ...choice, mode: 'values' })} />
          <span>
            <b>是這些值</b>
            <small>不分大小寫，最多 20 個</small>
          </span>
        </label>
        <label>
          <input type="radio" name={name} checked={choice.mode === 'any'} onChange={() => onChange({ ...choice, mode: 'any' })} />
          <span>
            <b>只要有填就算</b>
          </span>
        </label>
      </fieldset>
      {choice.mode === 'values' && (
        <div>
          <ul className="sup-vals">
            {choice.values.map((v) => (
              <li key={v}>
                {v}
                <button
                  type="button"
                  aria-label={`移除「${v}」`}
                  disabled={disabled}
                  onClick={() => onChange({ ...choice, values: choice.values.filter((x) => x !== v) })}
                >
                  <LucideIcon name="x" />
                </button>
              </li>
            ))}
          </ul>
          <div className="sup-addv">
            <input
              type="text"
              aria-label="加一個代表退訂的值"
              placeholder="例如：unsubscribed"
              maxLength={200}
              value={draft}
              disabled={disabled}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                e.preventDefault()
                add()
              }}
            />
            <button type="button" className="btn secondary" disabled={disabled || full} onClick={add}>
              加入
            </button>
          </div>
        </div>
      )}
    </>
  )
}
