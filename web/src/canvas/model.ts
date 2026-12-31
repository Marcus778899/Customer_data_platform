// 畫布編輯的純邏輯：節點型別表、預設值、連線、排版、迴圈偵測、Duration、條件樹。
// 契約：docs/contracts/journeys.md §3（節點 id 規則）、§4（節點與條件）；spec 03 §4。
import { Graph, layout as dagreLayout } from '@dagrejs/dagre'
import type { DraftDefinition, DraftLayout, JourneyNode, SegmentCondition } from '../api/types'
import type { MessageType } from '../api/types'
import { CARD_H, CARD_W, cardHeight } from '../graph/card'
import { pushDown } from '../graph/settle'
import type { Names } from './dictionary'
import { cardFilterSummary, filterLeafCount, keyLabel } from './eventFilter'

export type Def = DraftDefinition
export type DefNode = JourneyNode
export type Layout = DraftLayout

export { CARD_H, CARD_W }
const GAP_X = 72
const GAP_Y = 32

export type Category = 'source' | 'wait' | 'branch' | 'send' | 'end'

export interface OutputSpec {
  port: string
  label: string
  /** 沒連線不算錯誤的出口 */
  optional?: boolean
}

interface NodeMeta {
  label: string
  category: Category
  categoryLabel: string
  idPrefix: string
}

export const NODE_META: Record<string, NodeMeta> = {
  StartNode: { label: '開始', category: 'source', categoryLabel: '來源', idPrefix: 'start' },
  EventSourceNode: { label: '進入條件', category: 'source', categoryLabel: '來源', idPrefix: 'src' },
  AudienceSourceNode: { label: '進入條件', category: 'source', categoryLabel: '來源', idPrefix: 'aud' },
  SendMessageNode: { label: '訊息', category: 'send', categoryLabel: '發送', idPrefix: 'send' },
  WaitDelayNode: { label: '等待', category: 'wait', categoryLabel: '等待', idPrefix: 'wait' },
  WaitForEventNode: { label: '等事件', category: 'wait', categoryLabel: '等待', idPrefix: 'wait_event' },
  ConditionNode: { label: '條件', category: 'branch', categoryLabel: '分流', idPrefix: 'cond' },
  SplitTestNode: { label: 'A/B 分流', category: 'branch', categoryLabel: '分流', idPrefix: 'split' },
  MergeNode: { label: '合流', category: 'branch', categoryLabel: '分流', idPrefix: 'merge' },
  GoalNode: { label: '達標', category: 'end', categoryLabel: '出口', idPrefix: 'goal' },
  ExitNode: { label: '退出', category: 'end', categoryLabel: '出口', idPrefix: 'exit' },
  EndNode: { label: '結束', category: 'end', categoryLabel: '出口', idPrefix: 'end' },
}

/** 節點庫的分組與每項一句白話說明（docs/ui/canvas-interaction.md §1：發送、等待、分支、結果） */
export const PALETTE: { group: string; items: { type: string; hint: string }[] }[] = [
  { group: '發送', items: [{ type: 'SendMessageNode', hint: '傳一則訊息給客戶' }] },
  {
    group: '等待',
    items: [
      { type: 'WaitDelayNode', hint: '等一段時間再往下走' },
      { type: 'WaitForEventNode', hint: '等客戶做某件事，等不到就逾時' },
    ],
  },
  {
    group: '分支',
    items: [
      { type: 'ConditionNode', hint: '依客戶資料或受眾分成「是」「否」' },
      { type: 'SplitTestNode', hint: '把客戶隨機分到不同組' },
      { type: 'MergeNode', hint: '讓不同路線回到同一步' },
    ],
  },
  {
    group: '結果',
    items: [
      { type: 'GoalNode', hint: '客戶達成目標' },
      { type: 'ExitNode', hint: '客戶中途離開旅程' },
      { type: 'EndNode', hint: '旅程到這裡結束' },
    ],
  },
]

/** 節點庫項目拖進畫布時 dataTransfer 的類型 */
export const NODE_MIME = 'application/x-cdp-node-type'

export const typeLabel = (type: string) => NODE_META[type]?.label ?? type
export const categoryOf = (type: string): { category: Category; label: string } => {
  const m = NODE_META[type]
  return m ? { category: m.category, label: m.categoryLabel } : { category: 'source', label: '節點' }
}

export const displayName = (n: DefNode) => (n.name && n.name.trim() ? n.name : typeLabel(n.type))

// ---------- Duration（PT30M／PT2H／P1D） ----------
export type DurationUnit = 'M' | 'H' | 'D'
export const UNIT_LABEL: Record<DurationUnit, string> = { M: '分鐘', H: '小時', D: '天' }

export function parseDuration(v: unknown): { amount: number; unit: DurationUnit } | null {
  if (typeof v !== 'string') return null
  let m = /^PT(\d+)M$/.exec(v)
  if (m) return { amount: Number(m[1]), unit: 'M' }
  m = /^PT(\d+)H$/.exec(v)
  if (m) return { amount: Number(m[1]), unit: 'H' }
  m = /^P(\d+)D$/.exec(v)
  if (m) return { amount: Number(m[1]), unit: 'D' }
  return null
}
export function buildDuration(amount: number, unit: DurationUnit): string {
  return unit === 'D' ? `P${amount}D` : `PT${amount}${unit}`
}
export function durationText(v: unknown): string {
  const d = parseDuration(v)
  return d ? `${d.amount} ${UNIT_LABEL[d.unit]}` : typeof v === 'string' && v ? v : '未設定'
}

// ---------- 條件樹（journeys.md §4） ----------
export interface CondLeaf {
  type: 'attribute'
  field: string
  operator: string
  value?: unknown
}
export interface CondGroup {
  op: 'AND' | 'OR' | 'NOT'
  children: Cond[]
}
/** 受眾葉節點（journeys.md §4.2） */
export type SegLeaf = SegmentCondition
export type Leaf = CondLeaf | SegLeaf
export type Cond = Leaf | CondGroup
export const isGroup = (c: Cond): c is CondGroup => 'op' in c
export const isSegLeaf = (c: unknown): c is SegLeaf => typeof c === 'object' && c !== null && !('op' in c) && (c as { type?: unknown }).type === 'segment'

/** 進入節點（沒有入口、不能被連線指向、不能刪除）；StartNode 另外處理 */
export const isEntry = (type: string) => type === 'EventSourceNode' || type === 'AudienceSourceNode'
/** 事件入口的限定受眾（journeys.md §4.2）；沒有回 undefined */
export const profileFilterOf = (n: DefNode): SegLeaf | undefined => (isSegLeaf(n.config.profile_filter) ? n.config.profile_filter : undefined)

/** 常見欄位的白話名（設計稿 ed-condition）；沒有對照的欄位顯示原代碼 */
const FIELD_LABEL: Record<string, string> = {
  tier: '會員等級',
  city: '居住城市',
  'trigger.properties.cart_total': '購物車金額',
}
export const fieldLabel = (code: string): string => FIELD_LABEL[code] ?? code
export const eventFieldLabel = (key: string): string => FIELD_LABEL[`trigger.properties.${key}`] ?? keyLabel(key)

export const MAX_COND_DEPTH = 5

export function condOf(node: DefNode): CondGroup {
  const c = node.config.condition
  return c && typeof c === 'object' && 'op' in c ? (c as CondGroup) : { op: 'AND', children: [] }
}

export function condValueText(v: unknown): string {
  if (Array.isArray(v)) return v.join(',')
  return v === undefined || v === null ? '' : String(v)
}

// ---------- 節點出口 ----------
export function outputSpecs(n: DefNode): OutputSpec[] {
  switch (n.type) {
    case 'StartNode':
      return [{ port: 'next', label: '開始後' }]
    case 'EventSourceNode':
    case 'AudienceSourceNode':
      return [{ port: 'next', label: '進入後' }]
    case 'WaitDelayNode':
      return [{ port: 'next', label: '等完之後' }]
    case 'WaitForEventNode':
      return n.config.timeout === null || n.config.timeout === undefined
        ? [{ port: 'occurred', label: '事件發生時' }]
        : [
            { port: 'occurred', label: '事件發生時' },
            { port: 'timeout', label: '逾時沒等到' },
          ]
    case 'ConditionNode':
      return [
        { port: 'yes', label: '是' },
        { port: 'no', label: '否' },
      ]
    case 'SendMessageNode':
      return [
        { port: 'sent', label: '送出後' },
        { port: 'skipped', label: '被略過時（選填）', optional: true },
      ]
    case 'SplitTestNode':
      return variantsOf(n).map((v, i) => ({ port: v.port, label: v.label || `第 ${i + 1} 組` }))
    case 'MergeNode':
      return [{ port: 'next', label: '會合後' }]
    default:
      return []
  }
}

/** 發送節點的訊息類型（journeys.md §4.4）：省略或 null = 行銷；不認得的值回 null */
export function messageTypeOf(n: { config?: Record<string, unknown> | null }): MessageType | null {
  const v = n.config?.message_type ?? 'MARKETING'
  return v === 'MARKETING' || v === 'TRANSACTIONAL' ? v : null
}
export const isTransactional = (n: { type: string; config?: Record<string, unknown> | null }) =>
  n.type === 'SendMessageNode' && messageTypeOf(n) === 'TRANSACTIONAL'
export const TRANSACTIONAL_LABEL = '交易通知'

/** outputs 的值可能是陣列（StartNode.next，契約 journey-engine §3.1）；取第一個目標 */
export function targetsOf(n: DefNode): { port: string; target: string }[] {
  const out: { port: string; target: string }[] = []
  for (const [port, v] of Object.entries(n.outputs ?? {})) {
    const t = Array.isArray(v) ? v[0] : v
    if (typeof t === 'string' && t) out.push({ port, target: t })
  }
  return out
}
/** 照出口順序的連線：outputs 的鍵順序（存進 JSONB 會重排）不可影響排版 */
export function targetsInOrder(n: DefNode): { port: string; target: string }[] {
  const order = outputSpecs(n).map((s) => s.port)
  return targetsOf(n).sort((a, b) => order.indexOf(a.port) - order.indexOf(b.port))
}
export const targetOfPort = (n: DefNode, port: string): string =>
  targetsOf(n).find((t) => t.port === port)?.target ?? ''

/** 出口名稱（括號後的補充說明不算）：是、否、送出後… */
export const portName = (s: OutputSpec): string => s.label.split('（')[0]

/** 還沒接的必填出口（選填出口不算） */
export const freePorts = (n: DefNode): OutputSpec[] => outputSpecs(n).filter((s) => !s.optional && !targetOfPort(n, s.port))

/** 整張圖還沒接下一步的必填出口數 */
export const freePortCount = (def: Def): number => def.nodes.reduce((sum, n) => sum + freePorts(n).length, 0)

/** 可以被連線指向的節點：不含開始與進入條件 */
export const canTarget = (n: DefNode | undefined): boolean => !!n && n.type !== 'StartNode' && !isEntry(n.type)

/** 把 source 的 port 接到 target；不合法（自己、進入條件、沒有這個出口、節點不存在）回傳 null */
export function connect(def: Def, source: string, port: string, target: string): Def | null {
  const from = def.nodes.find((n) => n.id === source)
  const to = def.nodes.find((n) => n.id === target)
  if (!from || !canTarget(to) || source === target || !outputSpecs(from).some((s) => s.port === port)) return null
  return updateNode(def, source, (n) => setOutput(n, port, target))
}

export interface Variant {
  port: string
  label: string
  weight: number
  is_control?: boolean
}
export function variantsOf(n: DefNode): Variant[] {
  const v = n.config.variants
  // 只略過不是物件的（null、純文字）。缺出口名的照樣列出：濾掉的話，改別組再儲存就把它刪了
  return Array.isArray(v) ? (v as Variant[]).filter((x) => typeof x === 'object' && x !== null) : []
}

/** 有出口名才知道走哪一條（旅程進度的「接下來」用它決定要不要停） */
export const isVariant = (v: unknown): v is Variant => typeof (v as Variant | null)?.port === 'string'

// ---------- 建立與修改 ----------
export const ID_RE = /^[a-z][a-z0-9_]*$/

export function newId(def: Def, type: string): string {
  const prefix = NODE_META[type]?.idPrefix ?? 'node'
  const used = new Set(def.nodes.map((n) => n.id))
  for (let i = 1; ; i++) {
    const id = `${prefix}_${i}`
    if (!used.has(id)) return id
  }
}

function defaultName(def: Def, type: string): string {
  const label = typeLabel(type)
  const names = new Set(def.nodes.map((n) => n.name))
  for (let i = def.nodes.filter((n) => n.type === type).length + 1; ; i++) {
    const name = `${label} ${i}`
    if (!names.has(name)) return name
  }
}

export function defaultConfig(type: string): Record<string, unknown> {
  switch (type) {
    case 'EventSourceNode':
      return { event_name: '' }
    case 'AudienceSourceNode':
      return { segment_id: '', mode: 'ON_ENTER', debounce: 'P1D' }
    case 'SendMessageNode':
      return { channel_id: '', template_id: '' }
    case 'WaitDelayNode':
      return { duration: 'PT1H' }
    case 'WaitForEventNode':
      return { event_name: '', timeout: 'P1D' }
    case 'ConditionNode':
      return { condition: { op: 'AND', children: [] } }
    case 'SplitTestNode':
      return {
        variants: [
          { port: 'v1', label: '對照組', weight: 50, is_control: true },
          { port: 'v2', label: '實驗組', weight: 50 },
        ],
        assignment_seed: 'STABLE',
      }
    case 'GoalNode':
      return { goal_id: '' }
    case 'ExitNode':
      return { reason: '' }
    default:
      return {}
  }
}

export function makeNode(def: Def, type: string): DefNode {
  return { id: newId(def, type), type, name: defaultName(def, type), config: defaultConfig(type), outputs: {} }
}

export const updateNode = (def: Def, id: string, fn: (n: DefNode) => DefNode): Def => ({
  ...def,
  nodes: def.nodes.map((n) => (n.id === id ? fn(n) : n)),
})

export function setOutput(n: DefNode, port: string, target: string): DefNode {
  const outputs = { ...n.outputs }
  if (target) outputs[port] = target
  else delete outputs[port]
  return { ...n, outputs }
}

/** 刪除節點與指向它的所有連線 */
export function removeNode(def: Def, id: string): Def {
  return {
    ...def,
    nodes: def.nodes
      .filter((n) => n.id !== id)
      .map((n) => {
        const outputs: Record<string, string> = {}
        for (const [port, v] of Object.entries(n.outputs ?? {})) {
          if (Array.isArray(v)) {
            const rest = (v as string[]).filter((t) => t !== id)
            if (rest.length) (outputs as Record<string, unknown>)[port] = rest
          } else if (v !== id) outputs[port] = v
        }
        return { ...n, outputs }
      }),
  }
}

export const incomingOf = (def: Def, id: string): DefNode[] =>
  def.nodes.filter((n) => targetsOf(n).some((t) => t.target === id))

/** 可當連線目標的節點：不含開始與進入條件（它們不接收連線） */
export const linkTargets = (def: Def, selfId: string): DefNode[] =>
  def.nodes.filter((n) => n.id !== selfId && canTarget(n))

export const hasEntry = (def: Def) => def.nodes.some((n) => isEntry(n.type))
export const hasAudienceEntry = (def: Def) => def.nodes.some((n) => n.type === 'AudienceSourceNode')
/** 進入事件名稱（可能多個入口） */
export const entryEventNames = (def: Pick<Def, 'nodes'>): string[] =>
  def.nodes.flatMap((n) => {
    const e = n.type === 'EventSourceNode' ? n.config.event_name : ''
    return typeof e === 'string' && e ? [e] : []
  })

/** 受眾名稱（畫面不出現 ID）：查不到用「指定的受眾」 */
export const audienceLabel = (id: string, names?: Names) => names?.audience(id) ?? '指定的受眾'
const segmentText = (s: SegLeaf, names: Names | undefined, lead: string) => (s.segment_id ? `${lead}「${audienceLabel(s.segment_id, names)}」` : '尚未選受眾')

/** 節點卡摘要；names 省略時顯示代碼 */
export function summaryOf(n: DefNode, names?: Names): string {
  const c = n.config
  const event = typeof c.event_name === 'string' ? c.event_name : ''
  const eventText = (empty: string) => (event.trim() ? (names?.event(event) ?? event) : empty)
  const fieldName = names && ((field: string) => names.eventField(event, field))
  const s = (v: unknown, empty: string) => (typeof v === 'string' && v.trim() ? v : empty)
  switch (n.type) {
    case 'EventSourceNode': {
      const limit = profileFilterOf(n)
      if (limit) {
        const k = filterLeafCount(c.event_filter)
        return k ? `符合 ${k + 1} 項條件` : segmentText(limit, names, limit.is_member ? '只限' : '排除')
      }
      return cardFilterSummary('source', c.event_filter, '', fieldName) ?? `事件 ${eventText('尚未設定')}`
    }
    case 'AudienceSourceNode':
      return '進入這個受眾時'
    case 'SendMessageNode':
      return `範本 ${s(c.template_id, '尚未填')}`
    case 'WaitDelayNode':
      return `等 ${durationText(c.duration)}`
    case 'WaitForEventNode': {
      const f = cardFilterSummary('wait', c.event_filter, c.timeout ? durationText(c.timeout) : '不設時限', fieldName)
      if (f) return f
      // 等待上限放最前面：事件名稱很長被單行截斷時，上限仍在截斷點之前
      return `${c.timeout ? `最多 ${durationText(c.timeout)}` : '不設時限'}，事件 ${eventText('尚未設定')}`
    }
    case 'ConditionNode': {
      const only = onlySegment(condOf(n))
      if (only?.segment_id) return `${only.is_member ? '在' : '不在'}「${audienceLabel(only.segment_id, names)}」裡`
      const k = countLeaves(condOf(n))
      return k ? `${k} 個條件` : '尚未設定條件'
    }
    case 'SplitTestNode':
      return `${variantsOf(n).length} 組`
    case 'MergeNode':
      return '兩條路在此會合'
    case 'GoalNode':
      return s(c.goal_id, '尚未設定目標')
    case 'ExitNode':
      return s(c.reason, '尚未填原因')
    default:
      return ''
  }
}
/** 整個條件只有一個受眾判斷（沒有 NOT 包著）時回傳它 */
export function onlySegment(c: Cond): SegLeaf | null {
  if (isSegLeaf(c)) return c
  return isGroup(c) && c.op !== 'NOT' && c.children.length === 1 ? onlySegment(c.children[0]) : null
}
function countLeaves(c: Cond): number {
  return isGroup(c) ? c.children.reduce((n, x) => n + countLeaves(x), 0) : 1
}

// ---------- 排版 ----------
/** 節點卡高度：只有 5 組以上的 A/B 分流比一般卡高 */
export const heightOf = (n: DefNode): number => cardHeight(outputSpecs(n).length)
export type Heights = Readonly<Record<string, number>>
export const cardHeights = (def: Def): Heights => Object.fromEntries(def.nodes.map((n) => [n.id, heightOf(n)]))

/** 缺座標的節點用 dagre 由左到右排版補上，已有的沿用；高卡片會蓋到別張時再調整（arrange） */
export function fillLayout(def: Def, layout: Layout | null): Layout {
  const have = layout?.nodes ?? {}
  const nodes: Layout['nodes'] = {}
  const missing = def.nodes.filter((n) => !have[n.id])
  if (missing.length > 0) {
    const all = layoutAll(def)
    for (const n of missing) nodes[n.id] = all.nodes[n.id]
  }
  for (const n of def.nodes) if (have[n.id]) nodes[n.id] = have[n.id]
  const heights = cardHeights(def)
  return { nodes: arrange(def, nodes, (id) => heights[id], CARD_H) }
}

/**
 * 已存座標配上目前的卡片高度（編輯畫布與唯讀圖共用）。有比一般高的卡時：
 * 卡片一律一般高時排出的自動版面（改版前存的、沒手動拖過）整張重排；手動版面只把被蓋住的卡往下讓。
 */
export function arrange(def: Def, nodes: Layout['nodes'], heightOf: (id: string) => number, base: number): Layout['nodes'] {
  if (!def.nodes.some((n) => heightOf(n.id) > base)) return nodes
  const untouched = samePositions(def, nodes, layoutAll(def, () => CARD_H).nodes)
  return pushDown(untouched ? layoutAll(def).nodes : nodes, heightOf, base, GAP_Y)
}

/** 全部節點重新分層排版（dagre 由左到右；F-3、F-11） */
export function layoutAll(def: Def, height: (n: DefNode) => number = heightOf): Layout {
  const g = new Graph()
  g.setGraph({ rankdir: 'LR', nodesep: GAP_Y, ranksep: GAP_X, marginx: 0, marginy: 0, acyclicer: 'greedy' })
  g.setDefaultEdgeLabel(() => ({}))
  const ids = new Set(def.nodes.map((n) => n.id))
  for (const n of def.nodes) g.setNode(n.id, { width: CARD_W, height: height(n) })
  for (const n of def.nodes) for (const t of targetsInOrder(n)) if (ids.has(t.target)) g.setEdge(n.id, t.target)
  dagreLayout(g)
  const nodes: Layout['nodes'] = {}
  for (const n of def.nodes) {
    const p = g.node(n.id)
    nodes[n.id] = { x: Math.round(p.x - CARD_W / 2), y: Math.round(p.y - height(n) / 2) }
  }
  return { nodes }
}

/** 目前座標與自動排版一致 = 使用者沒手動拖過，改接線時可以整張重排 */
export function isAutoLayout(def: Def, layout: Layout): boolean {
  return samePositions(def, layout.nodes, layoutAll(def).nodes)
}

const samePositions = (def: Def, a: Layout['nodes'], b: Layout['nodes']) =>
  def.nodes.every((n) => !!a[n.id] && a[n.id].x === b[n.id].x && a[n.id].y === b[n.id].y)

/** 節點、連線與卡片高度的組成；變了才需要重新排版（改名、改設定不算） */
export function topologyKey(def: Def): string {
  return def.nodes
    .map((n) => `${n.id}${heightOf(n) > CARD_H ? `^${heightOf(n)}` : ''}>${targetsOf(n).map((t) => `${t.port}:${t.target}`).join(',')}`)
    .join('|')
}

/** 在 (x, y) 放一張新卡（一般高度）會不會碰到既有的卡；heights 給比一般高的卡 */
const occupied = (layout: Layout, existing: string[], x: number, y: number, heights: Heights) =>
  existing.some((id) => {
    const p = layout.nodes[id]
    return !!p && Math.abs(p.x - x) < CARD_W + 8 && y < p.y + (heights[id] ?? CARD_H) + 8 && p.y < y + CARD_H + 8
  })

/** 新節點放在錨點右側，被占用就往下推 */
export function placeNew(layout: Layout, anchorId: string | null, existing: string[], heights: Heights = {}): { x: number; y: number } {
  const anchor = (anchorId && layout.nodes[anchorId]) || existing.map((id) => layout.nodes[id]).filter(Boolean).at(-1)
  let x = anchor ? anchor.x + CARD_W + GAP_X : 0
  let y = anchor ? anchor.y : 0
  for (let i = 0; occupied(layout, existing, x, y, heights) && i < 200; i++) y += CARD_H + GAP_Y
  if (!Number.isFinite(x)) x = 0
  return { x, y }
}

/** 放在指定座標（卡片左上角）；與其他卡重疊就往下挪 */
export function nudgeFree(layout: Layout, existing: string[], at: { x: number; y: number }, heights: Heights = {}): { x: number; y: number } {
  let y = at.y
  for (let i = 0; occupied(layout, existing, at.x, y, heights) && i < 200; i++) y += CARD_H + GAP_Y
  return { x: at.x, y }
}

// ---------- 迴圈（D-050：不限圈數，只提醒） ----------
export interface LoopInfo {
  /** 回邊：from 會回到 to */
  from: string
  to: string
}
/** 從入口深度優先找出回邊；沒有迴圈回傳空陣列 */
export function findLoops(def: Def): LoopInfo[] {
  const byId = new Map(def.nodes.map((n) => [n.id, n]))
  const state = new Map<string, 1 | 2>()
  const loops: LoopInfo[] = []
  const visit = (id: string) => {
    state.set(id, 1)
    const node = byId.get(id)
    if (node) {
      for (const t of targetsOf(node)) {
        if (!byId.has(t.target)) continue
        const s = state.get(t.target)
        if (s === 1) loops.push({ from: id, to: t.target })
        else if (!s) visit(t.target)
      }
    }
    state.set(id, 2)
  }
  const start = byId.has(def.entry_node) ? def.entry_node : def.nodes[0]?.id
  if (start) visit(start)
  for (const n of def.nodes) if (!state.has(n.id)) visit(n.id)
  const order = new Map(def.nodes.map((n, i) => [n.id, i]))
  return loops.sort((a, b) => (order.get(a.from) ?? 0) - (order.get(b.from) ?? 0))
}

/** 兩個以上的節點用文字串成清單項目（讀屏用） */
export function textOutline(def: Def): string[] {
  const byId = new Map(def.nodes.map((n) => [n.id, n]))
  const name = (id: string) => (byId.has(id) ? displayName(byId.get(id)!) : id)
  return def.nodes.map((n) => {
    const outs = outputSpecs(n)
      .map((o) => ({ o, t: targetOfPort(n, o.port) }))
      .filter((x) => x.t)
    const head = `${displayName(n)}${isTransactional(n) ? `（${TRANSACTIONAL_LABEL}）` : ''}`
    if (outs.length === 0) return `${head}（${n.type === 'EndNode' || n.type === 'GoalNode' || n.type === 'ExitNode' ? '出口' : '尚未連線'}）`
    return `${head} → ${outs.map(({ o, t }) => (outs.length > 1 ? `${o.label}：${name(t)}` : name(t))).join('；')}`
  })
}

/** 取代舊值但保持其他鍵 */
export function withSettings(def: Def, fn: (s: Record<string, unknown>) => Record<string, unknown>): Def {
  return { ...def, settings: fn({ ...def.settings }) }
}

export const nodeById = (def: Def, id: string | null): DefNode | undefined =>
  id ? def.nodes.find((n) => n.id === id) : undefined
