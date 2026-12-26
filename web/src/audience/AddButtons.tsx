import { LucideIcon } from '../components/LucideIcon'
import { KIND } from './ConditionCard'
import { emptyAttribute, emptyBehavior, emptySegment, type LeafDraft } from './draft'

export const NEW_LEAF: Record<LeafDraft['kind'], () => LeafDraft> = {
  behavior: emptyBehavior,
  attribute: emptyAttribute,
  segment: emptySegment,
}
export const KINDS = ['behavior', 'attribute', 'segment'] as const

export function AddButtons({ onAdd, disabled, small }: { onAdd: (leaf: LeafDraft) => void; disabled: boolean; small?: boolean }) {
  return (
    <>
      {KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          className={`btn secondary${small ? ' sm' : ''}`}
          aria-disabled={disabled || undefined}
          onClick={() => !disabled && onAdd(NEW_LEAF[kind]())}
        >
          <LucideIcon name="plus" />
          {KIND[kind].label}
        </button>
      ))}
    </>
  )
}
