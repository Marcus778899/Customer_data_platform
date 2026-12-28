// 交易通知節點清單（journeys.md §4.4；設計稿 tv-*）：送審、核准對話框與審核頁共用。
// nodes：undefined = 沒拿到清單（不可說成沒有）；[] = 沒有交易通知。
import { useEffect, useMemo, useRef, useState } from 'react'
import { validateDraft } from '../../api/client'
import type { Review, TransactionalNode } from '../../api/types'
import { useFetch } from '../../useFetch'
import { UNNAMED_SEND } from './model'

type Mode = 'submit' | 'approve' | 'review'

const CHANGE = {
  NEW: ['chg-added', '新標的'],
  CHANGED: ['chg-modified', '換過內容'],
  UNCHANGED: ['same', '沒有改'],
} as const

/** 清單放不下、真的要捲時回 true */
function useOverflows(count: number) {
  const ref = useRef<HTMLUListElement>(null)
  const [over, setOver] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setOver(el.scrollHeight > el.clientHeight)
    read()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [count])
  return { ref, over }
}

const filled = (v: string) => v || '還沒填'

function Unknown({ mode, onRetry }: { mode: Mode; onRetry: () => void }) {
  const help = {
    submit: '還是可以送審，審核頁會列給管理員看。',
    approve: '核准前請自行確認草稿裡各發送節點的訊息類型。',
    review: '這筆審核沒有附上清單，請自行對照變更摘要裡的訊息節點。',
  }[mode]
  return (
    <div className="wont fail" role="alert">
      <p>
        <b>現在列不出交易通知節點</b>
        {help}
      </p>
      <button type="button" className="btn secondary sm" onClick={onRetry}>
        再試一次
      </button>
    </div>
  )
}

const Checking = () => (
  <div role="status" aria-busy="true">
    <span className="sr">正在檢查交易通知節點</span>
    <span className="skel" style={{ width: '70%' }} />
    <span className="skel" style={{ width: '45%' }} />
  </div>
)

export function TransactionalList({
  nodes,
  mode,
  publishedVersion,
  onRetry,
}: {
  nodes: TransactionalNode[] | undefined
  mode: Mode
  publishedVersion: number | null
  onRetry: () => void
}) {
  const { ref, over } = useOverflows(nodes?.length ?? 0)
  if (!nodes) return <Unknown mode={mode} onRetry={onRetry} />
  if (nodes.length === 0)
    return mode === 'review' ? <p className="mask-note">這次送審沒有交易通知；封鎖名單上的人不會收到這個旅程的任何訊息。</p> : null
  const calm = nodes.every((n) => n.change === 'UNCHANGED')
  const note = calm
    ? `跟目前上線的${publishedVersion !== null ? ` v${publishedVersion} ` : '版本'}相同。`
    : mode === 'submit'
      ? '管理員會逐一確認。如果內容是促銷或活動，請改回行銷訊息。'
      : '請確認內容真的是訂單、出貨、驗證碼這類他們一定要收到的通知，不是促銷。'
  return (
    <section className={`txn-box${calm ? ' calm' : ''}`} aria-label="交易通知節點">
      <div>
        <p>
          {nodes.length} 個節點{calm ? '是' : '標成'}交易通知，封鎖名單上的人也會收到
        </p>
        <p>{note}</p>
      </div>
      <ul ref={ref} tabIndex={over ? 0 : undefined} aria-label="交易通知節點清單">
        {nodes.map((n) => {
          const [cls, label] = CHANGE[n.change]
          return (
            <li key={n.node_id}>
              <span className={`chg ${cls}`}>{label}</span>
              <span>
                <b>{n.node_name || UNNAMED_SEND}</b>
                <small>
                  {n.change === 'CHANGED' && '上次核准後換了範本或管道，現在是'}
                  範本 {filled(n.template_id)}・管道 {filled(n.channel_id)}
                </small>
              </span>
            </li>
          )
        })}
      </ul>
      {over && <p className="txn-more">共 {nodes.length} 個，往下捲看其他</p>}
    </section>
  )
}

/** 送審對話框：先存檔（與人數共用那一次）再 validate；讀取中、讀不到都不擋送審 */
export function SubmitTransactional({
  journeyId,
  before,
  publishedVersion,
}: {
  journeyId: string
  before: () => Promise<boolean>
  publishedVersion: number | null
}) {
  // null = 沒存成：照既有的存檔失敗流程（提示條），這裡什麼都不說
  const load = useMemo(() => async () => ((await before()) ? await validateDraft(journeyId) : null), [journeyId, before])
  const { data, error, loading, reload } = useFetch(load)
  if (loading) return <Checking />
  if (!error && !data) return null
  return <TransactionalList nodes={data?.transactional_nodes} mode="submit" publishedVersion={publishedVersion} onRetry={reload} />
}

/** 核准對話框：清單在送審中草稿帶的 Review 上（旅程頁手上只有 ReviewBrief） */
export function ApproveTransactional({
  draft,
  reviewId,
  publishedVersion,
}: {
  draft: { loaded: boolean; failed: boolean; reload: () => void; review: Review | null }
  reviewId: string
  publishedVersion: number | null
}) {
  if (!draft.loaded && !draft.failed) return <Checking />
  const nodes = draft.review?.review_id === reviewId ? draft.review.transactional_nodes : undefined
  return <TransactionalList nodes={nodes} mode="approve" publishedVersion={publishedVersion} onRetry={draft.reload} />
}
