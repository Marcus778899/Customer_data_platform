// 對清單上的一個帳號：重新放、收回、移除（設計稿 ob-remove）
import { useEffect, useRef, useState } from 'react'
import type { ApiError } from '../../api/client'
import type { ExportList, ExportShare, ExportView } from '../../api/types'
import { Dialog } from '../review/Dialog'
import { DialogButton } from '../suppressions/DialogButton'
import { asApiError } from '../suppressions/model'
import { Note } from '../suppressions/Note'
import { useRefocus } from '../suppressions/useSending'
import { FailureNote, type Verb } from './FailureNote'
import { accountState, day, selectable, when } from './model'
import { readBoth } from './readers'
import { useReaderSend } from './useReaderSend'

export function ReaderDialog({
  e,
  kind,
  share,
  onFresh,
  onDone,
  onClose,
}: {
  e: ExportList
  kind: 'reshare' | 'unshare' | 'remove'
  share: ExportShare
  onFresh: (view: ExportView) => void
  onDone: (e: ExportList, name: string) => void
  onClose: (changed: boolean) => void
}) {
  const id = e.export_id
  const { name } = share
  const putting = kind === 'reshare'
  const verb: Verb = putting ? '放成' : kind === 'unshare' ? '收回' : '移除'
  const { failed, send, busy, sending, attempted, unsure } = useReaderSend(id, putting ? 'PUT' : 'DELETE', onDone)
  const [readError, setReadError] = useState<ApiError | null>(null)
  /** 重讀後發現不能再重新放的原因 */
  const [blocked, setBlocked] = useState<string | null>(null)

  async function load() {
    setReadError(null)
    try {
      const { view, readers } = await readBoth(id, { pageOn403: false, redirectOn401: !unsure.current })
      onFresh(view)
      if (!putting) return
      const reader = readers.find((r) => r.name === name)
      const state = reader && accountState(reader, view.export.readers)
      if (view.export.status !== 'READY') setBlocked('這份名單現在不能用。畫面可能是舊的。')
      else if (state === 'shared') setBlocked('這份已經放給它了。')
      else if (!state || !selectable(state)) setBlocked(`${name} 現在不能放：帳號已經撤銷或不在了。`)
    } catch (err) {
      // 收回不靠帳號狀態判斷，讀不到照樣可以送
      if (putting) setReadError(asApiError(err))
    }
  }

  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    void load()
  })

  const view = failed ? failed.kind : blocked ? 'blocked' : readError ? 'error' : 'form'
  const anchor = useRefocus(view)
  const close = () => {
    if (!sending.current) onClose(attempted.current || blocked !== null)
  }
  const submit = () => void send(name)
  const cancel = <DialogButton label="取消" secondary autofocus off={busy} onClick={close} />
  const only = (label: string) => (
    <div className="dlg-actions">
      <DialogButton label={label} autofocus onClick={close} />
    </div>
  )

  let title = putting ? `重新放給 ${name}？` : kind === 'unshare' ? `收回 ${name} 的這份名單？` : `移除 ${name}？`
  let content
  if (view === 'unsure') {
    if (putting) title = `把名單放給 ${name}？`
    content = (
      <>
        <FailureNote failed={failed!} verb={verb} />
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="再試一次" busy={busy} onClick={submit} />
        </div>
      </>
    )
  } else if (failed) {
    content = (
      <>
        <FailureNote failed={failed} verb={verb} />
        {only(['expired', 'unusable'].includes(failed.kind) ? '關閉並更新' : '關閉')}
      </>
    )
  } else if (view === 'blocked') {
    content = (
      <>
        <Note>{blocked}</Note>
        {only('關閉並更新')}
      </>
    )
  } else if (view === 'error') {
    content = (
      <>
        <Note error={readError}>
          <b>{readError!.status === 0 ? '連不上伺服器，' : '暫時'}讀不到帳號清單。</b>
        </Note>
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="重新讀取" onClick={() => void load()} />
        </div>
      </>
    )
  } else {
    content = (
      <>
        {kind === 'unshare' && (
          <>
            <p>
              <b>{e.segment_name}</b>，{when(share.shared_at)} {share.shared_by.display_name}放的。
            </p>
            <ul className="dlg-list">
              <li>
                收回後，{name} 再來讀就讀不到。如果正好在讀，那一次會讀完。
              </li>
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
          <DialogButton label={putting ? '重新放' : verb} busy={busy} onClick={submit} />
        </div>
      </>
    )
  }

  return (
    <Dialog title={title} onClose={close}>
      <div className="hold-dlg" ref={anchor}>
        {content}
      </div>
    </Dialog>
  )
}
