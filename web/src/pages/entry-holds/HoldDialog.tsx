// 放行、略過、恢復入口（設計稿 ed-*）。沒有回應時先重讀這一批，確定還沒處理才讓人再送。
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ApiError, getEntryHold, resolveEntryHold } from '../../api/client'
import { useAuth } from '../../auth'
import { useHolds } from '../../components/holds'
import type { EntryHold } from '../../api/types'
import { friendlyTime } from '../../canvas/Banners'
import { Dialog, TextField } from '../review/Dialog'
import { unsureLead } from '../suppressions/unsure'
import {
  actionName,
  afterReread,
  countMatches,
  num,
  resolverName,
  type Cause,
  type HoldMode,
  type Reread,
  type Resolved,
  type View,
} from './model'

const CLOSED_TITLE: Record<string, string> = {
  RELEASED: '這批客戶已經放行了',
  SKIPPED: '這批客戶已經略過了',
  CANCELLED: '這批客戶已經取消等待',
}

function RequestNo({ id }: { id: string | null }) {
  return id ? (
    <>
      {' '}
      <span className="mono nw">請求編號：{id}</span>
    </>
  ) : null
}

function Summary({ hold, previous }: { hold: EntryHold; previous?: number }) {
  return (
    <div className={`hold-sum${previous !== undefined && hold.waiting_count > previous ? ' up' : ''}`}>
      <div className="hold-cnt">
        <strong>
          {num(hold.waiting_count)} <small>人</small>
        </strong>
        {previous !== undefined && previous !== hold.waiting_count && <span>剛才是 {num(previous)} 人</span>}
      </div>
      <p>
        <b>進入「{hold.journey_name}」</b>
        <br />
        來自受眾「{hold.segment_name}」第 {hold.segment_version} 版
      </p>
    </div>
  )
}

function Consequences({ mode }: { mode: 'release' | 'skip' }) {
  return mode === 'release' ? (
    <ul className="dlg-list">
      <li>放行後他們馬上開始走旅程最新的版本，訊息會照步驟發出去。</li>
      <li>
        <b>放行後不能收回。</b>要停下來，只能停止整個旅程。
      </li>
      <li>以前走過這個旅程的人，照旅程設定的重複進入規則，可能不會再進入。</li>
      <li>入口會恢復；之後再有一次太多人，還是會先暫停。</li>
    </ul>
  ) : (
    <ul className="dlg-list">
      <li>他們不會進入，也不會收到這個旅程的訊息。</li>
      <li>
        <b>略過後不能改成放行。</b>
      </li>
      <li>平台會把他們當成早就在受眾裡的人：之後離開受眾一段時間再回來，才會進入。</li>
      <li>入口會恢復，之後新符合的人照常進入。</li>
    </ul>
  )
}

export function HoldDialog({
  hold: initial,
  mode: initialMode,
  onDone,
  onClose,
}: {
  hold: EntryHold
  mode: HoldMode
  onDone: (done: Resolved) => void
  /** changed = 這一批的狀態可能變了，呼叫端要重讀 */
  onClose: (changed: boolean) => void
}) {
  const [hold, setHold] = useState(initial)
  const [mode, setMode] = useState(initialMode)
  const [view, setView] = useState<View>({ kind: 'form' })
  const [note, setNote] = useState('')
  const [typed, setTyped] = useState('')
  const [left, setLeft] = useState(false)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const attempted = useRef(false)
  /** 有過沒回應或 5xx 的送出：之後看到已處理，可能就是那一次送成的 */
  const unsure = useRef(false)
  /** 最後一次失敗的狀態碼（送出或重讀）；「查結果」那一句的開頭看它 */
  const lastStatus = useRef(0)
  /** 結果不明的那一次做的是什麼；畫面之後可能換成別的動作 */
  const unsureVerb = useRef<string | null>(null)
  /** 被拒絕的那一次送出之前，已經有結果不明的 */
  const hadEarlier = useRef(false)
  const { user } = useAuth()
  const { unsureSends } = useHolds()
  /** 這一批之前（含關掉的對話框）有沒有結果不明的送出 */
  const mayHaveSent = () => unsure.current || unsureSends.has(hold.hold_id)
  const inputId = useId()

  // 換了內容，原本的焦點可能不見了
  const body = useRef<HTMLDivElement>(null)
  const shown = useRef({ view, mode })
  useEffect(() => {
    if (shown.current.view === view && shown.current.mode === mode) return
    shown.current = { view, mode }
    const box = body.current
    const target =
      box?.querySelector<HTMLElement>('[data-autofocus]') ?? box?.querySelector<HTMLElement>('textarea, button:not([aria-disabled="true"])')
    target?.focus()
  }, [view, mode])

  const verb = actionName(mode)
  const matches = mode !== 'release' || countMatches(typed, hold.waiting_count)
  const close = () => {
    if (!sending.current) onClose(attempted.current)
  }

  async function reread(cause: Cause, submitted: number, requestId: string | null) {
    let result: Reread['result']
    try {
      result = { hold: await getEntryHold(hold.hold_id) }
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0
      if (status === 401) return
      lastStatus.current = status
      result = { status }
    }
    const next = afterReread({
      cause,
      mode,
      submitted,
      requestId,
      result,
      unsureHere: unsure.current,
      unsureBefore: unsureSends.has(hold.hold_id),
      userId: user.user_id,
    })
    if (next.hold) setHold(next.hold)
    if (next.retype) {
      setTyped('')
      setLeft(false)
    }
    setMode(next.mode)
    setView(next.view)
  }

  async function guarded(work: () => Promise<void>) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    try {
      await work()
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const submit = () =>
    guarded(async () => {
      const submitted = hold.waiting_count
      attempted.current = true
      // 送出前先記著：換頁後結果才回來也算結果不明
      const already = unsureSends.has(hold.hold_id)
      unsureSends.add(hold.hold_id)
      try {
        const result = await resolveEntryHold(hold.hold_id, mode === 'skip' ? 'skip' : 'release', submitted, note.trim() || undefined)
        onDone({ mode, hold: result })
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(0, null, null)
        // 4xx 是後端明確拒絕，這一次確定沒有送成
        if (err.status >= 400 && err.status < 500 && !already) unsureSends.delete(hold.hold_id)
        if (err.status === 401) return
        if (err.code === 'ENTRY_HOLD_CHANGED') await reread('changed', submitted, err.requestId)
        else if (err.code === 'ENTRY_HOLD_CLOSED') await reread('closed', submitted, err.requestId)
        else if (err.status === 404) setView({ kind: 'gone' })
        else if (err.code === 'FORBIDDEN') setView({ kind: 'forbidden', unsure: mayHaveSent() })
        // 其他 403（例如 CSRF_INVALID）跟 400 一樣：這次沒有送出
        else if (err.status === 400 || err.status === 403) {
          hadEarlier.current = already
          setView({ kind: 'form', notice: { type: 'rejected', requestId: err.requestId } })
        } else {
          unsure.current = true
          unsureVerb.current = actionName(mode)
          lastStatus.current = err.status
          await reread('failed', submitted, err.requestId)
        }
      }
    })

  const button = (label: string, onClick: () => void, opts: { secondary?: boolean; off?: boolean; busyLabel?: string; autofocus?: boolean } = {}) => (
    <button
      type="button"
      className={`btn${opts.secondary ? ' secondary' : ''}${busy && opts.busyLabel ? ' btn-busy' : ''}`}
      data-autofocus={opts.autofocus ? '' : undefined}
      aria-disabled={busy || opts.off || undefined}
      onClick={() => !busy && !opts.off && onClick()}
    >
      {busy && opts.busyLabel ? opts.busyLabel : label}
    </button>
  )
  const actions = (children: ReactNode) => <div className="dlg-actions">{children}</div>
  const closeButton = (label = '關閉') => button(label, close, { secondary: true })
  const updateList = () => actions(button('關閉並更新清單', close, { autofocus: true }))

  let title: string
  let content: ReactNode

  if (view.kind === 'closed') {
    const h = view.hold
    title = CLOSED_TITLE[h.status] ?? '這批客戶已經處理過了'
    content = (
      <>
        <p>
          {h.status === 'CANCELLED' ? (
            h.note
          ) : (
            <>
              {resolverName(h)} {h.resolved_at ? `${friendlyTime(h.resolved_at)} ` : ''}{h.status === 'SKIPPED' ? '略過' : '放行'}了 {num(h.waiting_count)} 人
              {view.notSent ? '，你這次的操作沒有送出' : ''}。{h.note ? `說明：「${h.note}」` : ''}
            </>
          )}
        </p>
        {updateList()}
      </>
    )
  } else if (view.kind === 'stale') {
    title = view.unsure ? '這批客戶已經處理過了' : `沒有${verb}`
    content = (
      <>
        <p>{view.unsure ? '關閉後清單會更新，可以看到處理結果。' : '這批客戶已經處理過了。'}</p>
        {updateList()}
      </>
    )
  } else if (view.kind === 'gone') {
    title = '找不到這批客戶'
    content = (
      <>
        <p>
          {mayHaveSent()
            ? `旅程可能已經被刪除。剛才那次有沒有${unsureVerb.current ?? verb}，這裡查不到。`
            : '旅程可能已經被刪除，這批人不會進入。'}
        </p>
        {updateList()}
      </>
    )
  } else if (view.kind === 'forbidden') {
    const who = `只有管理員能${verb === '恢復' ? '恢復入口' : verb}`
    title = view.unsure ? who : `沒有${verb}`
    content = (
      <>
        {mayHaveSent() ? (
          <div className="msg warn dlg-msg" role="alert">
            <p>
              <b>你的角色已經變更。</b>剛才那次的結果，請管理員到「等待放行」的「已處理」看。
            </p>
          </div>
        ) : (
          <div className="msg error dlg-msg" role="alert">
            <p>{view.unsure ? '' : `${who}。`}你的角色已經變更，請重新整理頁面。</p>
          </div>
        )}
        {actions(closeButton())}
      </>
    )
  } else if (view.kind === 'unread') {
    title = mode === 'skip' ? '不讓這批客戶進入旅程？' : '讓這批客戶進入旅程？'
    content = (
      <>
        <div className="msg error dlg-msg" role="alert">
          <p>
            <b>還沒有{verb}。</b>等待的人變多了，但現在讀不到最新人數。
          </p>
        </div>
        {actions(
          <>
            {closeButton()}
            {button('重新讀取人數', () => void guarded(() => reread('changed', hold.waiting_count, null)), { autofocus: true })}
          </>,
        )}
      </>
    )
  } else if (view.kind === 'unknown') {
    title = `不確定有沒有${verb}`
    content = (
      <>
        <div className="msg error dlg-msg" role="alert">
          <p>
            {unsureLead(lastStatus.current)}還不知道
            {mode === 'skip' ? '這批客戶有沒有略過' : mode === 'restore' ? '入口有沒有恢復' : '這批客戶有沒有進入旅程'}
            。先查結果，不要直接再{verb}。
          </p>
        </div>
        {actions(
          <>
            {closeButton()}
            {button('查結果', () => void guarded(() => reread('failed', hold.waiting_count, null)), { autofocus: true })}
          </>,
        )}
      </>
    )
  } else {
    const { notice } = view
    const failed = notice?.type === 'failed'
    title =
      mode === 'skip' ? '不讓這批客戶進入旅程？' : mode === 'restore' ? `恢復「${hold.journey_name}」的入口？` : '讓這批客戶進入旅程？'
    content = (
      <>
        {notice?.type === 'changed' && (
          <div className="msg warn" role="alert">
            <p>
              <b>還沒有{mode === 'skip' ? '略過' : '放行'}。</b>你確認的時候，
              {notice.increased ? '等待的人變多了' : '等待的人數有變動'}。
              {/* 按「略過…」進來、中途換成放行：說明怎麼略過 */}
              {initialMode === 'skip' && mode === 'release' && '要略過，請先按「取消」，再按一次「略過…」。'}
            </p>
          </div>
        )}
        {notice?.type === 'failed' && (
          <div className="msg info ex-info dlg-msg" role="status">
            <p>
              {mode !== 'restore' ? (
                <>
                  <b>還沒看到{verb}的結果，這批客戶現在還在等。</b>
                  你填的內容都還在，可以再按一次，不會重複{verb}。
                </>
              ) : notice.action === '恢復' ? (
                <>
                  <b>還沒看到恢復的結果，入口現在還停著。</b>可以再按一次，不會重複恢復。
                </>
              ) : (
                <b>還沒看到剛才{notice.action}的結果，入口現在還停著。</b>
              )}
              <RequestNo id={notice.requestId} />
            </p>
          </div>
        )}
        {notice?.type === 'rejected' && (
          <div className={`msg ${hadEarlier.current ? 'warn' : 'error'} dlg-msg`} role="alert">
            <p>
              {hadEarlier.current ? (
                <>
                  <b>這次沒有送出。</b>先前那一次的結果還沒看到，可以再按一次，不會重複{verb}。
                </>
              ) : (
                '沒有送出，請重新整理再試一次。'
              )}
              <RequestNo id={notice.requestId} />
            </p>
          </div>
        )}
        {mode === 'restore' ? (
          <p>
            現在沒有人在等。恢復之後，新符合「{hold.segment_name}」的人會照常進入旅程；一次太多人時還是會先暫停。
          </p>
        ) : (
          <Summary hold={hold} previous={notice?.type === 'changed' ? notice.previous : undefined} />
        )}
        {mode !== 'restore' &&
          !failed &&
          (mode === 'skip' && notice?.type === 'changed' ? (
            <p className="muted">後果跟剛才一樣，下方按鈕已換成新的人數。</p>
          ) : (
            <Consequences mode={mode} />
          ))}
        {mode !== 'restore' && (
          <TextField label="說明（選填，會留在紀錄裡）" value={note} onChange={setNote} autoFocus={mode === 'release'} />
        )}
        {mode === 'release' && (
          <div className="field dlg-field hold-key">
            <label htmlFor={inputId}>輸入人數 {num(hold.waiting_count)} 以確認</label>
            <input
              id={inputId}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={typed}
              aria-invalid={left && typed && !matches ? true : undefined}
              aria-describedby={left && typed && !matches ? `${inputId}-err` : undefined}
              onChange={(e) => {
                setTyped(e.target.value)
                setLeft(false)
              }}
              onBlur={() => setLeft(true)}
            />
            {left && typed && !matches && (
              <span id={`${inputId}-err`} className="err-text" role="alert">
                跟等待的人數不一樣。要放行請輸入 {num(hold.waiting_count)}。
              </span>
            )}
          </div>
        )}
        {actions(
          <>
            <button
              type="button"
              className="btn secondary"
              data-autofocus={mode === 'skip' ? '' : undefined}
              aria-disabled={busy || undefined}
              onClick={close}
            >
              取消
            </button>
            {button(
              mode === 'restore'
                ? '恢復入口'
                : failed
                  ? `再${verb}一次`
                  : `${verb} ${num(hold.waiting_count)} 人`,
              () => void submit(),
              { off: !matches, busyLabel: `${verb}中…` },
            )}
          </>,
        )}
      </>
    )
  }

  return (
    <Dialog title={title} onClose={close}>
      <div className="hold-dlg" ref={body}>
        {content}
      </div>
    </Dialog>
  )
}
