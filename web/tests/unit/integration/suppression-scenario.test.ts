/**
 * 守的是：軌跡頁同一份資料，摘要卡「訊息有送出嗎」與「走過的步驟」的說法一致（suppression 整合）。
 * 各組合的摘要卡全文由 unit/trace/blocked-summary.test.ts 逐句比對，這裡只比兩邊對不對得起來。
 *
 * 兩個發送步驟 × 軌跡出口 × 發送紀錄 × 有沒有更早紀錄。排除的組合（依後端程式）：
 * - skipped 配 SENT、PENDING：走到節點就擋下（SendMessageNode）不產生發送任務，JdbcStateStore.recordSkipped 直接寫 SKIPPED。
 * 保留的組合：
 * - PENDING：DeliveryConsumer 在同一交易內建 PENDING 又改成終態，目前不會留下；契約（journey-engine.md §4）允許。
 * - skipped、沒有紀錄、沒有更早紀錄：recordSkipped 與軌跡同一交易，目前不會發生；畫面有靠軌跡認出的退路，一併守住。
 */
import { describe, expect, it } from 'vitest'
import type { Delivery, EnrollmentDetail } from '../../../src/api/types'
import { buildSteps, buildSummary } from '../../../src/pages/trace/model'

const AT = '2026-10-18T02:00:00Z'
const NOW = new Date('2026-10-20T10:00:00Z')

type Port = 'skipped' | 'sent'
type Stored = 'none' | 'PENDING' | 'SENT' | 'SKIPPED'
type Step = readonly [Port, Stored]

const STEPS: Step[] = (['skipped', 'sent'] as const)
  .flatMap((port) => (['none', 'PENDING', 'SENT', 'SKIPPED'] as const).map((stored): Step => [port, stored]))
  .filter(([port, stored]) => !(port === 'skipped' && (stored === 'SENT' || stored === 'PENDING')))

const CASES = STEPS.flatMap((a) =>
  STEPS.flatMap((b) =>
    [null, 'c1'].map((cursor) => ({
      name: `${a.join('/')} + ${b.join('/')}${cursor ? '，有更早紀錄' : ''}`,
      steps: [a, b],
      cursor,
    })),
  ),
)

function detail(steps: Step[], cursor: string | null): EnrollmentDetail {
  return {
    enrollment_id: 'E1', status: 'COMPLETED', terminated_at: AT, masked_paths: [], delivery_history_next_cursor: cursor,
    current_node_id: 's2', current_node_type: 'SendMessageNode', current_node_name: '提醒 2', wake_condition: null,
    trace: steps.map(([port], i) => ({
      seq: i + 1, node_id: `s${i + 1}`, node_type: 'SendMessageNode', node_name: `提醒 ${i + 1}`, entered_at: AT, exited_at: AT,
      out_port: port, decision_reason: '', evaluated: port === 'skipped' ? { skip_reason: 'SUPPRESSED' } : {},
    })),
    delivery_history: steps
      .flatMap(([, stored], i) =>
        stored === 'none'
          ? []
          : [{
              idempotency_key: `k${i + 1}`, trace_seq: i + 1, node_name: `提醒 ${i + 1}`, attempted_at: AT, message_type: 'MARKETING',
              status: stored, skip_reason: stored === 'SKIPPED' ? 'SUPPRESSED' : null,
            } as Delivery],
      )
      .reverse(),
  } as unknown as EnrollmentDetail
}

/** 摘要卡說因封鎖沒發的則數；四種句型之外的封鎖說法算認不得，讓測試失敗 */
function blockedInSummary(text: string): number {
  if (!text.includes('封鎖')) return 0
  const n =
    /(\d+) 則因為當時客戶在封鎖名單上沒有發/.exec(text) ??
    /(\d+) 則行銷訊息都?沒有發/.exec(text) ??
    /已知 (\d+) 則沒有發。因為當時客戶在封鎖名單上/.exec(text) ??
    /送出 \d+ 則，(\d+) 則沒有發。(?:客戶在封鎖名單上|沒有發的是因為當時客戶在封鎖名單上)/.exec(text)
  if (!n) throw new Error(`認不得的封鎖說法：${text}`)
  return Number(n[1])
}

describe('摘要卡與走過的步驟說法一致', () => {
  it.each(CASES)('$name', ({ steps, cursor }) => {
    const d = detail(steps, cursor)
    const row = buildSummary(d, null, 'loading', NOW).rows[2]
    const summary = `${row.strong}${row.rest ?? ''}`
    const timeline = buildSteps(d, null, NOW)
    expect(timeline).toHaveLength(2)

    expect(blockedInSummary(summary), summary).toBe(timeline.filter((s) => s.label === '未發送').length)

    // 沒有紀錄 = 排入了發送、手上沒有紀錄。走到節點就擋下的，沒有紀錄也由軌跡認得出（步驟寫「未發送」）
    // 這裡的進入時間與紀錄時間相同：有下一頁就是「還沒有載入到」，沒有下一頁才是「查不到」
    const unknown = steps.some(([port, stored]) => port === 'sent' && stored === 'none')
    expect(timeline.some((s) => s.desc?.includes('查不到'))).toBe(unknown && !cursor)
    expect(timeline.some((s) => s.desc?.includes('還沒有載入到'))).toBe(unknown && cursor !== null)
    // 有排隊中的訊息時，摘要卡只講排隊，不接紀錄不齊的補句
    const queued = d.delivery_history.some((x) => x.status === 'PENDING')
    expect(summary.includes('沒有載入到')).toBe(unknown && cursor !== null && !queued)
    if (unknown) expect(summary).not.toMatch(/沒有，當時客戶在封鎖名單上|都沒有發/)
  })

  it.each(CASES.filter((c) => c.cursor))('進入時間比手上最舊一筆晚：$name', ({ steps, cursor }) => {
    const d = detail(steps, cursor)
    // 只有一筆紀錄都沒有的組合，「手上一筆都沒有」仍算可能在更早的紀錄裡
    d.trace.forEach((t) => (t.entered_at = '2026-10-18T02:00:01Z'))
    const unknown = steps.some(([port, stored]) => port === 'sent' && stored === 'none')
    const none = d.delivery_history.length === 0
    const timeline = buildSteps(d, null, NOW)
    expect(timeline.some((s) => s.desc?.includes('查不到'))).toBe(unknown && !none)
    expect(timeline.some((s) => s.desc?.includes('還沒有載入到'))).toBe(unknown && none)
  })
})
