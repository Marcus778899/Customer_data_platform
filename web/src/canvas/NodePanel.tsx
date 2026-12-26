// 右側節點屬性面板：名稱、各型別欄位、下一步（連線）、刪除。欄位標籤同設計稿 ed-*。
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Issue } from '../api/types'
import { CondLeafFields } from './CondLeafFields'
import { useCanvasDict, useNames } from './dictionary'
import { EventFilterEditor, type FilterHandle, type Locate } from './EventFilterEditor'
import { EventSelect } from './EventSelect'
import { FieldsState, NoFieldsNote } from './FieldNotes'
import { TryIt } from './TryIt'
import { conditionSentence, isAttrLeaf } from './tryEval'
import { useLocked } from './lock'
import { retargetTrigger } from './retarget'
import { removeAndFocus } from './rowFocus'
import { useRowIds } from './useRowIds'
import { PanelActions } from './ValueControls'
import {
  buildDuration,
  condOf,
  displayName,
  entryEventNames,
  incomingOf,
  isGroup,
  linkTargets,
  MAX_COND_DEPTH,
  outputSpecs,
  parseDuration,
  targetOfPort,
  typeLabel,
  UNIT_LABEL,
  variantsOf,
  type Cond,
  type CondGroup,
  type Def,
  type DefNode,
  type DurationUnit,
  type Variant,
} from './model'

export function TextField({
  label,
  value,
  onChange,
  hint,
  multiline,
  maxLength,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  hint?: string
  multiline?: boolean
  maxLength?: number
}) {
  const id = useId()
  const hid = `${id}-h`
  const locked = useLocked()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} rows={3} value={value} maxLength={maxLength} readOnly={locked} aria-describedby={hint ? hid : undefined} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} type="text" value={value} maxLength={maxLength} readOnly={locked} aria-describedby={hint ? hid : undefined} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && (
        <span className="hint" id={hid}>
          {hint}
        </span>
      )}
    </div>
  )
}

function SelectField({
  label,
  value,
  onChange,
  children,
  hint,
  port,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  children: ReactNode
  hint?: string
  /** 「下一步」下拉對應的出口代碼；畫布上的出口圓點按 Enter 時靠它找到要聚焦的下拉 */
  port?: string
}) {
  const id = useId()
  const locked = useLocked()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} data-port={port} value={value} disabled={locked} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      {hint && <span className="hint">{hint}</span>}
    </div>
  )
}

/** 數量＋單位（分鐘／小時／天）；輸入中的文字留在本地，合法時才寫回 Duration */
function DurationField({
  amountLabel,
  value,
  onChange,
}: {
  amountLabel: string
  value: string | null
  onChange: (v: string | null) => void
}) {
  const parsed = parseDuration(value)
  const [text, setText] = useState(parsed ? String(parsed.amount) : '')
  const [unit, setUnit] = useState<DurationUnit>(parsed?.unit ?? 'H')
  const push = (t: string, u: DurationUnit) => {
    const n = Number(t)
    onChange(/^\d+$/.test(t) && n > 0 ? buildDuration(n, u) : null)
  }
  return (
    <div className="row2">
      <TextField
        label={amountLabel}
        value={text}
        onChange={(t) => {
          setText(t)
          push(t, unit)
        }}
      />
      <SelectField
        label="單位"
        value={unit}
        onChange={(u) => {
          setUnit(u as DurationUnit)
          push(text, u as DurationUnit)
        }}
      >
        {(Object.keys(UNIT_LABEL) as DurationUnit[]).map((u) => (
          <option key={u} value={u}>
            {UNIT_LABEL[u]}
          </option>
        ))}
      </SelectField>
    </div>
  )
}

// ---------- 條件樹 ----------

const GROUP_OPS: { op: CondGroup['op']; label: string }[] = [
  { op: 'AND', label: '全部符合' },
  { op: 'OR', label: '任一符合' },
  { op: 'NOT', label: '但不可以是…' },
]

function GroupEditor({
  group,
  depth,
  entry,
  onChange,
  onRemove,
}: {
  group: CondGroup
  depth: number
  entry: readonly string[]
  onChange: (g: CondGroup) => void
  onRemove?: () => void
}) {
  const locked = useLocked()
  const rows = useRowIds(group.children.length)
  const removeChild = (i: number) => {
    rows.remove(i)
    setChild(i, null)
  }
  const setChild = (i: number, c: Cond | null) =>
    onChange({ ...group, children: c ? group.children.map((x, j) => (j === i ? c : x)) : group.children.filter((_, j) => j !== i) })
  return (
    <div className="cond-group">
      <div className="seg" role="group" aria-label="符合方式">
        {GROUP_OPS.map((o) => (
          <button key={o.op} type="button" className="btn secondary sm" aria-pressed={group.op === o.op} disabled={locked} onClick={() => onChange({ ...group, op: o.op })}>
            {o.label}
          </button>
        ))}
        {onRemove && (
          <button type="button" className="btn ghost-dark sm" disabled={locked} onClick={(e) => removeAndFocus(e.currentTarget, onRemove)}>
            移除群組
          </button>
        )}
      </div>
      <ul className="cond-list">
        {group.children.map((c, i) =>
          isGroup(c) ? (
            <li key={rows.ids[i]}>
              <GroupEditor group={c} depth={depth + 1} entry={entry} onChange={(g) => setChild(i, g)} onRemove={() => removeChild(i)} />
            </li>
          ) : !isAttrLeaf(c) ? (
            <li key={rows.ids[i]} className="cond-row">
              <div className="cond-line">
                <select aria-label="欄位" disabled value="unsupported">
                  <option value="unsupported">（{(c as { type?: string }).type === 'segment' ? '客群' : (c as { type?: string }).type === 'behavior' ? '客戶行為' : '其他'}條件，畫面無法編輯）</option>
                </select>
              </div>
              <p className="hint">這個條件畫面無法編輯，原樣保留；要改請先移除。</p>
              <button type="button" className="btn ghost-dark sm" aria-label="移除這個條件" disabled={locked} onClick={(e) => removeAndFocus(e.currentTarget, () => removeChild(i))}>
                移除
              </button>
            </li>
          ) : (
            <li key={rows.ids[i]} className="cond-row">
              <CondLeafFields
                leaf={c}
                entry={entry}
                labels={{ field: '欄位', operator: '比較', value: '值' }}
                onChange={(l) => setChild(i, l)}
                action={
                  <button type="button" className="btn ghost-dark sm" aria-label="移除這個條件" disabled={locked} onClick={(e) => removeAndFocus(e.currentTarget, () => removeChild(i))}>
                    移除
                  </button>
                }
              />
            </li>
          ),
        )}
      </ul>
      <div className="cond-add">
        <button
          type="button"
          className="btn secondary sm"
          disabled={locked}
          onClick={() => onChange({ ...group, children: [...group.children, { type: 'attribute', field: '', operator: '' }] })}
        >
          加入條件
        </button>
        {depth < MAX_COND_DEPTH && (
          <button type="button" className="btn secondary sm" disabled={locked} onClick={() => onChange({ ...group, children: [...group.children, { op: 'AND', children: [] }] })}>
            加入群組
          </button>
        )}
      </div>
    </div>
  )
}

// ---------- 各型別欄位 ----------
function Body({
  node,
  def,
  set,
  changeDef,
  openSettings,
  issues,
  locate,
}: {
  node: DefNode
  def: Def
  set: (fn: (n: DefNode) => DefNode) => void
  changeDef: (fn: (d: Def) => Def) => void
  openSettings: () => void
  issues: readonly Issue[]
  locate?: Locate | null
}) {
  const locked = useLocked()
  const cfg = (patch: Record<string, unknown>) => set((n) => ({ ...n, config: { ...n.config, ...patch } }))
  const setFilter = (filter: unknown) =>
    set((n) => {
      const config = { ...n.config }
      if (filter) config.event_filter = filter
      else delete config.event_filter
      return { ...n, config }
    })
  const filterRef = useRef<FilterHandle>(null)
  const names = useNames()
  const { dict, condField } = useCanvasDict()
  const entry = entryEventNames(def)
  /** 事件與它不適用的條件一起改：自己的篩選；進入事件另外影響引用觸發事件屬性的條件節點與退出屬性 */
  const changeEvent = (event: string) => {
    const reset = filterRef.current?.retarget(event)
    const swap = (d: Def) => ({
      ...d,
      nodes: d.nodes.map((n) => {
        if (n.id !== node.id) return n
        const config: Record<string, unknown> = { ...n.config, event_name: event }
        if (reset) {
          if (reset.filter) config.event_filter = reset.filter
          else delete config.event_filter
        }
        return { ...n, config }
      }),
    })
    changeDef((d) => (node.type === 'EventSourceNode' && dict?.fields ? retargetTrigger(d, swap(d), condField) : swap(d)))
  }
  /** 欄位清單沒回來就沒辦法判斷哪些條件不適用，有條件時先不讓換事件 */
  const eventBlocked = !dict?.fields && (!!node.config.event_filter || (node.type === 'EventSourceNode' && JSON.stringify(def).includes('"trigger.properties.')))
  const nodeIndex = def.nodes.findIndex((x) => x.id === node.id)
  const str = (k: string) => (typeof node.config[k] === 'string' ? (node.config[k] as string) : '')
  switch (node.type) {
    case 'EventSourceNode':
      return (
        <>
          <EventSelect label="哪件事" value={str('event_name')} onChange={changeEvent} disabled={eventBlocked} hint="客戶做了這件事就進入旅程" />
          <EventFilterEditor ref={filterRef} kind="source" event={str('event_name')} unlimited={false} value={node.config.event_filter} onCommit={setFilter} issues={issues} nodeIndex={nodeIndex} locate={locate} />
        </>
      )
    case 'SendMessageNode':
      return (
        <>
          <TextField label="管道代碼" value={str('channel_id')} onChange={(v) => cfg({ channel_id: v })} hint="1 到 100 字，只能用英數字與 . _ : -。目前一律走測試管道，不會真的送出" />
          <TextField label="範本代碼" value={str('template_id')} onChange={(v) => cfg({ template_id: v })} hint="1 到 100 字，只能用英數字與 . _ : -。範本清單與預覽之後才有" />
        </>
      )
    case 'WaitDelayNode':
      return <DurationField amountLabel="時間" value={str('duration') || null} onChange={(v) => cfg({ duration: v ?? undefined })} />
    case 'WaitForEventNode': {
      const unlimited = node.config.timeout === null
      return (
        <>
          <EventSelect label="等這個事件" value={str('event_name')} onChange={changeEvent} disabled={eventBlocked} />
          {!unlimited && <DurationField amountLabel="最多等" value={str('timeout') || null} onChange={(v) => cfg({ timeout: v ?? undefined })} />}
          <div className="check-row">
            <label>
              <input
                type="checkbox"
                checked={unlimited}
                disabled={locked}
                onChange={(e) => cfg({ timeout: e.target.checked ? null : 'P1D' })}
              />{' '}
              不設時限，一直等到事件發生
            </label>
          </div>
          <EventFilterEditor ref={filterRef} kind="wait" event={str('event_name')} unlimited={unlimited} value={node.config.event_filter} onCommit={setFilter} issues={issues} nodeIndex={nodeIndex} locate={locate} />
        </>
      )
    }
    case 'ConditionNode':
      return (
        <div className="field">
          <p className="sub">符合這些條件的客戶走「是」</p>
          <p className="cond-sentence">{conditionSentence(condOf(node), names && ((f) => names.condField(f, entry)))}</p>
          <FieldsState />
          <NoFieldsNote />
          <GroupEditor group={condOf(node)} depth={1} entry={entry} onChange={(g) => cfg({ condition: g })} />
          <TryIt cond={condOf(node)} entry={entry} />
          <span className="hint">最多 5 層。欄位選單列出客戶屬性與這個事件的屬性。找不到要的欄位？請管理員到「欄位管理」啟用。</span>
        </div>
      )
    case 'SplitTestNode':
      return <SplitEditor node={node} cfg={cfg} />
    case 'MergeNode': {
      const inc = incomingOf(def, node.id)
      return (
        <p>
          不需要設定。目前有 <strong>{inc.length} 條路</strong>進來{inc.length ? `（${inc.map(displayName).join('、')}）` : ''}，會合後每位客戶只會往下走一次。
        </p>
      )
    }
    case 'GoalNode':
      return (
        <>
          <TextField label="達標目標" value={str('goal_id')} onChange={(v) => cfg({ goal_id: v })} hint="目標代碼，供成效辨識；旅程層級的達標事件在「旅程設定」" />
          <p>
            <button type="button" className="btn secondary sm" onClick={openSettings}>
              前往旅程設定
            </button>
          </p>
          <p className="muted">這個節點沒有下一步</p>
        </>
      )
    case 'ExitNode': {
      const reason = str('reason')
      return (
        <TextField
          label="退出原因（1 到 200 字）"
          value={reason}
          maxLength={200}
          onChange={(v) => cfg({ reason: v })}
          hint={`會顯示在這位客戶的旅程進度裡（${reason.length} / 200）`}
        />
      )
    }
    default:
      return null
  }
}

function SplitEditor({ node, cfg }: { node: DefNode; cfg: (p: Record<string, unknown>) => void }) {
  const locked = useLocked()
  const vs = variantsOf(node)
  const total = vs.reduce((n, v) => n + (Number(v.weight) || 0), 0)
  const setV = (i: number, patch: Partial<Variant>) => cfg({ variants: vs.map((v, j) => (j === i ? { ...v, ...patch } : v)) })
  const used = new Set(vs.map((v) => v.port))
  const nextPort = () => {
    for (let i = 1; ; i++) if (!used.has(`v${i}`)) return `v${i}`
  }
  return (
    <fieldset className="field split">
      <legend>分組（2 到 10 組，權重合計要 100）</legend>
      {vs.map((v, i) => (
        <div className="row2" key={v.port}>
          <label>
            組名{v.is_control ? '（對照組）' : ''}
            <input type="text" value={v.label} readOnly={locked} onChange={(e) => setV(i, { label: e.target.value })} />
          </label>
          <label>
            權重 %
            <input
              type="text"
              inputMode="numeric"
              readOnly={locked}
              value={String(v.weight ?? '')}
              onChange={(e) => setV(i, { weight: e.target.value === '' ? 0 : Number(e.target.value.replace(/\D/g, '')) })}
            />
          </label>
          {vs.length > 2 && (
            <button type="button" className="btn ghost-dark sm" disabled={locked} onClick={() => cfg({ variants: vs.filter((_, j) => j !== i) })}>
              移除
            </button>
          )}
        </div>
      ))}
      <p className={total === 100 ? 'muted' : 'warn-text'} role="status">
        合計 {total}%{total === 100 ? '' : `，請調整到剛好 100%。`}
      </p>
      {vs.length < 10 && (
        <button type="button" className="btn secondary sm" disabled={locked} onClick={() => cfg({ variants: [...vs, { port: nextPort(), label: `組別 ${vs.length + 1}`, weight: 0 }] })}>
          新增分組
        </button>
      )}
      <span className="hint">同一位客戶每次都分到同一組（穩定分組）。每一組各連一個下一步。</span>
    </fieldset>
  )
}

export function NodePanel({
  node,
  def,
  onChange,
  changeDef,
  onConnect,
  onDelete,
  onClose,
  onCollapse,
  openSettings,
  issues = [],
  locate = null,
  focusPort = null,
}: {
  node: DefNode
  def: Def
  onChange: (fn: (n: DefNode) => DefNode) => void
  /** 改到節點以外的地方（換進入事件連帶清條件） */
  changeDef: (fn: (d: Def) => Def) => void
  onConnect: (port: string, target: string) => void
  onDelete: () => void
  onClose: () => void
  onCollapse?: () => void
  openSettings: () => void
  /** 驗證結果的錯誤；事件篩選依 field 路徑標到對應條件 */
  issues?: readonly Issue[]
  locate?: Locate | null
  /** 要求把焦點移到某個出口的「下一步」下拉（seq 變了就再移一次） */
  focusPort?: { port: string; seq: number } | null
}) {
  const hid = useId()
  const locked = useLocked()
  const targets = linkTargets(def, node.id)
  const specs = outputSpecs(node)
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!focusPort) return
    root.current?.querySelector<HTMLSelectElement>(`select[data-port="${focusPort.port}"]`)?.focus()
  }, [focusPort])
  return (
    <aside className="side-panel" aria-labelledby={hid} ref={root}>
      <div className="ph">
        <div>
          <h2 id={hid}>{displayName(node)}</h2>
          <p className="muted">{typeLabel(node.type)}</p>
        </div>
        <PanelActions onCollapse={onCollapse} onClose={onClose} />
      </div>
      <TextField label="名稱" value={node.name ?? ''} onChange={(v) => onChange((n) => ({ ...n, name: v }))} />
      <Body node={node} def={def} set={onChange} changeDef={changeDef} openSettings={openSettings} issues={issues} locate={locate} />
      {specs.length > 0 && (
        <>
          <h3 className="sub">下一步</h3>
          {specs.map((s) => (
            <SelectField key={s.port} port={s.port} label={s.label} value={targetOfPort(node, s.port)} onChange={(v) => onConnect(s.port, v)} hint={s.optional ? '選填。不連線時，這位客戶的旅程進度就此結束' : undefined}>
              <option value="">{s.optional ? '不處理，旅程結束' : '（還沒接）'}</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {displayName(t)}
                </option>
              ))}
            </SelectField>
          ))}
        </>
      )}
      {node.type !== 'StartNode' && node.type !== 'EventSourceNode' && (
        <p>
          <button type="button" className="btn danger" disabled={locked} onClick={onDelete}>
            刪除節點
          </button>
        </p>
      )}
    </aside>
  )
}
