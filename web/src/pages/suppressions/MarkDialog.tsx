// 客戶頁標記封鎖。重送不會重複加入，沒有回應時可直接再試。
import { useRef, useState } from 'react'
import { ApiError, createSuppression } from '../../api/client'
import { navigate } from '../../router'
import { Dialog, TextField } from '../review/Dialog'
import { DialogButton } from './DialogButton'
import { asApiError, isUnsure } from './model'
import { Note } from './Note'
import { RejectedNote } from './RejectedNote'
import { unsureLead } from './unsure'
import { useRefocus, useSending } from './useSending'

type View =
  | { kind: 'form'; unsure?: ApiError; rejected?: ApiError; earlier?: boolean }
  | { kind: 'gone'; unsure: boolean }
  | { kind: 'forbidden'; unsure: boolean }

export function MarkDialog({
  profileId,
  name,
  onDone,
  onClose,
}: {
  profileId: string
  name: string
  onDone: () => void
  onClose: (changed: boolean) => void
}) {
  const [view, setView] = useState<View>({ kind: 'form' })
  const [note, setNote] = useState('')
  const attempted = useRef(false)
  const unsureSent = useRef(false)
  const { busy, sending, guarded } = useSending()
  const anchor = useRefocus(view.kind)
  const close = () => {
    if (!sending.current) onClose(attempted.current)
  }

  const submit = () =>
    guarded(async () => {
      attempted.current = true
      try {
        await createSuppression(profileId, note.trim() || undefined)
        onDone()
      } catch (e) {
        const error = asApiError(e)
        if (error.status === 401) return
        if (error.status === 404) setView({ kind: 'gone', unsure: unsureSent.current })
        else if (error.code === 'FORBIDDEN') setView({ kind: 'forbidden', unsure: unsureSent.current })
        else if (isUnsure(error)) {
          unsureSent.current = true
          setView({ kind: 'form', unsure: error })
        } else setView({ kind: 'form', rejected: error, earlier: unsureSent.current })
      }
    })

  const notSent = (view.kind === 'gone' || view.kind === 'forbidden') && view.unsure ? '' : '沒有加入，'
  let content
  if (view.kind === 'gone') {
    content = (
      <>
        <Note>
          <b>{notSent}找不到這位客戶。</b>資料可能剛被改過，請重新搜尋。
        </Note>
        <div className="dlg-actions">
          <DialogButton label="回客戶列表" autofocus onClick={() => navigate('/customers')} />
        </div>
      </>
    )
  } else if (view.kind === 'forbidden') {
    content = (
      <>
        <Note>
          <b>{notSent}你的角色不能加入封鎖名單。</b>請編輯者或管理員來做。
        </Note>
        <div className="dlg-actions">
          <DialogButton label="關閉" secondary autofocus onClick={close} />
        </div>
      </>
    )
  } else {
    content = (
      <>
        {view.unsure && (
          <Note error={view.unsure}>
            <b>{unsureLead(view.unsure.status)}不確定有沒有加入。</b>你寫的說明還在。再按一次也不會重複加入。
          </Note>
        )}
        {view.rejected && <RejectedNote error={view.rejected} earlier={!!view.earlier} verb="加入" />}
        {!view.unsure && (
          <ul className="dlg-list">
            <li>從現在起，所有管道的行銷訊息都不發給他，包括還在旅程裡的。</li>
            <li>交易通知（訂單、出貨、驗證碼）照常發送。</li>
            <li>加入後，只有管理員能解除。</li>
          </ul>
        )}
        <TextField label="說明（選填，會留在紀錄裡）" value={note} onChange={setNote} autoFocus />
        <div className="dlg-actions">
          <DialogButton label="取消" secondary off={busy} onClick={close} />
          <DialogButton
            label={busy ? '加入中…' : view.unsure ? '再試一次' : '加入封鎖名單'}
            busy={busy}
            onClick={() => void submit()}
          />
        </div>
      </>
    )
  }

  return (
    <Dialog title={`把「${name}」加入封鎖名單？`} onClose={close}>
      <div className="hold-dlg" ref={anchor}>
        {content}
      </div>
    </Dialog>
  )
}
