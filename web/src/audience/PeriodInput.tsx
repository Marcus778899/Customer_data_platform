import { Choices } from './Choices'
import type { Period } from './draft'
import { UNITS, type Unit } from './operators'
import { periodText } from './say'

/** 「多久＋單位」；units=false 時只有天數 */
export function PeriodInput({
  period,
  onChange,
  invalid,
  hours = true,
  units = true,
}: {
  period: Period
  onChange: (patch: Partial<Period>) => void
  invalid?: boolean
  hours?: boolean
  units?: boolean
}) {
  return (
    <>
      <input
        type="text"
        className="d"
        inputMode="numeric"
        aria-label="多久"
        aria-invalid={invalid || undefined}
        value={period.n}
        onChange={(e) => onChange({ n: e.target.value })}
      />
      {units && (
        <Choices
          label="單位"
          value={period.unit}
          options={hours ? UNITS : UNITS.filter((u) => u.value !== 'H')}
          onChange={(unit) => onChange({ unit: unit as Unit })}
        />
      )}
    </>
  )
}

/** 月、年換算的說明 */
export function UnitNote({ period }: { period: Period }) {
  if (!period.n || (period.unit !== 'M' && period.unit !== 'Y')) return null
  const unit = period.unit === 'M' ? '個月' : '年'
  return (
    <p className="cd-ref">
      {period.n} {unit}以 {periodText(period).replace(' 天', '')} 天計算，上面那句話會寫「{periodText(period)}」。
    </p>
  )
}
