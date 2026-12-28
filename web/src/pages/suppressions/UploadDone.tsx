// 加入完成
import { useEffect, useRef } from 'react'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { num } from '../entry-holds/model'
import { nounOf } from './nouns'
import type { Done } from './useUpload'

export function UploadDone({ done, onAgain }: { done: Done; onAgain: () => void }) {
  const h2 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h2.current?.focus(), [])
  const { batch, result } = done
  return (
    <div className="sup-up">
      <section className="sup-done" role="status">
        <LucideIcon name="circle-check" />
        <div>
          <h2 tabIndex={-1} ref={h2}>
            已加入 {num(batch.added)} {nounOf(batch.type)}
          </h2>
          {done.stale && <p>查到的是先前送出的那一份，現在選的內容沒有送出。要送請按「再上傳一份」。</p>}
          {result ? (
            <p>
              {num(result.matched)} 個是現在的客戶，從現在起收不到行銷訊息。{num(result.unmatched)}{' '}
              個還不認得，已經記住；之後資料進來就自動封鎖。
            </p>
          ) : (
            <p>上傳紀錄裡查得到這一批。</p>
          )}
          <p className="muted">傳錯了？到「上傳紀錄」請管理員整批解除。</p>
          <div className="row">
            <AppLink className="btn" to={`/suppressions?import_id=${encodeURIComponent(batch.import_id)}`}>
              看這一批
            </AppLink>
            <button type="button" className="btn secondary" onClick={onAgain}>
              再上傳一份
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
