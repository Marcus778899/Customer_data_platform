// 放給一個帳號（設計稿 ob-share、ob-errors）
import { useEffect, useRef, useState } from 'react'
import type { ApiError } from '../../api/client'
import type { ExportList, ExportView, OutboundReader } from '../../api/types'
import { Dialog } from '../review/Dialog'
import { DialogButton } from '../suppressions/DialogButton'
import { asApiError } from '../suppressions/model'
import { Note } from '../suppressions/Note'
import { useRefocus } from '../suppressions/useSending'
import { FailureNote } from './FailureNote'
import { accountState, day, noAccountText, nowCount, num, selectable } from './model'
import { readBoth } from './readers'
import { useReaderSend } from './useReaderSend'

const NOTE = {
  free: null,
  sameName: '當時放的帳號已經不在，這是同名的新帳號；要重新放才讀得到',
  shared: '這份已經放給它了',
  revoked: '帳號已撤銷，不能登入',
}

type Data = { view: ExportView; readers: OutboundReader[] }

export function ShareDialog({
  e,
  onFresh,
  onDone,
  onClose,
}: {
  e: ExportList
  onFresh: (view: ExportView) => void
  onDone: (e: ExportList, name: string) => void
  /** changed = 送出過，呼叫端要重讀 */
  onClose: (changed: boolean) => void
}) {
  const id = e.export_id
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const { failed, send, busy, sending, attempted, unsure } = useReaderSend(id, 'PUT', onDone)
  const list = useRef<HTMLUListElement>(null)
  const focused = useRef(false)

  async function load() {
    setError(null)
    try {
      const next = await readBoth(id, { pageOn403: false, redirectOn401: !unsure.current })
      setData(next)
      onFresh(next.view)
    } catch (err) {
      setError(asApiError(err))
    }
  }

  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    void load()
  })

  const gone = failed && ['expired', 'unusable', 'forbidden', 'login'].includes(failed.kind)
  const stale = data && data.view.export.status !== 'READY' ? data.view.export.status : null
  const notFound = error?.code === 'EXPORT_NOT_FOUND'
  const unknown = failed?.kind === 'unsure'
  const view = gone ? 'gone' : unknown ? 'unsure' : stale || notFound ? 'stale' : error ? 'error' : data ? 'form' : 'loading'
  const anchor = useRefocus(view)

  // 帳號讀到後焦點移到第一個可選的；被撤銷的那一列捲進看得到的地方
  useEffect(() => {
    if (!data || view !== 'form') return
    if (!focused.current) {
      focused.current = true
      const box = anchor.current?.closest('[role="dialog"]')
      box?.querySelector<HTMLElement>('input:not([disabled]), [data-autofocus]')?.focus()
    }
    if (failed?.kind === 'revoked') {
      list.current?.querySelector(`[data-name="${CSS.escape(failed.name)}"]`)?.scrollIntoView({ block: 'nearest' })
    }
  }, [data, view, failed, anchor])

  const close = () => {
    if (!sending.current) onClose(attempted.current || view === 'stale')
  }
  const submit = (name: string) =>
    void send(name, (f) => {
      if (f.kind !== 'noReader' && f.kind !== 'revoked') return
      setChosen(null)
      void load()
    })

  const cancel = <DialogButton label="取消" secondary off={busy} onClick={close} />
  const sum = () => {
    const fresh = data?.view ?? null
    const source = fresh?.export ?? e
    const now = fresh ? nowCount(source, fresh.suppressed_since) : null
    const count = now ?? source.counts?.exported ?? 0
    return (
      <div className="hold-sum">
        <div className="hold-cnt">
          <strong>
            {num(count)} <small>人</small>
          </strong>
        </div>
        <p>
          <b>{source.segment_name}</b>
          <br />
          {source.columns.map((c) => c.header).join('、')}
          {fresh && now === null && (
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
  if (view === 'gone') {
    content = (
      <>
        <FailureNote failed={failed!} verb="放成" />
        <div className="dlg-actions">
          <DialogButton
            label={failed!.kind === 'forbidden' || failed!.kind === 'login' ? '關閉' : '關閉並更新'}
            autofocus
            onClick={close}
          />
        </div>
      </>
    )
  } else if (view === 'unsure') {
    title = `把名單放給 ${failed!.name}？`
    content = (
      <>
        <FailureNote failed={failed!} verb="放成" />
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="再試一次" busy={busy} onClick={() => submit(failed!.name)} />
        </div>
      </>
    )
  } else if (view === 'stale') {
    content = (
      <>
        <Note tone={stale === 'EXPIRED' ? 'warn' : 'error'}>
          {stale === 'EXPIRED' ? (
            <>
              <b>這份名單剛剛到期，</b>內容不能再讀。需要的話再匯出一次。
            </>
          ) : (
            <>
              <b>這份名單現在不能用。</b>畫面可能是舊的。
            </>
          )}
        </Note>
        <div className="dlg-actions">
          <DialogButton label="關閉並更新" autofocus onClick={close} />
        </div>
      </>
    )
  } else if (view === 'error') {
    content = (
      <>
        {sum()}
        <Note error={error}>
          <b>{error!.status === 0 ? '連不上伺服器，' : '暫時'}讀不到帳號清單。</b>
        </Note>
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="重新讀取" onClick={() => void load()} />
        </div>
      </>
    )
  } else if (view === 'loading') {
    content = (
      <>
        {sum()}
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
  } else {
    const { readers, view: fresh } = data!
    const shares = fresh.export.readers
    const none = noAccountText(readers, shares)
    const picked = readers.find((r) => r.name === chosen)
    const pickedState = picked && accountState(picked, shares)
    const usable = !!pickedState && selectable(pickedState)
    content = (
      <>
        {sum()}
        {failed && <FailureNote failed={failed} verb="放成" />}
        <fieldset className="ex-pick" style={{ margin: 0 }}>
          <legend className="sr">放給哪個帳號</legend>
          <ul className="ex-box ex-acc" ref={list}>
            {readers.map((r) => {
              const state = accountState(r, shares)
              return (
                <li key={r.name} data-name={r.name}>
                  <label className="ex-row">
                    <input
                      type="radio"
                      name="outbound-reader"
                      checked={usable && chosen === r.name}
                      disabled={!selectable(state) || busy}
                      onChange={() => setChosen(r.name)}
                    />
                    <b>{r.name}</b>
                    {NOTE[state] && <small className="many">{NOTE[state]}</small>}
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
