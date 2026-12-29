// 還沒有名單的兩種整塊狀態：製作中、沒有做成（設計稿 ed-wait、ed-fail、ed-load）
import { useEffect, useState } from 'react'
import type { ExportList } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'

const SLOW_MS = 60_000

export function Preparing({ retrying }: { retrying: boolean }) {
  // 從這一頁看到它在製作起算，不拿瀏覽器時間跟伺服器時間比
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <section className="ex-state" role="status">
      <span className="ct-busy" aria-hidden="true" />
      <div>
        <h2>{slow ? '還在製作' : '正在製作名單'}</h2>
        <p>
          {slow
            ? '比平常久一點，前面可能還有別份在做。不用留在這裡，做好後在「匯出紀錄」找得到。'
            : '通常幾秒到幾分鐘。你可以離開這一頁，做好後在「匯出紀錄」找得到。'}
        </p>
        {retrying && (
          <p>
            <span className="ex-gap">暫時連不上，正在重試。</span>製作不受影響。
          </p>
        )}
        {!slow && (
          <ol className="ex-steps">
            <li>找出受眾裡的人</li>
            <li>拿掉被封鎖的</li>
            <li>拿掉沒有聯絡方式的</li>
            <li>存成名單</li>
          </ol>
        )}
      </div>
    </section>
  )
}

export function Failed({ e }: { e: ExportList }) {
  const segment = `/audience/${encodeURIComponent(e.segment_id)}`
  const again = (secondary: boolean) => (
    <AppLink className={`btn${secondary ? ' secondary' : ''}`} to={`${segment}/export`} state={{ columns: e.columns }}>
      再做一次
    </AppLink>
  )
  const edit = (secondary: boolean) => (
    <AppLink className={`btn${secondary ? ' secondary' : ''}`} to={`${segment}/edit`}>
      編輯受眾
    </AppLink>
  )
  const [title, text] = {
    QUERY_TIMEOUT: ['算太久，名單沒有做成', '超過製作的時間上限就會停下來。受眾條件少一點、範圍小一點會快很多；人多的時段也可以晚點再試。'],
    TOO_MANY_ROWS: ['人太多，名單沒有做成', '一份名單最多 1,000,000 人。把受眾拆成幾個小的，再分開匯出。'],
    PROCESSING_FAILED: ['製作時出了問題，名單沒有做成', '先再做一次。如果還是一樣，請把下方「進階資訊」的匯出 ID 給維運人員。'],
  }[e.failure ?? 'PROCESSING_FAILED']
  return (
    <section className="ex-state bad" role="alert">
      <LucideIcon name="circle-alert" />
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
        <div className="row">
          {e.failure === 'QUERY_TIMEOUT' && (
            <>
              {again(false)}
              {edit(true)}
            </>
          )}
          {e.failure === 'TOO_MANY_ROWS' && (
            <>
              {edit(false)}
              {again(true)}
            </>
          )}
          {e.failure !== 'QUERY_TIMEOUT' && e.failure !== 'TOO_MANY_ROWS' && again(false)}
        </div>
      </div>
    </section>
  )
}
