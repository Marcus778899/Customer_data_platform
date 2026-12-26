import { Dialog } from '../review/Dialog'

export function LeaveDialog({
  name,
  busy,
  onStay,
  onDiscard,
  onSave,
}: {
  name: string
  busy: boolean
  onStay: () => void
  onDiscard: () => void
  onSave: () => void
}) {
  return (
    <Dialog title="要儲存這次的修改嗎？" onClose={onStay}>
      <p>「{name}」有還沒儲存的變更。</p>
      <div className="dlg-actions lv-actions">
        <button type="button" className="btn secondary" data-autofocus="" onClick={onStay}>
          繼續編輯
        </button>
        <button type="button" className="btn danger" onClick={onDiscard}>
          不儲存直接離開
        </button>
        <button type="button" className="btn" aria-disabled={busy} onClick={() => !busy && onSave()}>
          儲存並離開
        </button>
      </div>
    </Dialog>
  )
}
