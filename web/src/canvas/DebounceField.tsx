import { useId, useState } from 'react'
import { debounceInRange, debounceValue } from './debounce'
import { useLocked } from './lock'
import { parseDuration, type DurationUnit } from './model'

export function DebounceField({ value, onChange }: { value: unknown; onChange: (iso: string) => void }) {
  const errorId = useId()
  const locked = useLocked()
  const stored = parseDuration(value ?? 'P1D')
  const [text, setText] = useState(stored ? String(stored.amount) : '')
  const [unit, setUnit] = useState<DurationUnit>(stored?.unit ?? 'D')
  // 分鐘只在 API 寫入的既有值出現時才列
  const [units] = useState<[DurationUnit, string][]>(() => [['D', '天'], ['H', '小時'], ...(stored?.unit === 'M' ? [['M', '分鐘'] as [DurationUnit, string]] : [])])
  const bad = !debounceInRange(text, unit)
  const push = (t: string, u: DurationUnit) => {
    setText(t)
    setUnit(u)
    onChange(debounceValue(t, u))
  }
  return (
    <fieldset className="field deb">
      <legend>上次進入後多久內再回來，不算重新進入</legend>
      <div className="row">
        <input
          type="text"
          className="d"
          inputMode="numeric"
          aria-label="多久"
          aria-invalid={bad || undefined}
          aria-describedby={errorId}
          readOnly={locked}
          value={text}
          onChange={(e) => push(e.target.value, unit)}
        />
        <select aria-label="單位" value={unit} disabled={locked} onChange={(e) => push(text, e.target.value as DurationUnit)}>
          {units.map(([u, t]) => (
            <option key={u} value={u}>
              {t}
            </option>
          ))}
        </select>
      </div>
      {bad ? (
        <p className="ferr" role="alert" id={errorId}>
          <span>要在 1 小時到 365 天之間。</span>
        </p>
      ) : (
        <span className="hint" id={errorId}>
          最短 1 小時，最長 365 天。
        </span>
      )}
    </fieldset>
  )
}
