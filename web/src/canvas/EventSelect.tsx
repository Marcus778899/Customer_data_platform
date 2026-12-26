// 事件下拉（進入條件、等事件、達標、退出事件）：只列使用中的、寫顯示名稱，沒有手動輸入。
import { useId } from 'react'
import { useCanvasDict } from './dictionary'
import { ListState } from './FieldNotes'
import { LEGACY_GROUP } from './FieldSelect'
import { useLocked } from './lock'

export function EventSelect({
  label,
  value,
  onChange,
  disabled,
  hint,
  emptyText = '（選擇事件）',
  clearable,
}: {
  label: string
  value: string
  onChange: (event: string) => void
  disabled?: boolean
  hint?: string
  emptyText?: string
  /** 可以選回空白（達標事件：不設定） */
  clearable?: boolean
}) {
  const id = useId()
  const locked = useLocked()
  const { dict } = useCanvasDict()
  const events = dict?.events
  const failed = !!dict?.eventsError
  const current = value ? events?.find((e) => e.event_name === value) : undefined
  const active = (events ?? []).filter((e) => e.status === 'ACTIVE')
  const none = !!events && active.length === 0
  // 清單還沒回來時不知道它的狀態，原樣顯示，不歸到舊項目
  const legacy = !!events && !!value && !active.some((e) => e.event_name === value)
  const legacyText = !current ? value : `${current.display_name ?? value}${current.status === 'DISABLED' ? '（已停用）' : '（還沒啟用）'}`
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} disabled={locked || disabled || !events || (none && !value)} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled={!!value && !clearable}>
          {none ? '（還沒有可用的事件）' : !events && !failed ? '載入中…' : emptyText}
        </option>
        {active.map((e) => (
          <option key={e.event_name} value={e.event_name}>
            {e.display_name ?? e.event_name}
          </option>
        ))}
        {!events && value && <option value={value}>{value}</option>}
        {legacy && (
          <optgroup label={LEGACY_GROUP}>
            <option value={value}>{legacyText}</option>
          </optgroup>
        )}
      </select>
      {hint && <span className="hint">{hint}</span>}
      {dict && <ListState what="事件" loading={!events && !failed} failed={failed} />}
      {none && <p className="ef-warn">管理員還沒啟用任何事件。請管理員到「欄位管理」確認後再回來。</p>}
      {legacy && !none && (
        <p className="hint">
          {current?.status === 'DISABLED' ? '這個事件已停用。請換一個，或請管理員到「欄位管理」啟用。' : '這個事件還沒啟用。請管理員到「欄位管理」啟用。'}
        </p>
      )}
    </div>
  )
}
