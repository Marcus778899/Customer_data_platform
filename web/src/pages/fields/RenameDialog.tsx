// 重新啟用時名稱已被用走：同一對話框改名
import { useState } from 'react'
import { ApiError } from '../../api/client'
import { Dialog } from '../review/Dialog'
import { Code } from './Code'
import { DialogActions } from './DialogActions'
import { FieldError } from './FieldError'
import { TextInput } from './inputs'
import { NAME_REQUIRED, failureMessage, reactivateTakenMessage } from './model'
import { useSubmit } from './useSubmit'

export function RenameDialog({
  code,
  current,
  kind,
  onEnable,
  onClose,
}: {
  code: string
  current: string
  kind: '欄位' | '屬性' | '事件'
  onEnable: (name: string) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState(current)
  const [error, setError] = useState<string | null>(reactivateTakenMessage(kind, current))
  const [formError, setFormError] = useState<string | null>(null)
  const { busy, submit } = useSubmit()

  function save() {
    const trimmed = name.trim()
    setError(trimmed ? null : NAME_REQUIRED)
    setFormError(null)
    if (!trimmed) return
    return submit(
      () => onEnable(trimmed),
      (e) => {
        if (e instanceof ApiError && e.code === 'DISPLAY_NAME_TAKEN') setError(reactivateTakenMessage(kind, trimmed))
        else setFormError(failureMessage(e))
      },
    )
  }

  return (
    <Dialog title={`啟用「${current}」`} onClose={onClose} onEnter={() => !busy && save()}>
      <p>
        <span className="fm-code">
          <Code value={code} />
        </span>
      </p>
      <TextInput label="顯示名稱" maxLength={50} value={name}
        onChange={(v) => {
          setName(v)
          setError(null)
        }}
        error={error} />
      <FieldError message={formError} />
      <DialogActions label={kind === '事件' ? '啟用事件' : '啟用欄位'} busy={busy} onClose={onClose} onConfirm={save} />
    </Dialog>
  )
}
