import type { Audience } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { Dialog } from '../review/Dialog'

/** 有進行中旅程在用時，先說清楚影響 */
export function VersionDialog({
  audience,
  onClose,
  onConfirm,
}: {
  audience: Audience
  onClose: () => void
  onConfirm: () => void
}) {
  const running = audience.used_by.journeys.filter((j) => j.version !== null)
  return (
    <Dialog title={`儲存「${audience.name}」第 ${audience.version + 1} 版？`} onClose={onClose}>
      <p>
        有 {running.length} 個進行中的旅程正在用這個受眾，會<strong>繼續照第 {audience.version} 版</strong>
        走，不受這次修改影響。
      </p>
      <ul className="use">
        {running.map((j) => (
          <li key={j.journey_id}>
            <AppLink to={`/journeys/${encodeURIComponent(j.journey_id)}`}>{j.name}</AppLink>
            <span>用第 {j.segment_version} 版</span>
          </li>
        ))}
      </ul>
      <p className="muted">要讓旅程改用新條件，請替旅程開新草稿並送審，會自動用最新版。</p>
      <div className="dlg-actions">
        <button type="button" className="btn secondary" onClick={onClose}>
          取消
        </button>
        <button type="button" className="btn" data-autofocus="" onClick={onConfirm}>
          儲存受眾
        </button>
      </div>
    </Dialog>
  )
}
