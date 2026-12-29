// 發佈會取消的等待放行（journeys.md §4.3 cancelled_holds）。回應只有 node_id，受眾名稱從已發佈的版本找
import { useMemo } from 'react'
import { getJourneyVersion } from '../../api/client'
import type { AudienceCounts } from '../../api/types'
import { navigate } from '../../router'
import { useFetch } from '../../useFetch'
import type { EntryRef } from './audienceRefs'

export interface PublishInfo {
  hasHold: boolean
  /** 讀不到旅程，不知道現在有沒有暫停 */
  holdUnknown?: boolean
  latest: number | null
  isAdmin: boolean
  onLeave?: () => void
}

export function CancelledHolds({
  journeyId,
  cancelled,
  entries,
  publish,
}: {
  journeyId: string
  cancelled: AudienceCounts['cancelled_holds']
  /** 草稿現有的受眾入口 */
  entries: readonly EntryRef[]
  publish: PublishInfo
}) {
  const { latest } = publish
  const load = useMemo(() => (latest === null ? null : () => getJourneyVersion(journeyId, latest)), [journeyId, latest])
  const version = useFetch(load).data
  const nameOf = (nodeId: string) => {
    const segmentId = version?.nodes.find((n) => n.id === nodeId)?.config.segment_id
    return version?.audiences?.find((a) => a.segment_id === segmentId)?.name
  }
  const kept = new Set(entries.map((e) => e.nodeId))

  return (
    <>
      {cancelled.map((c, i) => {
        const name = nameOf(c.node_id)
        return (
          <div key={c.node_id} className="wont lost">
            <strong>{c.waiting_count.toLocaleString('en-US')} 人</strong>
            <p>
              <b>正在等待放行，發佈後會取消、不會進入</b>
              這次{kept.has(c.node_id) ? '改了' : '移除了'}這個入口{name ? `（受眾「${name}」）` : ''}，發佈時等待名單會清掉。
              {!publish.isAdmin && '要讓他們進入，請管理員先放行，再核准這次送審。'}
              {publish.isAdmin && i === cancelled.length - 1 && (
                <button
                  type="button"
                  className="btn link"
                  onClick={() => {
                    publish.onLeave?.()
                    navigate(`/entry-holds?journey_id=${encodeURIComponent(journeyId)}`)
                  }}
                >
                  {cancelled.length > 1 ? '先去處理這些客戶' : '先去處理這批客戶'}
                </button>
              )}
            </p>
          </div>
        )
      })}
    </>
  )
}
