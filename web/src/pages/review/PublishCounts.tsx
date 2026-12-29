// 送審、核准前的人數。開對話框時重新讀旅程：開頁後才開始暫停的也要看得到
import { useMemo } from 'react'
import { getJourney } from '../../api/client'
import type { JourneyDetail } from '../../api/types'
import { useAuth } from '../../auth'
import { useFetch } from '../../useFetch'
import type { EntryRef } from './audienceRefs'
import { DraftCounts } from './DraftCounts'

export type KnownJourney = Pick<JourneyDetail, 'has_entry_hold' | 'latest_version'>

export function PublishCounts({
  journeyId,
  entries,
  nameOf,
  action,
  before,
  fresh,
  known,
  onLeave,
}: {
  journeyId: string
  entries: readonly EntryRef[]
  nameOf: (segmentId: string) => string | undefined
  action: '發佈' | '核准'
  before?: () => Promise<boolean>
  /** 剛讀到的旅程：有給就不再查 */
  fresh?: KnownJourney
  /** 呼叫端手上的舊資料：重讀失敗時用 */
  known?: KnownJourney
  /** 「先去處理」之前收掉對話框 */
  onLeave?: () => void
}) {
  const isAdmin = useAuth().user.role === 'ADMIN'
  const load = useMemo(() => (fresh ? null : () => getJourney(journeyId)), [journeyId, fresh])
  const { data, error, loading } = useFetch(load)
  const journey = fresh ?? data ?? (loading ? undefined : known)
  return (
    <DraftCounts
      journeyId={journeyId}
      entries={entries}
      nameOf={nameOf}
      action={action}
      before={before}
      publish={{
        hasHold: journey?.has_entry_hold ?? false,
        // 重讀失敗、手上的舊資料又說沒有暫停：可能開頁後才開始，照樣查一次
        holdUnknown: !!error && !journey?.has_entry_hold,
        latest: journey?.latest_version ?? null,
        isAdmin,
        onLeave,
      }}
    />
  )
}
