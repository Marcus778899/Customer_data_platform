// 審核頁「誰會進入」：受眾入口與事件入口一個一行（設計稿 jc-review；事件入口的寫法設計沒畫）
import { useMemo } from 'react'
import { getAudienceVersion } from '../../api/client'
import type { Audience, Definition, JourneyNode } from '../../api/types'
import { fromDefinition } from '../../audience/draft'
import { describe, sentenceText } from '../../audience/say'
import { namesOf, type Dictionary } from '../../audience/useDictionary'
import { filterLeafCount } from '../../canvas/eventFilter'
import type { Names } from '../../canvas/dictionary'
import { profileFilterOf } from '../../canvas/model'
import { AppLink } from '../../components/AppLink'
import { useFetch } from '../../useFetch'
import { pinnedVersion, versionText } from './audienceSummary'

interface Shared {
  journeyId: string
  info: ReadonlyMap<string, Audience>
  dict: Dictionary
}

export function WhoEnters({ nodes, names, ...shared }: Shared & { nodes: readonly JourneyNode[]; names: Names }) {
  return (
    <div className="card">
      <h2 className="sec">誰會進入</h2>
      {nodes.map((n) => {
        if (n.type === 'AudienceSourceNode') return <ByAudience key={n.id} segmentId={String(n.config.segment_id ?? '')} {...shared} />
        if (n.type === 'EventSourceNode') return <ByEvent key={n.id} node={n} names={names} {...shared} />
        return null
      })}
    </div>
  )
}

function ByEvent({ node, names, journeyId, info }: Shared & { node: JourneyNode; names: Names }) {
  const limit = profileFilterOf(node)
  const k = filterLeafCount(node.config.event_filter)
  return (
    <p className="au-say">
      做了「<b>{names.event(String(node.config.event_name ?? ''))}</b>」的客戶。
      {limit && (
        <>
          {limit.is_member ? '只限' : '不含'}受眾「<b>{info.get(limit.segment_id)?.name ?? '指定的受眾'}</b>」{versionText(pinnedVersion(info.get(limit.segment_id), journeyId))}。
        </>
      )}
      {k > 0 && `還要符合 ${k} 項條件。`}
    </p>
  )
}

function useOlderVersion(segmentId: string, version: number | null) {
  const load = useMemo(() => (version === null ? null : () => getAudienceVersion(segmentId, version)), [segmentId, version])
  return useFetch(load).data
}

function ByAudience({ journeyId, segmentId, info, dict }: Shared & { segmentId: string }) {
  const audience = info.get(segmentId)
  const pinned = pinnedVersion(audience, journeyId)
  const isLatest = !!audience && pinned === audience.version
  /** 固定的不是最新版才要另外抓；null = 不用抓 */
  const older = pinned !== undefined && !isLatest ? pinned : null
  const old = useOlderVersion(segmentId, older)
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
