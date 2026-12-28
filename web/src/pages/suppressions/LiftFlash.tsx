// 解除一個人之後：重讀他的狀態，確定沒有任何封鎖才說會重新收到
import { useCallback } from 'react'
import { getSuppression } from '../../api/client'
import { useFetch } from '../../useFetch'
import { StayFlash } from './StayFlash'

export interface Lifted {
  /** 剛才送出時帶的那一筆 */
  suppressionId: string
  name: string
  count: number
}

export function LiftFlash({ done, onClose, onSeeNew }: { done: Lifted; onClose: () => void; onSeeNew: () => void }) {
  const { data, error } = useFetch(useCallback(() => getSuppression(done.suppressionId), [done.suppressionId]))
  if (!data && !error) return null
  if (data && data.active_count > 0) {
    return (
      <StayFlash tone="warn" onClose={onClose} action={{ label: '看新的封鎖', run: onSeeNew }}>
        <b>
          解除了 {done.count} 筆，但{done.name}還在封鎖名單上。
        </b>
        剛才同時又加入了新的封鎖，他仍收不到行銷訊息。
      </StayFlash>
    )
  }
  return (
    <StayFlash onClose={onClose}>
      {data ? (
        <>
          <b>{done.name}會重新收到行銷訊息。</b>
          {done.count} 筆封鎖都解除了。
        </>
      ) : (
        <b>解除了 {done.count} 筆封鎖。</b>
      )}
    </StayFlash>
  )
}
