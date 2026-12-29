// 核准對話框的人數：先讀送審中的草稿找出受眾入口
import { useMemo } from 'react'
import { getDraft } from '../../api/client'
import { useFetch } from '../../useFetch'
import { audienceEntries, type EntryRef } from './audienceRefs'
import { uncountedLine } from './entryLine'
import { PublishCounts, type KnownJourney } from './PublishCounts'
import { useAudienceInfo } from './useAudienceInfo'

/** 送審中草稿的受眾入口與名稱 */
export function useDraftEntries(journeyId: string) {
  const load = useMemo(() => () => getDraft(journeyId), [journeyId])
  const draft = useFetch(load)
  const entries: EntryRef[] = audienceEntries(draft.data?.definition?.nodes)
  const { info } = useAudienceInfo(entries.map((e) => e.segmentId))
  return {
    entries,
    nameOf: (id: string) => info.get(id)?.name,
    loaded: !!draft.data,
    review: draft.data?.latest_review ?? null,
    failed: !!draft.error,
    reload: draft.reload,
  }
}

export function ApproveCounts({
  journeyId,
  draft,
  known,
  onLeave,
}: {
  journeyId: string
  draft: ReturnType<typeof useDraftEntries>
  known: KnownJourney
  onLeave: () => void
}) {
  // 讀不到草稿就不知道有哪些入口
  if (draft.failed)
    return (
      <div className="wont fail" role="alert">
        <p>
          <b>現在查不到人數</b>
          {uncountedLine('核准', '受眾', known.has_entry_hold ? 'yes' : 'no')}
          {known.has_entry_hold && '這個旅程還有客戶在等待放行，如果這次改了入口，他們也不會進入。'}
        </p>
        <button type="button" className="btn secondary sm" onClick={draft.reload}>
          再算一次
        </button>
      </div>
    )
  if (!draft.loaded) return null
  return (
    <PublishCounts journeyId={journeyId} entries={draft.entries} nameOf={draft.nameOf} action="核准" known={known} onLeave={onLeave} />
  )
}
