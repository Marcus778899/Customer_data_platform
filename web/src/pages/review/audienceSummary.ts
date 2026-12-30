// 審核頁節點表的句子：一段一段組出來（加粗與不拆開都看段）；受眾寫名稱與固定的版本，畫面不出現 ID
import type { Audience, JourneyNode, JourneyVersion } from '../../api/types'
import { filterLeafCount, opValueText, treeSentence } from '../../canvas/eventFilter'
import { entryEventNames, isSegLeaf, messageTypeOf, profileFilterOf, summaryOf, variantsOf, type Def } from '../../canvas/model'
import { messageTypeText } from '../../plain'
import type { Names } from '../../canvas/dictionary'
import { segmentsOf } from './audienceRefs'
import { joinSegs, NO_SHARE, readableLeaf, readableNode, shareText, type Seg, type Side } from './diffSettings'
import { DEFAULT_DEBOUNCE, durationWords } from './duration'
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

/** 版本換了、表裡寫不出新舊兩版的受眾 */
export interface Moved {
  id: string
  name: string
  from: number
  to: number
  /** false = 這次有節點直接用到它 */
  indirect: boolean
}

/** 版本換了、而沒有任何一列同時寫出新舊兩版的受眾（沒有哪個節點前後兩版都直接用到它） */
export function repinnedIndirect(
  base: Pick<JourneyVersion, 'audiences'> | null,
  current: {
    direct: ReadonlySet<string>
    both: ReadonlySet<string>
    versionOf: (id: string) => number | undefined
    nameOf: (id: string) => string | undefined
  },
): Moved[] {
  return (base?.audiences ?? []).flatMap((a) => {
    const to = current.versionOf(a.segment_id)
    if (current.both.has(a.segment_id) || to === undefined || to === a.version) return []
    return [{ id: a.segment_id, name: current.nameOf(a.segment_id) ?? a.name, from: a.version, to, indirect: !current.direct.has(a.segment_id) }]
  })
}

export type Parts = (n: JourneyNode, side: Side) => Seg[]
/** 換掉受眾寫出來的名稱或版本（只用在比對） */
export type Mask = (segmentId: string, mention: AudienceMention) => AudienceMention

/**
 * 節點表的節點說明。節點卡只有一行（summaryOf），審核者卻只看得到這張表，
 * 所以事件、條件、分組、管道都寫出來。傳入的節點要先過 cleanNode。
 */
export function audienceParts(
  journeyId: string,
  base: JourneyVersion | null,
  draft: Pick<Def, 'nodes'>,
  info: ReadonlyMap<string, Audience>,
  names: Names,
  nameOf: (segmentId: string) => string,
  mask: Mask = (_id, m) => m,
): Parts {
  const entry = { before: entryEventNames({ nodes: base?.nodes ?? [] }), after: entryEventNames(draft) }
  const mention = (id: string, side: Side): AudienceMention => {
    const old = base?.audiences?.find((a) => a.segment_id === id)
    return mask(id, { name: nameOf(id), version: side === 'before' ? old?.version : pinnedVersion(info.get(id), journeyId) })
  }

  return (node, side) => {
    const n = readableNode(node)
    const c = n.config
    const str = (key: string) => (typeof c[key] === 'string' ? (c[key] as string).trim() : '')
    const audience = (id: string, lead: string, tail = '') => {
      const m = mention(id, side)
      return `${lead}${quoted(m.name)}${tail}${versionText(m.version)}`
    }
    const tree = (w: unknown, fieldName: (ref: string) => string) =>
      treeSentence(w, (l) => {
        if (isSegLeaf(l)) return audience(typeof l.segment_id === 'string' ? l.segment_id : '', l.is_member ? '在' : '不在', '裡')
        if (l.type !== 'attribute' || !readableLeaf(l)) return undefined
        return `${quoted(fieldName(l.field))}${opValueText(l.operator, l.value)}`
      })
    const one = (text: string, keep?: boolean): Seg => ({ text, sep: '', keep })
    const list = (sep: string, ...segs: Seg[]): Seg[] => segs.map((s, i) => ({ ...s, sep: i < segs.length - 1 ? sep : '' }))
    const event = (): Seg[] => {
      const name = typeof c.event_name === 'string' ? c.event_name : ''
      const when = filterLeafCount(c.event_filter) ? [one(`條件：${tree(c.event_filter, (ref) => names.eventField(name, ref))}`)] : []
      return list('，', one(`事件${name ? quoted(names.event(name)) : ' 尚未設定'}`), ...when)
    }

    switch (n.type) {
      case 'StartNode':
        return [one('旅程從這裡開始')]
      case 'EndNode':
        return [one('旅程到這裡結束')]
      case 'GoalNode':
        return list('，', one('客戶在這裡達標'), str('goal_id') ? one(`目標 ${str('goal_id')}`, true) : one('尚未設定目標'))
      case 'EventSourceNode': {
        const limit = profileFilterOf(n)
        const out = event()
        if (!limit) return out
        out[out.length - 1].sep = '；'
        return [...out, one(audience(limit.segment_id, limit.is_member ? '只限' : '排除'))]
      }
      case 'AudienceSourceNode':
        return list(
          '，',
          one(audience(str('segment_id'), '進入受眾', '時')),
          one(`${durationWords(c.debounce ?? DEFAULT_DEBOUNCE)}內再回來不算重新進入`),
        )
      case 'WaitForEventNode':
        return list('，', one(c.timeout ? `最多 ${durationWords(c.timeout)}` : '不設時限'), ...event())
      case 'WaitDelayNode':
        return [one(`等 ${durationWords(c.duration)}`)]
      case 'ConditionNode':
        // 直接讀設定：根是單一條件（API 建立的旅程）也要寫得出來
        return [one(filterLeafCount(c.condition) ? tree(c.condition, (ref) => names.condField(ref, entry[side])) : '尚未設定條件')]
      case 'SplitTestNode': {
        const groups = variantsOf(n).map((v, i) => {
          const label = v.label || `第 ${i + 1} 組`
          const name = v.is_control && !label.includes('對照組') ? `${label}（對照組）` : label
          const share = shareText(v.weight)
          // 設計稿：「（對照組）」後面不空格
          return one(share === null ? `${name}${NO_SHARE}` : `${name}${name === label ? ' ' : ''}${share}`, true)
        })
        return [{ text: summaryOf(n, names), sep: '：' }, ...list('、', ...groups)]
      }
      case 'SendMessageNode': {
        const type = messageTypeOf(n)
        const rest = list('・', one(`範本 ${str('template_id') || '尚未填'}`, true), one(`管道 ${str('channel_id') || '尚未填'}`, true))
        return type ? [{ text: messageTypeText(type), sep: '，' }, ...rest] : rest
      }
      default:
        return [one(summaryOf(n, names))]
    }
  }
}

/** 整句：audienceParts 接起來 */
export function audienceSummarize(
  journeyId: string,
  base: JourneyVersion | null,
  draft: Pick<Def, 'nodes'>,
  info: ReadonlyMap<string, Audience>,
  names: Names,
  nameOf: (segmentId: string) => string,
): Summarize {
  const parts = audienceParts(journeyId, base, draft, info, names, nameOf)
  return (n, side) => joinSegs(parts(n, side))
}
