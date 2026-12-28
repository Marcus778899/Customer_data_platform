// 放行、略過、恢復入口（設計稿 ed-*）。沒有回應時先重讀這一批，確定還沒處理才讓人再送。
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ApiError, getEntryHold, resolveEntryHold } from '../../api/client'
import { useAuth } from '../../auth'
import { useHolds } from '../../components/holds'
import type { EntryHold } from '../../api/types'
import { friendlyTime } from '../../canvas/Banners'
import { Dialog, TextField } from '../review/Dialog'
import { countMatches, num, resolverName, type HoldMode, type Resolved } from './model'

type Notice =
  | { type: 'changed'; previous: number }
  /** action = 剛才送的是哪一個；重讀後畫面可能已換成恢復入口 */
  | { type: 'failed'; requestId: string | null; action: string }
  | { type: 'rejected'; requestId: string | null }

type View =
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

/** 重讀的原因：人數變多、已結束、沒有回應 */
type Cause = 'changed' | 'closed' | 'failed'

const CLOSED_TITLE: Record<string, string> = {
  RELEASED: '這批客戶已經放行了',
  SKIPPED: '這批客戶已經略過了',
  CANCELLED: '這批客戶已經取消等待',
}

function RequestNo({ id }: { id: string | null }) {
  return id ? <span className="mono"> 請求編號：{id}</span> : null
}

function Summary({ hold, previous }: { hold: EntryHold; previous?: number }) {
  return (
    <div className={`hold-sum${previous !== undefined ? ' up' : ''}`}>
      <div className="hold-cnt">
        <strong>
          {num(hold.waiting_count)} <small>人</small>
        </strong>
        {previous !== undefined && <span>剛才是 {num(previous)} 人</span>}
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

  const verb = mode === 'skip' ? '略過' : mode === 'restore' ? '恢復' : '放行'
  const matches = mode !== 'release' || countMatches(typed, hold.waiting_count)
  const close = () => {
    if (!sending.current) onClose(attempted.current)
  }

  async function reread(cause: Cause, submitted: number, requestId: string | null) {
    let now: EntryHold
    try {
      now = await getEntryHold(hold.hold_id)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return
      if (e instanceof ApiError && e.status === 404) setView({ kind: 'gone' })
      else if (e instanceof ApiError && e.status === 403) setView({ kind: 'forbidden', unsure: true })
      else if (cause === 'closed') setView({ kind: 'stale', unsure: mayHaveSent() })
      else setView({ kind: cause === 'changed' ? 'unread' : 'unknown' })
      return
    }
    if (now.status !== 'OPEN') {
      // 關掉對話框前那次結果不明、現在又是自己名下：可能就是那次送成的
      const ownEarlier = unsureSends.has(now.hold_id) && now.resolved_by?.user_id === user.user_id
      setView({ kind: 'closed', hold: now, notSent: !unsure.current && !ownEarlier })
      return
    }
    setHold(now)
    const action = mode === 'skip' ? '略過' : mode === 'restore' ? '恢復' : '放行'
    const failure: Notice = { type: 'failed', requestId, action }
    if (now.waiting_count === 0) {
      // 沒有人可以放行或略過，只剩恢復入口
      setMode('restore')
      setView({ kind: 'form', notice: failure })
    } else if (cause === 'changed' || now.waiting_count > submitted) {
      setTyped('')
      setLeft(false)
      // 恢復入口時又有人在等：改走放行，要重打人數
      if (mode === 'restore') setMode('release')
      setView({ kind: 'form', notice: { type: 'changed', previous: submitted } })
    } else {
      setView({ kind: 'form', notice: failure })
    }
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
        else if (err.status === 403) setView({ kind: 'forbidden', unsure: mayHaveSent() })
        else if (err.status === 400) setView({ kind: 'form', notice: { type: 'rejected', requestId: err.requestId } })
        else {
          unsure.current = true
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
              {resolverName(h)}在{friendlyTime(h.resolved_at)} {h.status === 'SKIPPED' ? '略過' : '放行'}了 {num(h.waiting_count)} 人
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
        <p>旅程可能已經被刪除，這批人不會進入。</p>
        {updateList()}
      </>
    )
  } else if (view.kind === 'forbidden') {
    const who = `只有管理員能${verb === '恢復' ? '恢復入口' : verb}`
    title = view.unsure ? who : `沒有${verb}`
    content = (
      <>
        <div className="msg error dlg-msg" role="alert">
          <p>{view.unsure ? '' : `${who}。`}你的角色已經變更，請重新整理頁面。</p>
        </div>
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
            連線中斷，還不知道{mode === 'skip' ? '這批客戶有沒有略過' : '這批客戶有沒有進入旅程'}。先查結果，不要直接再{verb}。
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
              <b>還沒有{mode === 'skip' ? '略過' : '放行'}。</b>你確認的時候，等待的人變多了。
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
        {(notice?.type === 'failed' || notice?.type === 'rejected') && (
          <div className="msg error dlg-msg" role="alert">
            <p>
              {notice.type === 'rejected' ? (
                '沒有送出，請重新整理再試一次。'
              ) : mode === 'restore' ? (
                <b>
                  {notice.action === '恢復'
                    ? '沒有恢復成功，入口還停著。可以再試一次。'
                    : `剛才的${notice.action}沒有成功，入口還停著。`}
                </b>
              ) : (
                <>
                  <b>沒有{verb}成功，這批客戶還在等。</b>你填的內容都還在，可以再試一次。
                </>
              )}
              <RequestNo id={notice.requestId} />
            </p>
          </div>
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
