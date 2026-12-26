import { toIso, toLocal } from './zone'
import { useEditor } from './context'

/** 平台時區的日期時間：值存帶時區的 ISO，畫面顯示平台時區 */
export function DateTimeInput({ label, value, onChange }: { label: string; value: string; onChange: (iso: string) => void }) {
  const { dict } = useEditor()
  return (
    <input
      type="datetime-local"
      aria-label={label}
      value={dict.zone && value ? toLocal(value, dict.zone) : ''}
      disabled={!dict.zone}
      onChange={(e) => dict.zone && onChange(e.target.value ? toIso(e.target.value, dict.zone) : '')}
    />
  )
}
