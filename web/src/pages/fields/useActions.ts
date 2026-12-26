// 不開對話框的直接動作（不使用、啟用）與停用；以及目前開著哪個對話框
import { useState } from 'react'
import { ApiError, updateEventDefinition, updateField } from '../../api/client'
import type { EventDefinition, FieldDefinition } from '../../api/types'
import { showFlash } from '../../components/Flash'
import type { FieldDialogMode } from './FieldDialog'
import { asApiError, nameOfEvent, nameOfField } from './model'

export type OpenDialog =
  | { kind: 'field'; target: FieldDialogMode }
  | { kind: 'event'; event: EventDefinition | null }
  | { kind: 'confirmEvent'; event: EventDefinition }
  | { kind: 'disableField'; field: FieldDefinition }
  | { kind: 'disableEvent'; event: EventDefinition }
  | { kind: 'renameField'; field: FieldDefinition }
  | { kind: 'renameEvent'; event: EventDefinition }

export const enabledFlash = (name: string) => showFlash(`已啟用「${name}」，現在可以在受眾和旅程的選單裡選到。`)

export function useActions(reload: () => void) {
  const [open, setOpen] = useState<OpenDialog | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ error: ApiError; retry: () => void } | null>(null)

  const close = () => setOpen(null)
  const saved = () => {
    setFailed(null)
    close()
    reload()
  }

  async function direct(run: () => Promise<unknown>, done: () => void, nameTaken?: () => void) {
    if (busy) return
    setBusy(true)
    setFailed(null)
    try {
      await run()
      done()
      reload()
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return
      if (nameTaken && e instanceof ApiError && e.code === 'DISPLAY_NAME_TAKEN') nameTaken()
      else setFailed({ error: asApiError(e), retry: () => void direct(run, done, nameTaken) })
    } finally {
      setBusy(false)
    }
  }

  const ignored = (code: string) => showFlash(`不使用「${code}」。之後要用，到「已停用」裡啟用。`)

  return {
    open,
    setOpen,
    busy,
    failed,
    close,
    saved,
    ignoreField: (f: FieldDefinition) =>
      void direct(() => updateField(f.field_id, { status: 'DISABLED' }), () => ignored(f.key)),
    ignoreEvent: (e: EventDefinition) =>
      void direct(() => updateEventDefinition(e.event_name, { status: 'DISABLED' }), () => ignored(e.event_name)),
    /** 取過名稱的直接啟用；沒取過的先開確認對話框 */
    enableField(f: FieldDefinition) {
      if (f.display_name === null) return setOpen({ kind: 'field', target: { mode: 'confirm', field: f } })
      void direct(
        () => updateField(f.field_id, { status: 'ACTIVE' }),
        () => enabledFlash(nameOfField(f)),
        () => setOpen({ kind: 'renameField', field: f }),
      )
    },
    enableEvent(e: EventDefinition) {
      if (e.display_name === null) return setOpen({ kind: 'confirmEvent', event: e })
      void direct(
        () => updateEventDefinition(e.event_name, { status: 'ACTIVE' }),
        () => enabledFlash(nameOfEvent(e)),
        () => setOpen({ kind: 'renameEvent', event: e }),
      )
    },
  }
}

export type Actions = ReturnType<typeof useActions>
