// 對話框按鈕：停用與送出中用 aria-disabled，焦點不會跑掉
export function DialogButton({
  label,
  onClick,
  secondary,
  off,
  busy,
  autofocus,
}: {
  label: string
  onClick: () => void
  secondary?: boolean
  off?: boolean
  busy?: boolean
  autofocus?: boolean
}) {
  return (
    <button
      type="button"
      className={`btn${secondary ? ' secondary' : ''}${off ? ' off' : ''}${busy ? ' btn-busy' : ''}`}
      data-autofocus={autofocus ? '' : undefined}
      aria-disabled={off || busy || undefined}
      onClick={() => !off && !busy && onClick()}
    >
      {label}
    </button>
  )
}
