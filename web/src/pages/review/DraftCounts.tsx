// 已經在受眾裡、不會進入的人數（journeys.md §4.2「送審前人數」；設計稿 jc-submit、jc-review）。一個受眾入口一行。
import { useMemo } from 'react'
import { ApiError, getAudienceCounts } from '../../api/client'
import { useFetch } from '../../useFetch'
import type { EntryRef } from './audienceRefs'

export function DraftCounts({
  journeyId,
  entries,
  nameOf,
  action,
  before,
  quietError,
}: {
  journeyId: string
  entries: readonly EntryRef[]
  /** 計算中、失敗時說得出是哪個受眾 */
  nameOf: (segmentId: string) => string | undefined
  /** 句子裡的時間點 */
  action: '發佈' | '核准'
  /** 取數字前要先做的事（送審前先把草稿存好）；回 false 代表沒存成 */
  before?: () => Promise<boolean>
  /** 面板裡的預覽：算太久以外的失敗不顯示 */
  quietError?: boolean
}) {
  const needed = entries.length > 0
  const load = useMemo(
    () =>
      needed
        ? async () => {
            if (before && !(await before())) throw new ApiError(0, null, null)
            return getAudienceCounts(journeyId)
          }
        : null,
    [needed, journeyId, before],
  )
  const { data, error, loading, reload } = useFetch(load)
  if (!needed) return null

  const only = entries.length === 1 ? nameOf(entries[0].segmentId) : undefined
  const where = only ? `「${only}」` : '受眾'

  if (loading)
    return (
      <div className="wont quiet" role="status">
        <span className="ct-busy">計算中</span>
        <p>正在算目前有多少人在{where}裡。這些人不會進入。</p>
      </div>
    )
  if (error) {
    const timeout = error.code === 'AUDIENCE_QUERY_TIMEOUT'
    if (quietError && !timeout) return null
    return (
      <div className="wont fail" role="alert">
        <p>
          <b>{timeout ? '算太久，現在沒有人數' : '現在查不到人數'}</b>
          {action}時已經在{where}裡的人，一樣不會進入。
        </p>
        <button type="button" className="btn secondary sm" onClick={reload}>
          再算一次
        </button>
      </div>
    )
  }
  const wanted = new Set(entries.map((e) => e.nodeId))
  const items = (data?.items ?? []).filter((i) => wanted.has(i.node_id))
  if (items.length === 0) return null
  return (
    <div className="wonts">
      {items.map((i) => {
        const name = entries.length > 1 ? `「${i.name}」` : '受眾'
        return (
          <div key={i.node_id} className={`wont${i.count === 0 ? ' quiet' : ''}`}>
            <strong>{i.count.toLocaleString('en-US')} 人</strong>
            <p>
              <b>{i.count === 0 ? `目前沒有人在${entries.length > 1 ? name : '這個受眾'}裡` : `已經在${name}裡，不會進入`}</b>
              {i.count === 0 ? '之後符合條件的人都會進入。' : '發佈之後才符合條件的人，才會開始走。'}
            </p>
          </div>
        )
      })}
    </div>
  )
}
