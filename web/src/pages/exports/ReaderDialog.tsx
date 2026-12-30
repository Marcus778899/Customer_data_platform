// 對清單上的一個帳號：重新放、收回、移除（設計稿 ob-remove）
import type { ExportList, ExportShare } from '../../api/types'
import { Dialog } from '../review/Dialog'
import { DialogButton } from '../suppressions/DialogButton'
import { useRefocus } from '../suppressions/useSending'
import { FailureNote, type Verb } from './FailureNote'
import { day, judgeDialog, maySend, mustConfirm, when } from './model'
import { useDialogRead } from './readers'
import { LoginButtons, ReadProblem } from './ReadProblem'
import type { DialogHandlers } from './ShareDialog'
import { useReaderSend } from './useReaderSend'

export function ReaderDialog({
  e,
  kind,
  share,
  ticket,
  onFresh,
  onDone,
  onUnsure,
  onLogin,
  onLeave,
  stay,
  sentRef,
}: { e: ExportList; kind: 'reshare' | 'unshare' | 'remove'; share: ExportShare } & DialogHandlers) {
  const id = e.export_id
  const { name } = share
  const putting = kind === 'reshare'
  const verb: Verb = putting ? '放成' : kind === 'unshare' ? '收回' : '移除'
  const { failed, send, busy, sending } = useReaderSend(id, putting ? 'PUT' : 'DELETE', sentRef, { done: onDone, unsure: onUnsure })
  const { read, load } = useDialogRead({ id, withReaders: putting, stay, ticket, onFresh })
  const state = judgeDialog(kind, read, share)

  const rereading = failed?.kind === 'noReader' || failed?.kind === 'revoked'
  // 送出中不換畫面；收回沒讀完、讀不到也照常顯示表單
  const form = !failed && (busy || maySend(kind, state.kind) || state.kind === 'loading')
  const anchor = useRefocus(rereading ? `${failed!.kind} ${state.kind}` : failed ? failed.kind : form ? 'form' : state.kind)
  const leave = () => {
    if (!sending.current) onLeave(mustConfirm(sentRef.current, state.kind) ? { name } : null)
  }
  const submit = () =>
    void send(name, (f) => {
      if (f.kind === 'noReader' || f.kind === 'revoked') void load()
    })
  const cancel = <DialogButton label="取消" secondary autofocus off={busy} onClick={leave} />
  const only = (label: string) => (
    <div className="dlg-actions">
      <DialogButton label={label} autofocus onClick={leave} />
    </div>
  )
  const problem = (
    <ReadProblem
      state={state}
      verb={verb}
      name={name}
      onReload={() => void load()}
      onLeave={leave}
      onLogin={onLogin}
    />
  )

  let title = putting ? `重新放給 ${name}？` : kind === 'unshare' ? `收回 ${name} 的這份名單？` : `移除 ${name}？`
  let content
  if (failed?.kind === 'unsure') {
    if (putting) title = `把名單放給 ${name}？`
    content = (
      <>
        <FailureNote failed={failed} verb={verb} />
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="再試一次" busy={busy} onClick={submit} />
        </div>
      </>
    )
  } else if (rereading) {
    const settled = state.kind === 'loading' || state.kind === 'ready' || state.kind === 'changed'
    content = (
      <>
        <FailureNote failed={failed} verb={verb} refreshed={state.kind === 'ready' || state.kind === 'changed'} />
        {settled ? only('關閉') : problem}
      </>
    )
  } else if (failed) {
    content = (
      <>
        <FailureNote failed={failed} verb={verb} />
        {failed.kind === 'login' ? (
          <LoginButtons onLogin={onLogin} onLeave={leave} />
        ) : failed.kind === 'expired' || failed.kind === 'unusable' ? (
          only('關閉並更新')
        ) : (
          only('關閉')
        )}
      </>
    )
  } else if (!form) {
    content = problem
  } else {
    content = (
      <>
        {kind === 'unshare' && (
          <>
            <p>
              <b>{e.segment_name}</b>，{share.shared_by.display_name} {when(share.shared_at)} 放的。
            </p>
            <ul className="dlg-list">
              <li>收回後，{name} 再來讀就讀不到。如果正好在讀，那一次會讀完。</li>
              <li>
                <b>已經讀走的收不回來。</b>
              </li>
              <li>其他帳號、CSV 都不受影響。</li>
            </ul>
          </>
        )}
        {kind === 'remove' && (
          <p>
            {share.status === 'REVOKED' ? '帳號已撤銷，本來就讀不到。' : '當時的帳號已經不在，現在沒有人能憑這一筆讀到。'}
            移除後，「{e.segment_name}」不再列出它；操作紀錄還在。
          </p>
        )}
        {putting && (
          <>
            <p>
              當時的帳號已經刪除或改名。現在這個同名的帳號是另外建立的，<b>先確認是同一個對象</b>，再放給它。
            </p>
            <ul className="dlg-list">
              <li>
                放好後馬上讀得到，到 <span className="nw">{day(e.expires_at!)}</span> 為止。
              </li>
              <li>已經讀走的收不回來。</li>
            </ul>
          </>
        )}
        <div className="dlg-actions">
          {cancel}
          <DialogButton label={putting ? '重新放' : verb} off={!maySend(kind, state.kind)} busy={busy} onClick={submit} />
        </div>
      </>
    )
  }

  return (
    <Dialog title={title} onClose={leave}>
      <div className="hold-dlg" ref={anchor}>
        {content}
      </div>
    </Dialog>
  )
}
