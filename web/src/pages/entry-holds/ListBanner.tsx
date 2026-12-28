// 旅程列表上方的提示條（設計稿 sl-admin、sl-states）；資料來自導覽的待處理數
import { friendlyTime } from '../../canvas/Banners'
import { useHolds } from '../../components/holds'
import { LucideIcon } from '../../components/LucideIcon'
import { navigate } from '../../router'
import { num } from './model'

export function ListBanner() {
  const { openCount, items, complete } = useHolds()
  if (!openCount || items.length === 0) return null
  const only = openCount === 1 ? items[0] : undefined
  const zero = only?.waiting_count === 0
  const earliest = complete ? items[items.length - 1] : undefined
  return (
    <div className="hold-bar" role="status">
      <LucideIcon name="door-open" />
      <p>
        <b>
          {!only
            ? `${num(openCount)} 批客戶等你決定要不要進入旅程`
            : zero
              ? `「${only.journey_name}」的受眾入口還停著`
              : `${num(only.waiting_count)} 人等你決定要不要進入「${only.journey_name}」`}
        </b>
        {only ? (
          <small>
            {zero
              ? '等待的人都已經離開受眾。恢復入口後，新符合的人才會照常進入。'
              : `${friendlyTime(only.held_at)} 開始暫停。`}
          </small>
        ) : (
          earliest && <small>最早的一批從{friendlyTime(earliest.held_at)} 等到現在。</small>
        )}
      </p>
      <div className="acts">
        <button type="button" className="btn secondary" onClick={() => navigate('/entry-holds')}>
          去處理
        </button>
      </div>
    </div>
  )
}
