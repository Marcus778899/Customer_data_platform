// 一列「欄位、比較、值」：客戶屬性與事件屬性共用
import type { FieldDefinition } from '../api/types'
import { Choices } from './Choices'
import { useEditor } from './context'
import { DateTimeInput } from './DateInput'
import type { AttributeDraft } from './draft'
import { compareChoices } from './operators'
import { Part } from './Part'
import { PeriodInput, UnitNote } from './PeriodInput'
import { fieldName } from './say'
import { ValueInput } from './ValueInput'
import { ZoneNote } from './ZoneNote'

/** 換欄位時清掉舊值，比較選第一個 */
export function fieldPatch(field: FieldDefinition | undefined, ref: string) {
  return {
    field: ref,
    operator: field ? (compareChoices(field)[0]?.value ?? '') : '',
    text: '',
    max: '',
    list: [],
    date: '',
    date2: '',
    n: '',
    unit: 'D' as const,
  }
}

export function AttributeRow({ draft, event }: { draft: AttributeDraft; event?: string }) {
  const { dict, names, patch, isAdmin, problems, asked } = useEditor()
  const scope = event === undefined ? 'PROFILE' : 'EVENT'
  const label = event === undefined ? '欄位' : '事件屬性'
  const inScope = (dict.fields ?? []).filter((f) => f.scope === scope && (event === undefined || f.event_name === event))
  const field = draft.field ? names.field(draft.field, event) : undefined
  const options = inScope
    .filter((f) => f.status === 'ACTIVE' || f.ref === draft.field)
    .map((f) => {
      const locked = f.sensitivity === 'RESTRICTED' && !isAdmin
      const note = f.status === 'DISABLED' ? '（已停用）' : locked ? '（只有管理員能用）' : ''
      return { value: f.ref, label: `${fieldName(f)}${note}`, disabled: locked && f.ref !== draft.field }
    })
  if (draft.field && !field) options.push({ value: draft.field, label: '原本選的欄位', disabled: false })
  const invalid = problems.get(draft.key)?.kind === 'bad' || (asked && problems.has(draft.key))
  const op = draft.operator
  const type = field?.data_type
  const dated = type === 'DATE' || type === 'DATETIME'
  const period = op === 'WITHIN_LAST' || op === 'MORE_THAN_AGO' || op === 'WITHIN_NEXT' || op === 'ANNIVERSARY_WITHIN_NEXT'
  const noValue = op === 'IS_NULL' || op === 'IS_NOT_NULL' || op === 'IS_EMPTY' || type === 'BOOLEAN'
  const change = (p: Parameters<typeof patch>[1]) => patch(draft.key, p)

  const number = (name: string, value: string, key: 'text' | 'max') => (
    <input
      type="text"
      className="n"
      inputMode="decimal"
      aria-label={name}
      aria-invalid={invalid || undefined}
      value={value}
      placeholder="數字"
      onChange={(e) => change({ [key]: e.target.value })}
    />
  )
  const day = (name: string, key: 'date' | 'date2') =>
    type === 'DATETIME' ? (
      <DateTimeInput label={name} value={draft[key]} onChange={(iso) => change({ [key]: iso })} />
    ) : (
      <input type="date" aria-label={name} aria-invalid={invalid || undefined} value={draft[key]} onChange={(e) => change({ [key]: e.target.value })} />
    )

  return (
    <>
      <div className="cs">
        <Part label={label}>
          <Choices
            label={label}
            value={draft.field}
            placeholder={dict.fields ? '選一個' : '載入中…'}
            disabled={!dict.fields}
            options={options}
            onChange={(ref) => change(fieldPatch(names.field(ref, event), ref))}
          />
        </Part>
        {field && (
          <Part label="比較" wrap={dated}>
            <Choices label="比較" value={op} options={compareChoices(field)} onChange={(operator) => change({ operator })} />
            {type === 'NUMBER' && !noValue && op !== 'BETWEEN' && number('數值', draft.text, 'text')}
            {type === 'NUMBER' && op === 'BETWEEN' && number('最小', draft.text, 'text')}
            {dated && period && (
              <PeriodInput
                period={draft}
                invalid={invalid}
                hours={type === 'DATETIME'}
                units={op !== 'ANNIVERSARY_WITHIN_NEXT'}
                onChange={change}
              />
            )}
            {dated && op === 'ANNIVERSARY_WITHIN_NEXT' && <span className="cs-w">天內</span>}
            {dated && !period && !noValue && op !== 'BETWEEN' && day(type === 'DATETIME' ? '日期與時間' : '日期', 'date')}
          </Part>
        )}
        {field && type === 'NUMBER' && op === 'BETWEEN' && (
          <Part label="到" before="到">
            {number('最大', draft.max, 'max')}
          </Part>
        )}
        {field && dated && op === 'BETWEEN' && (
          <>
            <Part label="從">{day('從', 'date')}</Part>
            <Part label="到" before="到">
              {day('到', 'date2')}
            </Part>
          </>
        )}
        {field && !noValue && (type === 'STRING' || type === 'ENUM' || type === 'ARRAY') && (
          <ValueInput key={field.field_id} draft={draft} field={field} invalid={invalid} />
        )}
      </div>
      {dated && period && op !== 'ANNIVERSARY_WITHIN_NEXT' && <UnitNote period={draft} />}
      {type === 'DATETIME' && !period && !noValue && <ZoneNote />}
      {field?.status === 'DISABLED' && <p className="cd-ref">管理員停用了這個欄位。這裡照常計算；移除後就不能再選回來。</p>}
      {!draft.field && event === undefined && <p className="cd-ref">找不到要的欄位？請管理員到「欄位管理」啟用。</p>}
    </>
  )
}
