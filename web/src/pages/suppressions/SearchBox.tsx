// 查一個人：按「查詢」或 Enter 才查
import { useState } from 'react'

export function SearchBox({ initial, onSearch }: { initial: string; onSearch: (q: string) => void }) {
  const [value, setValue] = useState(initial)
  return (
    <form
      className="field q"
      onSubmit={(e) => {
        e.preventDefault()
        onSearch(value)
      }}
    >
      <label htmlFor="sup-q">查一個人在不在名單上</label>
      <div className="search-row">
        <input
          id="sup-q"
          type="search"
          value={value}
          maxLength={200}
          placeholder="完整的 email、手機或會員編號"
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" className="btn secondary">
          查詢
        </button>
      </div>
    </form>
  )
}
