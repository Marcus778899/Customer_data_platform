// 進入方式二選一（docs/ui/audience.md「切換進入方式」；設計稿 jc-audience）
import { useId } from 'react'
import { Icon } from '../components/CanvasIcons'
import { useLocked } from './lock'

export type EntryType = 'EventSourceNode' | 'AudienceSourceNode'

export const ENTRY_WAYS: { type: EntryType; label: string; icon: string }[] = [
  { type: 'EventSourceNode', label: '做了某件事', icon: 'zap' },
  { type: 'AudienceSourceNode', label: '進入某個受眾', icon: 'target' },
]

export function EntryWay({ type, onSwitch }: { type: string; onSwitch: (type: EntryType) => void }) {
  const name = useId()
  const locked = useLocked()
  return (
    <fieldset className="way">
      <legend>客戶怎麼進入？</legend>
      {ENTRY_WAYS.map((w) => (
        <label key={w.type}>
          <input type="radio" name={name} checked={type === w.type} disabled={locked} onChange={() => onSwitch(w.type)} />
          <Icon name={w.icon} size={16} />
          {w.label}
        </label>
      ))}
    </fieldset>
  )
}
