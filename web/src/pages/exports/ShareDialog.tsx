// 放給一個帳號（設計稿 ob-share、ob-errors）
import { useEffect, useRef, useState } from 'react'
import type { ExportList, ExportView } from '../../api/types'
import { Dialog } from '../review/Dialog'
import { DialogButton } from '../suppressions/DialogButton'
import { useRefocus } from '../suppressions/useSending'
import { FailureNote } from './FailureNote'
import { accountState, day, judgeDialog, noAccountText, nowCount, num, selectable } from './model'
import { useDialogRead } from './readers'
import { LoginButtons, ReadProblem } from './ReadProblem'
import { useReaderSend } from './useReaderSend'

const NOTE = {
  free: null,
  sameName: '當時放的帳號已經不在，這是同名的新帳號；要重新放才讀得到',
  shared: '這份已經放給它了',
  revoked: '帳號已撤銷，不能登入',
}

export interface DialogHandlers {
  ticket: () => number
  onFresh: (view: ExportView, at: number) => void
  onDone: (e: ExportList, name: string) => void
  onUnsure: (name: string) => void
  onLogin: () => Promise<boolean>
  /** changed = 送出過要重讀；update = 按了「關閉並更新」，重讀回來前不知道誰讀得到 */
  onClose: (changed: boolean, update?: { name: string | null }) => void
}

export function ShareDialog({
  view: page,
  ticket,
  onFresh,
  onDone,
  onUnsure,
  onLogin,
  onClose,
}: { view: ExportView } & DialogHandlers) {
  const id = page.export.export_id
  const [chosen, setChosen] = useState<string | null>(null)
  const { failed, send, busy, sending, sent } = useReaderSend(id, 'PUT', { done: onDone, unsure: onUnsure })
  const { read, load } = useDialogRead({ id, withReaders: true, sent, ticket, onFresh })
  const state = judgeDialog('share', read)
  const list = useRef<HTMLUListElement>(null)
  const focused = useRef(false)

  /** 送出後帳號找不到或剛撤銷：要看重讀的結果 */
  const rereading = failed?.kind === 'noReader' || failed?.kind === 'revoked'
  const sendFailed = failed && !rereading && failed.kind !== 'unsure' ? failed : null
  const shown = sendFailed ? 'failed' : failed?.kind === 'unsure' ? 'unsure' : state.kind
  const anchor = useRefocus(shown)

  // 帳號讀到後焦點移到第一個可選的；被撤銷的那一列捲進看得到的地方
  useEffect(() => {
    if (shown !== 'ready') return
    if (!focused.current) {
      focused.current = true
      const box = anchor.current?.closest('[role="dialog"]')
      box?.querySelector<HTMLElement>('input:not([disabled]), [data-autofocus]')?.focus()
    }
    if (failed?.kind === 'revoked') {
      list.current?.querySelector(`[data-name="${CSS.escape(failed.name)}"]`)?.scrollIntoView({ block: 'nearest' })
    }
  }, [shown, failed, anchor])

  const close = () => {
    if (!sending.current) onClose(sent())
  }
  const update = () => {
    if (!sending.current) onClose(true, { name: failed?.name ?? null })
  }
  const submit = (name: string) =>
    void send(name, (f) => {
      if (f.kind !== 'noReader' && f.kind !== 'revoked') return
      setChosen(null)
      void load()
    })

  const cancel = <DialogButton label="取消" secondary off={busy} onClick={close} />
  const sum = () => {
    const fresh = read?.view.ok ?? page
    const source = fresh.export
    const now = nowCount(source, fresh.suppressed_since)
    return (
      <div className="hold-sum">
        <div className="hold-cnt">
          <strong>
            {num(now ?? source.counts?.exported ?? 0)} <small>人</small>
          </strong>
        </div>
        <p>
          <b>{source.segment_name}</b>
          <br />
          {source.columns.map((c) => c.header).join('、')}
          {now === null && (
            <>
              <br />
              <span className="ex-gap">可能會再少幾人</span>
            </>
          )}
        </p>
      </div>
    )
  }

  let title = '把名單放到出件區？'
  let content
  if (sendFailed) {
    content = (
      <>
        <FailureNote failed={sendFailed} verb="放成" />
        {sendFailed.kind === 'login' ? (
          <LoginButtons onLogin={onLogin} onClose={close} />
        ) : (
          <div className="dlg-actions">
            {sendFailed.kind === 'expired' || sendFailed.kind === 'unusable' ? (
              <DialogButton label="關閉並更新" autofocus onClick={update} />
            ) : (
              <DialogButton label="關閉" autofocus onClick={close} />
            )}
          </div>
        )}
      </>
    )
  } else if (failed?.kind === 'unsure') {
    title = `把名單放給 ${failed.name}？`
    content = (
      <>
        <FailureNote failed={failed} verb="放成" />
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="再試一次" busy={busy} onClick={() => submit(failed.name)} />
        </div>
      </>
    )
  } else if (state.kind === 'loading') {
    content = (
      <>
        {sum()}
        {rereading && <FailureNote failed={failed} verb="放成" />}
        <div role="status" aria-busy="true">
          <span className="sr">正在讀取帳號</span>
          <span className="skel" />
          <span className="skel" />
        </div>
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="放給這個帳號" off onClick={() => undefined} />
        </div>
      </>
    )
  } else if (state.kind !== 'ready') {
    content = (
      <>
        {state.kind === 'error' && sum()}
        {rereading && <FailureNote failed={failed} verb="放成" />}
        <ReadProblem
          state={state}
          verb="放成"
          name={failed?.name ?? ''}
          cancel={close}
          onReload={() => void load()}
          onClose={close}
          onUpdate={update}
          onLogin={onLogin}
        />
      </>
    )
  } else {
    const fresh = read!.view.ok!
    const readers = read!.readers!.ok!
    const shares = fresh.export.readers
    const none = noAccountText(readers, shares)
    const picked = readers.find((r) => r.name === chosen)
    const pickedState = picked && accountState(picked, shares)
    const usable = !!pickedState && selectable(pickedState)
    content = (
      <>
        {sum()}
        {failed && <FailureNote failed={failed} verb="放成" refreshed />}
        <fieldset className="ex-pick" style={{ margin: 0 }}>
          <legend className="sr">放給哪個帳號</legend>
          <ul className="ex-box ex-acc" ref={list}>
            {readers.map((r) => {
              const account = accountState(r, shares)
              return (
                <li key={r.name} data-name={r.name}>
                  <label className="ex-row">
                    <input
                      type="radio"
                      name="outbound-reader"
                      checked={usable && chosen === r.name}
                      disabled={!selectable(account) || busy}
                      onChange={() => setChosen(r.name)}
                    />
                    <b>{r.name}</b>
                    {NOTE[account] && <small className="many">{NOTE[account]}</small>}
                  </label>
                </li>
              )
            })}
          </ul>
        </fieldset>
        {none ? (
          <>
            <p>{none}</p>
            <div className="dlg-actions">
              <DialogButton label="關閉" autofocus onClick={close} />
            </div>
          </>
        ) : (
          <>
            <ul className="dlg-list">
              {usable && pickedState === 'sameName' && (
                <li>
                  <b>先確認是同一個對象。</b>這個帳號是另外建立的，只是名稱一樣。
                </li>
              )}
              <li>
                <b>對方讀到的是沒有遮罩的個資。</b>放好後{usable ? `，${chosen} ` : ''}馬上讀得到，到{' '}
                <span className="nw">{day(fresh.export.expires_at!)}</span> 為止。
              </li>
              <li>之後才被封鎖的人，對方再來讀時就不會看到。</li>
              <li>
                隨時可以收回，但<b>已經讀走的收不回來</b>。
              </li>
            </ul>
            <div className="dlg-actions">
              {cancel}
              <DialogButton label="放給這個帳號" off={!usable} busy={busy} onClick={() => submit(chosen!)} />
            </div>
          </>
        )}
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
