import { navigate } from '../../router'
import { FILTERS, type Filter } from './model'

/** 狀態篩選放進網址（重新整理不會掉） */
export function StatusChips({ value, href }: { value: Filter; href: (f: Filter) => string }) {
  return (
    <fieldset className="chips fm-chips">
      <legend className="sr">狀態</legend>
      {FILTERS.map((f) => (
        <button
          key={f.key}
          type="button"
          className="chip"
          aria-pressed={value === f.key}
          onClick={() => navigate(href(f.key), { replace: true })}
        >
          {f.label}
        </button>
      ))}
    </fieldset>
  )
}
