// 事件的對話框：新增、修改
import { useState } from 'react'
import { ApiError, createEventDefinition, listEventDefinitions, updateEventDefinition } from '../../api/client'
import type { EventDefinition } from '../../api/types'
import { Dialog } from '../review/Dialog'
import { Code } from './Code'
import { DialogActions } from './DialogActions'
import { FieldError } from './FieldError'
import { TextInput } from './inputs'
import {
  ALL_STATUSES,
  NAME_REQUIRED,
  codeError,
  eventTakenMessage,
  existsMessage,
  failureMessage,
} from './model'
import { useSubmit } from './useSubmit'

export function EventDialog({
  event,
  onClose,
  onSaved,
}: {
  /** null = 新增 */
  event: EventDefinition | null
  onClose: () => void
  onSaved: () => void
}) {
  const [code, setCode] = useState('')
  const [name, setName] = useState(event?.display_name ?? '')
  const [description, setDescription] = useState(event?.description ?? '')
  const [errors, setErrors] = useState<{ code?: string | null; name?: string | null; form?: string | null }>({})
  const { busy, submit } = useSubmit()
  /** 改了哪一格，哪一格的紅字就消失 */
  const edit = (key: 'code' | 'name', set: (v: string) => void) => (value: string) => {
    set(value)
    setErrors((e) => ({ ...e, [key]: null }))
  }

  function save() {
    const trimmed = name.trim()
    const found = { code: event ? null : codeError(code), name: trimmed ? null : NAME_REQUIRED }
    setErrors(found)
    if (found.code || found.name) return

    return submit(
      async () => {
        const text = description.trim() || null
        if (event) await updateEventDefinition(event.event_name, { display_name: trimmed, description: text })
        else await createEventDefinition({ event_name: code, display_name: trimmed, description: text })
        onSaved()
      },
      async (e) => {
        const reason = e instanceof ApiError ? e.code : null
        if (reason === 'DISPLAY_NAME_TAKEN') setErrors({ name: eventTakenMessage(trimmed) })
        else if (reason === 'DEFINITION_EXISTS') {
          const list = await listEventDefinitions({ status: [...ALL_STATUSES] }).catch(() => null)
          setErrors({ code: existsMessage(list?.items.find((x) => x.event_name === code)) })
        } else setErrors({ form: failureMessage(e) })
      },
    )
  }

  const action = errors.form ? (event ? '重試儲存' : '重試') : event ? '儲存' : '新增並啟用'
  return (
    <Dialog title={event ? `修改「${event.display_name ?? event.event_name}」` : '新增事件'} onClose={onClose} onEnter={() => !busy && save()}>
      {event ? (
        <p>
          <span className="fm-code">
            <Code value={event.event_name} />
          </span>
          {'\u3000代碼不能改'}
        </p>
      ) : (
        <p>資料還沒送來也可以先建好。資料要用同一個代碼送進來才會對上。</p>
      )}
      <div className={event ? undefined : 'two'}>
        {!event && (
          <TextInput label="事件代碼" hint="跟送資料的人確認" code value={code} onChange={edit('code', setCode)} error={errors.code} />
        )}
        <TextInput label="顯示名稱" maxLength={50} value={name} onChange={edit('name', setName)} error={errors.name} />
      </div>
      <TextInput label="說明（選填）" maxLength={200} value={description} onChange={setDescription} />
      {event && <p className="muted">屬性的名稱和型別，請到「屬性」裡改。</p>}
      <FieldError message={errors.form} />
      <DialogActions label={action} busy={busy} onClose={onClose} onConfirm={save} />
    </Dialog>
  )
}
