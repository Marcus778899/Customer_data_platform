// 放行、略過完成的提示：留到關閉或離開頁面；出現時接手焦點
import { useEffect, useRef } from 'react'
import { AppLink } from '../../components/AppLink'
import { num, type Resolved } from './model'

export function HoldFlash({
  done,
  onClose,
  here = false,
}: {
  done: Resolved
  onClose: () => void
  /** 在旅程頁上：不重複寫旅程名 */
  here?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.focus()
  }, [])
  const { mode, hold } = done
  const journey = here ? '這個旅程' : `「${hold.journey_name}」`
  const released = mode !== 'skip' && hold.waiting_count > 0
  return (
    <div className="msg success flash" role="status" tabIndex={-1} ref={box}>
      <p>
        {mode === 'skip'
          ? `已略過 ${num(hold.waiting_count)} 人，他們不會進入${journey}。入口已恢復。`
          : released
            ? `已放行 ${num(hold.waiting_count)} 人，正在陸續進入${journey}。`
            : `「${hold.journey_name}」的入口已恢復。`}{' '}
        {released && <AppLink to={`/enrollments?journey_id=${encodeURIComponent(hold.journey_id)}`}>看旅程進度</AppLink>}
      </p>
      <button type="button" className="btn ghost-dark sm" aria-label="關閉提示" onClick={onClose}>
        關閉
      </button>
    </div>
  )
}
