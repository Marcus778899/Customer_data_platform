import { useState } from 'react'
import { ApiError, deleteAudience, getAudience } from '../../api/client'
import type { Audience } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { showFlash } from '../../components/Flash'
import { navigate } from '../../router'
import { ErrorLine } from '../../audience/FieldError'
import { Dialog } from '../review/Dialog'

export function DeleteAudienceDialog({ audience, onClose }: { audience: Audience; onClose: () => void }) {
  const [usedBy, setUsedBy] = useState(audience.used_by)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inUse = usedBy.audiences.length + usedBy.journeys.length > 0

  async function remove() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteAudience(audience.segment_id).catch((e: unknown) => {
        // 別人已經刪了：結果一樣
        if (!(e instanceof ApiError && e.status === 404)) throw e
      })
      showFlash(`已刪除「${audience.name}」`)
      navigate('/audience')
    } catch (e) {
      setBusy(false)
      if (e instanceof ApiError && e.code === 'AUDIENCE_IN_USE') {
        const latest = await getAudience(audience.segment_id).catch(() => null)
        if (latest) setUsedBy(latest.used_by)
        else setError(e.detail ?? '有其他地方正在用它，不能刪除。')
      } else if (!(e instanceof ApiError && e.status === 401)) setError('沒有刪除成功，請再試一次。')
    }
  }

  if (inUse) {
    return (
      <Dialog key="used" title={`「${audience.name}」還不能刪除`} onClose={onClose}>
        <p>有其他地方正在用它。先在那些地方換掉或移除，再回來刪除。</p>
        <ul className="use">
          {usedBy.audiences.map((a) => (
            <li key={a.segment_id}>
              <AppLink to={`/audience/${encodeURIComponent(a.segment_id)}`}>{a.name}</AppLink>
              <span>受眾</span>
            </li>
          ))}
          {usedBy.journeys.map((j) => (
            <li key={`${j.journey_id}-${j.version}`}>
              <AppLink to={`/journeys/${encodeURIComponent(j.journey_id)}`}>{j.name}</AppLink>
              <span>{j.version === null ? '旅程草稿' : `旅程 v${j.version} 進行中`}</span>
            </li>
          ))}
        </ul>
        <div className="dlg-actions">
          <button type="button" className="btn" onClick={onClose}>
            知道了
          </button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog key="ask" danger title={`刪除「${audience.name}」？`} onClose={onClose}>
      <p>刪除後無法復原。客戶資料不受影響，只是不再有這個受眾。</p>
      <ErrorLine message={error} />
      <div className="dlg-actions">
        <button type="button" className="btn secondary" onClick={onClose}>
          取消
        </button>
        <button type="button" className="btn danger-solid" aria-disabled={busy} onClick={() => void remove()}>
          刪除受眾
        </button>
      </div>
    </Dialog>
  )
}
