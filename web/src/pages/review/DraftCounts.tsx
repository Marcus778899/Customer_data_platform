// 送審前人數（journeys.md §4.2；設計稿 jc-submit、jc-review、sv-*）：已經在受眾裡的一個入口一行，接著是會取消的等待。
import { useMemo } from 'react'
import { ApiError, getAudienceCounts } from '../../api/client'
import { useFetch } from '../../useFetch'
import type { EntryRef } from './audienceRefs'
import { CancelledHolds, type PublishInfo } from './CancelledHolds'
import { entryLine, uncountedLine, type Hold } from './entryLine'

export function DraftCounts({
  journeyId,
  entries,
  nameOf,
  action,
  before,
  quietError,
  publish,
}: {
  journeyId: string
  entries: readonly EntryRef[]
  /** 計算中、失敗時說得出是哪個受眾 */
  nameOf: (segmentId: string) => string | undefined
  /** 句子裡的時間點 */
  action: '發佈' | '核准'
  /** 取數字前要先做的事（送審前先把草稿存好）；回 false 代表沒存成 */
  before?: () => Promise<boolean>
  /** 面板裡的預覽：算太久以外的失敗不顯示 */
  quietError?: boolean
  /** 送審、核准、審核頁才給：另外列出等待放行的客戶會怎樣（面板預覽不給） */
  publish?: PublishInfo
}) {
  // 草稿拿掉受眾入口時，正是最需要看誰會被取消的時候
  const needed = entries.length > 0 || !!publish?.hasHold || !!publish?.holdUnknown
  const load = useMemo(
    () =>
      needed
        ? async () => {
            if (before && !(await before())) throw new ApiError(0, null, null)
            return getAudienceCounts(journeyId)
          }
        : null,
    [needed, journeyId, before],
  )
  const { data, error, loading, reload } = useFetch(load)
  if (!needed) return null

  const only = entries.length === 1 ? nameOf(entries[0].segmentId) : undefined
  const where = only ? `「${only}」` : '受眾'
  const hold: Hold = publish?.hasHold ? 'yes' : publish?.holdUnknown ? 'unknown' : 'no'

  if (loading)
    return (
      <div className="wont quiet" role="status">
        <span className="ct-busy">計算中</span>
        <p>{entries.length > 0 ? `正在算目前有多少人在${where}裡。` : '正在算目前有多少人在等待放行。'}</p>
      </div>
    )
  if (error) {
    const timeout = error.code === 'AUDIENCE_QUERY_TIMEOUT'
    if (quietError && !timeout) return null
    return (
      <div className="wont fail" role="alert">
        <p>
          <b>{timeout ? '算太久，現在沒有人數' : '現在查不到人數'}</b>
          {entries.length > 0 && uncountedLine(action, where, hold)}
          {publish?.hasHold && '這個旅程還有客戶在等待放行，如果這次改了入口，他們也不會進入。'}
          {publish?.holdUnknown && '如果這個旅程有客戶在等待放行，而這次改了入口，他們也不會進入。'}
        </p>
        <button type="button" className="btn secondary sm" onClick={reload}>
          再算一次
        </button>
      </div>
    )
  }
  const wanted = new Set(entries.map((e) => e.nodeId))
  const items = (data?.items ?? []).filter((i) => wanted.has(i.node_id))
  const cancelled = publish ? (data?.cancelled_holds ?? []) : []
  const kept = !!publish?.hasHold && cancelled.length === 0
  if (items.length === 0 && cancelled.length === 0 && !kept) return null
  return (
    <div className="wonts">
      {items.map((i) => {
        const line = entryLine({
          count: i.count,
          cancelled: cancelled.some((c) => c.node_id === i.node_id),
          hold,
          name: entries.length > 1 ? `「${i.name}」` : '受眾',
        })
        return (
          <div key={i.node_id} className={`wont${i.count === 0 ? ' quiet' : ''}`}>
            <strong>{i.count.toLocaleString('en-US')} 人</strong>
            <p>
              <b>{line.title}</b>
              {line.text}
            </p>
          </div>
        )
      })}
      {publish && cancelled.length > 0 && (
        <CancelledHolds journeyId={journeyId} cancelled={cancelled} entries={entries} publish={publish} />
      )}
      {kept && (
        <div className="wont quiet">
          <p>
            <b>等待放行的客戶會保留</b>這次沒有改到他們的入口。發佈後仍然等管理員決定，放行時照新的版本走。
          </p>
        </div>
      )}
    </div>
  )
}
