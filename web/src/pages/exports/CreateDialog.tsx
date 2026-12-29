// 確認與送出後的結果（設計稿 ec-dialogs）。狀態在頁面，這裡只負責顯示（定案 C1）。
import { useEffect, useRef } from 'react'
import { Dialog } from '../review/Dialog'
import { DialogButton } from '../suppressions/DialogButton'
import { listAnd, runOf, type Content, type Flow, type Said } from './create'
import { consentLine } from './create'
import { num } from './model'
import { SaidBox } from './SaidBox'
import type { Doing, OpenDialog } from './useCreate'

function Summary({ content }: { content: Content }) {
  const line = consentLine(content)
  const pii = listAnd(content.pii)
  return (
    <>
      <div className="hold-sum">
        <div className="hold-cnt">
          {content.people === null ? (
            <strong className="ex-later">
              人數做好
              <br />
              才知道
            </strong>
          ) : (
            <strong>
              {num(content.people)} <small>人</small>
            </strong>
          )}
        </div>
        <p>
          <b>{content.headers.join('、')}</b>
          <br />
          {content.people === null ? (
            <>
              可能有人不知道有沒有<span className="nw">同意收行銷訊息</span>。做好後、下載前，會寫出放進幾人、少了誰。
            </>
          ) : (
            line
          )}
        </p>
      </div>
      <ul className="dlg-list">
        <li>
          <b>檔案裡是沒有遮罩的個資。</b>拿到檔案的人都看得到完整的{/^[A-Za-z0-9]/.test(pii) ? ' ' : ''}
          {pii}。
        </li>
        <li>CSV 最多 7 天內可以下載；名單最多留 180 天，之後刪除。實際日期做好後會寫在頁面上。</li>
        <li>
          <b>已經下載或被讀走的，收不回來。</b>
        </li>
        <li>你的名字、時間和勾了哪些欄位會一直留在匯出紀錄裡。</li>
      </ul>
    </>
  )
}

export interface DialogActions {
  leave: () => void
  send: (content: Content) => void
  check: () => void
  login: () => void
  find: () => void
  toExports: () => void
  toAudiences: () => void
}

function Buttons({ flow, dialog, doing, on }: { flow: Flow; dialog: OpenDialog; doing: Doing | null; on: DialogActions }) {
  const busy = doing !== null
  const close = (label: '取消' | '關閉') => <DialogButton label={label} secondary autofocus off={busy} onClick={on.leave} />
  const act = (label: string, run: () => void) => <DialogButton label={label} off={busy} onClick={run} />
  const send = () => on.send(dialog.content)

  if (doing === 'sending') {
    return (
      <>
        {close('取消')}
        <DialogButton label="送出中…" busy onClick={send} />
      </>
    )
  }
  if (dialog.confirming || flow.step === 'idle') {
    return (
      <>
        {close('取消')}
        {act(runOf(flow) ? '再送一次' : '開始製作', send)}
      </>
    )
  }
  if (flow.step === 'unseen') {
    return (
      <>
        {close('取消')}
        {act('再送一次', send)}
      </>
    )
  }
  const kind = flow.step === 'unsure' ? flow.how : flow.why.kind
  switch (kind) {
    case 'sent':
    case 'check':
      return (
        <>
          {close('取消')}
          {act('查結果', on.check)}
        </>
      )
    case 'offline':
    case 'server':
      return (
        <>
          {close('取消')}
          {act('再試一次', send)}
        </>
      )
    case 'login':
      return (
        <>
          {close('關閉')}
          {act('重新登入', on.login)}
        </>
      )
    case 'inProgress':
      return (
        <>
          {close('關閉')}
          {act('看正在製作的那一份', on.find)}
        </>
      )
    case 'deleted':
      return (
        <>
          <DialogButton label="看匯出紀錄" secondary off={busy} onClick={on.toExports} />
          {act('回受眾列表', on.toAudiences)}
        </>
      )
    default:
      return close('關閉')
  }
}

export function CreateDialog({
  name,
  flow,
  said,
  dialog,
  doing,
  loginText,
  on,
}: {
  name: string
  flow: Flow
  said: Said | null
  dialog: OpenDialog
  doing: Doing | null
  loginText: string | null
  on: DialogActions
}) {
  const sending = doing === 'sending'
  const showContent = sending || dialog.confirming || flow.step === 'idle' || flow.step === 'unseen'
  // 內容換掉後，焦點留在對話框裡一顆能按的按鈕上
  const view = `${dialog.confirming}:${doing}:${flow.step}:${flow.step === 'unsure' ? flow.how : 'why' in flow ? flow.why.kind : ''}`
  const anchor = useRef<HTMLDivElement>(null)
  const shown = useRef(view)
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    const box = anchor.current?.closest('[role="dialog"]')
    const active = document.activeElement
    if (!box || doing || (box.contains(active) && !active?.hasAttribute('aria-disabled'))) return
    box.querySelector<HTMLElement>('button:not([aria-disabled="true"])')?.focus()
  }, [view, doing])

  return (
    <Dialog title={`匯出「${name}」的名單？`} onClose={on.leave}>
      {!sending && said && <SaidBox said={said} where="dialog" />}
      {loginText && (
        <p className="err-text" role="alert">
          {loginText}
        </p>
      )}
      {showContent && <Summary content={dialog.content} />}
      <div className="dlg-actions" ref={anchor}>
        <Buttons flow={flow} dialog={dialog} doing={doing} on={on} />
      </div>
    </Dialog>
  )
}
