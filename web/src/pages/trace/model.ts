import type { Delivery, EnrollmentDetail, JourneyNode, JourneyVersion, ProfileDetail, TraceEntry } from '../../api/types'
import { formatDuration, formatPlainTime, TERMINAL } from '../../format'
import { blockedAt, cancelWhy, foldStopped, channelText, isoDurationText, nodeTypeText, skipReasonText, stepTitle } from '../../plain'
import { isVariant } from '../../canvas/model'

/** 旅程定義的可用程度：ok = 可列「接下來」；其餘一律降級為只列已走過的步驟 */
export type DefState = 'ok' | 'loading' | 'failed' | 'mismatch'

export type StepKind = 'done' | 'now' | 'next' | 'err' | 'stopped' | 'cancel' | 'unsent'
export interface StepVM {
  key: string
  kind: StepKind
  label: string
  title: string
  icon: 'in' | 'target' | 'wait' | 'send' | 'end' | 'other'
  desc: string | null
  time: string | null
  /** 同一節點出現 2 次以上時，這一列是第幾次經過（journey-engine §4.5 visit） */
  visit?: number
}

export interface SummaryRow {
  q: string
  strong: string
  rest?: string
  hint?: string
}
export interface SummaryVM {
  tone: 'warning' | 'success' | 'danger' | 'neutral' | 'info'
  rows: [SummaryRow, SummaryRow, SummaryRow]
  diagnostic: boolean
}

const iconOf = (type: string): StepVM['icon'] =>
  type === 'EventSourceNode' ? 'in' : type === 'AudienceSourceNode' ? 'target' : type === 'WaitDelayNode' ? 'wait' : type === 'SendMessageNode' ? 'send' : type === 'EndNode' ? 'end' : 'other'

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/** 這個版本固定的受眾（名稱、版本）；查不到回 undefined，畫面改用替代句、不露 ID */
export const audienceOf = (def: JourneyVersion | null, segmentId: unknown) => def?.audiences?.find((a) => a.segment_id === segmentId)

/** 條件步驟判斷過的受眾：segment_id → 在不在 */
export function membershipsOf(t: TraceEntry): [string, boolean][] {
  const m = t.evaluated.segment_memberships
  return m && typeof m === 'object' ? Object.entries(m as Record<string, unknown>).map(([id, v]) => [id, v === true]) : []
}

/** 白話時間（不附括號內的相對時間；D-079） */
export const plainAt = (iso: string, now: Date) => formatPlainTime(iso, now, { relative: false })

function entryDelay(t: TraceEntry, def: JourneyVersion | null): string | null {
  const node = def?.nodes.find((n) => n.id === t.node_id)
  return str(t.evaluated.duration) ?? str(node?.config.duration)
}

function entryTitle(t: TraceEntry, def: JourneyVersion | null): string | null {
  if (t.node_type === 'AudienceSourceNode') {
    const a = audienceOf(def, t.evaluated.segment_id)
    if (a) return `進入受眾「${a.name}」，進入旅程`
  }
  return stepTitle(t.node_type, t.node_name, t.node_type === 'WaitDelayNode' ? entryDelay(t, def) : null)
}

/** 目前停留的軌跡項目：未結束的最後一筆；沒有就取最後一筆 */
function currentEntry(d: EnrollmentDetail): TraceEntry | undefined {
  return [...d.trace].reverse().find((t) => t.exited_at === null) ?? d.trace[d.trace.length - 1]
}

/** 目前所在步驟的白話名稱 */
export function currentStepName(d: EnrollmentDetail, def: JourneyVersion | null): string {
  const t = currentEntry(d)
  const byTrace = t && t.node_id === d.current_node_id ? entryTitle(t, def) : null
  const node = def?.nodes.find((n) => n.id === d.current_node_id)
  const delay = d.current_node_type === 'WaitDelayNode' ? str(node?.config.duration) : null
  return byTrace ?? stepTitle(d.current_node_type, d.current_node_name, delay) ?? nodeTypeText(d.current_node_type)
}

const firstOut = (n: JourneyNode): string | undefined => {
  const o = n.outputs ?? {}
  return o.next ?? o.sent ?? Object.values(o)[0]
}

/** 確定會走到的下一步；要看客戶或條件才知道走哪一條回 undefined */
function sureNext(n: JourneyNode): string | undefined {
  let ports: string[]
  if (n.type === 'ConditionNode') ports = ['yes', 'no']
  else if (n.type === 'WaitForEventNode') ports = n.config.timeout ? ['occurred', 'timeout'] : ['occurred']
  else if (n.type === 'SplitTestNode') {
    const v = n.config.variants
    // 有讀不懂的分組就當作不知道走哪一條
    if (Array.isArray(v) && !v.every(isVariant)) return undefined
    ports = Array.isArray(v) ? v.map((x) => x.port) : Object.keys(n.outputs ?? {})
  } else return firstOut(n)
  const targets = new Set(ports.map((p) => n.outputs?.[p]))
  return targets.size === 1 ? [...targets][0] : undefined
}

/** 從某節點之後沿著出口往下走（有迴圈、或走哪一條還不知道就停） */
function chainAfter(def: JourneyVersion, fromId: string, includeFrom: boolean): JourneyNode[] {
  const byId = new Map(def.nodes.map((n) => [n.id, n]))
  const out: JourneyNode[] = []
  const seen = new Set<string>()
  let cur = byId.get(fromId)
  if (!cur) return out
  if (includeFrom) {
    out.push(cur)
    seen.add(cur.id)
  }
  for (;;) {
    const nextId = sureNext(cur)
    const next = nextId ? byId.get(nextId) : undefined
    if (!next || seen.has(next.id)) break
    seen.add(next.id)
    out.push(next)
    cur = next
  }
  return out
}

export interface Upcoming {
  key: string
  type: string
  title: string
}
/** 「接下來」的步驟：只在非終態、定義可用時有值 */
export function upcomingSteps(d: EnrollmentDetail, def: JourneyVersion | null): Upcoming[] {
  if (!def || TERMINAL.has(d.status)) return []
  const open = [...d.trace].reverse().find((t) => t.exited_at === null)
  const from = open?.node_id ?? d.current_node_id
  return chainAfter(def, from, !open)
    .map((n) => ({
      key: n.id,
      type: n.type,
      title: stepTitle(n.type, n.name, n.type === 'WaitDelayNode' ? str(n.config.duration) : null),
    }))
    .filter((u): u is Upcoming => u.title !== null)
}

/** 一組被取消的發送：「因旅程被停止而」「因客戶中途結束而」或中性 */
function cancelNote(list: Delivery[]): string {
  const reasons = [...new Set(list.map((x) => cancelWhy(x.cancel_reason)).filter(Boolean))]
  return reasons.length === 1 && list.every((x) => cancelWhy(x.cancel_reason)) ? reasons[0] : ''
}

const deliveriesOf = (d: EnrollmentDetail, seq: number): Delivery[] => d.delivery_history.filter((x) => x.trace_seq === seq)

/**
 * 已排入發送、手上卻沒有對應發送紀錄的步驟。步驟說明、摘要卡、紀錄區都依這一份分類。
 * earlier：還有下一頁，且進入時間沒有比手上最舊一筆晚（手上一筆都沒有也算），紀錄可能還沒載入到；
 * noResult：紀錄若有就一定已經載入，所以是查不到（還沒有結果）。
 */
export function unseenSteps(d: EnrollmentDetail): { earlier: TraceEntry[]; noResult: TraceEntry[] } {
  const oldest = d.delivery_history.reduce((min, x) => Math.min(min, Date.parse(x.attempted_at)), Infinity)
  const earlier: TraceEntry[] = []
  const noResult: TraceEntry[] = []
  for (const t of d.trace) {
    if (t.node_type !== 'SendMessageNode' || t.out_port !== 'sent' || deliveriesOf(d, t.seq).length > 0 || blockedAt(t)) continue
    if (d.delivery_history_next_cursor && Date.parse(t.entered_at) <= oldest) earlier.push(t)
    else noResult.push(t)
  }
  return { earlier, noResult }
}

/** 條件步驟用到受眾時的說明；沒有用到受眾回 null */
function membershipText(t: TraceEntry, def: JourneyVersion | null): string | null {
  const all = membershipsOf(t)
  if (all.length === 0) return null
  const facts = all.flatMap(([id, member]) => {
    const name = audienceOf(def, id)?.name
    return name ? [`${member ? '在' : '不在'}「${name}」裡`] : []
  })
  const way = t.out_port === 'yes' ? '是' : t.out_port === 'no' ? '否' : null
  const result = way ? `整個條件的結果是走「${way}」。` : ''
  if (facts.length === 0) return result || null
  const missing = facts.length < all.length ? '另外有受眾的名稱讀不到。' : ''
  return `判斷時他${facts.join('、')}。${result}${missing}`
}

function doneDesc(t: TraceEntry, d: EnrollmentDetail, def: JourneyVersion | null, earlier: Set<number>): string | null {
  switch (t.node_type) {
    case 'EventSourceNode':
      return t.node_name ? `客戶完成了「${t.node_name}」，因此進入這個旅程。` : '客戶符合進入條件，因此進入這個旅程。'
    case 'WaitDelayNode': {
      const delay = entryDelay(t, def)
      const text = delay ? isoDurationText(delay) : null
      return text && text !== delay ? `等了 ${text}，時間到了就自動繼續。` : '等待結束，已自動繼續。'
    }
    case 'SendMessageNode': {
      const ds = deliveriesOf(d, t.seq)
      const blocked = blockedAt(t, ds[0])
      if (blocked === 'atNode') return '客戶在封鎖名單上，這則行銷訊息沒有發。旅程照常往下走，之後解除封鎖也不會補送。'
      if (blocked === 'beforeSend') return '訊息已經排好，但送出前客戶被加入封鎖名單，所以沒有發。之後解除封鎖也不會補送。'
      if (ds.length === 0) {
        return earlier.has(t.seq)
          ? '這一步的發送紀錄還沒有載入到。請在下方的「訊息發送紀錄」載入更早紀錄，才知道有沒有送出。'
          : '這一步查不到訊息的發送紀錄，無法確認訊息有沒有送出。'
      }
      const s = ds[0].status
      if (s === 'SENT') return ds[0].message_type === 'TRANSACTIONAL' ? '訊息已送出。這是交易通知，封鎖名單上的人也會收到。' : '訊息已送出。'
      if (s === 'PENDING') return '訊息已排入發送，還沒有送達。'
      if (s === 'FAILED') return '訊息發送失敗。'
      if (s === 'CANCELLED') {
        const why = cancelWhy(ds[0].cancel_reason)
        return why ? `${why}，訊息已取消、沒有送出。` : '訊息已取消，沒有送出。'
      }
      return `訊息沒有送出：${ds[0].skip_reason ? skipReasonText(ds[0].skip_reason) : '被略過'}。`
    }
    case 'EndNode':
      return '這位客戶已走完整個旅程。'
    case 'AudienceSourceNode': {
      const version = audienceOf(def, t.evaluated.segment_id)?.version
      return `平台檢查時發現他開始符合這個受眾${version === undefined ? '' : `（第 ${version} 版）`}。`
    }
    case 'ConditionNode':
      return membershipText(t, def)
    default:
      return null
  }
}

/** 等事件最晚等到什麼時候（後端放在 wake_at，契約寫 timeout_at） */
const eventDeadline = (d: EnrollmentDetail) => d.wake_condition?.timeout_at ?? d.wake_condition?.wake_at

/** 走過的步驟＋接下來的步驟（依 seq 由舊到新） */
export function buildSteps(d: EnrollmentDetail, def: JourneyVersion | null, now: Date): StepVM[] {
  const terminal = TERMINAL.has(d.status)
  const { trace, stopAt, folded } = foldStopped(d.trace, d.status)
  const open = [...trace].reverse().find((t) => t.exited_at === null)
  const out: StepVM[] = []
  const earlier = new Set(unseenSteps(d).earlier.map((t) => t.seq))
  const total = new Map<string, number>()
  for (const t of trace) total.set(t.node_id, (total.get(t.node_id) ?? 0) + 1)
  for (const t of trace) {
    const title = entryTitle(t, def)
    if (title === null) continue
    const visit = (total.get(t.node_id) ?? 0) >= 2 ? 1 + trace.filter((x) => x.node_id === t.node_id && x.seq < t.seq).length : undefined
    const base = { key: `t${t.seq}`, title, icon: iconOf(t.node_type), visit }
    const entered = plainAt(t.entered_at, now)
    if (t === stopAt && d.status === 'FAILED') {
      out.push({ ...base, kind: 'err', label: '發生問題', desc: '這一步發生錯誤，旅程停在這裡，不會自動繼續。', time: entered })
    } else if (t === stopAt) {
      const end = d.terminated_at ? ` → ${plainAt(d.terminated_at, now)}` : ''
      const seqs = [t.seq, ...(folded.get(t.seq) ?? [])]
      const cancelledHere = t.node_type === 'SendMessageNode' ? d.delivery_history.find((x) => seqs.includes(x.trace_seq) && x.status === 'CANCELLED') : undefined
      const why = cancelledHere ? cancelWhy(cancelledHere.cancel_reason) : ''
      const desc = cancelledHere
        ? `在這一步被中止：${why ? `${why}，` : ''}訊息已取消、沒有送出。`
        : t.node_type === 'WaitDelayNode'
          ? '在等待中被中止。'
          : '在這一步被中止。'
      out.push({ ...base, kind: 'stopped', label: '已中止', desc, time: `${entered}${end}` })
    } else if (!terminal && t === open) {
      const wake = d.wake_condition?.wake_at
      if (t.node_type === 'WaitForEventNode' && d.status === 'WAITING') {
        const until = eventDeadline(d)
        out.push({
          ...base,
          kind: 'now',
          label: '目前在這裡',
          desc: `正在等客戶的下一個動作，已等 ${formatDuration(now.getTime() - new Date(t.entered_at).getTime())}。`,
          time: `${entered} 開始${until ? ` · 最晚等到 ${plainAt(until, now)}` : ''}`,
        })
      } else if (t.node_type === 'WaitDelayNode') {
        const waited = formatDuration(now.getTime() - new Date(t.entered_at).getTime())
        out.push({
          ...base,
          kind: 'now',
          label: '目前在這裡',
          desc: `正在等待，已等 ${waited}。時間到了就會自動繼續，不需要任何人操作。`,
          time: `${entered} 開始${wake ? ` · 預計 ${plainAt(wake, now)} 繼續` : ''}`,
        })
      } else {
        out.push({ ...base, kind: 'now', label: '目前在這裡', desc: '這一步正在處理中，通常幾秒內會到下一步。', time: `${entered} 開始` })
      }
    } else if (t.node_type === 'SendMessageNode' && deliveriesOf(d, t.seq)[0]?.status === 'CANCELLED') {
      const at = deliveriesOf(d, t.seq)[0].attempted_at
      out.push({ ...base, kind: 'cancel', label: '已取消', desc: doneDesc(t, d, def, earlier), time: `${entered} → ${plainAt(at, now)} 取消` })
    } else if (blockedAt(t, deliveriesOf(d, t.seq)[0])) {
      out.push({ ...base, kind: 'unsent', label: '未發送', desc: doneDesc(t, d, def, earlier), time: entered })
    } else {
      out.push({ ...base, kind: 'done', label: '已完成', desc: doneDesc(t, d, def, earlier), time: entered })
    }
  }
  // 等事件的期限不是「到了才走」：客戶可能提早做
  const wake = d.wake_condition?.type === 'EVENT' ? null : d.wake_condition?.wake_at
  upcomingSteps(d, def).forEach((u, i) => {
    const desc = u.type === 'SendMessageNode' ? '等待結束後，會發送這則訊息給客戶。' : u.type === 'WaitDelayNode' ? '會先等待一段時間，時間到才繼續。' : null
    out.push({
      key: `u${u.key}`,
      kind: 'next',
      label: '接下來',
      title: u.title,
      icon: iconOf(u.type),
      desc,
      time: i === 0 && wake && d.status === 'WAITING' ? `預計 ${plainAt(wake, now)} 之後` : null,
    })
  })
  return out
}

/** 軌跡快照裡的客戶姓名；姓名在 masked_paths 時照後端給的遮罩值顯示 */
export function customerName(d: EnrollmentDetail): { name: string | null; masked: boolean } {
  const snap = d.trigger_snapshot?.profile_snapshot ?? {}
  const attrs = snap.attributes
  const raw = snap.name ?? (attrs && typeof attrs === 'object' ? (attrs as Record<string, unknown>).name : undefined)
  const name = typeof raw === 'string' && raw.trim() !== '' ? raw : null
  const masked = d.masked_paths.some((p) => p === 'trigger_snapshot.profile_snapshot.name' || p === 'trigger_snapshot.profile_snapshot.attributes.name')
  return { name, masked }
}

/** 目前姓名（契約 EnrollmentDetail.profile_name，明文才有） */
const currentName = (d: EnrollmentDetail): string | null =>
  typeof d.profile_name === 'string' && d.profile_name.trim() !== '' ? d.profile_name : null

/** 詳情本身帶的姓名：目前姓名優先，沒有才用快照姓名（journey-engine §4.1）；有值就不必再請求客戶資料（F-6） */
export function detailName(d: EnrollmentDetail): string | null {
  return currentName(d) ?? customerName(d).name
}

/** 客戶標示：1 詳情的 profile_name；2 軌跡快照姓名；3 客戶資料未遮罩的姓名；4 詳情的 profile_identifier；5 客戶資料的識別碼；6 未具名客戶 */
export function customerLabel(d: EnrollmentDetail, profile?: ProfileDetail): { text: string; masked: boolean } {
  const current = currentName(d)
  if (current) return { text: current, masked: false }
  const snap = customerName(d)
  if (snap.name) return { text: snap.name, masked: snap.masked }
  if (profile) {
    const raw = profile.attributes?.name
    const nameMasked = (profile.masked_paths ?? []).includes('attributes.name')
    if (typeof raw === 'string' && raw.trim() !== '' && !nameMasked) return { text: raw, masked: false }
  }
  const di = d.profile_identifier
  if (di && typeof di.value === 'string' && di.value.trim() !== '') return { text: di.value, masked: di.masked }
  const id = (profile?.identifiers ?? []).find((x) => typeof x.value === 'string' && x.value.trim() !== '')
  if (id) return { text: id.value, masked: id.masked }
  return { text: '未具名客戶', masked: false }
}

/** 軌跡裡是否走過發送訊息步驟 */
export const walkedSend = (d: EnrollmentDetail) => d.trace.some((t) => t.node_type === 'SendMessageNode')

/** 因封鎖沒發的則數：發送紀錄，加上紀錄不在最新一批、軌跡看得出走到節點就擋下的步驟 */
function blockedCount(d: EnrollmentDetail): number {
  const inHistory = d.delivery_history.filter((x) => x.status === 'SKIPPED' && x.skip_reason === 'SUPPRESSED').length
  return inHistory + d.trace.filter((t) => deliveriesOf(d, t.seq).length === 0 && blockedAt(t)).length
}

/** 紀錄不齊時接在摘要卡後面的補句；沒有不齊回空字串 */
function unseenNote(d: EnrollmentDetail): string {
  const { earlier, noResult } = unseenSteps(d)
  return [
    earlier.length > 0 ? `另有 ${earlier.length} 則的結果沒有載入到，請在下方的「訊息發送紀錄」載入更早紀錄。` : '',
    noResult.length > 0 ? `另有 ${noResult.length} 則查不到發送紀錄，無法確認有沒有送出。` : '',
  ].join('')
}

/** 有訊息因封鎖沒發（沒有排隊中的）：封鎖與其他原因分開算；紀錄不齊時只說「已知」 */
function blockedRow(d: EnrollmentDetail, blocked: number, now: Date): SummaryRow {
  const q = '訊息有送出嗎？'
  const del = d.delivery_history
  const sent = del.filter((x) => x.status === 'SENT')
  const cancelled = del.filter((x) => x.status === 'CANCELLED')
  const failed = del.filter((x) => x.status === 'FAILED').length
  const others = del.filter((x) => x.status === 'SKIPPED' && x.skip_reason !== 'SUPPRESSED')
  const by = (r: string) => cancelled.filter((x) => x.cancel_reason === r).length
  const plainCancel = cancelled.length - by('JOURNEY_STOPPED') - by('ENROLLMENT_ENDED')
  const parts: [number, (n: number) => string][] = [
    [blocked, (n) => `${n} 則因為當時客戶在封鎖名單上沒有發`],
    [by('JOURNEY_STOPPED'), (n) => `${n} 則因為旅程被停止而取消`],
    [by('ENROLLMENT_ENDED'), (n) => `${n} 則因為客戶中途結束而取消`],
    [plainCancel, (n) => `${n} 則已取消`],
    [failed, (n) => `${n} 則發送失敗`],
    ...[...new Set(others.map((x) => x.skip_reason))].map((r): [number, (n: number) => string] => [
      others.filter((x) => x.skip_reason === r).length,
      (n) => (r ? `${n} 則因為${skipReasonText(r)}沒有發` : `${n} 則沒有發`),
    ]),
  ]
  const reasons = parts.filter(([n]) => n > 0)
  const total = reasons.reduce((sum, [n]) => sum + n, 0)
  const only = total === blocked
  const list = `${reasons.map(([n, text]) => text(n)).join('，')}。`
  const note = unseenNote(d)
  const unseen = note !== ''
  const after = `${note}${d.status === 'ABORTED' ? '之後不會再有新的訊息。' : ''}`

  if (sent.length === 0) {
    if (!only) return { q, strong: unseen ? `已知 ${total} 則沒有送出。` : '沒有送出。', rest: `${list}${after}` }
    const going =
      d.status === 'COMPLETED' ? '旅程照常走完。' : d.status === 'WAITING' || d.status === 'ACTIVE' || d.status === 'PENDING' ? '旅程照常往下走。' : ''
    if (unseen) return { q, strong: `已知 ${blocked} 則沒有發。`, rest: `因為當時客戶在封鎖名單上。${going}${after}` }
    return { q, strong: '沒有，當時客戶在封鎖名單上。', rest: `${blocked} 則行銷訊息${blocked > 1 ? '都' : ''}沒有發。${going}${after}` }
  }
  const latest = sent[0]
  const name = latest.node_name ?? '發送訊息'
  const at = `已於 ${plainAt(latest.attempted_at, now)} 送出`
  const strong = `${unseen ? '已知' : ''}送出 ${sent.length} 則，${total} 則沒有發。`
  if (!only) return { q, strong, rest: `${list}最近一則送出的是「${name}」，${at}。${after}` }
  const rest = sent.every((x) => x.message_type === 'TRANSACTIONAL')
    ? `沒有發的是因為當時客戶在封鎖名單上；「${name}」是交易通知，${at}。`
    : `沒有發的是因為當時客戶在封鎖名單上；最近一則送出的是「${name}」，${at}。`
  return { q, strong, rest: `${rest}${after}` }
}

function messageRow(d: EnrollmentDetail, now: Date): SummaryRow {
  const q = '訊息有送出嗎？'
  const del = d.delivery_history
  const pending = del.filter((x) => x.status === 'PENDING')
  const sent = del.filter((x) => x.status === 'SENT')
  const failed = del.filter((x) => x.status === 'FAILED')
  const cancelled = del.filter((x) => x.status === 'CANCELLED')
  const nameOf = (x: Delivery) => x.node_name ?? '發送訊息'
  const blocked = blockedCount(d)
  if (pending.length > 0) {
    const waiting = d.status === 'WAITING' || d.status === 'ACTIVE' || d.status === 'PENDING'
    return {
      q,
      strong: waiting ? '還在排隊。' : '還沒有送達。',
      rest: `「${nameOf(pending[0])}」已排入發送、尚未送出。若超過 10 分鐘仍沒送出，請聯絡技術人員。${
        blocked > 0 ? `另有 ${blocked} 則因為當時客戶在封鎖名單上沒有發。` : ''
      }`,
    }
  }
  if (blocked > 0) return blockedRow(d, blocked, now)
  const note = unseenNote(d)
  // 一筆紀錄都沒有、卻有排入過的步驟：不可說「沒有」「還沒走到」
  const ended = TERMINAL.has(d.status) && d.status !== 'ABORTED' && d.status !== 'FAILED' && !d.delivery_history_next_cursor
  if (del.length === 0 && note && !ended) {
    return { q, strong: '查不到發送結果。', rest: `${note.replace(/^另有/, '有')}${d.status === 'ABORTED' ? '之後不會再有新的訊息。' : ''}` }
  }
  if (sent.length > 0) {
    const extra = sent.length > 1 ? `${note ? '已知' : '共'} ${sent.length} 則已送出。` : ''
    const after = d.status === 'ABORTED' ? '之後不會再有新的訊息。' : ''
    const cut = cancelled.length > 0 ? `另有 ${cancelled.length} 則${cancelNote(cancelled) ? `因${cancelNote(cancelled)}而` : ''}取消、沒有送出。` : ''
    return { q, strong: '有。', rest: `「${nameOf(sent[0])}」已於 ${plainAt(sent[0].attempted_at, now)} 送出。${extra}${cut}${note}${after}` }
  }
  if (failed.length > 0) {
    return note
      ? { q, strong: `已知 ${failed.length} 則發送失敗。`, rest: `結果記在下方的訊息發送紀錄。${note}` }
      : { q, strong: '沒有。', rest: '發送失敗，結果記在下方的訊息發送紀錄。' }
  }
  if (cancelled.length === del.length && del.length > 0) {
    const one = cancelNote(cancelled)
    const by = (r: string) => cancelled.filter((x) => x.cancel_reason === r).length
    const split = !one && by('JOURNEY_STOPPED') > 0 && by('ENROLLMENT_ENDED') > 0
    const reasons = split ? `（旅程被停止 ${by('JOURNEY_STOPPED')} 則、客戶中途結束 ${by('ENROLLMENT_ENDED')} 則）` : ''
    const why = one ? `因為${one}，` : ''
    if (note) {
      return { q, strong: `已知 ${cancelled.length} 則沒有送出。`, rest: `${why}已經取消${reasons}。${note}` }
    }
    return { q, strong: '沒有送出。', rest: `${why}${cancelled.length} 則訊息已取消、沒有送出${reasons}。` }
  }
  if (del.length > 0) {
    // 走到這裡：沒有送出、失敗、排隊中的，且不全是取消，所以一定有略過的
    const skipped = del.filter((x) => x.status === 'SKIPPED').length
    return note
      ? { q, strong: `已知 ${skipped} 則沒有發。`, rest: `原因見下方的訊息發送紀錄。${note}` }
      : { q, strong: '沒有。', rest: `有 ${del.length} 則訊息未發送，原因見下方的訊息發送紀錄。` }
  }
  if (d.status === 'ABORTED') return { q, strong: '沒有，之後也不會送出。' }
  if (d.status === 'FAILED') return { q, strong: '沒有。', rest: '發生錯誤前沒有送出任何訊息。' }
  if (TERMINAL.has(d.status) && walkedSend(d)) {
    return { q, strong: '查不到發送結果。', rest: '這位客戶走過「發送訊息」步驟，但目前查不到訊息的發送紀錄，請聯絡技術人員確認。' }
  }
  if (TERMINAL.has(d.status)) return { q, strong: '沒有。', rest: '這個旅程沒有發送過訊息。' }
  return { q, strong: '還沒有。', rest: '這位客戶還沒走到「發送訊息」的步驟，所以目前沒有收到任何訊息。' }
}

/** 摘要卡三問的答案（docs/ui/enrollment-trace.md「摘要組句」） */
export function buildSummary(d: EnrollmentDetail, def: JourneyVersion | null, defState: DefState, now: Date): SummaryVM {
  const q1 = '這位客戶現在在哪？'
  const q2 = '接下來會發生什麼？'
  const step = currentStepName(d, def)
  const pending = d.delivery_history.filter((x) => x.status === 'PENDING').length
  const msg = messageRow(d, now)
  const ended = d.terminated_at ? plainAt(d.terminated_at, now) : ''
  const next = upcomingSteps(d, def)[0]
  const noDef = defState !== 'ok' && defState !== 'loading' ? '暫時無法顯示後續步驟。' : undefined

  switch (d.status) {
    case 'WAITING': {
      const wc = d.wake_condition
      const open = [...d.trace].reverse().find((t) => t.exited_at === null)
      const waited = open ? `已等 ${formatDuration(now.getTime() - new Date(open.entered_at).getTime())}。` : undefined
      const nextText = next ? `，下一步是「${next.title}」` : ''
      let row2: SummaryRow
      if (wc?.wake_at && wc.type !== 'EVENT') {
        const at = plainAt(wc.wake_at, now)
        row2 = defState === 'ok'
          ? { q: q2, strong: `${at} 之後`, rest: `自動繼續${nextText}。`, hint: '實際時間可能晚幾分鐘。' }
          : { q: q2, strong: `預計 ${at} 之後自動繼續。`, hint: noDef ?? '實際時間可能晚幾分鐘。' }
      } else if (wc && wc.type !== 'TIMER') {
        row2 = {
          q: q2,
          strong: '在等客戶的下一個動作。',
          rest: eventDeadline(d) ? `${plainAt(eventDeadline(d)!, now)} 之後還沒等到，會改走「沒等到」的路線。` : undefined,
          hint: noDef,
        }
      } else {
        row2 = { q: q2, strong: '時間到了會自動繼續。', rest: next ? `下一步是「${next.title}」。` : undefined, hint: noDef }
      }
      return { tone: 'warning', rows: [{ q: q1, strong: `在「${step}」這一步，等待中。`, rest: waited }, row2, msg], diagnostic: false }
    }
    case 'ACTIVE':
    case 'PENDING':
      return {
        tone: 'info',
        rows: [{ q: q1, strong: `處理中，目前在「${step}」這一步。` }, { q: q2, strong: '通常幾秒內會到下一步。' }, msg],
        diagnostic: false,
      }
    case 'FAILED':
      return {
        tone: 'danger',
        rows: [
          { q: q1, strong: `停在「${step}」，因為發生錯誤。`, rest: ended ? `${ended} 中斷。` : undefined },
          { q: q2, strong: '不會自動繼續。', rest: '需要技術人員處理，請不要重複操作。' },
          msg,
        ],
        diagnostic: true,
      }
    case 'ABORTED':
      return {
        tone: 'neutral',
        rows: [
          { q: q1, strong: `進度已中止，停在「${step}」。` },
          { q: q2, strong: '不會再有任何步驟。', rest: `原因：這個旅程已被停止${ended ? `（${ended}）` : ''}。` },
          msg,
        ],
        diagnostic: false,
      }
    case 'SUSPENDED':
      return {
        tone: 'neutral',
        rows: [{ q: q1, strong: `暫停在「${step}」。` }, { q: q2, strong: '恢復前不會繼續。' }, msg],
        diagnostic: false,
      }
    default: {
      const first =
        d.status === 'GOAL_MET'
          ? { strong: '這位客戶已達成目標，旅程結束。' }
          : d.status === 'EXITED'
            ? { strong: '這位客戶已提前離開旅程。' }
            : { strong: '旅程已走完。' }
      const row2: SummaryRow =
        pending > 0
          ? { q: q2, strong: '不會再有新的步驟。', rest: `還有 ${pending} 則訊息在排隊，送出後這裡會更新。` }
          : {
              q: q2,
              strong: '沒有後續步驟。',
              rest:
                d.status === 'GOAL_MET'
                  ? '達成目標後，就不會再走後面的步驟。'
                  : d.status === 'EXITED'
                    ? '提前離開後，就不會再走後面的步驟。'
                    : '旅程已經完整走完。',
            }
      return {
        tone: pending > 0 ? 'warning' : 'success',
        rows: [{ q: q1, ...first, rest: ended ? `${ended} 結束。` : undefined }, row2, msg],
        diagnostic: false,
      }
    }
  }
}

/** 管道名白話 */
export const channelLabel = (type: string) => channelText(type)

/** 「複製診斷資訊」：只含進度編號與時間，不含個資（enrollment-trace.md 狀態與互動） */
export function diagnosticText(d: EnrollmentDetail, now: Date): string {
  return [`進度編號：${d.enrollment_id}`, `資料時間（UTC）：${d.as_of}`, `複製時間（UTC）：${now.toISOString()}`].join('\n')
}
