import type { SuppressionSource } from '../api/types'
import { formatLocal, identifierLabel } from '../format'

/** 白話術語對照（D-079～D-081；plain.html#glossary）。未知值一律退回原值，不丟例外。 */
const lookup = (map: Record<string, string>) => (key: string) => map[key] ?? key

export const enrollmentStatusText = lookup({
  PENDING: '準備中',
  ACTIVE: '進行中',
  WAITING: '等待中',
  SUSPENDED: '已暫停',
  COMPLETED: '已走完',
  GOAL_MET: '已達成目標',
  EXITED: '已提前離開',
  FAILED: '發生錯誤',
  ABORTED: '已中止',
})

export const deliveryStatusText = lookup({
  PENDING: '等待發送',
  SENT: '已送出',
  FAILED: '發送失敗',
  CANCELLED: '已取消',
  SKIPPED: '未發送',
})

/** 取消原因白話；null／未知回空字串（呼叫端用中性說法） */
export const cancelWhy = (r: string | null | undefined) => (r === 'JOURNEY_STOPPED' ? '旅程被停止' : r === 'ENROLLMENT_ENDED' ? '客戶中途結束' : '')

export const skipReasonText = lookup({
  CONSENT: '客戶未同意接收',
  FREQUENCY_CAP: '超過發送次數上限',
  QUIET_HOURS: '在免打擾時段',
  PRIORITY_LOST: '被更優先的訊息取代',
  BUDGET_EXCEEDED: '超出預算',
  KILL_SWITCH: '發送功能已被暫停',
  SUPPRESSED: '客戶在封鎖名單上',
})

/** 發送紀錄的類型；舊紀錄是 null，不可當成行銷 */
export const messageTypeText = (t: string | null | undefined) =>
  t === 'MARKETING' ? '行銷訊息' : t === 'TRANSACTIONAL' ? '交易通知' : '沒有記錄'

/**
 * 因封鎖名單沒有發送（journeys.md §4.4）：atNode = 走到節點就擋下；beforeSend = 排入後、送出前才擋下。
 * 沒有發送紀錄（不在最新一批）時，只看軌跡仍認得出走到節點就擋下的那一種。
 */
export function blockedAt(
  t: { node_type: string; out_port: string | null; evaluated?: Record<string, unknown> | null },
  delivery?: { status: string; skip_reason: string | null },
): 'atNode' | 'beforeSend' | null {
  if (t.node_type !== 'SendMessageNode') return null
  if (delivery) {
    if (delivery.status !== 'SKIPPED' || delivery.skip_reason !== 'SUPPRESSED') return null
    return t.out_port === 'skipped' ? 'atNode' : 'beforeSend'
  }
  const reason = t.evaluated?.skip_reason
  return reason === 'SUPPRESSED' || (t.out_port === 'skipped' && reason === undefined) ? 'atNode' : null
}

export const channelText = lookup({ MOCK: '測試管道（不會真的送出）' })

export const outPortText = lookup({
  next: '往下一步',
  sent: '已送出後往下一步',
  skipped: '未發送',
  yes: '符合',
  no: '不符合',
})

export const nodeTypeText = lookup({
  StartNode: '開始',
  EventSourceNode: '進入旅程',
  AudienceSourceNode: '進入旅程',
  WaitDelayNode: '等待',
  SendMessageNode: '發送訊息',
  EndNode: '旅程結束',
  ConditionNode: '條件判斷',
  SplitTestNode: 'A/B 分組',
  WaitForEventNode: '等待客戶行為',
  MergeNode: '分支合流',
  GoalNode: '達成目標',
  ExitNode: '提前結束',
})

/** ISO-8601 期間轉中文；無法解析原樣回傳 */
export function isoDurationText(iso: string): string {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso)
  if (!m || iso === 'P' || iso.endsWith('T')) return iso
  const units = ['天', '小時', '分鐘', '秒']
  const parts = units.flatMap((u, i) => (m[i + 1] ? [`${Number(m[i + 1])} ${u}`] : []))
  return parts.length ? parts.join(' ') : iso
}

/** 節點名稱形如「Wait PT2H」（沒有 delay 欄位時，列表與客戶頁只拿得到名稱）：轉成「等 2 小時」；其他名稱回 null */
function waitNameText(name: string | null): string | null {
  const m = name && /^Wait\s+(P\S*)$/i.exec(name.trim())
  if (!m) return null
  const text = isoDurationText(m[1].toUpperCase())
  return text === m[1].toUpperCase() ? null : `等 ${text}`
}

/** 步驟標題；StartNode 不顯示（回 null） */
export function stepTitle(nodeType: string, nodeName: string | null, delay?: string | null): string | null {
  if (nodeType === 'StartNode') return null
  const base = nodeTypeText(nodeType) || '步驟'
  switch (nodeType) {
    case 'EndNode':
      return base
    case 'EventSourceNode':
      return nodeName ? `${nodeName}，${base}` : base
    case 'AudienceSourceNode':
      return nodeName ? `${nodeName}，${base}` : `符合受眾條件，${base}`
    case 'WaitDelayNode':
      if (delay && isoDurationText(delay) !== delay) return `等 ${isoDurationText(delay)}`
      return waitNameText(nodeName) ?? nodeName ?? base
    default:
      return nodeName ? `${base}：${nodeName}` : base
  }
}

const ISO_UTC = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z/g

/** 文字內的 ISO UTC 時間換成本地時間 */
export const localizeIsoInText = (text: string) => text.replace(ISO_UTC, (s) => formatLocal(s))

interface StopTraceRow { seq: number; node_id: string; exited_at: string | null; out_port: string | null }

/** ABORTED 時「已離開、無出口」的列是停止時另寫的停止列（journey-engine §4.1、§4.5；只靠欄位，不比對文字） */
export const isStopRow = (t: StopTraceRow) => t.exited_at !== null && t.out_port === null

/**
 * 已中止的客戶：停止列與它原本未離開的同節點那一列是同一步，只留停止列（不分順序）。
 * 回傳整理後的軌跡、停下的那一步（ABORTED／FAILED 才有）、以及停止列併掉的原列 seq（找發送紀錄用）。
 */
export function foldStopped<T extends StopTraceRow>(trace: readonly T[], status: string): { trace: T[]; stopAt: T | undefined; folded: ReadonlyMap<number, number[]> } {
  const folded = new Map<number, number[]>()
  let rows = [...trace]
  if (status === 'ABORTED') {
    const stops = new Map<string, T>()
    for (const t of trace) if (isStopRow(t) && trace.some((o) => o.node_id === t.node_id && o.exited_at === null)) stops.set(t.node_id, t)
    for (const [id, stop] of stops) folded.set(stop.seq, trace.filter((o) => o.node_id === id && o.exited_at === null).map((o) => o.seq))
    rows = trace.filter((t) => !(t.exited_at === null && stops.has(t.node_id)))
  }
  const open = [...rows].reverse().find((t) => t.exited_at === null)
  const stopRow = status === 'ABORTED' ? [...rows].reverse().find((t) => folded.has(t.seq)) : undefined
  const stopAt = status === 'FAILED' || status === 'ABORTED' ? (stopRow ?? open ?? rows[rows.length - 1]) : undefined
  return { trace: rows, stopAt, folded }
}

// ---------- 封鎖名單（docs/ui/suppression.md） ----------
export const SOURCE_LABEL: Record<SuppressionSource, string> = {
  MANUAL: '在客戶頁標記',
  IMPORT: '上傳名單',
  FIELD: '退訂欄位',
}

/** 整個被遮的值寫「手機（已遮罩）」，不顯示星號 */
export function identifierText(i: { type: string; value: string }): string {
  const label = identifierLabel(i.type)
  return /^\*+$/.test(i.value) ? `${label}（已遮罩）` : `${label} ${i.value}`
}

/** created_by 為 null：退訂欄位是資料寫入觸發的，其他是管理金鑰 */
export function addedBy(s: { created_by: { display_name: string } | null; source?: SuppressionSource }): string {
  return s.created_by?.display_name ?? (s.source === 'FIELD' ? '系統自動' : '管理金鑰')
}
