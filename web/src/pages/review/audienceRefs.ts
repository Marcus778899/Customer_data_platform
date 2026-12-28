// 草稿／版本裡用到哪些受眾（受眾入口、事件限定受眾、條件節點）
import type { JourneyNode } from '../../api/types'

export interface EntryRef {
  nodeId: string
  segmentId: string
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')

export const audienceEntries = (nodes: readonly JourneyNode[] | undefined): EntryRef[] =>
  (nodes ?? []).flatMap((n) => {
    const segmentId = n.type === 'AudienceSourceNode' ? str(n.config.segment_id) : ''
    return segmentId ? [{ nodeId: n.id, segmentId }] : []
  })

/** 一個節點設定引用的受眾 id（不重複） */
export function segmentsOf(n: JourneyNode): string[] {
  const out = new Set<string>()
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') {
      const id = str((v as { segment_id?: unknown }).segment_id)
      if (id) out.add(id)
      Object.values(v).forEach(walk)
    }
  }
  walk(n.config)
  return [...out]
}
