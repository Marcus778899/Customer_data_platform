// 還沒確認時，頁面右欄要有跟對話框同一句話與同一顆按鈕（定案 C3）
import { SaidBox } from './SaidBox'
import type { Said } from './create'

export function Unconfirmed({
  said,
  loginText,
  label,
  enabled,
  busy,
  onClick,
}: {
  /** 說明放在頁面上方的那幾種不重複寫 */
  said: Said | null
  loginText: string | null
  label: '查結果' | '再送一次' | '重新登入'
  enabled: boolean
  busy: boolean
  onClick: () => void
}) {
  const ok = enabled && !busy
  return (
    <div className="ex-unconfirmed">
      {said && <SaidBox said={said} where="page" />}
      {loginText && <p role="alert">{loginText}</p>}
      <button
        type="button"
        className={`btn${ok ? '' : ' off'}${busy ? ' btn-busy' : ''}`}
        aria-disabled={ok ? undefined : true}
        onClick={() => ok && onClick()}
      >
        {label}
      </button>
    </div>
  )
}
