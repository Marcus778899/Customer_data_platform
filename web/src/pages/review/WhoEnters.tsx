// 審核頁「誰會進入」：受眾入口用固定版本的條件寫成一句話（設計稿 jc-review）
import { useMemo } from 'react'
import { getAudienceVersion } from '../../api/client'
import type { Audience, Definition } from '../../api/types'
import { fromDefinition } from '../../audience/draft'
import { describe, sentenceText } from '../../audience/say'
import { namesOf, useDictionary, type Dictionary } from '../../audience/useDictionary'
import { AppLink } from '../../components/AppLink'
import { useFetch } from '../../useFetch'
import type { EntryRef } from './audienceRefs'
import { pinnedVersion, versionText } from './audienceSummary'

export function WhoEnters({ journeyId, entries, info }: { journeyId: string; entries: readonly EntryRef[]; info: ReadonlyMap<string, Audience> }) {
  const dict = useDictionary()
  return (
    <div className="card">
      <h2 className="sec">誰會進入</h2>
      {entries.map((e) => (
        <Entry key={e.nodeId} journeyId={journeyId} segmentId={e.segmentId} audience={info.get(e.segmentId)} dict={dict} />
      ))}
    </div>
  )
}

function Entry({ journeyId, segmentId, audience, dict }: { journeyId: string; segmentId: string; audience: Audience | undefined; dict: Dictionary }) {
  const pinned = pinnedVersion(audience, journeyId)
  const isLatest = !!audience && pinned === audience.version
  const load = useMemo(() => (pinned !== undefined && !isLatest ? () => getAudienceVersion(segmentId, pinned) : null), [segmentId, pinned, isLatest])
  const old = useFetch(load).data
  // 版本不明就不寫句子：不能拿最新版的條件當成送審固定的那一版
  const definition: Definition | undefined = isLatest ? audience.definition : old?.definition
  const sentence = definition && dict.fields && dict.events ? sentenceText(describe(fromDefinition(definition), namesOf(dict, audience?.references))) : null
  return (
    <>
      <p className="au-say">
        進入受眾「<b>{audience?.name ?? '指定的受眾'}</b>」{versionText(pinned)}的客戶。
      </p>
      {audience && pinned !== undefined && (
        <p className="cd-ref">
          {sentence}
          <AppLink to={`/audience/${encodeURIComponent(segmentId)}/versions/${pinned}`}>看這個受眾</AppLink>
        </p>
      )}
    </>
  )
}
