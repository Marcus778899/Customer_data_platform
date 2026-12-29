// 審核頁「誰會進入」：受眾入口與事件入口一個一行（設計稿 jc-review；事件入口的寫法設計沒畫）
import { useMemo, type ReactNode, type Ref } from 'react'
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
import { isPlaceholder } from './readState'
import { ReadingSkeleton } from './ReadingSkeleton'

interface Shared {
  journeyId: string
  info: ReadonlyMap<string, Audience>
  /** 受眾名稱（讀不到、查不到時是替代字） */
  nameOf: (segmentId: string) => string
  dict: Dictionary
}

export function WhoEnters({
  nodes,
  names,
  reading,
  headingRef,
  ...shared
}: Shared & { nodes: readonly JourneyNode[]; names: Names; reading: boolean; headingRef?: Ref<HTMLHeadingElement> }) {
  const sources = nodes.filter((n) => n.type === 'AudienceSourceNode' || n.type === 'EventSourceNode')
  return (
    <div className="card rv-who">
      <h2 className="sec" ref={headingRef} tabIndex={-1}>
        誰會進入
      </h2>
      {reading ? (
        <ReadingSkeleton label="正在讀取誰會進入" />
      ) : (
        <>
          {sources.length > 1 && <p className="muted">符合下面任何一項就會進入。</p>}
          {sources.map((n) =>
            n.type === 'AudienceSourceNode' ? (
              <ByAudience key={n.id} segmentId={String(n.config.segment_id ?? '')} {...shared} />
            ) : (
              <ByEvent key={n.id} node={n} names={names} {...shared} />
            ),
          )}
        </>
      )}
    </div>
  )
}

/** 名稱加引號、粗體；替代字照原樣 */
const Named = ({ name }: { name: string }): ReactNode =>
  isPlaceholder(name) ? (
    name
  ) : (
    <>
      「<b>{name}</b>」
    </>
  )

const Version = ({ v }: { v: number | undefined }) => (v === undefined ? null : <span className="nw">{versionText(v)}</span>)

function ByEvent({ node, names, journeyId, info, nameOf }: Shared & { node: JourneyNode; names: Names }) {
  const limit = profileFilterOf(node)
  const k = filterLeafCount(node.config.event_filter)
  return (
    <p className="au-say">
      做了<Named name={names.event(String(node.config.event_name ?? ''))} />的客戶。
      {limit && (
        <>
          {limit.is_member ? '只限' : '不含'}受眾<Named name={nameOf(limit.segment_id)} />
          <Version v={pinnedVersion(info.get(limit.segment_id), journeyId)} />。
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

function ByAudience({ journeyId, segmentId, info, nameOf, dict }: Shared & { segmentId: string }) {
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
        進入受眾<Named name={nameOf(segmentId)} />
        <Version v={pinned} />
        的客戶。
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
