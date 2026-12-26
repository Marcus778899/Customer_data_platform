// 比較下拉：依欄位的 journey_operators（fields.md §1）列出，分「數字比大小」「比對內容」「有沒有填」三組。
import type { DataType, FieldDefinition } from '../api/types'
import { OP_GROUPS, opMenuLabel } from './eventFilter'

const EQUALITY = ['EQ', 'NEQ']
const FILLED = ['IS_NULL', 'IS_NOT_NULL']
/** 字典查不到的欄位用推測型別的清單 */
const FALLBACK: Record<DataType, string[]> = {
  STRING: [...EQUALITY, 'CONTAINS', 'IN', 'NOT_IN', ...FILLED],
  NUMBER: [...EQUALITY, 'GT', 'GTE', 'LT', 'LTE', ...FILLED],
  BOOLEAN: ['EQ', ...FILLED],
  ENUM: [...EQUALITY, 'IN', 'NOT_IN', ...FILLED],
  ARRAY: ['CONTAINS', ...FILLED],
  DATE: FILLED,
  DATETIME: FILLED,
}

/** 要列的比較值；是或否的 EQ 拆成「是」「否」。已選著但型別不適用的比較也要列，畫面才跟草稿一致 */
export function operatorsFor(def: FieldDefinition | undefined, type: DataType, current: string): string[] {
  const ops: string[] = (def?.journey_operators as string[] | undefined) ?? FALLBACK[type]
  const list = type === 'BOOLEAN' ? ops.flatMap((o) => (o === 'EQ' ? ['TRUE', 'FALSE'] : [o])) : ops
  return current && !list.includes(current) ? [...list, current] : list
}

export function OperatorSelect({
  label,
  value,
  def,
  type,
  onChange,
  disabled,
  invalid,
  className,
}: {
  label: string
  value: string
  def: FieldDefinition | undefined
  type: DataType
  onChange: (op: string) => void
  disabled?: boolean
  invalid?: boolean
  className?: string
}) {
  const allowed = operatorsFor(def, type, value)
  const grouped = new Set(OP_GROUPS.flatMap((g) => g.ops))
  const option = (op: string) => (
    <option key={op} value={op}>
      {opMenuLabel(op)}
    </option>
  )
  return (
    <select className={className} aria-label={label} value={value} disabled={disabled} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)}>
      <option value="">（選擇比較）</option>
      {OP_GROUPS.map((g) => {
        const ops = g.ops.filter((o) => allowed.includes(o))
        return ops.length ? (
          <optgroup key={g.label} label={g.label}>
            {ops.map(option)}
          </optgroup>
        ) : null
      })}
      {allowed.filter((o) => !grouped.has(o)).map(option)}
    </select>
  )
}
