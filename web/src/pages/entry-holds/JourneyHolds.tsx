// 旅程頁的提示條（設計稿 jp-*）：一個受眾入口一條；只有管理員查人數
import { useMemo } from 'react'
import { listEntryHolds } from '../../api/client'
import type { EntryHold, EntryHoldPage } from '../../api/types'
import { friendlyTime } from '../../canvas/Banners'
import { LucideIcon } from '../../components/LucideIcon'
import { useFetch } from '../../useFetch'
import { isUnder, num, waitingTotal, type HoldMode } from './model'

export function useJourneyHolds(journeyId: string, enabled: boolean) {
  const load = useMemo(
    () => (enabled ? () => listEntryHolds({ journey_id: journeyId, limit: 100 }) : null),
    [journeyId, enabled],
  )
  return useFetch<EntryHoldPage>(load)
}

/** 停止對話框多的那一句；不需要時為 null */
export function stopNote(hasHold: boolean, holds: readonly EntryHold[] | undefined): string | null {
  if (!hasHold) return null
  if (!holds) return '如果還有客戶在等待放行，他們不會進入'
  const total = waitingTotal(holds)
  return total > 0 ? `正在等待放行的 ${num(total)} 人不會進入` : null
}

const GOING = '已經在旅程裡的客戶照常往下走。'

function Bar({ hold, onAct }: { hold: EntryHold; onAct: (mode: HoldMode) => void }) {
  const since = `他們${friendlyTime(hold.held_at)} 同時開始符合「${hold.segment_name}」`
  const zero = hold.waiting_count === 0
  return (
    <div className="hold-bar" role="status">
      <LucideIcon name="door-open" />
      <p>
        <b>{zero ? `「${hold.segment_name}」的入口還停著，現在沒有人在等` : `${num(hold.waiting_count)} 人等你決定要不要進入`}</b>
        <small>
          {zero
            ? '等待的人都已經離開受眾。恢復入口後，新符合的人才會照常進入。'
            : isUnder(hold)
              ? `${since}。後來有人離開受眾，現在不超過 ${num(hold.threshold)} 人的上限，但入口還停著。`
              : `${since}，超過一次 ${num(hold.threshold)} 人的上限。`}
          {GOING}
        </small>
      </p>
      <div className="acts">
        {zero ? (
          <button type="button" className="btn secondary" onClick={() => onAct('restore')}>
            恢復入口…
          </button>
        ) : (
          <>
            <button type="button" className="btn secondary" onClick={() => onAct('release')}>
              放行…
            </button>
            <button type="button" className="btn secondary" onClick={() => onAct('skip')}>
              略過…
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export function HoldBars({
  isAdmin,
  holds,
  onAct,
}: {
  isAdmin: boolean
  holds: ReturnType<typeof useJourneyHolds>
  onAct: (hold: EntryHold, mode: HoldMode) => void
}) {
  if (!isAdmin) {
    return (
      <div className="hold-bar" role="status">
        <LucideIcon name="door-open" />
        <p>
          <b>有受眾入口暫停中，等管理員決定</b>
          <small>先前一次有太多人開始符合受眾，平台先把他們留在旅程外面。{GOING}要處理請找管理員。</small>
        </p>
      </div>
    )
  }
  if (holds.loading) {
    return (
      <div className="hold-bar wait" role="status" aria-busy="true">
        <LucideIcon name="door-open" />
        <p>
          <b>有受眾入口暫停中，等你決定</b>
          <span className="skel" aria-hidden="true" />
          <span className="sr">正在讀取人數</span>
        </p>
      </div>
    )
  }
  if (holds.error || !holds.data) {
    return (
      <div className="hold-bar" role="status">
        <LucideIcon name="door-open" />
        <p>
          <b>有受眾入口暫停中，等你決定</b>
          <small>現在讀不到有多少人，所以還不能放行或略過。</small>
        </p>
        <div className="acts">
          <button type="button" className="btn secondary" onClick={holds.reload}>
            重試
          </button>
        </div>
      </div>
    )
  }
  return (
    <>
      {holds.data.items.map((h) => (
        <Bar key={h.hold_id} hold={h} onAct={(mode) => onAct(h, mode)} />
      ))}
    </>
  )
}
