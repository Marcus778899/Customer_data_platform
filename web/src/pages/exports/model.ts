// 匯出畫面的純邏輯（docs/ui/export.md；下載的組合表：export-ui.ruling.md §2）
import { ApiError } from '../../api/client'
import type { ExportColumn, ExportEvent, ExportList, ExportShare, ExportView, OutboundReader, Page } from '../../api/types'
import { shortTime } from '../../audience/time'
import type { Tone } from '../../format'
import { formatDuration, formatLocal } from '../../format'
import { isUnsure } from '../suppressions/model'

// ---------- 下載 ----------

export type Read<T> = { ok: T; error?: undefined } | { ok?: undefined; error: ApiError }
/** 同時重讀這一份與第一頁紀錄的結果 */
export interface Probe {
  view: Read<ExportView>
  events: Read<Page<ExportEvent>>
}

/** 還沒交給瀏覽器（①）的結果 */
export type Before =
  | { kind: 'handover'; known: ReadonlySet<string> }
  | { kind: 'login' | 'forbidden' | 'expired' | 'csvExpired' | 'unusable' }
  | { kind: 'retry'; error: ApiError }

/** 交給瀏覽器之後（③④）的提示 */
export type After =
  | { kind: 'started' | 'waiting' | 'login' | 'forbidden' | 'gone' | 'csvGone' }
  | { kind: 'unread'; error: ApiError | null }

const errorsOf = (p: Probe) => [p.view.error, p.events.error].filter((e): e is ApiError => e !== undefined)
export const isLogin = (e: ApiError) => e.status === 401
export const isForbidden = (e: ApiError) => e.status === 403 && e.code === 'FORBIDDEN'

export function judgeBefore(p: Probe): Before {
  const errors = errorsOf(p)
  if (errors.some(isLogin)) return { kind: 'login' }
  if (errors.some(isForbidden)) return { kind: 'forbidden' }
  const e = p.view.ok?.export
  if (e?.status === 'EXPIRED') return { kind: 'expired' }
  if (e?.status === 'READY' && !e.csv_available) return { kind: 'csvExpired' }
  if (errors.some((x) => x.status === 404) || (e && e.status !== 'READY')) return { kind: 'unusable' }
  if (errors.length > 0 || !p.events.ok) return { kind: 'retry', error: errors[0] }
  return { kind: 'handover', known: new Set(p.events.ok.items.map((x) => x.event_id)) }
}

/** 自己這一次的下載紀錄：不在按之前就有的那組裡（不比時間） */
export const isStarted = (events: readonly ExportEvent[], known: ReadonlySet<string>, me: string) =>
  events.some((x) => x.action === 'DOWNLOADED' && x.actor.user_id === me && !known.has(x.event_id))

/** ④：由上往下，新紀錄 → 401 → 403 → 到期 → CSV 過期 → 讀不到 → 還能下載 */
export function judgeAfter(p: Probe, known: ReadonlySet<string>, me: string): After {
  if (p.events.ok && isStarted(p.events.ok.items, known, me)) return { kind: 'started' }
  const errors = errorsOf(p)
  if (errors.some(isLogin)) return { kind: 'login' }
  if (errors.some(isForbidden)) return { kind: 'forbidden' }
  const e = p.view.ok?.export
  if (e?.status === 'EXPIRED') return { kind: 'gone' }
  if (e?.status === 'READY' && !e.csv_available) return { kind: 'csvGone' }
  if (errors.length > 0 || e?.status !== 'READY') return { kind: 'unread', error: errors[0] ?? null }
  return { kind: 'waiting' }
}

// ---------- 放、收回 ----------

/** 放、收回送出失敗時顯示哪一種 */
export type Failure =
  /** 第一次送出就 401：已被拒絕，交給既有的 401 處理 */
  | 'redirect'
  | 'login'
  | 'forbidden'
  | 'noReader'
  | 'revoked'
  | 'expired'
  | 'unusable'
  | 'unsure'
  | 'rejected'

export function judgeFailure(e: ApiError, sentBefore: boolean): Failure {
  if (isLogin(e)) return sentBefore ? 'login' : 'redirect'
  if (isForbidden(e)) return 'forbidden'
  if (e.code === 'OUTBOUND_READER_NOT_FOUND') return 'noReader'
  if (e.code === 'OUTBOUND_READER_REVOKED') return 'revoked'
  if (e.code === 'EXPORT_EXPIRED') return 'expired'
  if (e.code === 'EXPORT_NOT_READY' || e.status === 404) return 'unusable'
  return isUnsure(e) ? 'unsure' : 'rejected'
}

/** 帳號清單的一列：還能不能放、要附什麼說明 */
export type AccountState = 'free' | 'sameName' | 'shared' | 'revoked'

export function accountState(reader: OutboundReader, shares: readonly ExportShare[]): AccountState {
  if (reader.status === 'REVOKED') return 'revoked'
  const share = shares.find((s) => s.name === reader.name)
  if (share?.status === 'ACTIVE') return 'shared'
  return share?.status === 'MISSING' ? 'sameName' : 'free'
}

export const selectable = (s: AccountState) => s === 'free' || s === 'sameName'

/** 沒有可選的帳號時的說明；有可選的回 null */
export function noAccountText(readers: readonly OutboundReader[], shares: readonly ExportShare[]): string | null {
  if (readers.length === 0) return '還沒有任何對方的帳號。請維運人員建立。'
  if (readers.every((r) => r.status === 'REVOKED')) return '沒有可以用的帳號。請維運人員建立一個新的。'
  if (readers.some((r) => selectable(accountState(r, shares)))) return null
  return '可以用的帳號都已經放過這一份。要給別的對象，請維運人員建立新帳號。'
}

/** 「沒有人讀得到」的那一筆，有同名而且可用的新帳號才能重新放 */
export const canShareAgain = (share: ExportShare, readers: readonly OutboundReader[]) =>
  share.status === 'MISSING' && readers.some((r) => r.name === share.name && r.status === 'ACTIVE')

// ---------- 誰的結果算數 ----------

/**
 * 取號：讀取在「送出時」、寫入在「收到回應時」、結果不明在「判定時」。
 * 比畫面上那一份舊的結果，成功或失敗一律丟掉；丟掉的不影響還在路上的其他讀取。
 */
export function createClock() {
  let issued = 0
  let shown = 0
  return {
    ticket: () => ++issued,
    accept(at: number) {
      if (at < shown) return false
      shown = at
      return true
    },
  }
}

// ---------- 出件區知不知道誰讀得到 ----------

/** 有過不明的寫入（或按了「關閉並更新」）之後，下一次讀取成功之前 */
export interface Doubt {
  name: string | null
  /** 正在重讀 */
  checking: boolean
  /** 重讀失敗的原因；還沒重讀過就沒有 */
  error?: ApiError
}

export type Knowledge = 'known' | 'checking' | 'unsure'

export const knowledge = (doubt: Doubt | undefined): Knowledge => (!doubt ? 'known' : doubt.checking ? 'checking' : 'unsure')

/** 成功提示說的事，重讀到的清單還是不是這樣 */
export function noticeHolds(kind: ReaderKind, name: string, shares: readonly ExportShare[]) {
  const share = shares.find((s) => s.name === name)
  return kind === 'share' || kind === 'reshare' ? share?.status === 'ACTIVE' : share === undefined
}

// ---------- 對話框打開之後 ----------

export type ReaderKind = 'share' | 'reshare' | 'remove' | 'unshare'

export interface DialogRead {
  view: Read<ExportView>
  /** 只有放與重新放要帳號清單 */
  readers?: Read<readonly OutboundReader[]>
}

export type DialogState =
  | { kind: 'loading' | 'login' | 'forbidden' | 'expired' | 'unusable' | 'ready' }
  | { kind: 'error'; error: ApiError; what: 'view' | 'readers' }
  | { kind: 'changed'; why: 'shared' | 'revoked' | 'gone' | 'active' }

export function judgeDialog(kind: ReaderKind, read: DialogRead | null, opened?: ExportShare): DialogState {
  if (!read) return { kind: 'loading' }
  const errors = [read.view.error, read.readers?.error].filter((e): e is ApiError => e !== undefined)
  if (errors.some(isLogin)) return { kind: 'login' }
  if (errors.some(isForbidden)) return { kind: 'forbidden' }
  if (read.view.error?.status === 404) return { kind: 'unusable' }
  const e = read.view.ok?.export
  if (e?.status === 'EXPIRED') return { kind: 'expired' }
  if (e && e.status !== 'READY') return { kind: 'unusable' }
  if (errors.length > 0 || !e) return { kind: 'error', error: errors[0], what: read.view.error ? 'view' : 'readers' }
  if (kind === 'reshare') {
    const reader = read.readers?.ok?.find((r) => r.name === opened?.name)
    if (!reader) return { kind: 'changed', why: 'gone' }
    const state = accountState(reader, e.readers)
    if (state === 'shared' || state === 'revoked') return { kind: 'changed', why: state }
  }
  if (kind === 'remove' && opened?.status !== 'ACTIVE' && e.readers.some((s) => s.name === opened?.name && s.status === 'ACTIVE')) {
    return { kind: 'changed', why: 'active' }
  }
  return { kind: 'ready' }
}

/** 關掉對話框之後，清單還能不能信：送過東西，或讀到的跟畫面不一樣，就要重讀確認 */
export const mustConfirm = (sent: boolean, state: DialogState['kind']) =>
  sent || state === 'login' || state === 'expired' || state === 'unusable' || state === 'changed'

/** 收回是讓人停止讀取：還沒讀完、讀不到都照常可以送 */
export function maySend(kind: ReaderKind, state: DialogState['kind']) {
  return state === 'ready' || (kind === 'unshare' && (state === 'loading' || state === 'error'))
}

// ---------- 顯示 ----------

export const num = (n: number) => n.toLocaleString('en-US')

/** 期限與「讀到何時」一律寫年份 */
export const day = (iso: string) => formatLocal(iso).slice(0, 10)

/** 跨年才寫年份的日期 */
export function shortDay(iso: string, now = new Date()): string {
  return new Date(iso).getFullYear() === now.getFullYear() ? day(iso).slice(5) : day(iso)
}

export const when = shortTime

/** 「還有 6 天 23 小時」「還有 179 天」 */
export function timeLeft(iso: string, now: number): string {
  const ms = Math.max(0, Date.parse(iso) - now)
  const days = Math.floor(ms / 86_400_000)
  const left = days >= 30 ? `${num(days)} 天` : formatDuration(ms)
  return /^\d/.test(left) ? `還有 ${left}` : `還有${left}`
}

export function badge(e: ExportList): { tone: Tone; label: string } {
  if (e.status === 'PREPARING') return { tone: 'info', label: '製作中' }
  if (e.status === 'FAILED') return { tone: 'danger', label: '沒有做成' }
  if (e.status === 'EXPIRED') return { tone: 'neutral', label: '已到期' }
  return e.csv_available ? { tone: 'success', label: '可以使用' } : { tone: 'warning', label: 'CSV 已過期' }
}

/** 清單上的欄位：太多時屬性只寫個數 */
export function columnSummary(columns: readonly ExportColumn[]): string {
  if (columns.length <= 6) return columns.map((c) => c.header).join('、')
  const ids = columns.filter((c) => c.kind === 'IDENTIFIER').map((c) => c.header)
  return `${ids.join('、')}，另外 ${columns.length - ids.length} 個欄位`
}

/** 「Email、手機都沒有的」；只勾一種時「沒有 Email 的」（中英之間空一格） */
export function noIdentifierText(columns: readonly Pick<ExportColumn, 'kind' | 'header'>[]): string {
  const names = columns.filter((c) => c.kind === 'IDENTIFIER').map((c) => c.header)
  if (names.length !== 1) {
    const all = names.join('、')
    return `${all}${/[A-Za-z0-9]$/.test(all) ? ' ' : ''}都沒有的，不放`
  }
  const [name] = names
  const lead = /^[A-Za-z0-9]/.test(name) ? ' ' : ''
  const tail = /[A-Za-z0-9]$/.test(name) ? ' ' : ''
  return `沒有${lead}${name}${tail}的，不放`
}

export const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 10000) / 100}%` : '0%')

export const isPii = (c: ExportColumn) => c.kind === 'IDENTIFIER' || c.sensitivity === 'PII'

/** 現在會給幾人；算不出來回 null，不可當成 0 */
export const nowCount = (e: ExportList, suppressedSince: number | null) =>
  e.counts && suppressedSince !== null ? e.counts.exported - suppressedSince : null

/** 「重新登入」的結果：in = 還登入著；out = 已經去登入頁；其他 = 確認不了 */
export type LoginCheck = 'in' | 'out' | ApiError
export const uncheckedText = (e: ApiError) => `${e.status === 0 ? '現在連不上伺服器' : '伺服器暫時無法回應'}，確認不了登入狀態。請稍後再按一次。`

/** 連線與伺服器錯誤的一句話 */
export const serverText = (e: ApiError | null) => (e && e.status !== 0 ? '伺服器暫時無法回應，請稍後再試。' : '連不上伺服器，請稍後再試。')
