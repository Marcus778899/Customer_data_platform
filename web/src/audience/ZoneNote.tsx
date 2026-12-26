import { LucideIcon } from '../components/LucideIcon'
import { useEditor } from './context'
import { zoneLabel } from './zone'

export function ZoneNote({ inclusive }: { inclusive?: boolean }) {
  const { dict } = useEditor()
  if (dict.zoneError) {
    return (
      <p className="ef-warn" role="alert">
        <LucideIcon name="triangle-alert" />
        <span>平台時區載入失敗，暫時不能選日期。</span>
        <button type="button" className="btn secondary sm" onClick={dict.retryZone}>
          重試
        </button>
      </p>
    )
  }
  if (!dict.zone) return null
  return (
    <p className="cd-ref">
      {inclusive && '結束日含當天。'}以平台時區計算（{zoneLabel(dict.zone)}）
    </p>
  )
}
