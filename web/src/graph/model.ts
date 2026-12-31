import { Graph, layout } from '@dagrejs/dagre'
import type { Delivery, EnrollmentStatus, JourneyVersion, NodeStat, TraceEntry } from '../api/types'
import { TERMINAL } from '../format'
import { blockedAt, cancelWhy, foldStopped, nodeTypeText } from '../plain'
import { arrange, findLoops, isTransactional, outputSpecs, TRANSACTIONAL_LABEL, variantsOf } from '../canvas/model'
import { CARD_H, CARD_H_STAT, CARD_W, cardHeight, isMany, LOOP_OUT, LOOP_RIGHT, outletY } from './card'
import { laneOf, routeKind, type Lane } from './route'

export const RANK_SEP = 32
export const NODE_SEP = 32
export const MARGIN = 16

export type Category = 'source' | 'wait' | 'branch' | 'send' | 'action' | 'end'
const CATEGORY: Record<string, [Category, string]> = {
  StartNode: ['source', '來源'],
  EventSourceNode: ['source', '來源'],
  AudienceSourceNode: ['source', '來源'],
  WaitDelayNode: ['wait', '等待'],
  WaitForEventNode: ['wait', '等待'],
  ConditionNode: ['branch', '分流'],
  SplitTestNode: ['branch', '分流'],
  MergeNode: ['branch', '分流'],
  SendMessageNode: ['send', '發送'],
  EndNode: ['end', '出口'],
  ExitNode: ['end', '出口'],
  GoalNode: ['end', '出口'],
}
export const categoryOf = (type: string): [Category, string] => CATEGORY[type] ?? ['action', '動作']

/** 文字版節點清單用的簡短類型說明 */
const TYPE_NOTE: Record<string, string> = { EventSourceNode: '事件來源', AudienceSourceNode: '受眾來源', SendMessageNode: '發送' }

export type NodeState = 'visited' | 'current' | 'cancelled' | 'unsent' | 'stopped' | 'failed' | 'unvisited' | 'plain'

export interface FlowNodeData extends Record<string, unknown> {
  name: string
  type: string
  /** 類型白話名（顯示用；type 保留程式名供比對） */
  typeText?: string
  category: Category
  categoryLabel: string
  /** 交易通知節點 */
  txn?: boolean
  state: NodeState
  /** 軌跡：這個節點被經過幾次（>= 2 才標示） */
  passes?: number
  /** 軌跡：目前位置是第幾次進入 */
  visit?: number
  /** 已取消節點的取消原因白話（旅程被停止／客戶中途結束）；沒有原因不填 */
  cancelNote?: string
  /** 節點統計（旅程頁）；沒有 = 不顯示人數 */
  stat?: { entered: number; current: number }
  /** 5 組以上的 A/B 分流：組名寫進卡片，y 是該組出口相對卡片上緣的位置 */
  rows?: { port: string; label: string; weight: number; y: number }[]
}
export interface PlacedNode {
  id: string
  x: number
  y: number
  /** 這張卡的實際高度 */
  h: number
  data: FlowNodeData
}
export interface PlacedEdge {
  id: string
  source: string
  /** 來源出口 */
  port: string
  target: string
  taken: boolean
  /** 有軌跡且這條線沒走過 */
  skipped: boolean
  /** 真的會回到前面（不是「目標在左邊」） */
  back: boolean
  lane: Lane
}
export interface GraphModel {
  nodes: PlacedNode[]
  edges: PlacedEdge[]
  width: number
  height: number
  /** 一般卡片高：有統計或軌跡 144，其餘 120（5 組以上的 A/B 分流另看各節點的 h） */
  cardH: number
  /** 文字版節點清單（依連線順序） */
  textOrder: string[]
}

type End = { state: 'cancelled' | 'unsent' | 'stopped' | 'failed'; note?: string }

export interface TraceOverlay {
  visited: ReadonlySet<string>
  current: string | null
  taken: ReadonlySet<string>
  /** 各節點在軌跡裡出現的次數 */
  passes?: ReadonlyMap<string, number>
  /** 目前位置是第幾次進入（journey-engine §4.5 visit） */
  currentVisit?: number
  /** 該節點最後一次經過的特殊結局（已取消、未發送、已中止、發生問題）；沒有的節點是一般的已經過 */
  ends?: ReadonlyMap<string, End>
}

/** outputs 缺漏或為 null（舊資料、終端節點）視為空物件 */
export const outsOf = (n: { outputs?: unknown } | null | undefined): Record<string, string> =>
  n && typeof n.outputs === 'object' && n.outputs !== null ? (n.outputs as Record<string, string>) : {}

export const edgeId = (source: string, port: string) => `${source}:${port}`

/** 軌跡與定義對不上（node_id 不在定義裡）→ null，呼叫端退回逐步紀錄（journey-engine §4.5，不推測） */
export function deriveOverlay(
  def: JourneyVersion,
  trace: TraceEntry[],
  status: EnrollmentStatus,
  deliveries: readonly Delivery[] = [],
): TraceOverlay | null {
  const byId = new Map(def.nodes.map((n) => [n.id, n]))
  if (trace.some((t) => !byId.has(t.node_id))) return null
  const folded = foldStopped(trace, status)
  trace = folded.trace
  const visited = new Set(trace.map((t) => t.node_id))
  const taken = new Set<string>()
  if (trace.length > 0 && byId.has(def.entry_node)) {
    visited.add(def.entry_node)
    for (const [port, target] of Object.entries(outsOf(byId.get(def.entry_node)))) {
      if (target === trace[0].node_id) taken.add(edgeId(def.entry_node, port))
    }
  }
  trace.forEach((t, i) => {
    if (t.out_port === null) return
    const outs = outsOf(byId.get(t.node_id))
    // 沒接「被略過時」就走「送出後」那一條（journeys.md §4.4）
    const port = t.out_port === 'skipped' && outs.skipped === undefined ? 'sent' : t.out_port
    const target = outs[port]
    if (target !== undefined && trace[i + 1]?.node_id === target) taken.add(edgeId(t.node_id, port))
  })
  let current: string | null = null
  if (!TERMINAL.has(status)) {
    const open = [...trace].reverse().find((t) => t.exited_at === null)
    current = open?.node_id ?? null
  }
  const passes = new Map<string, number>()
  for (const t of trace) passes.set(t.node_id, (passes.get(t.node_id) ?? 0) + 1)
  // 各節點最後一次經過的結局：停下的那一步（FAILED／ABORTED）優先，其次被取消的發送步驟
  const stopAt = folded.stopAt
  const ends = new Map<string, End>()
  for (const t of trace) {
    ends.delete(t.node_id)
    if (t === stopAt) {
      ends.set(t.node_id, { state: status === 'FAILED' ? 'failed' : 'stopped' })
      continue
    }
    const first = t.node_type === 'SendMessageNode' ? deliveries.find((x) => x.trace_seq === t.seq) : undefined
    if (first?.status === 'CANCELLED') ends.set(t.node_id, { state: 'cancelled', note: cancelWhy(first.cancel_reason) || undefined })
    else if (blockedAt(t, first)) ends.set(t.node_id, { state: 'unsent', note: '客戶在封鎖名單上' })
  }
  return { visited, current, taken, passes, currentVisit: current ? (passes.get(current) ?? 1) : 1, ends }
}

/** 位在迴圈裡的節點（能沿出口走回自己） */
export function loopNodeIds(def: JourneyVersion): Set<string> {
  const byId = new Map(def.nodes.map((n) => [n.id, n]))
  const out = new Set<string>()
  for (const n of def.nodes) {
    const seen = new Set<string>()
    const stack = Object.values(outsOf(n))
    while (stack.length) {
      const id = stack.pop()!
      if (id === n.id) {
        out.add(n.id)
        break
      }
      if (seen.has(id) || !byId.has(id)) continue
      seen.add(id)
      stack.push(...Object.values(outsOf(byId.get(id))))
    }
  }
  return out
}

export function buildModel(def: JourneyVersion, overlay: TraceOverlay | null, stats?: readonly NodeStat[]): GraphModel {
  const cardH = overlay || stats ? CARD_H_STAT : CARD_H
  const statById = new Map((stats ?? []).map((x) => [x.node_id, x]))
  const ids = new Set(def.nodes.map((n) => n.id))
  const g = new Graph()
  g.setGraph({ rankdir: 'LR', nodesep: NODE_SEP, ranksep: RANK_SEP, marginx: MARGIN, marginy: MARGIN, acyclicer: 'greedy' })
  g.setDefaultEdgeLabel(() => ({}))
  // 5 組以上的 A/B 分流：比一般卡高；軌跡次數那行字只有需要時才另留一列
  const rowsById = new Map<string, FlowNodeData['rows']>()
  for (const n of def.nodes) {
    if (n.type !== 'SplitTestNode') continue
    const variants = variantsOf(n)
    if (!isMany(variants.length)) continue
    rowsById.set(n.id, outputSpecs(n).map((s, i) => ({ port: s.port, label: s.label, weight: variants[i].weight, y: outletY(i, variants.length) })))
  }
  const heightOf = (id: string) => {
    const rows = rowsById.get(id)
    if (!rows) return cardH
    if (statById.has(id)) return cardHeight(rows.length, true)
    const note = (overlay?.passes?.get(id) ?? 0) >= 2 || !!overlay?.ends?.get(id)?.note
    return cardHeight(rows.length, note && 'note')
  }
  for (const n of def.nodes) g.setNode(n.id, { width: CARD_W, height: heightOf(n.id) })
  const rawEdges: { id: string; source: string; port: string; target: string }[] = []
  for (const n of def.nodes) {
    // 出口順序固定，outputs 的鍵順序不影響排版
    const order = outputSpecs(n).map((s) => s.port)
    for (const [port, target] of Object.entries(outsOf(n)).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))) {
      if (!ids.has(target)) continue
      rawEdges.push({ id: edgeId(n.id, port), source: n.id, port, target })
      g.setEdge(n.id, target)
    }
  }
  layout(g)

  // 座標：layout 有列的用 layout（左上角），沒列的用 dagre（中心點換左上角）
  const saved = def.layout?.nodes ?? {}
  const pos = new Map<string, { x: number; y: number }>()
  for (const n of def.nodes) {
    const s = saved[n.id]
    if (s && Number.isFinite(s.x) && Number.isFinite(s.y)) pos.set(n.id, { x: s.x, y: s.y })
    else {
      const p = g.node(n.id)
      pos.set(n.id, { x: p.x - CARD_W / 2, y: p.y - heightOf(n.id) / 2 })
    }
  }

  // 已存版面遇到高卡片：同編輯畫布的規則調整
  for (const [id, p] of Object.entries(arrange(def, Object.fromEntries(pos), heightOf, cardH))) pos.set(id, p)

  // 畫布存的位置是照 120 高的卡片排的：卡片較高時照比例上下拉開（先減、再乘、再取整數），左右不變
  const hasSaved = def.nodes.some((n) => Number.isFinite(saved[n.id]?.x) && Number.isFinite(saved[n.id]?.y))
  if (hasSaved) {
    const top = Math.min(...[...pos.values()].map((p) => p.y))
    for (const [id, p] of pos) pos.set(id, { x: p.x, y: Math.round(((p.y - top) * (cardH + NODE_SEP)) / (CARD_H + NODE_SEP)) })
  }

  // 有不是往右的線就要留邊讓線走到卡片外面；往左的迴圈另外加底部
  const lane = laneOf(findLoops(def))
  const kinds = rawEdges.map((e) => ({ kind: routeKind(pos.get(e.source)!, pos.get(e.target)!), lane: lane(e.source, e.target) }))
  const detour = kinds.some((k) => k.kind !== 'forward')
  const marginLeft = detour ? LOOP_OUT + 4 : MARGIN
  const marginRight = detour ? LOOP_RIGHT + 8 : MARGIN
  const marginBottom = kinds.some((k) => k.kind === 'back' && k.lane === 'loop') ? LOOP_OUT + 24 : MARGIN * 2

  // 正規化：畫布存的位置可能是負座標或離原點很遠，整體平移到左上角留邊距（只平移不變形）
  if (pos.size > 0) {
    const minX = Math.min(...[...pos.values()].map((p) => p.x))
    const minY = Math.min(...[...pos.values()].map((p) => p.y))
    for (const [id, p] of pos) pos.set(id, { x: p.x - minX + marginLeft, y: p.y - minY + MARGIN })
  }

  const nodes: PlacedNode[] = def.nodes.map((n) => {
    const txn = isTransactional(n)
    const [category, plainLabel] = categoryOf(n.type)
    const categoryLabel = txn ? TRANSACTIONAL_LABEL : plainLabel
    let state: NodeState = 'plain'
    const end = overlay?.ends?.get(n.id)
    if (overlay) state = end && end.state !== 'cancelled' && end.state !== 'unsent' ? end.state : overlay.current === n.id ? 'current' : end ? end.state : overlay.visited.has(n.id) ? 'visited' : 'unvisited'
    // 交易通知的卡片不再寫「發送訊息」那一行（類別字已經寫了）
    const typeText = txn ? '' : nodeTypeText(n.type)
    const data: FlowNodeData = { name: n.name ?? (txn ? TRANSACTIONAL_LABEL : nodeTypeText(n.type)), type: n.type, typeText, category, categoryLabel, state }
    if (txn) data.txn = true
    const passes = overlay?.passes?.get(n.id) ?? 0
    if ((state === 'cancelled' || state === 'unsent') && end?.note) data.cancelNote = end.note
    if (passes >= 2) data.passes = passes
    if (state === 'current' && (overlay?.currentVisit ?? 1) >= 2) data.visit = overlay!.currentVisit
    const st = statById.get(n.id)
    if (st) data.stat = { entered: st.entered, current: st.current }
    data.rows = rowsById.get(n.id)
    return { id: n.id, ...pos.get(n.id)!, h: heightOf(n.id), data }
  })
  const edges: PlacedEdge[] = rawEdges.map((e, i) => ({
    ...e,
    taken: overlay?.taken.has(e.id) ?? false,
    skipped: overlay !== null && !overlay.taken.has(e.id),
    back: kinds[i].lane === 'loop',
    lane: kinds[i].lane,
  }))
  const width = Math.max(...nodes.map((n) => n.x + CARD_W), 0) + marginRight
  const height = Math.max(...nodes.map((n) => n.y + n.h), 0) + marginBottom
  return { nodes, edges, width, height, cardH, textOrder: textOrder(def) }
}

function textOrder(def: JourneyVersion): string[] {
  const byId = new Map(def.nodes.map((n) => [n.id, n]))
  const seen = new Set<string>()
  const out: string[] = []
  const queue = [def.entry_node, ...def.nodes.map((n) => n.id)]
  while (queue.length) {
    const id = queue.shift()!
    const n = byId.get(id)
    if (!n || seen.has(id)) continue
    seen.add(id)
    const note = isTransactional(n) ? TRANSACTIONAL_LABEL : TYPE_NOTE[n.type]
    out.push(`${n.name ?? (n.type === 'AudienceSourceNode' ? nodeTypeText(n.type) : n.type)}${note ? `（${note}）` : ''}`)
    queue.unshift(...Object.values(outsOf(n)))
  }
  return out
}
