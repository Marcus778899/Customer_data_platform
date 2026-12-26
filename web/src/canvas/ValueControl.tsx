// 一列條件的「值」：固定選項用下拉或點選鈕，其他打字（有建議值就給建議）。
import { useEffect, useId, useState } from 'react'
import { writableAsText } from '../audience/draft'
import type { DataType, FieldDefinition } from '../api/types'
import { useCanvasDict } from './dictionary'
import { COMPARE_OPS, isListOp, isNoValueOp, type LeafView } from './leaf'

/** 只有一般、內部的文字與多選清單欄位查建議值 */
function useSuggestions(def: FieldDefinition | undefined) {
  const { dict } = useCanvasDict()
  const id = def && (def.data_type === 'STRING' || def.data_type === 'ARRAY') && def.sensitivity !== 'PII' && def.sensitivity !== 'RESTRICTED' ? def.field_id : null
  const values = dict?.values
  const [found, setFound] = useState<{ id: string; items: string[] } | null>(null)
  useEffect(() => {
    if (!id || !values) return
    let cancelled = false
    void values(id).then((items) => !cancelled && setFound({ id, items }))
    return () => {
      cancelled = true
    }
  }, [id, values])
  return id && found?.id === id ? found.items : []
}

export function ValueControl({
  label,
  view,
  def,
  type,
  onChange,
  readOnly,
  invalid,
  describedBy,
  keepDisabled,
}: {
  label: string
  view: LeafView
  def: FieldDefinition | undefined
  type: DataType
  onChange: (value: string | string[]) => void
  readOnly?: boolean
  invalid?: boolean
  describedBy?: string
  /** 事件篩選的版面：不用填值的比較保留停用的空格子 */
  keepDisabled?: boolean
}) {
  const listId = useId()
  const suggestions = useSuggestions(def)
  const op = view.operator
  const noValue = isNoValueOp(op)
  if (noValue && (!keepDisabled || type === 'BOOLEAN')) return null
  const many = isListOp(op)

  const chips = (options: string[]) => (
    <div className="chips lv" role="group" aria-label={`${label}選項`}>
      {[...options, ...view.list.filter((v) => !options.includes(v))].map((v) => {
        const on = view.list.includes(v)
        return (
          <button key={v} type="button" className="chip" aria-pressed={on} disabled={readOnly} onClick={() => onChange(on ? view.list.filter((x) => x !== v) : [...view.list, v])}>
            {v}
          </button>
        )
      })}
    </div>
  )

  if (!noValue && def?.data_type === 'ENUM') {
    if (many) return chips(def.allowed_values)
    const options = [...new Set([...def.allowed_values, ...(view.text ? [view.text] : [])])]
    return (
      <select className="lv" aria-label={label} value={view.text} disabled={readOnly} aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)}>
        <option value="">選一個</option>
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    )
  }
  // 輸入框寫不出這份清單（值本身含分隔符號）時逐個列出，才看得到實際會送的值
  if (many && !writableAsText(view)) return chips([])
  const numeric = COMPARE_OPS.includes(op) || (type === 'NUMBER' && op !== 'CONTAINS')
  return (
    <>
      <input
        className="lv"
        type="text"
        aria-label={label}
        value={noValue ? '' : view.text}
        readOnly={readOnly}
        disabled={noValue}
        inputMode={numeric ? 'decimal' : undefined}
        placeholder={many ? '用逗號分隔' : undefined}
        list={suggestions.length ? listId : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
      />
      {suggestions.length > 0 && (
        <datalist id={listId}>
          {suggestions.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      )}
    </>
  )
}
