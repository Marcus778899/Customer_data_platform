import { useEffect, useRef, useSyncExternalStore } from 'react'
import { count } from '../../audience/CountCard'
import { shortTime } from '../../audience/time'
import type { CountQueue } from './countQueue'

export function CountCell({ id, name, queue }: { id: string; name: string; queue: CountQueue }) {
  const state = useSyncExternalStore(queue.subscribe, () => queue.get(id))
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      queue.request(id)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) queue.request(id)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [id, queue])

  return (
    <span ref={ref} className="au-cell">
      {!state || state.status === 'queued' ? (
        <span className="rv-quiet">等候中</span>
      ) : state.status === 'busy' ? (
        <span className="ct-busy" role="status">
          計算中
        </span>
      ) : state.status === 'done' ? (
        <>
          <span className="au-cnt">
            {count(state.estimate.count)} <small>人</small>
          </span>
          <span className="au-when">{shortTime(state.estimate.as_of)}</span>
        </>
      ) : (
        <>
          <span className="rv-quiet">{state.timeout ? '算太久了' : '算不出來'}</span>{' '}
          <button type="button" className="btn link sm" aria-label={`再算一次「${name}」的人數`} onClick={() => queue.retry(id)}>
            再算一次
          </button>
        </>
      )}
    </span>
  )
}
