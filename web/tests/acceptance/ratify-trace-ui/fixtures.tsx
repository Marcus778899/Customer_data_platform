/**
 * ratify-trace-ui 驗收測試共用（qa 撰寫，worker 不可改）。
 * 句子一字不差取自 docs/ui/ratify-v0.5.0.md 1.4；回應依 docs/contracts/journey-engine.md §4（紀錄依 attempted_at 新到舊、
 * trace_seq 對應軌跡步驟、分頁用 next_cursor／cursor）。元素用角色、標題、標籤名找，不用 class。
 */
import { act } from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import { API, ENR, EID, start } from '../trace-branch-ui/fixtures'
import { backend, enrollmentDetail, journeyVersion, json, traceEntry } from '../journey-customer-ui/fixtures'
import type { Call } from '../journey-customer-ui/fixtures'

export const DELIVERIES = `${ENR}/deliveries`
export const NAMES = { target: '加購優惠', other: '出貨通知', blocked: '問卷抽獎', second: '回訪關懷' } as const

export const norm = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
/** 送出時間隨「今天」而變，換成固定字樣再整句比對 */
export const fixTime = (s: string) => s.replace(/已於 [^「」]*? 送出/g, '已於 T 送出')

export interface Step {
  key: string
  /** entered_at；軌跡依時間排序給 seq */
  at: string
  name: string
  /** 預設發送節點 */
  type?: string
  over?: Record<string, unknown>
}
export interface Rec {
  /** 對應的步驟 key */
  of: string
  at: string
  status?: 'SENT' | 'FAILED' | 'CANCELLED' | 'SKIPPED' | 'PENDING'
  over?: Record<string, unknown>
}

export const sendStep = (key: string, at: string, name: string): Step => ({ key, at, name, over: { out_port: 'sent' } })
/** 走到節點就被封鎖擋下：沒有發送紀錄也看得出來 */
export const blockedStep = (key: string, at: string, name: string): Step => ({
  key, at, name, over: { out_port: 'skipped', evaluated: { message_type: 'MARKETING', skip_reason: 'SUPPRESSED' } },
})

export interface Scene {
  status?: 'WAITING' | 'ACTIVE' | 'COMPLETED' | 'ABORTED' | 'FAILED'
  steps: Step[]
  /** 手上（第一頁）的紀錄 */
  records?: Rec[]
  next?: string | null
}

/** 組出 EnrollmentDetail 與旅程定義。結尾固定補一步（進行中＝開著的等待；已結束＝結束節點） */
export function scene({ status = 'COMPLETED', steps, records = [], next = null }: Scene) {
  const open = status === 'WAITING' || status === 'ACTIVE'
  const last: Step = open
    ? { key: 'tail', at: '2026-10-18T08:00:00Z', name: '再等一下', type: 'WaitDelayNode', over: { exited_at: null, out_port: null, evaluated: { duration: 'P3D' } } }
    : { key: 'tail', at: '2026-10-18T08:00:00Z', name: '流程結束', type: 'EndNode', over: { out_port: null } }
  const ordered = [...steps].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const all: Step[] = [
    { key: 'src', at: '2026-10-18T00:00:00Z', name: '完成訂單', type: 'EventSourceNode' },
    ...ordered,
    last,
  ]
  const seqOf = (key: string) => {
    const i = all.findIndex((s) => s.key === key)
    if (i < 0) throw new Error(`場景沒有步驟 ${key}`)
    return i + 1
  }
  const trace = all.map((s, i) =>
    traceEntry(i + 1, s.key, s.type ?? 'SendMessageNode', s.name, { entered_at: s.at, exited_at: s.at, ...s.over }))
  const history = [...records].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map((r) => record(seqOf(r.of), all[seqOf(r.of) - 1].name, r))
  const tail = trace[trace.length - 1]
  const detail = enrollmentDetail({
    status, current_node_id: tail.node_id, current_node_type: tail.node_type, current_node_name: tail.node_name,
    wake_condition: status === 'WAITING' ? { type: 'TIMER', wake_at: '2026-10-21T02:00:00Z', event_name: null, signal_name: null, timeout_at: null } : null,
    terminated_at: open ? null : '2026-10-18T09:00:00Z',
    trace, delivery_history: history, delivery_history_next_cursor: next,
  })
  return { detail, seqOf }
}

export function record(seq: number, name: string, r: Omit<Rec, 'of'>) {
  const status = r.status ?? 'SENT'
  return {
    idempotency_key: `k${seq}`, node_id: `n${seq}`, trace_seq: seq, node_name: name, template_id: 't', channel_id: 'mock_default',
    channel_type: 'MOCK', message_type: 'MARKETING', status, skip_reason: status === 'SKIPPED' ? 'SUPPRESSED' : null,
    cancel_reason: null, attempted_at: r.at, delivery_id: null, ...r.over,
  }
}

type Handler = (c: Call) => Response | Promise<Response>
export interface DefOver {
  audiences?: unknown[]
  /** 依節點 id 覆寫 config */
  config?: Record<string, Record<string, unknown>>
}
type Traced = { trace: { node_id: string; node_type: string; node_name: string | null }[] }

/** 旅程定義跟軌跡對得上（節點齊全、依走過的順序相連），畫面才不會降級 */
export function defFor(detail: unknown, over: DefOver = {}) {
  const trace = (detail as Traced).trace
  const nodes = trace.map((t, i) => ({
    id: t.node_id, type: t.node_type, name: t.node_name, config: over.config?.[t.node_id] ?? {},
    outputs: trace[i + 1] ? { [t.node_type === 'SendMessageNode' ? 'sent' : 'next']: trace[i + 1].node_id } : {},
  }))
  return journeyVersion(3, '', {
    nodes: [{ id: 'start', type: 'StartNode', name: '開始', config: {}, outputs: { next: trace[0].node_id } }, ...nodes],
    audiences: over.audiences ?? [],
  })
}

export function openDetail(detail: () => unknown, routes: Record<string, Handler> = {}, over: DefOver = {}) {
  let first: unknown
  const next = () => {
    const d = detail()
    first ??= d
    return d
  }
  const api = backend({
    [`GET ${ENR}`]: () => json(next()),
    [`GET ${API}/versions/3`]: () => json(defFor(first, over)),
    ...routes,
  })
  start(`/enrollments/${EID}`)
  return api
}

export const stepList = () => screen.findByRole('list', { name: /步驟，由舊到新/ })
export async function open(detail: unknown, routes: Record<string, Handler> = {}, over?: DefOver) {
  const api = openDetail(() => detail, routes, over)
  await stepList()
  if (!routes[`GET ${API}/versions/3`] && document.body.textContent!.includes('對不上')) throw new Error('fixture 錯：旅程定義跟軌跡對不上')
  return api
}

export function stepItem(name: string): HTMLElement {
  const list = screen.getByRole('list', { name: /步驟，由舊到新/ })
  const hit = within(list).getAllByRole('listitem').find((li) => li.textContent!.includes(name))
  if (!hit) throw new Error(`時間軸沒有「${name}」`)
  return hit
}
export const stepText = (name: string) => norm(stepItem(name))

export const q3Box = () => screen.getByRole('heading', { name: '訊息有送出嗎？' }).parentElement!
/** 第三題的整句答案（粗體＋補充） */
export const q3 = () => fixTime(norm(q3Box().querySelector('p')))
export const q3Strong = () => norm(q3Box().querySelector('p strong'))

/** 「訊息發送紀錄」標題下的那一塊 */
export const historyBlock = () => screen.getByRole('heading', { level: 2, name: '訊息發送紀錄' }).nextElementSibling!
export const rowCount = () => within(screen.getByRole('table')).getAllByRole('row').length - 1

/** 進階資訊以外的畫面文字 */
export function mainText() {
  const clone = document.querySelector('main')!.cloneNode(true) as HTMLElement
  clone.querySelectorAll('details').forEach((d) => {
    if (d.querySelector('summary')?.textContent?.includes('進階')) d.remove()
  })
  return norm(clone)
}

/** 讓晚到的回應處理完（回應何時回來由測試決定，這裡只是把微任務與 React 更新清掉） */
export const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)))
export const rows = (n: number) => waitFor(() => { if (rowCount() !== n) throw new Error(`列數是 ${rowCount()}，不是 ${n}`) })
