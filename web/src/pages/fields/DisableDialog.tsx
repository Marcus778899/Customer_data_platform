import { useState, type ReactNode } from 'react'
import type { UsedByCount } from '../../api/types'
import { Dialog } from '../review/Dialog'
import { DialogActions } from './DialogActions'
import { FieldError } from './FieldError'
import { failureMessage, usageParts } from './model'
import { useSubmit } from './useSubmit'

export function DisableDialog({
  name,
  kind,
  usedBy,
  extra,
  onDisable,
  onClose,
}: {
  name: string
  kind: '欄位' | '事件'
  usedBy: UsedByCount
  extra?: ReactNode
  onDisable: () => Promise<void>
  onClose: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const { busy, submit } = useSubmit()
  const used = usageParts(usedBy)
  const run = () => {
    setError(null)
    void submit(onDisable, (e) => setError(failureMessage(e)))
  }
  return (
    <Dialog title={`停用「${name}」？`} onClose={onClose}>
      <p>
        {kind === '事件'
          ? '停用後，新的受眾和旅程就選不到這個事件和它的屬性。資料照常收，也不會刪除。'
          : '停用後，新的受眾和旅程就選不到它。資料也不會刪除。'}
      </p>
      {used.length > 0 && (
        <p>
          <strong>已經在用的 {used.join('、')}照常運作</strong>，但移除之後就不能再加回去。
        </p>
      )}
      <p className="muted">
        之後可以在「已停用」裡重新啟用{kind === '事件' ? '，屬性會恢復原本的狀態' : ''}。
      </p>
      {extra}
      <FieldError message={error} />
      <DialogActions label={error ? '重試' : `停用${kind}`} busy={busy} onClose={onClose} onConfirm={run} />
    </Dialog>
  )
}
