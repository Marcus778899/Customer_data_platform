// 型別對應 docs/contracts/journey-engine.md §2、§4.1（欄位名稱即契約欄位）
export type EnrollmentStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'WAITING'
  | 'SUSPENDED'
  | 'COMPLETED'
  | 'GOAL_MET'
  | 'EXITED'
  | 'FAILED'
  | 'ABORTED'
export type DeliveryStatus = 'PENDING' | 'SENT' | 'SKIPPED' | 'FAILED' | 'CANCELLED'

export interface Page<T> {
  items: T[]
  next_cursor: string | null
}

export interface EnrollmentSummary {
  enrollment_id: string
  journey_id: string
  profile_id: string
  current_node_id: string
  current_node_type: string
  journey_version: number
  journey_name: string
  current_node_name: string | null
  status: EnrollmentStatus
  enrolled_at: string
  updated_at: string
  terminated_at: string | null
  /** journey-engine.md §4.1；舊回應可能沒有 */
  profile_name?: string | null
  profile_identifier?: { type: string; value: string; masked: boolean } | null
}

export interface WakeCondition {
  type: 'TIMER' | 'EVENT' | 'SIGNAL'
  wake_at: string | null
  event_name: string | null
  signal_name: string | null
  timeout_at: string | null
}

export interface TraceEntry {
  seq: number
  node_id: string
  node_type: string
  node_name: string | null
  entered_at: string
  exited_at: string | null
  out_port: string | null
  decision_reason: string
  evaluated: Record<string, unknown>
}

export interface Delivery {
  idempotency_key: string
  node_id: string
  trace_seq: number
  node_name: string | null
  template_id: string
  channel_id: string
  channel_type: string
  message_type: MessageType | null
  status: DeliveryStatus
  skip_reason: string | null
  /** CANCELLED 時的取消原因；舊紀錄或舊後端為 null／缺欄位 */
  cancel_reason?: 'JOURNEY_STOPPED' | 'ENROLLMENT_ENDED' | null
  attempted_at: string
  delivery_id: string | null
}

export interface TriggerSnapshot {
  event_id: string
  event_name: string
  source_type: string
  occurred_at: string
  properties: Record<string, unknown>
  profile_snapshot: Record<string, unknown>
}

export interface EnrollmentDetail extends EnrollmentSummary {
  termination_reason: string | null
  wake_condition: WakeCondition | null
  variables: Record<string, unknown>
  trigger_snapshot: TriggerSnapshot
  trace: TraceEntry[]
  delivery_history: Delivery[]
  delivery_history_next_cursor: string | null
  as_of: string
  masked_paths: string[]
}

// 型別對應 docs/contracts/auth.md §3
export type Role = 'VIEWER' | 'EDITOR' | 'ADMIN'
export interface CurrentUser {
  user_id: string
  email: string
  display_name: string
  role: Role
}

// 型別對應 docs/contracts/journeys.md §1
export type JourneyStatus = 'DRAFT' | 'ACTIVE' | 'ABORTED'
export interface UserRef {
  user_id: string
  display_name: string
}
export interface JourneySummary {
  journey_id: string
  name: string
  status: JourneyStatus
  latest_version: number | null
  has_draft: boolean
  review_status: 'PENDING' | 'REJECTED' | null
  updated_at: string
  published_at: string | null
  /** 有受眾入口暫停中（journeys.md §1）；舊回應可能沒有，當成 false */
  has_entry_hold?: boolean
  /** review_status 不為 null 時帶出那一筆審核的摘要（契約 §1）；舊資料可能沒有此欄 */
  latest_review?: ReviewBrief | null
}
export interface JourneyDetail extends JourneySummary {
  description: string | null
  versions: { version: number; published_at: string }[]
  stopped_at: string | null
  stop_reason: string | null
  stopped_by: UserRef | null
}
export interface JourneyNode {
  id: string
  type: string
  name: string | null
  config: Record<string, unknown>
  outputs: Record<string, string>
}
export interface JourneyVersion {
  journey_id: string
  name: string
  version: number
  description: string | null
  settings: Record<string, unknown>
  entry_node: string
  nodes: JourneyNode[]
  layout: { nodes: Record<string, { x: number; y: number }> } | null
  published_at: string
  /** 這個版本用到的受眾（含間接引用）與固定的版本（journeys.md §1）；舊後端沒有 */
  audiences?: { segment_id: string; name: string; version: number }[]
}

// 型別對應 docs/contracts/profiles.md §1（IdentifierType 可能出現未知值，以 string 接）
export interface Identifier {
  type: string
  value: string
  masked: boolean
}
export interface ProfileSummary {
  profile_id: string
  matched_by: string
  identifiers: Identifier[]
  created_at: string
  updated_at: string
}
export interface ProfileDetail {
  profile_id: string
  identifiers: Identifier[]
  created_at: string
  updated_at: string
  attributes: Record<string, unknown>
  masked_paths: string[]
  as_of: string
}

// 型別對應 docs/contracts/journeys.md §3（草稿、驗證）、§4
export interface DraftLayout {
  nodes: Record<string, { x: number; y: number }>
}
export interface DraftDefinition {
  name: string
  description: string | null
  settings: Record<string, unknown>
  entry_node: string
  nodes: JourneyNode[]
}
export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'
/** 列表用的摘要（契約 §1 ReviewBrief） */
export interface ReviewBrief {
  review_id: string
  status: ReviewStatus
  submitted_by: UserRef | null
  submitted_at: string
  decided_by: UserRef | null
  decided_at: string | null
  reason: string | null
}
/** 契約 journeys.md §1 Review */
export interface Review extends ReviewBrief {
  journey_id: string
  action: string
  revision: number | null
  base_version: number | null
  note: string | null
  version: number | null
  /** v0.5.0；舊回應可能沒有 */
  transactional_nodes?: TransactionalNode[]
}
export interface Draft {
  journey_id: string
  revision: number
  definition: DraftDefinition
  layout: DraftLayout | null
  updated_at: string
  updated_by: UserRef | null
  latest_review: Review | null
}
export interface Issue {
  field: string
  message: string
  /** 只有旅程的驗證錯誤才帶（journeys.md §3）；其他 400 只有 field、message */
  rule?: number | null
  node_id?: string | null
}
export interface ValidationReport {
  valid: boolean
  errors: Issue[]
  warnings: Issue[]
  /** v0.5.0；舊回應可能沒有 */
  transactional_nodes?: TransactionalNode[]
}
// docs/contracts/journeys.md §5
export interface NodeStat {
  node_id: string
  entered: number
  visits: number
  current: number
  out_ports: Record<string, number>
}
export interface NodeStats {
  journey_id: string
  version: number
  items: NodeStat[]
  as_of: string
}

// ---------- 欄位與事件管理（docs/contracts/fields.md §1） ----------
export type DefinitionStatus = 'PENDING' | 'ACTIVE' | 'DISABLED'
export type Sensitivity = 'PUBLIC' | 'INTERNAL' | 'PII' | 'RESTRICTED'
export type DataType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'DATETIME' | 'ENUM' | 'ARRAY'
export type FieldScope = 'PROFILE' | 'EVENT'
/** 受眾（audience.md §3）與旅程（journeys.md §4）的屬性運算子 */
export type Operator =
  | 'EQ'
  | 'NEQ'
  | 'GT'
  | 'GTE'
  | 'LT'
  | 'LTE'
  | 'BETWEEN'
  | 'CONTAINS'
  | 'NOT_CONTAINS'
  | 'STARTS_WITH'
  | 'ENDS_WITH'
  | 'IN'
  | 'NOT_IN'
  | 'BEFORE'
  | 'AFTER'
  | 'WITHIN_LAST'
  | 'MORE_THAN_AGO'
  | 'WITHIN_NEXT'
  | 'ANNIVERSARY_WITHIN_NEXT'
  | 'CONTAINS_ANY'
  | 'CONTAINS_ALL'
  | 'IS_EMPTY'
  | 'IS_NULL'
  | 'IS_NOT_NULL'

export interface UsedByCount {
  audiences: number
  journeys: number
}
interface DefinitionCommon {
  /** PENDING 或從沒啟用過的停用項目可為 null */
  display_name: string | null
  description: string | null
  status: DefinitionStatus
  needs_review: boolean
  used_by_count: UsedByCount
  first_seen_at: string | null
  last_seen_at: string | null
  updated_by: UserRef | null
  updated_at: string
}
export interface FieldDefinition extends DefinitionCommon {
  field_id: string
  scope: FieldScope
  event_name: string | null
  key: string
  /** 條件裡的寫法：PROFILE = key；EVENT = properties.<key> */
  ref: string
  data_type: DataType
  sensitivity: Sensitivity
  allowed_values: string[]
  operators: Operator[]
  journey_operators: Operator[]
}
export interface EventDefinition extends DefinitionCommon {
  event_name: string
  property_count: number
  recent_count: number
}
export interface FieldValues {
  items: string[]
  as_of: string
}
export interface NewFieldBody {
  scope: FieldScope
  event_name?: string
  key: string
  display_name: string
  data_type: DataType
  sensitivity: Sensitivity
  allowed_values?: string[]
  description?: string | null
}
export interface FieldPatch {
  display_name?: string
  data_type?: DataType
  sensitivity?: Sensitivity
  allowed_values?: string[]
  description?: string | null
  status?: 'ACTIVE' | 'DISABLED'
}
export interface NewEventBody {
  event_name: string
  display_name: string
  description?: string | null
}
export interface EventPatch {
  display_name?: string
  description?: string | null
  status?: 'ACTIVE' | 'DISABLED'
}

// ---------- 受眾（docs/contracts/audience.md §1～§5） ----------
export interface AudienceRef {
  segment_id: string
  name: string
}
export interface AttributeCondition {
  type: 'attribute'
  field: string
  operator: Operator
  /** IS_NULL／IS_NOT_NULL／IS_EMPTY 不帶 */
  value?: string | number | boolean | string[] | number[]
}
export interface Aggregation {
  function: 'SUM' | 'AVG' | 'MAX' | 'MIN' | 'DISTINCT_COUNT'
  field: string
}
export type TimeWindow =
  | { kind: 'RELATIVE'; last: string }
  | { kind: 'ABSOLUTE'; from: string; to: string }
  | { kind: 'PROFILE_RELATIVE'; anchor_field: string; offset: string; direction: 'BEFORE' | 'AFTER' }
/** event_filter：葉節點只能是 attribute */
export type EventFilterNode = { op: 'AND' | 'OR' | 'NOT'; children: EventFilterNode[] } | AttributeCondition
export interface BehaviorCondition {
  type: 'behavior'
  event: string
  occurrence: 'ANY' | 'NEVER' | 'COUNT' | 'AGGREGATE' | 'LAST_OCCURRED' | 'FIRST_OCCURRED'
  operator?: Operator
  /** COUNT／AGGREGATE：數字，BETWEEN 為 [小, 大]；LAST_OCCURRED／FIRST_OCCURRED：期間字串 */
  value?: number | string | number[]
  aggregation?: Aggregation
  time_window?: TimeWindow | null
  event_filter?: EventFilterNode
}
export interface SegmentCondition {
  type: 'segment'
  segment_id: string
  is_member: boolean
}
export type AudienceNode =
  | { op: 'AND' | 'OR' | 'NOT'; children: AudienceNode[] }
  | AttributeCondition
  | BehaviorCondition
  | SegmentCondition
export interface Definition {
  tree: AudienceNode
  exclusions: { type: 'segment'; segment_id: string }[]
}
export interface AudienceSummary {
  segment_id: string
  name: string
  description: string | null
  version: number
  updated_by: UserRef | null
  updated_at: string
  definition: Definition
  used_by_count: UsedByCount
  references: AudienceRef[]
}
export interface Audience extends AudienceSummary {
  created_by: UserRef | null
  created_at: string
  used_by: {
    audiences: AudienceRef[]
    journeys: { journey_id: string; name: string; version: number | null; segment_version: number | null }[]
  }
}
export interface AudienceVersion {
  segment_id: string
  name: string
  version: number
  definition: Definition
  created_by: UserRef | null
  created_at: string
}
export interface Estimate {
  count: number
  matched: number
  excluded: number
  total: number
  as_of: string
}
export interface SampleColumn {
  key: string
  path: string
  kind: 'ATTRIBUTE' | 'BEHAVIOR'
  label: string
  data_type: DataType
}
export interface SampleRow {
  profile_id: string
  profile_name: string | null
  profile_identifier: Identifier | null
  values: Record<string, { value: unknown; masked: boolean }>
}
export interface Sample {
  items: SampleRow[]
  columns: SampleColumn[]
  as_of: string
}
export interface PlatformSettings {
  time_zone: string
}

// ---------- 送審前人數（journeys.md §4.2） ----------
export interface AudienceCounts {
  items: { node_id: string; segment_id: string; name: string; version: number; count: number }[]
  cancelled_holds: { node_id: string; waiting_count: number }[]
  as_of: string
}

// ---------- 等待放行（journeys.md §4.3） ----------
export type EntryHoldStatus = 'OPEN' | 'RELEASED' | 'SKIPPED' | 'CANCELLED'
export interface EntryHold {
  hold_id: string
  journey_id: string
  journey_name: string
  node_id: string
  node_name: string | null
  segment_id: string
  segment_name: string
  segment_version: number
  status: EntryHoldStatus
  waiting_count: number
  threshold: number
  held_at: string
  updated_at: string
  resolved_by: UserRef | null
  resolved_at: string | null
  note: string | null
}
export type EntryHoldPage = Page<EntryHold> & { open_count: number }

// ---------- 訊息類型與略過原因（journeys.md §4.4） ----------
export type MessageType = 'MARKETING' | 'TRANSACTIONAL'
/** skip_reason 目前已知的值；SUPPRESSED = 客戶在封鎖名單上 */
export type SkipReason = 'SUPPRESSED'
export interface TransactionalNode {
  node_id: string
  node_name: string | null
  template_id: string
  channel_id: string
  change: 'NEW' | 'CHANGED' | 'UNCHANGED'
}

// ---------- 封鎖名單（suppression.md §2～§6） ----------
export type IdentifierType = 'EMAIL' | 'PHONE' | 'MEMBER_ID' | 'LINE_USER_ID' | 'DEVICE_ID'
export type SuppressionSource = 'MANUAL' | 'IMPORT' | 'FIELD'
export type SuppressionStatus = 'ACTIVE' | 'LIFTED'
export interface Suppression {
  suppression_id: string
  target: Identifier
  profile_id: string | null
  profile_name: string | null
  profile_identifier: Identifier | null
  source: SuppressionSource
  import_id: string | null
  rule_id: string | null
  source_name: string | null
  note: string | null
  status: SuppressionStatus
  created_by: UserRef | null
  created_at: string
  lifted_by: UserRef | null
  lifted_at: string | null
  lift_reason: string | null
}
export type SuppressionPage = Page<Suppression> & { suppressed_customers: number; unmatched_identifiers: number }
export interface SuppressionDetail {
  suppression: Suppression
  same_person: Suppression[]
  active_count: number
  as_of: string
}
export interface ProfileSuppression {
  suppressed: boolean
  active_count: number
  active: Suppression[]
  lifted: Suppression[]
  as_of: string
}
export interface ImportResult {
  total: number
  added: number
  duplicated: number
  invalid: number
  matched: number
  unmatched: number
  already_suppressed: number
  invalid_rows: { row: number; message: string }[]
}
export interface SuppressionImport {
  import_id: string
  type: IdentifierType
  file_name: string | null
  note: string | null
  total: number
  added: number
  duplicated: number
  invalid: number
  active_count: number
  created_by: UserRef | null
  created_at: string
}
export interface NewImportBody {
  type: IdentifierType
  values: string[]
  file_name?: string
  note?: string
}
export interface SuppressionRule {
  rule_id: string
  field_id: string
  key: string
  display_name: string
  values: string[] | null
  status: 'ACTIVE' | 'REMOVED'
  active_count: number
  created_by: UserRef | null
  created_at: string
  removed_by: UserRef | null
  removed_at: string | null
}
export interface RulePreview {
  matched: number
  already_suppressed: number
  with_value: number
  as_of: string
}

// ---------- 名單匯出與出件區（export.md §2～§3） ----------
export type ExportStatus = 'PREPARING' | 'READY' | 'FAILED' | 'EXPIRED'
export type ExportFailure = 'QUERY_TIMEOUT' | 'TOO_MANY_ROWS' | 'PROCESSING_FAILED'
export interface ExportColumn {
  kind: 'IDENTIFIER' | 'ATTRIBUTE'
  key: string
  header: string
  field_id: string | null
  data_type: DataType | null
  sensitivity: Sensitivity | null
}
export interface ExportCounts {
  members: number
  suppressed: number
  no_identifier: number
  exported: number
  consent_unknown: number
  identifiers: { type: IdentifierType; people: number; multiple: number }[]
}
export interface ExportShare {
  name: string
  status: 'ACTIVE' | 'REVOKED' | 'MISSING'
  shared_by: UserRef
  shared_at: string
}
export interface ExportList {
  export_id: string
  segment_id: string
  segment_name: string
  segment_version: number
  status: ExportStatus
  failure: ExportFailure | null
  columns: ExportColumn[]
  counts: ExportCounts | null
  created_by: UserRef
  created_at: string
  snapshot_at: string | null
  csv_expires_at: string | null
  expires_at: string | null
  csv_available: boolean
  readers: ExportShare[]
  purged_at: string | null
}
export interface ExportView {
  export: ExportList
  /** 快照裡現在被封鎖的人數；不是 READY 或暫時算不出來為 null */
  suppressed_since: number | null
}
export interface ExportEvent {
  event_id: string
  at: string
  actor: UserRef
  action: 'DOWNLOADED' | 'SHARED' | 'UNSHARED'
  reader: string | null
}
export interface OutboundReader {
  name: string
  status: 'ACTIVE' | 'REVOKED'
}
export interface ExportPreview {
  segment_version: number
  counts: ExportCounts
  as_of: string
}
export interface NewExportBody {
  segment_id: string
  segment_version: number
  identifiers: IdentifierType[]
  attributes: string[]
}
