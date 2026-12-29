// 圈到的人像這樣：右欄放 4 位，對話框看全部
import { useState } from 'react'
import type { ApiError } from '../api/client'
import type { Definition, Sample, SampleRow } from '../api/types'
import { AppLink } from '../components/AppLink'
import { LucideIcon } from '../components/LucideIcon'
import { isTimeout } from './CountCard'
import { SampleDialog } from './SampleDialog'
import type { Names } from './say'
import { reasons } from './why'

const PREVIEW = 4

export function Why({ row, sample, definition, names }: { row: SampleRow; sample: Sample; definition: Definition; names: Names }) {
  return reasons(row, sample.columns, definition, names, Date.parse(sample.as_of) || Date.now()).map((r, i) => (
    <span key={i}>
      {i > 0 && '，'}
      {r.label} <b>{r.value}</b>
    </span>
  ))
}

export const customerName = (row: SampleRow) => row.profile_name ?? '未具名客戶'
export const customerLink = (row: SampleRow) => (
  <AppLink to={`/customers/${encodeURIComponent(row.profile_id)}`}>{customerName(row)}</AppLink>
)

export function SamplePanel({
  sample,
  definition,
  names,
  error,
  total,
  onRetry,
  onShuffle,
}: {
  sample: Sample | undefined
  /** 這批樣本是用哪個條件抽的（columns[].path 對的是它） */
  definition: Definition | undefined
  names: Names
  error: ApiError | undefined
  /** 圈到的人數 */
  total: number | undefined
  onRetry: () => void
  onShuffle: () => void
}) {
  const [open, setOpen] = useState(false)
  const items = sample?.items ?? []
  return (
    <section className="spl">
      <h2>圈到的人像這樣</h2>
      {error ? (
        <>
          <p role="alert">{isTimeout(error) ? '算太久了，這次沒有樣本。' : '樣本載入失敗，人數不受影響。'}</p>
          {!isTimeout(error) && (
            <button type="button" className="btn secondary sm" onClick={onRetry}>
              <LucideIcon name="rotate-cw" />
              重試
            </button>
          )}
        </>
      ) : !sample || !definition ? (
        <div role="status" aria-busy="true">
          <span className="sr">載入中</span>
          <span className="skel" />
          <span className="skel" />
        </div>
      ) : items.length === 0 ? (
        <p>目前沒有人符合，所以沒有樣本。</p>
      ) : (
        <>
          <p>{items.length <= PREVIEW && items.length < 20 ? `只有 ${items.length} 位，全部列在這裡。` : '隨機挑的，看看是不是你要找的人。'}</p>
          <ul>
            {items.slice(0, PREVIEW).map((row) => (
              <li key={row.profile_id}>
                <p className="spl-who">
                  {customerLink(row)}
                  <span>{row.profile_identifier?.value}</span>
                </p>
                <p className="spl-why">
                  <Why row={row} sample={sample} definition={definition} names={names} />
                </p>
              </li>
            ))}
          </ul>
          <button type="button" className="btn secondary" onClick={() => setOpen(true)}>
            <LucideIcon name="users" />
            看 {items.length} 位樣本
          </button>
        </>
      )}
      {open && sample && definition && (
        <SampleDialog sample={sample} definition={definition} names={names} total={total} onShuffle={onShuffle} onClose={() => setOpen(false)} />
      )}
    </section>
  )
}
