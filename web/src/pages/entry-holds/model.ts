// 等待放行的純邏輯（docs/ui/audience-surge.md）
import type { EntryHold } from '../../api/types'

export const num = (n: number) => n.toLocaleString('en-US')

/** 重打的人數：接受逗號、空白、全形數字 */
export const normalizeCount = (typed: string) => typed.normalize('NFKC').replace(/[,\s]/g, '')

export const countMatches = (typed: string, waiting: number) => normalizeCount(typed) === String(waiting)

/** 現在的人數已不超過上限（入口仍然停著） */
export const isUnder = (h: EntryHold) => h.waiting_count <= h.threshold

/** 量尺：超過時深色是上限佔多少；沒超過時是目前人數佔上限多少 */
export function gaugePercent(h: EntryHold): number {
  const ratio = isUnder(h) ? h.waiting_count / h.threshold : h.threshold / h.waiting_count
  return Math.round(ratio * 1000) / 10
}

/** 超過多少：兩倍以上寫倍數，否則寫多幾人 */
export function excessText(h: EntryHold): string {
  const ratio = h.waiting_count / h.threshold
  return ratio >= 2 ? `這次約 ${num(Math.round(ratio))} 倍` : `這次多 ${num(h.waiting_count - h.threshold)} 人`
}

export const waitingTotal = (holds: readonly EntryHold[]) => holds.reduce((sum, h) => sum + h.waiting_count, 0)

/** 誰處理的；系統取消寫「系統」，管理金鑰沒有使用者 */
export const resolverName = (h: EntryHold) =>
  h.status === 'CANCELLED' ? '系統' : (h.resolved_by?.display_name ?? '管理金鑰')

export type HoldMode = 'release' | 'skip' | 'restore'

export interface Resolved {
  mode: HoldMode
  hold: EntryHold
}

/** 重讀的原因：人數變多、已結束、沒有回應 */
export type Cause = 'changed' | 'closed' | 'failed'

export type Notice =
  /** increased = 重讀到的人數真的比剛才送的多 */
  | { type: 'changed'; previous: number; increased: boolean }
  /** action = 剛才送的是哪一個；重讀後畫面可能已換成恢復入口 */
  | { type: 'failed'; requestId: string | null; action: string }
  | { type: 'rejected'; requestId: string | null }

export type View =
  | { kind: 'form'; notice?: Notice }
  /** 人數變多，但讀不到新的 */
  | { kind: 'unread' }
  /** 不知道有沒有送成 */
  | { kind: 'unknown' }
  /** 已經不是 OPEN；notSent = 確定是別人先處理的 */
  | { kind: 'closed'; hold: EntryHold; notSent: boolean }
  /** 已經不是 OPEN，但讀不到細節 */
  | { kind: 'stale'; unsure: boolean }
  | { kind: 'gone' }
  /** unsure = 不能斷言剛才那次沒有送成 */
  | { kind: 'forbidden'; unsure: boolean }

export interface Reread {
  cause: Cause
  mode: HoldMode
  /** 剛才送出的人數 */
  submitted: number
  requestId: string | null
  /** 重讀結果；status = 讀失敗的 HTTP 狀態（斷線、逾時為 0） */
  result: { hold: EntryHold } | { status: number }
  /** 這個對話框裡有過結果不明的送出 */
  unsureHere: boolean
  /** 之前（含關掉的對話框）對這一批有過結果不明的送出 */
  unsureBefore: boolean
  userId: string
}

export interface AfterReread {
  view: View
  mode: HoldMode
  /** 有新的一批資料就換上 */
  hold?: EntryHold
  /** 要清掉重打的人數 */
  retype: boolean
}

export const actionName = (mode: HoldMode) => (mode === 'skip' ? '略過' : mode === 'restore' ? '恢復' : '放行')

/** 重讀之後畫面該停在哪裡 */
export function afterReread(r: Reread): AfterReread {
  const stay = (view: View): AfterReread => ({ view, mode: r.mode, retype: false })
  if ('status' in r.result) {
    if (r.result.status === 404) return stay({ kind: 'gone' })
    if (r.result.status === 403) return stay({ kind: 'forbidden', unsure: true })
    if (r.cause === 'closed') return stay({ kind: 'stale', unsure: r.unsureHere || r.unsureBefore })
    return stay({ kind: r.cause === 'changed' ? 'unread' : 'unknown' })
  }
  const now = r.result.hold
  if (now.status !== 'OPEN') {
    // 關掉對話框前那次結果不明、現在又是自己名下：可能就是那次送成的
    const ownEarlier = r.unsureBefore && now.resolved_by?.user_id === r.userId
    return stay({ kind: 'closed', hold: now, notSent: !r.unsureHere && !ownEarlier })
  }
  const failure: Notice = { type: 'failed', requestId: r.requestId, action: actionName(r.mode) }
  // 沒有人可以放行或略過，只剩恢復入口
  if (now.waiting_count === 0) return { view: { kind: 'form', notice: failure }, mode: 'restore', hold: now, retype: false }
  const increased = now.waiting_count > r.submitted
  if (r.cause === 'changed' || increased) {
    return {
      view: { kind: 'form', notice: { type: 'changed', previous: r.submitted, increased } },
      // 恢復入口時又有人在等：改走放行，要重打人數
      mode: r.mode === 'restore' ? 'release' : r.mode,
      hold: now,
      retype: true,
    }
  }
  return { view: { kind: 'form', notice: failure }, mode: r.mode, hold: now, retype: false }
}
