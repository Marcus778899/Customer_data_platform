// 解除一個人（設計稿 lf-*）：先把他的封鎖全部列出來，再一次解除。沒有回應時先重讀，確定狀態才讓人再送。
import { useEffect, useRef, useState } from 'react'
import { getSuppression, liftSuppression, ApiError } from '../../api/client'
import type { Suppression, SuppressionDetail } from '../../api/types'
import { shortTime } from '../../audience/time'
import { identifierLabel } from '../../format'
import { identifierText } from '../../plain'
import { Dialog } from '../review/Dialog'
import { DialogButton } from './DialogButton'
import type { Lifted } from './LiftFlash'
import {
  asApiError,
  changeNotice,
  FIELD_AGAIN,
  hasFieldSentence,
  isUnsure,
  sourceText,
  subjectName,
  type ChangeNotice,
  type ReadCause,
  type Snapshot,
} from './model'
import { Note } from './Note'
import { ReasonField } from './ReasonField'
import { RejectedNote } from './RejectedNote'
import { unsureLead, unsureLifts } from './unsure'
import { useRefocus, useSending } from './useSending'

type View =
  | { kind: 'loading' }
  /** 打開時、或 409 之後讀不到最新的紀錄 */
  | { kind: 'unread'; cause: ReadCause; error: ApiError }
  /** checked = 按「查結果」回來，紀錄沒有變；earlier = 被拒絕那次之前已經有結果不明的 */
  | { kind: 'form'; notice?: ChangeNotice | null; checked?: boolean; rejected?: ApiError; earlier?: boolean }
  | { kind: 'unknown'; error: ApiError }
  | { kind: 'done'; lifted: Suppression }
  | { kind: 'gone' }
  | { kind: 'forbidden' }

const snapshotOf = (d: SuppressionDetail): Snapshot => ({ list: d.same_person, count: d.active_count, asOf: d.as_of })

export function LiftDialog({
  row,
  name: given,
  initial,
  onDone,
  onClose,
}: {
  /** 名單上按的那一筆 */
  row: Suppression
  name?: string
  /** 客戶頁已經有資料就直接列 */
  initial?: Snapshot
  onDone: (done: Lifted) => void
  /** changed = 紀錄可能變了，呼叫端要重讀 */
  onClose: (changed: boolean) => void
}) {
  // 名單可能是舊的：讀到的紀錄才決定這是誰、對到客戶了沒
  const [subject, setSubject] = useState(row)
  const name = given ?? subjectName(subject)
  const [snap, setSnap] = useState<Snapshot | null>(initial ?? null)
  const [view, setView] = useState<View>(initial ? { kind: 'form' } : { kind: 'loading' })
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const carried = useRef(row.suppression_id)
  const attempted = useRef(false)
  const { busy, sending, guarded } = useSending()
  const anchor = useRefocus(view.kind)

  const ids = () => [row.suppression_id, carried.current, ...(snap?.list.map((s) => s.suppression_id) ?? [])]
  const mayHaveSent = () => ids().some((id) => unsureLifts.has(id))
  const close = () => {
    // 「關閉並更新」的兩種畫面：打開就發現清單是舊的，沒送出過也要重讀
    if (!sending.current) onClose(attempted.current || view.kind === 'done' || view.kind === 'gone')
  }

  async function read(cause: ReadCause) {
    let detail: SuppressionDetail
    try {
      detail = await getSuppression(carried.current)
    } catch (e) {
      const error = asApiError(e)
      if (error.status === 401) return
      if (error.status === 404) setView({ kind: 'gone' })
      // 查結果時只有角色問題走角色畫面；其他照「不確定」
      else if (error.status === 403 && (cause !== 'check' || error.code === 'FORBIDDEN')) setView({ kind: 'forbidden' })
      else if (cause === 'check') setView({ kind: 'unknown', error })
      else setView({ kind: 'unread', cause, error })
      return
    }
    setSubject(detail.suppression)
    if (detail.active_count === 0) return setView({ kind: 'done', lifted: detail.suppression })
    const next = snapshotOf(detail)
    const notice = changeNotice(cause, snap, next, mayHaveSent())
    setSnap(next)
    setView({ kind: 'form', notice, checked: cause === 'check' && !notice })
  }

  // 打開時讀一次
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || initial) return
    opened.current = true
    void read('open')
  })

  const submit = () =>
    guarded(async () => {
      if (!snap) return
      const why = reason.trim()
      if (!why) return setMissing(true)
      attempted.current = true
      const id = snap.list[0].suppression_id
      carried.current = id
      const already = mayHaveSent()
      // 送出前先記著：換頁後結果才回來也算結果不明
      const mine = ids()
      mine.forEach((x) => unsureLifts.add(x))
      try {
        const res = await liftSuppression(id, { active_count: snap.count, as_of: snap.asOf, reason: why })
        mine.forEach((x) => unsureLifts.delete(x))
        onDone({ suppressionId: id, name, count: res.lifted_count })
      } catch (e) {
        const error = asApiError(e)
        if (!isUnsure(error) && !already) mine.forEach((x) => unsureLifts.delete(x))
        if (error.status === 401) return
        if (error.code === 'SUPPRESSION_CHANGED') await read('changed')
        else if (error.code === 'SUPPRESSION_LIFTED') await read('lifted')
        else if (error.status === 404) setView({ kind: 'gone' })
        else if (error.code === 'FORBIDDEN') setView({ kind: 'forbidden' })
        else if (isUnsure(error)) setView({ kind: 'unknown', error })
        else setView({ kind: 'form', rejected: error, earlier: already })
      }
    })

  const unsure = [row.suppression_id, ...(snap?.list.map((x) => x.suppression_id) ?? [])].some((id) => unsureLifts.has(id))
  const profile = subject.profile_id !== null
  const count = snap?.count ?? 0
  const added = view.kind === 'form' && view.notice && 'ids' in view.notice.change ? view.notice.change.ids : []
  const reasonField = (
    <ReasonField
      label="解除原因（必填）"
      value={reason}
      readOnly={busy}
      error={missing && !reason.trim() ? '請填寫解除原因。' : null}
      onChange={setReason}
    />
  )
  const cancel = <DialogButton label="取消" secondary off={busy} onClick={close} />
  const only = (label: string, secondary = false) => (
    <div className="dlg-actions">
      <DialogButton label={label} secondary={secondary} autofocus onClick={close} />
    </div>
  )

  let content
  if (view.kind === 'done') {
    const s = view.lifted
    content = (
      <>
        <Note tone="warn">
          <b>已經解除了。</b>
          {s.lifted_at && `${s.lifted_by?.display_name ?? '管理金鑰'} ${shortTime(s.lifted_at)} 解除，原因「${s.lift_reason}」。`}
        </Note>
        {only('關閉並更新')}
      </>
    )
  } else if (view.kind === 'gone') {
    content = (
      <>
        <Note>
          <b>{unsure ? '' : '沒有解除，'}找不到這筆紀錄。</b>清單可能是舊的。
        </Note>
        {only('關閉並更新')}
      </>
    )
  } else if (view.kind === 'forbidden') {
    content = (
      <>
        <Note>
          <b>{unsure ? '' : '沒有解除，'}你的角色已經不是管理員。</b>請其他管理員處理。
        </Note>
        {only('關閉', true)}
      </>
    )
  } else if (view.kind === 'unread') {
    content = (
      <>
        <Note error={view.error}>
          {view.cause === 'open' ? (
            <>
              <b>現在讀不到他有幾筆封鎖。</b>
              {unsure ? '' : '還沒有解除。'}讀到之後才能繼續，你寫的原因會留著。
            </>
          ) : (
            <>
              {!unsure && <b>{view.cause === 'lifted' ? '這次沒有解除。' : '還沒有解除。'}</b>}
              他的封鎖有變動，但現在讀不到最新的紀錄。你填的原因會留著。
            </>
          )}
        </Note>
        {reasonField}
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="重新讀取" busy={busy} onClick={() => void guarded(() => read(view.cause))} />
        </div>
      </>
    )
  } else if (view.kind === 'unknown') {
    content = (
      <>
        <Note error={view.error}>
          <b>{unsureLead(view.error.status)}不確定有沒有解除。</b>先查他現在的狀態，你填的原因會留著。
        </Note>
        {reasonField}
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="查結果" busy={busy} onClick={() => void guarded(() => read('check'))} />
        </div>
      </>
    )
  } else if (view.kind === 'loading' || !snap) {
    content = (
      <>
        <div className="sup-wait" role="status" aria-busy="true">
          <span className="sr">正在讀取他的封鎖</span>
          <span className="skel" />
          <div className="sup-mini" aria-hidden="true">
            <span className="skel" />
            <span className="skel" />
          </div>
        </div>
        {reasonField}
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="解除" off onClick={() => undefined} />
        </div>
      </>
    )
  } else {
    const notice = view.notice
    content = (
      <>
        {notice && (
          <div className="msg warn" role="alert">
            <p>
              {notice.lead && <b>{notice.lead}</b>}
              {notice.change.kind === 'added'
                ? `你確認的時候，他又多了 ${notice.change.count} 筆封鎖。`
                : notice.change.kind === 'removed'
                  ? `你確認的時候，有 ${notice.change.count} 筆剛被解除，還剩 ${count} 筆。`
                  : `他的封鎖有變動，現在有 ${count} 筆。`}
              <span className="nw">請看過再決定。</span>
            </p>
          </div>
        )}
        {view.checked && (
          <Note tone="info">
            <b>查過了，還沒看到剛才那次的結果。</b>可以再按一次。
          </Note>
        )}
        {view.rejected && <RejectedNote error={view.rejected} earlier={!!view.earlier} verb="解除" />}
        <p>
          <b>
            {profile
              ? `他有 ${count} 筆封鎖，會一次全部解除。`
              : count === 1
                ? `這個 ${identifierLabel(subject.target.type)} 還沒對到客戶，只有 1 筆封鎖。`
                : `這個 ${identifierLabel(subject.target.type)} 還沒對到客戶，有 ${count} 筆封鎖，會一次全部解除。`}
          </b>
        </p>
        <ul className="sup-mini" aria-label="他目前的封鎖">
          {snap.list.map((s) => (
            <li key={s.suppression_id}>
              <span>
                {added.includes(s.suppression_id) && <b className="new">新增 </b>}
                {sourceText(s)}
              </span>
              <time dateTime={s.created_at}>{shortTime(s.created_at)}</time>
            </li>
          ))}
        </ul>
        {count > snap.list.length && (
          <p className="muted">
            只列最新的 {snap.list.length} 筆；其他 {count - snap.list.length} 筆也會一起解除。
          </p>
        )}
        <ul className="dlg-list">
          {profile ? (
            <>
              <li>之後走到的行銷訊息會照常發給他，之前沒發的不補送。</li>
              {hasFieldSentence(snap) && <li>{FIELD_AGAIN}</li>}
              <li>你的名字、時間和原因會留在每一筆紀錄裡，不能修改。</li>
            </>
          ) : (
            <>
              <li>解除後就不再記住；之後對到的客戶照常收行銷訊息。</li>
              <li>你的名字、時間和原因會留在紀錄裡，不能修改。</li>
            </>
          )}
        </ul>
        {reasonField}
        <div className="dlg-actions">
          {cancel}
          <DialogButton
            label={busy ? '解除中…' : count > 1 ? `解除全部 ${count} 筆` : '解除'}
            busy={busy}
            onClick={() => void submit()}
          />
        </div>
      </>
    )
  }

  const title = profile ? `解除「${name}」的封鎖？` : `解除 ${identifierText(subject.target)} 的封鎖？`
  return (
    <Dialog title={title} onClose={close}>
      <div className="hold-dlg" ref={anchor}>
        {content}
      </div>
    </Dialog>
  )
}
