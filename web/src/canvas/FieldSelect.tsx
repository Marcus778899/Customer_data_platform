// 欄位下拉（條件節點、事件篩選、退出屬性、重複進入的判斷欄位共用）：只列使用中的、寫顯示名稱，沒有手動輸入。
import type { FieldDefinition } from '../api/types'
import { keyOfRef, useCanvasDict, type FieldChoice } from './dictionary'

export interface FieldGroup {
  label: string
  choices: FieldChoice[]
}

/** 目前選著、但清單裡沒有的：停用或未登記，放在自己的一組，內容不遺失 */
export const LEGACY_GROUP = '這個旅程之前就在用'

export function FieldSelect({
  label,
  value,
  groups,
  current,
  isAdmin,
  disabled,
  onChange,
  id,
  invalid,
  describedBy,
}: {
  label?: string
  value: string
  groups: FieldGroup[]
  /** value 在字典裡的定義；查不到 = 未登記 */
  current: FieldDefinition | undefined
  isAdmin: boolean
  disabled?: boolean
  onChange: (ref: string) => void
  id?: string
  invalid?: boolean
  describedBy?: string
}) {
  // 清單還沒回來（載入中或失敗）時不知道它的狀態，原樣顯示，不歸到舊項目
  const { dict } = useCanvasDict()
  const unknown = !!dict && !dict.fields
  const locked = (f: FieldDefinition) => f.sensitivity === 'RESTRICTED' && !isAdmin
  const listed = groups.some((g) => g.choices.some((c) => c.ref === value))
  const legacyText = !current
    ? keyOfRef(value)
    : `${current.display_name ?? current.key}${current.status === 'DISABLED' ? '（已停用）' : current.status === 'PENDING' ? '（還沒啟用）' : ''}`
  return (
    <select id={id} aria-label={label} value={value} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)}>
      <option value="">（選擇欄位）</option>
      {groups
        .filter((g) => g.choices.length > 0)
        .map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.choices.map((c) => (
              <option key={c.ref} value={c.ref} disabled={locked(c.def) && c.ref !== value}>
                {c.def.display_name ?? c.def.key}
                {locked(c.def) ? '（只有管理員能用）' : ''}
              </option>
            ))}
          </optgroup>
        ))}
      {value && !listed && unknown && <option value={value}>{keyOfRef(value)}</option>}
      {value && !listed && !unknown && (
        <optgroup label={LEGACY_GROUP}>
          <option value={value}>{legacyText}</option>
        </optgroup>
      )}
    </select>
  )
}
