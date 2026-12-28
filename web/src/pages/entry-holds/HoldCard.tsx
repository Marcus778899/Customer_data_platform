// 一批等待放行的客戶（設計稿 eh-list）：左邊幾個人、中間從哪到哪、右邊決定
import type { CSSProperties } from 'react'
import type { EntryHold } from '../../api/types'
import { friendlyTime } from '../../canvas/Banners'
import { AppLink } from '../../components/AppLink'
import { excessText, gaugePercent, isUnder, num, type HoldMode } from './model'

function Gauge({ hold }: { hold: EntryHold }) {
  if (hold.waiting_count === 0) return <div className="hold-gauge none" aria-hidden="true" />
  return (
    <div
      className={`hold-gauge${isUnder(hold) ? ' under' : ''}`}
      style={{ '--in': `${gaugePercent(hold)}%` } as CSSProperties}
      aria-hidden="true"
    >
      <i />
      <u />
    </div>
  )
}

export function HoldCard({ hold, onAct }: { hold: EntryHold; onAct: (mode: HoldMode) => void }) {
  const count = num(hold.waiting_count)
  return (
    <li className="hold">
      <div className="hold-n">
        <p className="hold-big">
          <strong>{count}</strong>
          <span>人在等</span>
        </p>
        <Gauge hold={hold} />
        <p className="hold-over">
          {hold.waiting_count === 0 ? (
            <>
              等待的人都離開受眾了
              <br />
              入口還停著
            </>
          ) : isUnder(hold) ? (
            <>
              現在不超過 {num(hold.threshold)} 人
              <br />
              入口還停著
            </>
          ) : (
            <>
              超過 {num(hold.threshold)} 人就先暫停
              <br />
              {excessText(hold)}
            </>
          )}
        </p>
      </div>
      <div>
        <dl className="hold-way">
          <dt>想進入</dt>
          <dd className="to">
            <AppLink to={`/journeys/${encodeURIComponent(hold.journey_id)}`}>{hold.journey_name}</AppLink>
          </dd>
          <dt>來自受眾</dt>
          <dd>
            <AppLink to={`/audience/${encodeURIComponent(hold.segment_id)}`}>{hold.segment_name}</AppLink>{' '}
            <small>第 {hold.segment_version} 版</small>
          </dd>
        </dl>
        <ul className="meta2">
          <li>{friendlyTime(hold.held_at)} 開始暫停</li>
          <li>人數 {friendlyTime(hold.updated_at)} 更新</li>
        </ul>
      </div>
      <div className="hold-act">
        {hold.waiting_count === 0 ? (
          <button type="button" className="btn secondary" aria-label={`恢復「${hold.journey_name}」的入口`} onClick={() => onAct('restore')}>
            恢復入口…
          </button>
        ) : (
          <>
            <button type="button" className="btn secondary" aria-label={`放行「${hold.journey_name}」的 ${count} 人`} onClick={() => onAct('release')}>
              放行…
            </button>
            <button type="button" className="btn ghost-dark" aria-label={`略過「${hold.journey_name}」的 ${count} 人`} onClick={() => onAct('skip')}>
              略過…
            </button>
          </>
        )}
      </div>
    </li>
  )
}
