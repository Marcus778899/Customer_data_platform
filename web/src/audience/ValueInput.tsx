import { useEffect, useId, useState } from 'react'
import type { FieldDefinition } from '../api/types'
import { useEditor } from './context'
import { listValue, writableAsText, type AttributeDraft } from './draft'
import { Choices } from './Choices'
import { Part } from './Part'

/** 個資與高度敏感欄位不給建議 */
function useSuggestions(field: FieldDefinition) {
  const { dict } = useEditor()
  const wanted = (field.data_type === 'STRING' || field.data_type === 'ARRAY') && field.sensitivity !== 'PII' && field.sensitivity !== 'RESTRICTED'
  const [found, setFound] = useState<{ id: string; items: string[] } | null>(null)
  const { values } = dict
  useEffect(() => {
    if (!wanted) return
    let cancelled = false
    void values(field.field_id).then((items) => {
      if (!cancelled) setFound({ id: field.field_id, items })
    })
    return () => {
      cancelled = true
    }
  }, [wanted, field.field_id, values])
  return wanted && found?.id === field.field_id ? found.items : []
}

function Chips({ options, selected, onChange }: { options: string[]; selected: string[]; onChange: (list: string[]) => void }) {
  const all = [...options, ...selected.filter((v) => !options.includes(v))]
  return (
    <Part label="選項" wrap>
      {all.map((v) => {
        const on = selected.includes(v)
        return (
          <button
            key={v}
            type="button"
            className="chip"
            aria-pressed={on}
            // 值照點選順序排，新點的接在後面
            onClick={() => onChange(on ? selected.filter((x) => x !== v) : [...selected, v])}
          >
            {v}
          </button>
        )
      })}
    </Part>
  )
}

/** 文字、固定選項、多選清單的值 */
export function ValueInput({ draft, field, invalid }: { draft: AttributeDraft; field: FieldDefinition; invalid: boolean }) {
  const { patch } = useEditor()
  const listId = useId()
  const suggestions = useSuggestions(field)
  const op = draft.operator
  const many = op === 'IN' || op === 'NOT_IN' || op === 'CONTAINS_ANY' || op === 'CONTAINS_ALL'
  const setList = (list: string[]) => patch(draft.key, listValue(list))

  if (field.data_type === 'ENUM') {
    if (many) return <Chips options={field.allowed_values} selected={draft.list} onChange={setList} />
    const options = [...new Set([...field.allowed_values, ...(draft.text ? [draft.text] : [])])]
    return (
      <Part label="值">
        <Choices
          label="值"
          value={draft.text}
          placeholder="選一個"
          options={options.map((v) => ({ value: v, label: v }))}
          onChange={(text) => patch(draft.key, { text, list: [] })}
        />
      </Part>
    )
  }
  if (field.data_type === 'ARRAY' && many && suggestions.length) {
    return <Chips options={suggestions} selected={draft.list} onChange={setList} />
  }
  // 輸入框寫不出這份清單時逐個列出，才看得到實際會送的值
  if (many && !writableAsText(draft)) return <Chips options={[]} selected={draft.list} onChange={setList} />
  return (
    <Part label="值">
      <input
        type="text"
        className="t"
        aria-label="值"
        aria-invalid={invalid || undefined}
        value={draft.text}
        placeholder={many ? '用逗號分隔' : '輸入'}
        list={suggestions.length ? listId : undefined}
        onChange={(e) => patch(draft.key, many ? listValue(e.target.value) : { text: e.target.value })}
      />
      {suggestions.length > 0 && (
        <datalist id={listId}>
          {suggestions.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      )}
    </Part>
  )
}
