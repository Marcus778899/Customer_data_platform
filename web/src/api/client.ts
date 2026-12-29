// 所有呼叫走相對路徑 /api/v1（dev server 轉給後端，見契約 §1）。
// session 的寫入請求（非 GET，登入／登出除外）帶 X-XSRF-TOKEN（docs/contracts/auth.md §1.1）。
import type {
  CurrentUser,
  Audience,
  AudienceCounts,
  AudienceSummary,
  AudienceVersion,
  Definition,
  DefinitionStatus,
  Delivery,
  Estimate,
  EventDefinition,
  EventPatch,
  FieldDefinition,
  FieldPatch,
  FieldScope,
  FieldValues,
  NewEventBody,
  NewFieldBody,
  PlatformSettings,
  Sample,
  Draft,
  EntryHold,
  EntryHoldPage,
  DraftDefinition,
  DraftLayout,
  Issue,
  ValidationReport,
  EnrollmentDetail,
  EnrollmentSummary,
  JourneyDetail,
  JourneySummary,
  JourneyVersion,
  NodeStats,
  Page,
  Review,
  ProfileDetail,
  ProfileSummary,
  IdentifierType,
  ImportResult,
  NewImportBody,
  ProfileSuppression,
  RulePreview,
  Suppression,
  SuppressionDetail,
  SuppressionImport,
  SuppressionPage,
  SuppressionRule,
  ExportEvent,
  ExportList,
  ExportPreview,
  ExportStatus,
  ExportView,
  NewExportBody,
  OutboundReader,
} from './types'

export class ApiError extends Error {
  readonly status: number
  readonly code: string | null
  readonly requestId: string | null
  /** 429 的 Retry-After（秒）；其他情況為 null */
  readonly retryAfter: number | null
  /** 400 VALIDATION_FAILED 的 errors（契約 journeys.md §3）；其他情況為空陣列 */
  readonly issues: Issue[]
  /** 回應的 detail（例：409 FIELD_IN_USE 寫使用中的受眾名稱） */
  readonly detail: string | null
  constructor(
    status: number,
    code: string | null,
    requestId: string | null,
    message?: string,
    retryAfter: number | null = null,
    issues: Issue[] = [],
    detail: string | null = null,
  ) {
    super(message ?? `HTTP ${status}`)
    this.issues = issues
    this.detail = detail
    this.status = status
    this.code = code
    this.requestId = requestId
    this.retryAfter = retryAfter
  }
}

// 任何 API 回 401 UNAUTHENTICATED → 由 App 導回登入（契約 §3）
let onUnauthorized: (() => void) | null = null
let unauthorizedTimer: number | null = null
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn
}
/**
 * 同時到達的多個 401 合併成一次導向（延到下一個工作週期處理）。
 * 登入後任何請求仍回 401 都會再導回登入頁（契約 §3）：這是設計，不是競態；
 * 測試的模擬必須讓登入後的所有請求都帶 session（login-return-flaky-fix 根因）。
 */
function notifyUnauthorized() {
  if (unauthorizedTimer !== null) return
  unauthorizedTimer = window.setTimeout(() => {
    unauthorizedTimer = null
    onUnauthorized?.()
  }, 0)
}

// 讀取資料（GET）回 403 FORBIDDEN → 由 App 顯示整頁無權限
let onForbidden: (() => void) | null = null
export function setForbiddenHandler(fn: (() => void) | null) {
  onForbidden = fn
}

/** false = 留在原頁由畫面自己說明；函式 = 收到回應那一刻才問 */
type Gate = boolean | (() => boolean)
const passes = (g: Gate | undefined) => (typeof g === 'function' ? g() : g !== false)

interface Options {
  body?: unknown
  /** false = 401 不導回登入（登入、/me 自行處理） */
  redirectOn401?: Gate
  /** false = 不帶 X-XSRF-TOKEN（登入、登出） */
  csrf?: boolean
  /** false = 403 FORBIDDEN 不切整頁無權限（區塊內自行顯示） */
  pageOn403?: Gate
  /** 超過就放棄，當成連不上 */
  timeoutMs?: number
  /** 換 CSRF 後自動重送的前一刻問一次；false = 不送（例：已經離開那一頁） */
  mayResend?: () => boolean
}

/** 每次送出前讀 cookie 當下的值，不快取（契約 §1.1） */
function xsrfToken(): string | null {
  for (const part of document.cookie.split(';')) {
    const c = part.trim()
    if (c.startsWith('XSRF-TOKEN=')) return decodeURIComponent(c.slice('XSRF-TOKEN='.length))
  }
  return null
}

async function toError(res: Response): Promise<ApiError> {
  const body: { code?: string; request_id?: string; detail?: string; errors?: Issue[] } | null = await res.json().catch(() => null)
  const ra = Number.parseInt(res.headers.get('Retry-After') ?? '', 10)
  return new ApiError(
    res.status,
    body?.code ?? null,
    body?.request_id ?? res.headers.get('X-Request-Id'),
    undefined,
    Number.isFinite(ra) && ra >= 0 ? ra : null,
    Array.isArray(body?.errors) ? body.errors : [],
    body?.detail ?? null,
  )
}

async function send(method: string, path: string, opts: Options): Promise<Response> {
  const init: RequestInit = { method, credentials: 'same-origin' }
  const headers: Record<string, string> = {}
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(opts.body)
  }
  if (method !== 'GET' && opts.csrf !== false) {
    const token = xsrfToken()
    if (token) headers['X-XSRF-TOKEN'] = token
  }
  if (Object.keys(headers).length) init.headers = headers
  if (opts.timeoutMs) init.signal = AbortSignal.timeout(opts.timeoutMs)
  try {
    return await fetch(path, init)
  } catch {
    throw new ApiError(0, null, null, '連不上伺服器')
  }
}

async function request<T>(method: string, path: string, opts: Options = {}): Promise<T> {
  let res = await send(method, path, opts)
  let err: ApiError | null = res.ok ? null : await toError(res)
  // CSRF_INVALID：重取 /auth/me 換新 cookie 值後，原請求重試一次（仍失敗就交給畫面）
  // 換新沿用原請求的時間上限；送出的前一刻 mayResend 說不行就不送，交出原本那個錯誤
  if (err && method !== 'GET' && opts.csrf !== false && err.status === 403 && err.code === 'CSRF_INVALID') {
    await request<CurrentUser>('GET', '/api/v1/auth/me', { redirectOn401: false, timeoutMs: opts.timeoutMs })
    if (!opts.mayResend || opts.mayResend()) {
      res = await send(method, path, opts)
      err = res.ok ? null : await toError(res)
    }
  }
  if (err) {
    if (err.status === 401 && err.code !== 'INVALID_CREDENTIALS' && passes(opts.redirectOn401)) notifyUnauthorized()
    if (err.status === 403 && err.code === 'FORBIDDEN' && method === 'GET' && passes(opts.pageOn403)) onForbidden?.()
    throw err
  }
  if (res.status === 204) return undefined as T
  // clone：同一個回應被重複讀取（例如開發模式下 effect 執行兩次、共用同一個進行中的請求）時不會因 body 已用過而失敗
  return (await res.clone().json()) as T
}

const enc = encodeURIComponent
function qs(params: Record<string, string | number | undefined>) {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${enc(String(v))}`)
  return parts.length ? `?${parts.join('&')}` : ''
}

export const getMe = () => request<CurrentUser>('GET', '/api/v1/auth/me', { redirectOn401: false })
/** 「重新登入」：先問還登不登入；401 照既有處理到登入頁（stay 可要求留在原頁） */
export const checkSession = (stay: Stay = {}) =>
  request<CurrentUser>('GET', '/api/v1/auth/me', { redirectOn401: stay.redirectOn401, timeoutMs: 30_000 })
export const login = (email: string, password: string) =>
  request<void>('POST', '/api/v1/auth/login', { body: { email, password }, redirectOn401: false, csrf: false })
export const logout = () => request<void>('POST', '/api/v1/auth/logout', { redirectOn401: false, csrf: false })
export const changePassword = (current_password: string, new_password: string) =>
  request<void>('POST', '/api/v1/auth/password', { body: { current_password, new_password } })

/** q 省略 = 最近 Enrollment 瀏覽（journey-engine §4） */
export const listEnrollments = (p: { q?: string; status?: string; journey_id?: string; cursor?: string }) =>
  request<Page<EnrollmentSummary>>(
    'GET',
    `/api/v1/enrollments${qs({ q: p.q, status: p.status, journey_id: p.journey_id, cursor: p.cursor })}`,
  )
export const getEnrollment = (id: string) => request<EnrollmentDetail>('GET', `/api/v1/enrollments/${enc(id)}`)
export const listDeliveries = (id: string, cursor: string) =>
  request<Page<Delivery>>('GET', `/api/v1/enrollments/${enc(id)}/deliveries${qs({ cursor })}`, { pageOn403: false })

export const listJourneys = (p: { q?: string; status?: string; review_status?: string; cursor?: string; limit?: number }) =>
  request<Page<JourneySummary>>(
    'GET',
    `/api/v1/journeys${qs({ q: p.q, status: p.status, review_status: p.review_status, cursor: p.cursor, limit: p.limit })}`,
  )
export const getJourney = (id: string) => request<JourneyDetail>('GET', `/api/v1/journeys/${enc(id)}`)
/** 版本定義失敗只影響圖，不切整頁無權限 */
export const getJourneyVersion = (id: string, version: number) =>
  request<JourneyVersion>('GET', `/api/v1/journeys/${enc(id)}/versions/${version}`, { pageOn403: false })

/** 統計失敗只影響人數，不切整頁無權限 */
export const getNodeStats = (id: string, version: number) =>
  request<NodeStats>('GET', `/api/v1/journeys/${enc(id)}/versions/${version}/node-stats`, { pageOn403: false })

export const searchProfiles = (q: string) =>
  request<{ items: ProfileSummary[] }>('GET', `/api/v1/profiles/search${qs({ q })}`, { pageOn403: false })
export const getProfile = (id: string) => request<ProfileDetail>('GET', `/api/v1/profiles/${enc(id)}`)
export const listProfileEnrollments = (id: string, cursor?: string) =>
  request<Page<EnrollmentSummary>>('GET', `/api/v1/profiles/${enc(id)}/enrollments${qs({ cursor })}`, { pageOn403: false })

// ---------- 草稿與畫布（journeys.md §3、§4）；錯誤一律由編輯器自己顯示，不切整頁無權限 ----------
export const createDraft = (name: string) =>
  request<{ journey_id: string; status: string; revision: number }>('POST', '/api/v1/journeys/drafts', { body: { name } })
export const getDraft = (id: string) => request<Draft>('GET', `/api/v1/journeys/${enc(id)}/draft`, { pageOn403: false })
export const putDraft = (id: string, body: { revision: number; definition: DraftDefinition; layout: DraftLayout | null }) =>
  request<Draft>('PUT', `/api/v1/journeys/${enc(id)}/draft`, { body })
export const validateDraft = (id: string) =>
  request<ValidationReport>('POST', `/api/v1/journeys/${enc(id)}/draft/validate`)
export const deleteDraft = (id: string) => request<void>('DELETE', `/api/v1/journeys/${enc(id)}/draft`)
/** 刪除從未發佈的旅程（契約 journeys.md §3.6）；成功 204 */
export const deleteJourney = (id: string) => request<void>('DELETE', `/api/v1/journeys/${enc(id)}`)
export const submitDraft = (id: string, revision: number, note?: string) =>
  request<Review>('POST', `/api/v1/journeys/${enc(id)}/draft/submit`, {
    body: note ? { revision, note } : { revision },
  })

/** 每個受眾入口已在受眾內、發佈後不會進入的人數（journeys.md §4.2）；失敗只影響那一塊 */
export const getAudienceCounts = (id: string) =>
  request<AudienceCounts>('GET', `/api/v1/journeys/${enc(id)}/draft/audience-counts`, { pageOn403: false })

// ---------- 審核與停止（journeys.md §3.2、§3.5）；錯誤交給對話框自己顯示 ----------
const reviewPath = (id: string, reviewId: string, action: string) =>
  `/api/v1/journeys/${enc(id)}/reviews/${enc(reviewId)}/${action}`
const reasonBody = (reason?: string) => (reason ? { reason } : {})
export const approveReview = (id: string, reviewId: string, reason?: string) =>
  request<Review>('POST', reviewPath(id, reviewId, 'approve'), { body: reasonBody(reason) })
export const rejectReview = (id: string, reviewId: string, reason: string) =>
  request<Review>('POST', reviewPath(id, reviewId, 'reject'), { body: { reason } })
export const withdrawReview = (id: string, reviewId: string, reason?: string) =>
  request<Review>('POST', reviewPath(id, reviewId, 'withdraw'), { body: reasonBody(reason) })
export const listReviews = (id: string, cursor?: string) =>
  request<Page<Review>>('GET', `/api/v1/journeys/${enc(id)}/reviews${qs({ cursor })}`, { pageOn403: false })
export const stopJourney = (id: string, reason: string) =>
  request<JourneyDetail>('POST', `/api/v1/journeys/${enc(id)}/stop`, { body: { reason } })

// ---------- 欄位與事件管理（fields.md §2）；status 省略 = 只要 ACTIVE ----------
export const listFields = (p: { scope?: FieldScope; event_name?: string; status?: DefinitionStatus[] } = {}, ask: Ask = {}) =>
  request<{ items: FieldDefinition[] }>(
    'GET',
    `/api/v1/fields${qs({ scope: p.scope, event_name: p.event_name, status: p.status?.join(',') })}`,
    ask,
  )
export const createField = (body: NewFieldBody) => request<FieldDefinition>('POST', '/api/v1/fields', { body })
export const updateField = (id: string, body: FieldPatch) =>
  request<FieldDefinition>('PATCH', `/api/v1/fields/${enc(id)}`, { body })
export const getFieldValues = (id: string) =>
  request<FieldValues>('GET', `/api/v1/fields/${enc(id)}/values`, { pageOn403: false })
export const listEventDefinitions = (p: { status?: DefinitionStatus[] } = {}, ask: Ask = {}) =>
  request<{ items: EventDefinition[] }>('GET', `/api/v1/event-definitions${qs({ status: p.status?.join(',') })}`, ask)
export const createEventDefinition = (body: NewEventBody) =>
  request<EventDefinition>('POST', '/api/v1/event-definitions', { body })
export const updateEventDefinition = (eventName: string, body: EventPatch) =>
  request<EventDefinition>('PATCH', `/api/v1/event-definitions/${enc(eventName)}`, { body })

// ---------- 受眾（audience.md §2） ----------
export const getSettings = (ask: Ask = {}) => request<PlatformSettings>('GET', '/api/v1/settings', { ...ask, pageOn403: false })
export const listAudiences = (p: { q?: string; cursor?: string; limit?: number } = {}) =>
  request<Page<AudienceSummary>>('GET', `/api/v1/audiences${qs({ q: p.q, cursor: p.cursor, limit: p.limit })}`)
export const createAudience = (body: { name: string; description?: string | null; definition: Definition }) =>
  request<Audience>('POST', '/api/v1/audiences', { body })
export const getAudience = (id: string, ask: Ask = {}) => request<Audience>('GET', `/api/v1/audiences/${enc(id)}`, ask)
export const getAudienceVersion = (id: string, version: number) =>
  request<AudienceVersion>('GET', `/api/v1/audiences/${enc(id)}/versions/${version}`)
export const updateAudience = (
  id: string,
  body: { version: number; name: string; description: string | null; definition: Definition },
) => request<Audience>('PUT', `/api/v1/audiences/${enc(id)}`, { body })
export const deleteAudience = (id: string) => request<void>('DELETE', `/api/v1/audiences/${enc(id)}`)
export const estimateAudience = (id: string) =>
  request<Estimate>('GET', `/api/v1/audiences/${enc(id)}/estimate`, { pageOn403: false })
export const sampleAudience = (id: string) =>
  request<Sample>('GET', `/api/v1/audiences/${enc(id)}/sample`, { pageOn403: false })
export const estimateDefinition = (body: { definition: Definition; segment_id?: string }) =>
  request<Estimate>('POST', '/api/v1/audiences/estimate', { body })
export const sampleDefinition = (body: { definition: Definition; segment_id?: string }) =>
  request<Sample>('POST', '/api/v1/audiences/sample', { body })

// ---------- 等待放行（journeys.md §4.3）；錯誤交給畫面自己顯示 ----------
/** 放行、略過沒有回應時，多久後改去查結果 */
const HOLD_TIMEOUT_MS = 30_000
const holdOptions: Options = { pageOn403: false, timeoutMs: HOLD_TIMEOUT_MS }

export const listEntryHolds = (p: { status?: string; journey_id?: string; cursor?: string; limit?: number } = {}) =>
  request<EntryHoldPage>(
    'GET',
    `/api/v1/entry-holds${qs({ status: p.status, journey_id: p.journey_id, cursor: p.cursor, limit: p.limit })}`,
    holdOptions,
  )
export const getEntryHold = (id: string) => request<EntryHold>('GET', `/api/v1/entry-holds/${enc(id)}`, holdOptions)
export const resolveEntryHold = (id: string, action: 'release' | 'skip', waiting_count: number, note?: string) =>
  request<EntryHold>('POST', `/api/v1/entry-holds/${enc(id)}/${action}`, {
    ...holdOptions,
    body: note ? { waiting_count, note } : { waiting_count },
  })

// ---------- 封鎖名單（suppression.md）；逾時、斷線 = ApiError 狀態 0，錯誤交給畫面自己顯示 ----------
const SUPPRESSION_TIMEOUT_MS = 30_000
const supOptions: Options = { pageOn403: false, timeoutMs: SUPPRESSION_TIMEOUT_MS }
const supPost = (body?: unknown): Options => ({ ...supOptions, body })
const supPath = '/api/v1/suppressions'
const importPath = '/api/v1/suppression-imports'
const rulePath = '/api/v1/suppression-rules'

export const getProfileSuppression = (profileId: string) =>
  request<ProfileSuppression>('GET', `/api/v1/profiles/${enc(profileId)}/suppression`, supOptions)
export const listSuppressions = (p: {
  status?: string
  source?: string
  matched?: string
  import_id?: string
  rule_id?: string
  q?: string
  cursor?: string
  limit?: number
}) => request<SuppressionPage>('GET', `${supPath}${qs(p)}`, supOptions)
export const getSuppression = (id: string) => request<SuppressionDetail>('GET', `${supPath}/${enc(id)}`, supOptions)
export const createSuppression = (profile_id: string, note?: string) =>
  request<Suppression>('POST', supPath, supPost(note ? { profile_id, note } : { profile_id }))
export const liftSuppression = (id: string, body: { active_count: number; as_of: string; reason: string }) =>
  request<{ lifted_count: number }>('POST', `${supPath}/${enc(id)}/lift`, supPost(body))

export const previewSuppressionImport = (type: IdentifierType, values: string[]) =>
  request<ImportResult>('POST', `${importPath}/preview`, supPost({ type, values }))
export const createSuppressionImport = (body: NewImportBody) =>
  request<{ import: SuppressionImport; result: ImportResult }>('POST', importPath, supPost(body))
export const listSuppressionImports = (p: { cursor?: string; limit?: number } = {}) =>
  request<Page<SuppressionImport>>('GET', `${importPath}${qs(p)}`, supOptions)
export const liftSuppressionImport = (id: string, reason: string) =>
  request<{ lifted_count: number }>('POST', `${importPath}/${enc(id)}/lift`, supPost({ reason }))

export const listSuppressionRules = (status: 'ACTIVE' | 'REMOVED' = 'ACTIVE', stay: Stay = {}) =>
  request<{ items: SuppressionRule[] }>('GET', `${rulePath}?status=${status}`, { ...supOptions, redirectOn401: stay.redirectOn401 })
export const previewSuppressionRule = (field_id: string, values: string[] | null) =>
  request<RulePreview>('POST', `${rulePath}/preview`, supPost({ field_id, values }))
export const createSuppressionRule = (field_id: string, values: string[] | null) =>
  request<SuppressionRule>('POST', rulePath, supPost({ field_id, values }))
export const removeSuppressionRule = (id: string) =>
  request<SuppressionRule>('POST', `${rulePath}/${enc(id)}/remove`, supPost())
export const liftSuppressionRule = (id: string, reason: string) =>
  request<{ lifted_count: number }>('POST', `${rulePath}/${enc(id)}/lift`, supPost({ reason }))

// ---------- 名單匯出與出件區（export.md §3） ----------
/** 單筆要重算被封鎖人數：後端排隊與計算各有上限（CDP_AUDIENCE_QUERY_TIMEOUT），前端要比兩段加起來長 */
const EXPORT_READ_TIMEOUT_MS = 60_000
const EXPORT_TIMEOUT_MS = 30_000
const exportPath = '/api/v1/exports'
const oneExport = (id: string) => `${exportPath}/${enc(id)}`
/** stay：401、403 要不要留在原頁由畫面自己說明 */
export type Stay = Pick<Options, 'redirectOn401' | 'pageOn403'>
/** 同上，另可指定時間上限 */
export type Ask = Stay & Pick<Options, 'timeoutMs'>

export const listExports = (p: { segment_id?: string; status?: ExportStatus; cursor?: string; limit?: number } = {}, stay: Stay = {}) =>
  request<Page<ExportList>>('GET', `${exportPath}${qs(p)}`, { ...stay, timeoutMs: EXPORT_READ_TIMEOUT_MS })
export const getExport = (id: string, stay: Stay = {}) =>
  request<ExportView>('GET', oneExport(id), { ...stay, timeoutMs: EXPORT_READ_TIMEOUT_MS })
export const listExportEvents = (id: string, opts: { cursor?: string; quiet?: boolean; timeoutMs?: number } & Stay = {}) =>
  request<Page<ExportEvent>>('GET', `${oneExport(id)}/events${qs({ cursor: opts.cursor })}`, {
    pageOn403: false,
    redirectOn401: opts.quiet ? false : opts.redirectOn401,
    timeoutMs: opts.timeoutMs ?? EXPORT_TIMEOUT_MS,
  })
/** 給 `<a download>` 用；不可用 fetch 讀（會多記一次下載） */
export const exportCsvPath = (id: string) => `${oneExport(id)}/csv`
export const listOutboundReaders = (stay: Stay = {}) =>
  request<{ items: OutboundReader[] }>('GET', '/api/v1/outbound-readers', { ...stay, pageOn403: false, timeoutMs: EXPORT_TIMEOUT_MS })
/** redirectOn401 = false：上一次結果不明，401 要留在原頁 */
export const shareExport = (id: string, name: string, redirectOn401 = true) =>
  request<ExportList>('PUT', `${oneExport(id)}/readers/${enc(name)}`, { redirectOn401, timeoutMs: EXPORT_TIMEOUT_MS })
export const unshareExport = (id: string, name: string, redirectOn401 = true) =>
  request<ExportList>('DELETE', `${oneExport(id)}/readers/${enc(name)}`, { redirectOn401, timeoutMs: EXPORT_TIMEOUT_MS })
export const previewExport = (body: { segment_id: string; identifiers: IdentifierType[] }, stay: Stay & Pick<Options, 'mayResend'> = {}) =>
  request<ExportPreview>('POST', `${exportPath}/preview`, { ...stay, body, pageOn403: false, timeoutMs: EXPORT_READ_TIMEOUT_MS })
export const createExport = (body: NewExportBody, stay: Stay & Pick<Options, 'mayResend'> = {}) =>
  request<ExportList>('POST', exportPath, { ...stay, body, timeoutMs: EXPORT_TIMEOUT_MS })
