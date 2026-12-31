// 建立匯出的純邏輯（定案 export-create-ui-cases.md）：畫面不自己組條件，都在這裡判斷。
import type { ApiError } from '../../api/client'
import type { ExportColumn, ExportList, FieldDefinition, IdentifierType, NewExportBody } from '../../api/types'
import { isUnsure } from '../suppressions/model'
import { isForbidden, isLogin, num, type LoginCheck } from './model'

export const MAX_ATTRIBUTES = 50
/** 使用中的欄位一定有顯示名稱；型別上可能是 null */
export const fieldName = (f: Pick<FieldDefinition, 'display_name'>) => f.display_name ?? '（未命名欄位）'

/** 建立前沒有 columns[].header：識別碼用契約 export.md §4 的欄名 */
export const IDENTIFIER_HEADERS: Record<IdentifierType, string> = {
  EMAIL: 'Email',
  PHONE: '手機',
  MEMBER_ID: '會員編號',
  LINE_USER_ID: 'LINE 使用者 ID',
  DEVICE_ID: '裝置 ID',
}
export const IDENTIFIER_TYPES = Object.keys(IDENTIFIER_HEADERS) as IdentifierType[]
export const inOrder = (picked: ReadonlySet<IdentifierType>) => IDENTIFIER_TYPES.filter((t) => picked.has(t))

/** 屬性在畫面上的順序：一般與內部在前、個資在後；高度敏感不能勾 */
export function groupFields(fields: readonly FieldDefinition[]) {
  return {
    plain: fields.filter((f) => f.sensitivity === 'PUBLIC' || f.sensitivity === 'INTERNAL'),
    pii: fields.filter((f) => f.sensitivity === 'PII'),
    restricted: fields.filter((f) => f.sensitivity === 'RESTRICTED'),
  }
}

export interface Dropped {
  restricted: string[]
  gone: string[]
}
/** 欄位重讀後：勾選裡不能匯出的取消並點名（定案 1.1）；names = 先前看過的欄名 */
export function dropUnusable(
  picked: readonly string[],
  fields: readonly FieldDefinition[],
  names: ReadonlyMap<string, string>,
): { keep: string[]; dropped: Dropped | null } {
  const keep: string[] = []
  const dropped: Dropped = { restricted: [], gone: [] }
  for (const id of picked) {
    const field = fields.find((f) => f.field_id === id)
    if (field && field.sensitivity !== 'RESTRICTED') keep.push(id)
    else if (field) dropped.restricted.push(fieldName(field))
    else dropped.gone.push(names.get(id) ?? '（未知欄位）')
  }
  return { keep, dropped: keep.length === picked.length ? null : dropped }
}
export const droppedText = (d: Dropped) =>
  [...d.restricted.map((n) => `「${n}」剛被改成高度敏感，不能匯出`), ...d.gone.map((n) => `「${n}」剛被停用，不能再附上`)].join('，') +
  '，已經幫你取消。其他勾選都還在。'

// ---------- 版本（定案 1.3） ----------
export type Order = 'same' | 'newer' | 'older'
/** 人數的版本跟畫面上的條件比 */
export const compareVersion = (preview: number, audience: number): Order =>
  preview === audience ? 'same' : preview > audience ? 'newer' : 'older'

// ---------- 能不能按、說什麼（定案 1.2，由上往下第一個符合） ----------
export interface RailInput {
  previewError?: ApiError
  /** 受眾換版重讀失敗 */
  rereadFailed: boolean
  /** 受眾重讀中、名稱讀取中、人數計算中、版本對不上 */
  waiting: boolean
  /** 勾了聯絡方式 */
  checked: boolean
  counts?: { members: number; exported: number }
}
export type RailKind = 'role' | 'rereadFailed' | 'wait' | 'tooSlow' | 'failed' | 'nobody' | 'none' | 'empty' | 'ready'
export interface Verdict {
  kind: RailKind
  /** 主按鈕（tooSlow 是「不等人數，直接做…」）能不能按 */
  enabled: boolean
  text: string
}
const NEED = '至少勾一種聯絡方式，才算得出名單有幾人。'
export function judgeRail({ previewError, rereadFailed, waiting, checked, counts }: RailInput): Verdict {
  const off = (kind: RailKind, text: string): Verdict => ({ kind, enabled: false, text })
  if (previewError && isForbidden(previewError)) return off('role', '你的角色已經不能匯出名單。請管理員來做。')
  if (rereadFailed) return off('rereadFailed', '讀到新的條件才能匯出。')
  if (waiting) return off('wait', checked ? '算好就可以按。' : NEED)
  if (previewError?.code === 'AUDIENCE_QUERY_TIMEOUT') {
    return { kind: 'tooSlow', enabled: checked, text: checked ? '' : '至少勾一種聯絡方式才能做。' }
  }
  if (previewError || !counts) return off('failed', '算出人數才能匯出。')
  if (counts.members === 0) return off('nobody', '這個受眾現在沒有人。名單會是空的，所以不能匯出。')
  if (!checked) return off('none', NEED)
  if (counts.exported === 0) return off('empty', '名單會是空的。換一種聯絡方式，或調整受眾。')
  return { kind: 'ready', enabled: true, text: '按下去會再請你確認一次。' }
}
export const canResend = (v: Verdict) => v.enabled && (v.kind === 'ready' || v.kind === 'tooSlow')

// ---------- 「不知道有沒有同意」（定案 1.4） ----------
export type Consent = 'none' | 'some' | 'noRule' | 'all' | 'allUnread'
/** rules：使用中的退訂欄位有幾個；null = 讀取中；'failed' = 讀不到 */
export function consentText(unknown: number, exported: number, rules: number | null | 'failed'): Consent {
  if (unknown === 0 || exported === 0) return 'none'
  if (unknown < exported) return 'some'
  if (rules === 'failed') return 'allUnread'
  return rules === 0 ? 'noRule' : 'all'
}

// ---------- 同一份（定案第 4 節） ----------
/** 識別碼比 key、屬性比 field_id，都當集合比 */
export const contentKey = (b: Pick<NewExportBody, 'segment_version' | 'identifiers' | 'attributes'>) =>
  JSON.stringify([b.segment_version, [...b.identifiers].sort(), [...b.attributes].sort()])
export const exportContent = (e: { segment_version: number; columns: readonly ExportColumn[] }) =>
  contentKey({
    segment_version: e.segment_version,
    identifiers: e.columns.filter((c) => c.kind === 'IDENTIFIER').map((c) => c.key as IdentifierType),
    attributes: e.columns.filter((c) => c.kind === 'ATTRIBUTE').map((c) => c.field_id!),
  })

/** 未確認的這一串 */
export interface Run {
  /** 第一次送出前，這個受眾最新 100 筆的 export_id */
  known: ReadonlySet<string>
  /** 送出過的每一份 */
  sent: NewExportBody[]
}
/** 這個受眾、自己建立、不在記下的那組裡、版本與欄位跟送出過的任何一份相同 */
export const sameExport = (e: ExportList, run: Run, me: string) =>
  e.created_by.user_id === me &&
  !run.known.has(e.export_id) &&
  run.sent.some((s) => s.segment_id === e.segment_id && contentKey(s) === exportContent(e))

/** 清單新到舊：讀到第一筆記下的就停（done），先碰到符合的就是最新的那一份 */
export function findMine(items: readonly ExportList[], run: Run, me: string): { found: ExportList | null; done: boolean } {
  for (const e of items) {
    if (run.known.has(e.export_id)) return { found: null, done: true }
    if (sameExport(e, run, me)) return { found: e, done: true }
  }
  return { found: null, done: false }
}

// ---------- 建立的狀態（定案 2.1） ----------
export type Why =
  | { kind: 'offline' | 'server' | 'invalid' | 'rejected'; error: ApiError }
  | { kind: 'login' | 'forbidden' | 'inProgress' | 'deleted' }
  | { kind: 'conflict' }
export type Flow =
  | { step: 'idle' }
  /** 沒開始：沒有未確認的 */
  | { step: 'unstarted'; why: Why }
  | { step: 'unsure'; how: 'sent' | 'check' | 'login' | 'forbidden'; error: ApiError; run: Run }
  | { step: 'unseen'; run: Run }
  /** 這次被擋，但先前還有沒確認的 */
  | { step: 'blocked'; why: Why; run: Run }

export const runOf = (f: Flow): Run | null => (f.step === 'idle' || f.step === 'unstarted' ? null : f.run)
/** 對話框直接關掉、說明放在頁面上方的原因 */
export const isAuto = (why: Why) => why.kind === 'conflict' || why.kind === 'invalid' || why.kind === 'rejected'

function sendFailure(error: ApiError): Why {
  if (isLogin(error)) return { kind: 'login' }
  if (isForbidden(error)) return { kind: 'forbidden' }
  if (error.code === 'AUDIENCE_NOT_FOUND') return { kind: 'deleted' }
  if (error.code === 'AUDIENCE_CONFLICT') return { kind: 'conflict' }
  if (error.code === 'EXPORT_IN_PROGRESS') return { kind: 'inProgress' }
  return error.status === 400 ? { kind: 'invalid', error } : { kind: 'rejected', error }
}
/** 送出失敗之後；known = 第一次送出前記下的 */
export function afterSend(run: Run | null, now: NewExportBody, known: ReadonlySet<string>, error: ApiError): Flow | 'login' {
  if (isUnsure(error)) {
    return { step: 'unsure', how: 'sent', error, run: { known: run?.known ?? known, sent: [...(run?.sent ?? []), now] } }
  }
  if (isLogin(error) && !run) return 'login'
  const why = sendFailure(error)
  return run ? { step: 'blocked', why, run } : { step: 'unstarted', why }
}

/** 「先讀已有的」失敗：還沒送出 */
export function preFailure(error: ApiError): Flow {
  const why: Why = isLogin(error)
    ? { kind: 'login' }
    : isForbidden(error)
      ? { kind: 'forbidden' }
      : { kind: error.status === 0 ? 'offline' : 'server', error }
  return { step: 'unstarted', why }
}

export type AfterCheck = { to: 'export'; id: string; earlier: boolean } | { to: 'send' } | { to: 'flow'; flow: Flow }
export function afterCheck(
  run: Run,
  now: NewExportBody,
  result: { found: ExportList | null; error?: undefined } | { found?: undefined; error: ApiError },
  thenSend: boolean,
): AfterCheck {
  const { error } = result
  if (error) {
    const how = isLogin(error) ? 'login' : isForbidden(error) ? 'forbidden' : 'check'
    return { to: 'flow', flow: { step: 'unsure', how, error, run } }
  }
  const { found } = result
  if (found) return { to: 'export', id: found.export_id, earlier: exportContent(found) !== contentKey(now) }
  return thenSend ? { to: 'send' } : { to: 'flow', flow: { step: 'unseen', run } }
}

/** 取消 = 關閉 = Esc；回 null = 忙碌中，什麼都不變 */
export function afterClose(flow: Flow, busy: boolean): { flow: Flow; deleted: boolean } | null {
  if (busy) return null
  if ((flow.step === 'unstarted' || flow.step === 'blocked') && flow.why.kind === 'deleted') return { flow, deleted: true }
  return { flow: flow.step === 'unstarted' ? { step: 'idle' } : flow, deleted: false }
}

export type AfterLogin = 'confirm' | 'check' | 'out' | 'failed'
export function afterLogin(flow: Flow, result: LoginCheck): AfterLogin {
  if (result === 'out') return 'out'
  if (result !== 'in') return 'failed'
  return flow.step === 'unstarted' ? 'confirm' : 'check'
}

/** 留在原頁的「登入過期」要不要提醒先看匯出紀錄（C8） */
export const REMIND = '要重新輸入密碼的話，登入後先到「匯出紀錄」看有沒有這一份。'

// ---------- 那一句（定案 2.2、2.3）：對話框與頁面共用 ----------
export interface TextContext {
  /** 受眾名稱 */
  name: string
  /** 畫面上的條件；reading／failed = 換版還沒讀到或讀不到 */
  audience: { version: number; who: string; phase: 'reading' | 'failed' | 'read' }
  /** 欄位重讀的結果 */
  fields: { phase: 'reading' | 'failed' | 'read'; dropped: Dropped | null }
  /** 現在會送的內容（contentKey） */
  now: string
}
export interface Said {
  tone: 'error' | 'warn' | 'info'
  /** 粗體的第一句 */
  lead: string
  rest?: string
  error?: ApiError
  remind?: boolean
}

/** 名字夾在中文裡：開頭或結尾是英文字母、數字的那一側加空格 */
export const spacedName = (name: string) => `${/^[A-Za-z0-9]/.test(name) ? ' ' : ''}${name}${/[A-Za-z0-9]$/.test(name) ? ' ' : ''}`
export const changedBy = (who: string) => (who ? `剛被${spacedName(who)}改過` : '剛用管理金鑰改過')

/** 有未確認的、又被版本、欄位、其他 4xx 擋下來：右欄只說送了沒有；發生什麼事寫在頁面上方（topNotice） */
function blockedText(why: Why, ctx: TextContext): Said {
  // 上方在講欄位的時候不附請求編號
  const quiet = !ctx.fields.dropped && ctx.fields.phase === 'read'
  return {
    tone: 'warn',
    lead: '這次沒有開始製作。',
    rest: '先前送出的那一次還沒看到，再送一次會先查一遍。',
    error: quiet && (why.kind === 'invalid' || why.kind === 'rejected') ? why.error : undefined,
  }
}

function unstartedText(why: Why, ctx: TextContext): Said {
  const said = (rest: string, error?: ApiError): Said => ({ tone: 'warn', lead: NOT_STARTED, rest, error })
  if (why.kind === 'conflict') {
    const { version, who, phase } = ctx.audience
    if (phase === 'reading') return said(`「${ctx.name}」剛被改過，正在讀新的條件。`)
    if (phase === 'failed') return said(`「${ctx.name}」剛被改過，但現在讀不到新的條件。`)
    return said(`「${ctx.name}」${changedBy(who)}，現在是第 ${version} 版。條件已經換成新的，人數跟著重算，勾選還在，看過再按一次。`)
  }
  if (why.kind === 'invalid') {
    const { phase, dropped } = ctx.fields
    if (dropped) return said(droppedText(dropped) + '看過再按一次。')
    if (phase === 'reading') return said('')
    if (phase === 'failed') return said(UNREADABLE)
  }
  return said(RELOAD, why.kind === 'invalid' || why.kind === 'rejected' ? why.error : undefined)
}

export function flowText(flow: Flow, ctx: TextContext): Said | null {
  if (flow.step === 'idle') return null
  if (flow.step === 'unseen') {
    const last = flow.run.sent[flow.run.sent.length - 1]
    return contentKey(last) === ctx.now
      ? { tone: 'info', lead: '查過了，還沒看到這次的名單。', rest: '可以再送一次：會先再查一遍，有就直接帶你過去。' }
      : {
          tone: 'info',
          lead: '先前送出的那一份還沒看到。',
          rest: '再送一次會先查一遍，有就帶你去看那一份，沒有才照現在的勾選製作。',
        }
  }
  const error = (lead: string, rest?: string, extra: Partial<Said> = {}): Said => ({ tone: 'error', lead, rest, ...extra })
  if (flow.step === 'unsure') {
    if (flow.how === 'login') return error('登入已經過期，不確定有沒有開始製作。', undefined, { remind: true })
    if (flow.how === 'forbidden') {
      return error('你的角色已經不能匯出名單，不確定有沒有開始製作。', '請管理員到匯出紀錄查。')
    }
    const extra = { error: flow.error }
    if (flow.how === 'check') return error('還是查不到，不確定有沒有開始製作。', '請稍後再查一次。', extra)
    return flow.error.status === 0
      ? error('連線中斷，不確定有沒有開始製作。', '先查有沒有，再決定要不要重送。', extra)
      : error('伺服器暫時無法回應，不確定有沒有開始製作。', undefined, extra)
  }
  const { why } = flow
  const again = flow.step === 'blocked'
  const not = again ? '這次沒有開始製作' : '沒有開始製作'
  switch (why.kind) {
    case 'offline':
      return error(`${not}，現在連不上伺服器。`, '還沒送出，可以再按一次。')
    case 'server':
      return error(`${not}，伺服器暫時無法回應。`, '還沒送出，可以再按一次。', { error: why.error })
    case 'login':
      return error(`${not}，登入已經過期。`, undefined, { remind: again })
    case 'forbidden':
      return again
        ? error(`${not}，你的角色已經不能匯出名單。`, '先前送出的那一次，請管理員到匯出紀錄查。')
        : error(`${not}，你的角色已經不能匯出名單。`, '請管理員來做。')
    case 'inProgress':
      return again
        ? { tone: 'warn', lead: `你已經有一份「${ctx.name}」正在製作，`, rest: '這次沒有開始製作。正在做的可能就是先前送出的那一次。' }
        : { tone: 'warn', lead: `你已經有一份「${ctx.name}」正在製作，`, rest: '這次沒有另外開始。做完再匯出下一份。' }
    case 'deleted':
      return again
        ? error(`這個受眾已經被刪除，${not}。`, '先前送出的那一次可能已經做成，請到匯出紀錄看。')
        : error(`這個受眾已經被刪除，${not}。`, '以前匯出過的名單和紀錄不受影響。')
    default:
      return again ? blockedText(why, ctx) : unstartedText(why, ctx)
  }
}

/** 第一次送出時換新值被擋、人還登入著或問不到：伺服器已經拒絕，沒有送成 */
export const NOT_SENT: Said = { tone: 'error', lead: '這次沒有開始製作。', rest: '可以再按一次。' }

// ---------- 頁面上方：換版、409、欄位被取消（ratify-v0.5.0.md 1.3） ----------
const NOT_STARTED = '還沒有開始製作。'
const RELOAD = '請重新整理再試一次。'
const UNREADABLE = '勾選的欄位裡有不能匯出的，但現在讀不到是哪一個。'

/** 一段裡的字；陣列裡的那一截不拆行 */
export type Piece = string | [string]
export interface Paragraph {
  /** 粗體的「還沒有開始製作。」 */
  lead?: string
  parts: Piece[]
  error?: ApiError
}
export interface TopInput {
  /** 上方收掉之後被哪一種擋 */
  block: { kind: 'conflict' } | { kind: 'invalid' | 'rejected'; error: ApiError } | null
  /** 上方收掉之後條件換版過（新條件讀到了、畫面換上了） */
  changed: boolean
  /** 右欄有先前那一次 */
  unconfirmed: boolean
  name: string
  audience: TextContext['audience']
  fields: TextContext['fields']
}

/** 只看現在的狀態，不看哪件事先發生；回 0～2 段：欄位、換版 */
export function topNotice({ block, changed, unconfirmed, name, audience, fields }: TopInput): Paragraph[] {
  const { dropped } = fields
  const invalid = block?.kind === 'invalid'
  let first: Paragraph | null = dropped
    ? { parts: [droppedText(dropped)] }
    : invalid && fields.phase === 'failed'
      ? { parts: [UNREADABLE] }
      : null
  /** 欄位那邊沒有事，才寫「勾選還在」 */
  const quiet = !dropped && !(invalid && fields.phase !== 'read')

  let second: Paragraph | null = null
  if (changed || block?.kind === 'conflict') {
    const { version, who, phase } = audience
    const head: Piece[] = [`「${name}」${changedBy(who)}，現在是`, [`第 ${version} 版`], '。條件已經換成新的，']
    const still = quiet ? '勾選都還在。' : ''
    second = {
      parts:
        phase === 'reading'
          ? [`「${name}」剛被改過，正在讀新的條件。`]
          : phase === 'failed'
            ? [`「${name}」剛被改過，但現在讀不到新的條件。`]
            : unconfirmed
              ? [...head, ['請先看過。'], still]
              : block?.kind === 'conflict'
                ? [...head, `人數跟著重算，${quiet ? '勾選還在，' : ''}`, ['看過再按一次。']]
                : [...head, ['請先看過再匯出。'], still],
    }
  }

  if (!unconfirmed && block) {
    if (block.kind === 'conflict') second = { ...second!, lead: NOT_STARTED }
    else if (invalid && fields.phase === 'reading') first = { lead: NOT_STARTED, parts: first?.parts ?? [] }
    else if (first) first = { ...first, lead: NOT_STARTED }
    else if (second) second = { ...second, lead: NOT_STARTED }
    else first = { lead: NOT_STARTED, parts: [RELOAD], error: block.error }
  }
  return [first, second].filter((p): p is Paragraph => p !== null)
}

// ---------- 確認對話框（打開時固定） ----------
export interface Content {
  body: NewExportBody
  /** 放進名單幾人；null = 不等人數 */
  people: number | null
  consentUnknown: number
  /** 欄名：先識別碼、後屬性 */
  headers: string[]
  /** 裡面的個資欄名 */
  pii: string[]
}
export function consentLine(c: Content): string {
  if (c.people === null) return ''
  if (c.consentUnknown === 0) return ''
  return c.consentUnknown >= c.people ? '全部都不知道有沒有同意收行銷訊息' : `其中 ${num(c.consentUnknown)} 人不知道有沒有同意收行銷訊息`
}
/** 「Email、手機和姓名」 */
export const listAnd = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join('、')}和${names[names.length - 1]}`
