/** 取消＋主要動作；送出中鎖住主要動作防連點 */
export function DialogActions({
  label,
  busy,
  onClose,
  onConfirm,
}: {
  label: string
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <div className="dlg-actions">
      <button type="button" className="btn secondary" onClick={onClose}>
        取消
      </button>
      <button type="button" className="btn" aria-disabled={busy} onClick={() => !busy && onConfirm()}>
        {busy ? '處理中…' : label}
      </button>
    </div>
  )
}
