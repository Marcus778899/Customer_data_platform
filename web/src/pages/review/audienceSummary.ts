// 審核頁差異表裡用到受眾的節點：寫受眾名稱與固定的版本（畫面不出現 ID）
import type { Audience, JourneyNode, JourneyVersion } from '../../api/types'
import { filterLeafCount, opValueText, treeSentence } from '../../canvas/eventFilter'
import { durationText, entryEventNames, isSegLeaf, messageTypeOf, profileFilterOf, summaryOf, variantsOf, type Def } from '../../canvas/model'
import { messageTypeText } from '../../plain'
import type { Names } from '../../canvas/dictionary'
import { segmentsOf } from './audienceRefs'
import { quoted } from './readState'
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

/**
 * 差異表的節點說明。節點卡只有一行（summaryOf），審核者卻只看得到這張表，
 * 所以事件、條件、分組、管道都寫出來。
 */
export function audienceSummarize(
  journeyId: string,
  base: JourneyVersion | null,
  draft: Pick<Def, 'nodes'>,
  info: ReadonlyMap<string, Audience>,
  names: Names,
  nameOf: (segmentId: string) => string,
): Summarize {
  const entry = { before: entryEventNames({ nodes: base?.nodes ?? [] }), after: entryEventNames(draft) }
  const mention = (id: string, side: 'before' | 'after'): AudienceMention => {
    const old = base?.audiences?.find((a) => a.segment_id === id)
    return side === 'before' ? { name: old?.name ?? nameOf(id), version: old?.version } : { name: nameOf(id), version: pinnedVersion(info.get(id), journeyId) }
  }

  return (n: JourneyNode, side) => {
    const c = n.config
    const str = (key: string) => (typeof c[key] === 'string' ? (c[key] as string) : '')
    const audience = (id: string, lead: string, tail = '') => {
      const m = mention(id, side)
      return `${lead}${quoted(m.name)}${tail}${versionText(m.version)}`
    }
    const tree = (w: unknown, fieldName: (ref: string) => string) =>
      treeSentence(w, (l) => {
        if (isSegLeaf(l)) return audience(l.segment_id, l.is_member ? '在' : '不在', '裡')
        if (l.type !== 'attribute' || typeof l.field !== 'string') return undefined
        return `${quoted(fieldName(l.field))}${opValueText(String(l.operator), l.value)}`
      })
    const event = () => {
      const name = str('event_name')
      const when = filterLeafCount(c.event_filter) ? `，條件：${tree(c.event_filter, (ref) => names.eventField(name, ref))}` : ''
      return `事件${name ? quoted(names.event(name)) : ' 尚未設定'}${when}`
    }

    switch (n.type) {
      case 'EventSourceNode': {
        const limit = profileFilterOf(n)
        return limit ? `${event()}；${audience(limit.segment_id, limit.is_member ? '只限' : '排除')}` : event()
      }
      case 'AudienceSourceNode':
        return `${audience(str('segment_id'), '進入受眾', '時')}，${durationText(c.debounce ?? 'P1D')}內再回來不算重新進入`
      case 'WaitForEventNode':
        return `${c.timeout ? `最多 ${durationText(c.timeout)}` : '不設時限'}，${event()}`
      case 'ConditionNode':
        // 直接讀設定：根是單一條件（API 建立的旅程）也要寫得出來
        return filterLeafCount(c.condition) ? tree(c.condition, (ref) => names.condField(ref, entry[side])) : '尚未設定條件'
      case 'SplitTestNode':
        return `${summaryOf(n, names)}：${variantsOf(n)
          .map((v, i) => `${v.label || `第 ${i + 1} 組`} ${v.weight}%`)
          .join('、')}`
      case 'SendMessageNode': {
        const type = messageTypeOf(n)
        return `${type ? `${messageTypeText(type)}，` : ''}範本 ${str('template_id') || '尚未填'}・管道 ${str('channel_id') || '尚未填'}`
      }
      default:
        return summaryOf(n, names)
    }
  }
}
