// 核准對話框的人數：先讀送審中的草稿找出受眾入口，沒有就不查
import { useMemo } from 'react'
import { getDraft } from '../../api/client'
import { useFetch } from '../../useFetch'
import { audienceEntries, type EntryRef } from './audienceRefs'
import { DraftCounts } from './DraftCounts'
import { useAudienceInfo } from './useAudienceInfo'

/** 送審中草稿的受眾入口與名稱 */
export function useDraftEntries(journeyId: string) {
  const load = useMemo(() => () => getDraft(journeyId), [journeyId])
  const draft = useFetch(load)
  const entries: EntryRef[] = audienceEntries(draft.data?.definition?.nodes)
  const info = useAudienceInfo(entries.map((e) => e.segmentId))
  return { entries, nameOf: (id: string) => info.get(id)?.name }
}

export function ApproveCounts({ journeyId, entries, nameOf }: { journeyId: string; entries: readonly EntryRef[]; nameOf: (id: string) => string | undefined }) {
  return <DraftCounts journeyId={journeyId} entries={entries} nameOf={nameOf} action="核准" />
}
