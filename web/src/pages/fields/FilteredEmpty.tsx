import { FILTERS, type Filter } from './model'

export function FilteredEmpty({ filter, what }: { filter: Filter; what: string }) {
  if (filter === 'all') return null
  const label = FILTERS.find((f) => f.key === filter)!.label
  return (
    <div className="card msg">
      <h2 className="sec">
        沒有{label}的{what}
      </h2>
      {filter === 'disabled' && <p>停用或選「不使用」的{what}會放在這裡，可以隨時啟用。</p>}
    </div>
  )
}
