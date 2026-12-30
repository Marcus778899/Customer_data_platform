// 三個時間與紀錄，畫在同一條線上
import { useEffect, useState } from 'react'
import type { ExportList } from '../../api/types'
import { formatLocal } from '../../format'
import { timeLeft } from './model'

export function Lifeline({ e }: { e: ExportList }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  if (!e.snapshot_at || !e.csv_expires_at || !e.expires_at) return null
  const gone = e.status === 'EXPIRED'
  const csvGone = gone || !e.csv_available
  return (
    <ol className="ex-life" aria-label="這份名單的期限">
      <li className={csvGone ? 'spent' : undefined}>
        <p>名單的時間</p>
        <time dateTime={e.snapshot_at}>{formatLocal(e.snapshot_at)}</time>
        <small>之後受眾再變，這份也不變</small>
      </li>
      <li className={csvGone ? `past${gone ? ' spent' : ''}` : undefined}>
        <p>CSV 可下載到</p>
        <time dateTime={e.csv_expires_at}>{formatLocal(e.csv_expires_at)}</time>
        <small>{csvGone ? '已過期' : <span className="left">{timeLeft(e.csv_expires_at, now)}</span>}</small>
      </li>
      <li className={gone ? 'past' : undefined}>
        <p>名單保留到</p>
        <time dateTime={e.expires_at}>{formatLocal(e.expires_at)}</time>
        <small>
          {gone ? (
            e.purged_at ? (
              '已到期。內容已刪除'
            ) : (
              '已到期。已經讀不到，正在刪除'
            )
          ) : (
            <>
              <span className="left">{timeLeft(e.expires_at, now)}</span>。名單內容這時刪除
            </>
          )}
        </small>
      </li>
      <li>
        <p>匯出紀錄</p>
        <b>一直保留</b>
        <small>誰、何時、幾人，不含名單內容</small>
      </li>
    </ol>
  )
}
