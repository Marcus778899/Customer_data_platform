// 審核頁差異表裡用到受眾的節點：寫受眾名稱與固定的版本（畫面不出現 ID）
import type { Audience, JourneyNode, JourneyVersion } from '../../api/types'
import { condOf, messageTypeOf, onlySegment, profileFilterOf, summaryOf } from '../../canvas/model'
import { messageTypeText } from '../../plain'
import type { Names } from '../../canvas/dictionary'
import { segmentsOf } from './audienceRefs'
import { audienceName, quoted } from './readState'
import type { Summarize } from './model'

export interface AudienceMention {
  name: string
  version: number | undefined
}

/** 送審中的草稿固定的版本：受眾明細的 used_by 裡，這個旅程沒有版本號的那一列 */
export const pinnedVersion = (a: Audience | undefined, journeyId: string): number | undefined =>
  a?.used_by?.journeys.find((j) => j.journey_id === journeyId && j.version === null)?.segment_version ?? undefined

export const versionText = (v: number | undefined) => (v === undefined ? '' : `（第 ${v} 版）`)

/** 節點直接用到的任一受眾，上線版本與這次固定的版本都查得到而且不同 */
export const audienceRepinned =
  (journeyId: string, base: JourneyVersion | null, info: ReadonlyMap<string, Audience>) =>
  (n: JourneyNode): boolean =>
    segmentsOf(n).some((id) => {
      const old = base?.audiences?.find((a) => a.segment_id === id)?.version
      const now = pinnedVersion(info.get(id), journeyId)
      return old !== undefined && now !== undefined && old !== now
    })

export function audienceSummarize(
  journeyId: string,
  base: JourneyVersion | null,
  info: ReadonlyMap<string, Audience>,
  names?: Names,
  /** 明細讀不到的受眾 */
  failed: ReadonlySet<string> = new Set(),
): Summarize {
  const mention = (id: string, side: 'before' | 'after'): AudienceMention => {
    const old = base?.audiences?.find((a) => a.segment_id === id)
    const current = info.get(id)
    return side === 'before'
      ? { name: audienceName(old?.name ?? current?.name, failed.has(id)), version: old?.version }
      : { name: audienceName(current?.name ?? old?.name, failed.has(id)), version: pinnedVersion(current, journeyId) }
  }
  return (n: JourneyNode, side) => {
    // 只改訊息類型也要看得出來（節點卡摘要不寫類型，這裡另外加）
    const type = n.type === 'SendMessageNode' ? messageTypeOf(n) : null
    if (type) return `${messageTypeText(type)}，${summaryOf(n, names)}`
    const ids = segmentsOf(n)
    if (ids.length === 0) return summaryOf(n, names)
    const text = (id: string, lead: string, tail = '') => `${lead}${quoted(mention(id, side).name)}${tail}${versionText(mention(id, side).version)}`
    const list = () => ids.map((id) => text(id, '')).join('、')
    if (n.type === 'AudienceSourceNode') return text(ids[0], '進入受眾', '時')
    if (n.type === 'ConditionNode') {
      const only = onlySegment(condOf(n))
      return only ? text(only.segment_id, only.is_member ? '在' : '不在', '裡') : `${summaryOf(n, names)}；用到受眾${list()}`
    }
    const limit = n.type === 'EventSourceNode' ? profileFilterOf(n) : undefined
    if (limit) {
      const rest = { ...n, config: { ...n.config, profile_filter: null } }
      return `${summaryOf(rest, names)}；${text(limit.segment_id, limit.is_member ? '只限' : '排除')}`
    }
    return `${summaryOf(n, names)}；用到受眾${list()}`
  }
}
