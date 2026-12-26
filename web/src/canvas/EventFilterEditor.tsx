// 事件篩選編輯區塊（進入條件、等事件面板）：一行一句的條件、白話摘要、清除後可復原、欄位建議載入與失敗。
// 版型沿用條件節點；規格見 docs/ui/journey-builder.md「事件篩選」，契約 docs/contracts/journeys.md §4。
import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import type { FieldDefinition, Issue } from '../api/types'
import { keyOfRef, useCanvasDict } from './dictionary'
import {
  FIELD_PREFIX,
  MAX_DEPTH,
  blockSummary,
  countIncomplete,
  countLeaves,
  emptyGroup,
  emptyLeaf,
  filterIssues,
  leafInlineError,
  leafWire,
  issuesAt,
  mapTree,
  resetLeaves,
  toWire,
  treeFromWire,
  wireKey,
  type FGroup,
  type FLeaf,
  type FNode,
  type FUnsup,
} from './eventFilter'
import { FieldsState, FieldStatusNote } from './FieldNotes'
import { FieldSelect } from './FieldSelect'
import { isNoValueOp, pickField, pickOperator, setValue, type LeafView } from './leaf'
import { useLocked } from './lock'
import { fits } from './retarget'
import { removeAndFocus } from './rowFocus'
import { OperatorSelect } from './OperatorSelect'
import { ValueControl } from './ValueControl'

// ---------- 小元件 ----------

function Icon({ d }: { d: string }) {
  return (
    <svg className="i sm" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
const X_PATH = 'M18 6 6 18M6 6l12 12'

function Err({ id, messages }: { id: string; messages: string[] }) {
  if (!messages.length) return null
  return (
    <p className="ferr" role="alert" id={id}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 8v4M12 16h.01" />
      </svg>
      <span>{messages.join(' ')}</span>
    </p>
  )
}

interface Ctx {
  event: string
  issues: { path: string; message: string }[]
  paths: Map<string, string>
  locked: boolean
  update: (id: string, fn: (n: FNode) => FNode | null) => void
  remove: (id: string) => void
  clear: () => void
}

const kindText = (value: unknown) =>
  typeof value === 'number' || (Array.isArray(value) && typeof value[0] === 'number') ? '（數字）' : typeof value === 'boolean' ? '（是或否）' : '（文字）'

function LeafRow({ leaf, ctx }: { leaf: FLeaf; ctx: Ctx }) {
  const uid = useId()
  const { locked, event } = ctx
  const { dict, isAdmin, eventField, eventProps } = useCanvasDict()
  const field = leaf.field
  const def = field ? eventField(event, keyOfRef(field)) : undefined
  const type = def?.data_type ?? leaf.type
  // 載入的原樣依欄位型別顯示（是或否的 EQ 要顯示成「是」「否」）
  const view: LeafView = leaf.raw && type === 'BOOLEAN' && typeof leaf.raw.value === 'boolean' ? { ...leaf, operator: leaf.raw.value ? 'TRUE' : 'FALSE', text: '' } : leaf
  const inline = leafInlineError(leaf)
  const iss = issuesAt(ctx.issues, ctx.paths.get(leaf.id))
  const fieldErrs = iss.field
  const valueErrs = [...(inline ? [inline] : []), ...iss.value]
  const rowErrs = [...iss.row, ...iss.operator]
  const bad = fieldErrs.length + valueErrs.length + rowErrs.length > 0
  const off = locked || !dict?.fields
  const set = (next: LeafView, nextType = type) => ctx.update(leaf.id, (n) => ({ ...(n as FLeaf), ...next, type: nextType, raw: undefined }))
  const wire = leafWire(leaf)
  const feId = `${uid}-fe`
  const veId = `${uid}-ve`
  const reId = `${uid}-re`

  return (
    <li className={`leaf cond-row${bad ? ' bad' : ''}`} data-fid={leaf.id}>
      <div className="sentence">
        <div className="sf">
          <FieldSelect
            label="欄位"
            value={field}
            current={def}
            isAdmin={isAdmin}
            disabled={off || !event}
            invalid={fieldErrs.length > 0}
            describedBy={fieldErrs.length ? feId : undefined}
            groups={[{ label: '這個事件的屬性', choices: eventProps(event, FIELD_PREFIX) }]}
            onChange={(ref) => set(pickField(ref), eventField(event, keyOfRef(ref))?.data_type ?? 'STRING')}
          />
        </div>
        <OperatorSelect label="比較" value={view.operator} def={def} type={type} disabled={off} invalid={iss.operator.length > 0} onChange={(op) => set(pickOperator(view, op, type))} />
        <ValueControl
          label="值"
          view={view}
          def={def}
          type={type}
          keepDisabled
          readOnly={off}
          invalid={valueErrs.length > 0}
          describedBy={valueErrs.length ? veId : undefined}
          onChange={(v) => set(setValue(view, v))}
        />
        <button type="button" className="x2 btn ghost-dark sm" aria-label="移除這個條件" disabled={locked} onClick={(e) => removeAndFocus(e.currentTarget, () => ctx.remove(leaf.id))}>
          <Icon d={X_PATH} />
        </button>
      </div>
      <Err id={feId} messages={fieldErrs} />
      <Err id={veId} messages={valueErrs} />
      <Err id={reId} messages={rowErrs} />
      {!wire && !inline && <p className="hint">還沒填</p>}
      <FieldStatusNote field={field} def={def} />
      {field && (
        <details className="adv">
          <summary>進階資訊</summary>
          <p className="mono">
            event_filter：{field}
            {wire ? ` ・ ${wire.operator}` : ''}
            {wire && !isNoValueOp(wire.operator) && wire.value !== undefined ? ` ・ ${String(wire.value)}${kindText(wire.value)}` : ''}
          </p>
        </details>
      )}
    </li>
  )
}

function rawKind(raw: unknown): string {
  const t = typeof raw === 'object' && raw !== null ? (raw as { type?: unknown }).type : undefined
  return t === 'segment' ? '客群' : t === 'behavior' ? '行為' : typeof t === 'string' ? t : '未知'
}

function UnsupRow({ node, ctx }: { node: FUnsup; ctx: Ctx }) {
  const uid = useId()
  const iss = issuesAt(ctx.issues, ctx.paths.get(node.id))
  const msgs = [...iss.row, ...iss.field, ...iss.operator, ...iss.value]
  return (
    <li className={`leaf unsup${msgs.length ? ' bad' : ''}`} data-fid={node.id}>
      <div className="uhead">
        <strong>不支援的條件（{rawKind(node.raw)}）</strong>
        <span className="tagx">畫面無法編輯</span>
        <button type="button" className="x2 btn ghost-dark sm" aria-label="移除這個條件" disabled={ctx.locked} onClick={(e) => removeAndFocus(e.currentTarget, () => ctx.remove(node.id))}>
          <Icon d={X_PATH} />
        </button>
      </div>
      <Err id={`${uid}-e`} messages={msgs} />
    </li>
  )
}

const GROUP_OPS: { op: FGroup['op']; label: string }[] = [
  { op: 'AND', label: '全部符合' },
  { op: 'OR', label: '任一符合' },
  { op: 'NOT', label: '但不可以是…' },
]

function GroupView({ group, depth, ctx, root, onAdd }: { group: FGroup; depth: number; ctx: Ctx; root: boolean; onAdd: (gid: string, n: FNode) => void }) {
  const uid = useId()
  const iss = issuesAt(ctx.issues, ctx.paths.get(group.id))
  const ops = GROUP_OPS.filter((o) => o.op !== 'NOT' || !root || group.op === 'NOT')
  const setOp = (op: FGroup['op']) => ctx.update(group.id, (n) => ({ ...(n as FGroup), op }))
  return (
    <div className="cond-group" data-fid={group.id}>
      <div className="seg" role="group" aria-label="組合方式">
        {ops.map((o) => (
          <button key={o.op} type="button" className="btn secondary sm" aria-pressed={group.op === o.op} disabled={ctx.locked} onClick={() => setOp(o.op)}>
            {o.label}
          </button>
        ))}
        {!root && (
          <button type="button" className="btn ghost-dark sm" disabled={ctx.locked} onClick={(e) => removeAndFocus(e.currentTarget, () => ctx.remove(group.id))}>
            移除群組
          </button>
        )}
      </div>
      <Err id={`${uid}-e`} messages={[...iss.row, ...iss.field, ...iss.operator, ...iss.value]} />
      <ul className="cond-list">
        {group.children.map((c) =>
          c.kind === 'group' ? (
            <li key={c.id}>
              <GroupView group={c} depth={depth + 1} ctx={ctx} root={false} onAdd={onAdd} />
            </li>
          ) : c.kind === 'unsup' ? (
            <UnsupRow key={c.id} node={c} ctx={ctx} />
          ) : (
            <LeafRow key={c.id} leaf={c} ctx={ctx} />
          ),
        )}
      </ul>
      <div className="cond-add">
        <button type="button" className="btn secondary sm" disabled={ctx.locked} onClick={() => onAdd(group.id, emptyLeaf())}>
          <Icon d="M5 12h14M12 5v14" />
          加入條件
        </button>
        {depth < MAX_DEPTH && (
          <button type="button" className="btn secondary sm" disabled={ctx.locked} onClick={() => onAdd(group.id, emptyGroup())}>
            加入群組
          </button>
        )}
        {root && (
          <button type="button" className="btn ghost-dark sm" disabled={ctx.locked} onClick={ctx.clear}>
            清除篩選
          </button>
        )}
      </div>
    </div>
  )
}

/** 改動某個群組（含根） */
function updateGroup(g: FGroup, id: string, fn: (g: FGroup) => FGroup): FGroup {
  if (g.id === id) return fn(g)
  return { ...g, children: g.children.map((c) => (c.kind === 'group' ? updateGroup(c, id, fn) : c)) }
}

export interface Locate {
  field: string
  seq: number
}

export interface FilterHandle {
  /** 換事件：清掉新事件不適用的條件，回傳要寫入草稿的 event_filter；沒有要改的回傳 undefined */
  retarget: (event: string) => { filter: unknown } | undefined
}

/** 新事件有沒有同名、同型別、選項也容得下原值的屬性 */
function keepsLeaf(leaf: FLeaf, before: FieldDefinition | undefined, after: FieldDefinition | undefined) {
  return fits(leaf.list.length ? leaf.list : leaf.text ? [leaf.text] : [], before?.data_type ?? leaf.type, after)
}

export function EventFilterEditor({
  kind,
  event,
  unlimited,
  value,
  onCommit,
  issues,
  nodeIndex,
  locate = null,
  ref,
}: {
  ref?: Ref<FilterHandle>
  kind: 'source' | 'wait'
  event: string
  /** 等事件節點是否不設時限（影響摘要句尾） */
  unlimited: boolean
  /** 目前草稿裡的 event_filter */
  value: unknown
  /** 寫入草稿；null = 沒有篩選 */
  onCommit: (filter: unknown) => void
  issues: readonly Issue[]
  nodeIndex: number
  /** 驗證結果按「定位節點」：依 field 捲到並聚焦對應條件列 */
  locate?: Locate | null
}) {
  const locked = useLocked()
  const curKey = wireKey(value)
  const [tree, setTree] = useState<FGroup>(() => treeFromWire(value))
  const [synced, setSynced] = useState(curKey)
  const [undo, setUndo] = useState<{ tree: FGroup; count: number } | null>(null)
  // 草稿被外部換掉（例如載入最新版）：以草稿為準重建
  if (curKey !== synced) {
    setSynced(curKey)
    setTree(treeFromWire(value))
    setUndo(null)
  }
  const { dict, eventField, eventProps } = useCanvasDict()
  const fieldName = (field: string) => eventField(event, keyOfRef(field))?.display_name ?? keyOfRef(field)
  const eventLabel = dict?.events?.find((e) => e.event_name === event)?.display_name ?? event
  const wired = useMemo(() => toWire(tree), [tree])
  const issueList = useMemo(() => filterIssues(issues, nodeIndex), [issues, nodeIndex])
  const uid = useId()
  const boxRef = useRef<HTMLFieldSetElement>(null)
  const wiredPaths = wired.paths
  useEffect(() => {
    if (!locate) return
    const m = new RegExp(String.raw`^definition\.nodes\[${nodeIndex}\]\.config\.(event_filter(?:\.children\[\d+\])*)`).exec(locate.field)
    if (!m) return
    const id = [...wiredPaths].find(([, p]) => p === m[1])?.[0]
    const el = id ? boxRef.current?.querySelector<HTMLElement>(`[data-fid="${id}"]`) : boxRef.current
    if (!el) return
    el.scrollIntoView?.({ block: 'center' })
    el.querySelector<HTMLElement>('[aria-invalid="true"], select, input, button')?.focus()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locate?.seq])

  const commit = (next: FGroup, snap: { tree: FGroup; count: number } | null = null) => {
    if (locked) return
    const { filter } = toWire(next)
    setTree(next)
    setSynced(wireKey(filter))
    setUndo(snap)
    if (wireKey(filter) !== curKey) onCommit(filter)
  }
  const update = (id: string, fn: (n: FNode) => FNode | null) => commit(id === tree.id ? (fn(tree) as FGroup) : mapTree(tree, id, fn))
  const add = (gid: string, n: FNode) => commit(updateGroup(tree, gid, (g) => ({ ...g, children: [...g.children, n] })))
  const remove = (id: string) => {
    const next = mapTree(tree, id, () => null)
    if (countLeaves(next) === 0) commit({ ...tree, children: [] }, { tree, count: countLeaves(tree) })
    else commit(next)
  }
  const clear = () => commit({ ...tree, children: [] }, { tree, count: countLeaves(tree) })

  useImperativeHandle(ref, () => ({
    retarget(next: string) {
      if (locked || next === event || !dict?.fields) return undefined
      const reset = resetLeaves(tree, (l) => {
        const key = keyOfRef(l.field)
        return keepsLeaf(l, eventField(event, key), eventField(next, key))
      })
      if (reset === tree) return undefined
      const { filter } = toWire(reset)
      setTree(reset)
      setSynced(wireKey(filter))
      setUndo(null)
      return { filter }
    },
  }))

  const ctx: Ctx = { event, issues: issueList, paths: wired.paths, locked, update, remove, clear }
  const empty = tree.children.length === 0
  const sum = blockSummary({ kind, event: eventLabel, unlimited, filter: wired.filter, incomplete: countIncomplete(tree), fieldName })
  const blockErrs = issuesAt(issueList, 'event_filter')
  const legend = kind === 'source' ? '只讓符合條件的事件進入（選填）' : '只算符合條件的事件（選填）'

  return (
    <fieldset className="field ef" ref={boxRef}>
      <legend>{legend}</legend>
      <p className={`fsum${sum.tone === 'todo' ? ' todo' : ''}`} role="status" aria-live="polite">
        {sum.text}
      </p>
      <Err id={`${uid}-be`} messages={[...blockErrs.row, ...blockErrs.field, ...blockErrs.operator, ...blockErrs.value]} />
      <FieldsState />
      {!event && <p className="hint">先選上面的事件，才能列出這個事件的欄位。</p>}
      {event && dict?.fields && dict.events && eventProps(event, FIELD_PREFIX).length === 0 && (
        <p className="hint">這個事件沒有可選的屬性。請管理員到「欄位管理」啟用。</p>
      )}
      {undo && (
        <div className="undo" role="status">
          <span>已清除 {undo.count} 項條件</span>
          <button
            type="button"
            className="btn sm"
            disabled={locked}
            onClick={() => {
              commit(undo.tree)
            }}
          >
            復原
          </button>
        </div>
      )}
      {empty ? (
        <div className="efempty">
          <h4>目前沒有篩選</h4>
          <p>{kind === 'source' ? '沒有篩選時，每一筆這個事件都會讓客戶進入旅程。' : '沒有篩選時，任何一筆這個事件都算等到。'}</p>
          <button type="button" className="btn secondary sm" disabled={locked} onClick={() => add(tree.id, emptyLeaf())}>
            加入第一個條件
          </button>
        </div>
      ) : (
        <GroupView group={tree} depth={1} ctx={ctx} root onAdd={add} />
      )}
      <span className="hint">只能比對事件本身的屬性（不是客戶資料）。最多 5 層；沒填完的條件不會寫入草稿。</span>
    </fieldset>
  )
}
