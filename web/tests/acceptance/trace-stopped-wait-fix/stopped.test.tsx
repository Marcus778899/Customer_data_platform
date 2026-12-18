// @vitest-environment jsdom
/**
 * trace-stopped-wait-fix：旅程停止後，被停止的步驟只出現一次「已中止」，不再多出綠色「已完成」假步驟（uat v0.4.0 F-4）。
 * 依據：journeys.md §3.5（停止旅程）、journey-engine（EnrollmentStatus.ABORTED、軌跡）、backlog-ui.md（已中止、已取消）。
 *
 * 資料形狀（F-4 重現）：Enrollment ABORTED；停止時 JourneyStopSweeper 另寫一列軌跡：同節點、
 * decision_reason＝「旅程已停止：<原因>」、exited_at 有值、out_port 空。原本未離開的那一列維持未離開。
 * 模擬 API 由 openTrace 提供（登入狀態；詳情、定義有回應，其餘 /api/v1 GET 回空清單，不會落到 401）。
 */
import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  advanced, advancedText, aborted, completed, delivery, freezeNow, heading, mainText, NOW_LATE, norm, openTrace, resetEnv,
  stepItems, teardown, timeline, traceEntry, unfreeze, waiting,
} from '../trace-plain-rewrite/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown(); unfreeze() })

const STOP_AT = '2026-10-19T07:20:00Z'
const REASON = '旅程已停止：UAT 停止測試'
const graphNode = (name: RegExp) => screen.findByRole('button', { name, hidden: true })

/** 停止時寫入的那一列：同節點、已離開、無出口 */
const stopRow = (seq: number, id: string, type: string, name: string, over: Record<string, unknown> = {}) =>
  traceEntry(seq, id, type, name, { entered_at: STOP_AT, exited_at: STOP_AT, out_port: null, decision_reason: REASON, ...over })

/** 等 3 天（wait_1）進行到一半被停止：seq 2 未離開、seq 3 是停止列 */
function stoppedWait(over: Record<string, unknown> = {}) {
  const base = waiting()
  return aborted({
    trace: [base.trace[0], base.trace[1], stopRow(3, 'wait_1', 'WaitDelayNode', '等 3 天')],
    ...over,
  })
}

/** 其他節點類型被停止：開始 → 加入購物車 → X（未離開）→ 停止列 */
function stoppedAt(id: string, type: string, name: string, over: Record<string, unknown> = {}) {
  const base = waiting()
  return aborted({
    current_node_id: id, current_node_type: type, current_node_name: name,
    trace: [
      base.trace[0],
      traceEntry(2, id, type, name, { exited_at: null, out_port: null, decision_reason: '處理中。' }),
      stopRow(3, id, type, name),
    ],
    ...over,
  })
}

const itemsOf = async (name: string) => stepItems(await timeline()).filter((li) => norm(li).includes(name))

describe('等待中被停止（F-4）', () => {
  it('時間軸：「等 3 天」只出現一次，標「已中止」，沒有綠色已完成、沒有「時間到了就自動繼續」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, stoppedWait())
    await heading()
    const ol = await timeline()
    const waits = await itemsOf('等 3 天')
    expect(waits).toHaveLength(1)
    expect(norm(waits[0])).toContain('已中止')
    expect(waits[0].classList.contains('stopped')).toBe(true)
    expect(waits[0].classList.contains('done')).toBe(false)
    expect(norm(waits[0])).toContain('10/19（一）15:20')
    expect(ol.textContent).not.toContain('時間到了就自動繼續')
    expect(ol.textContent).not.toContain('等待結束，已自動繼續')
    expect(ol.textContent).not.toContain('接下來')
    // 進入購物車事件那一步仍是已完成：總共 2 步
    expect(stepItems(ol)).toHaveLength(2)
  })

  it('整個主要畫面都沒有「時間到了就自動繼續」，摘要仍說進度已中止', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, stoppedWait())
    await heading()
    expect(mainText()).not.toContain('時間到了就自動繼續')
    expect(mainText()).toContain('進度已中止')
  })

  it('停止列在前、未離開列在後（順序不同）時也只出現一次已中止', async () => {
    freezeNow(NOW_LATE)
    const base = waiting()
    openTrace({}, aborted({
      trace: [base.trace[0], stopRow(2, 'wait_1', 'WaitDelayNode', '等 3 天'), { ...base.trace[1], seq: 3 }],
    }))
    await heading()
    const waits = await itemsOf('等 3 天')
    expect(waits).toHaveLength(1)
    expect(norm(waits[0])).toContain('已中止')
    expect(norm(await timeline())).not.toContain('時間到了就自動繼續')
  })

  it('流程圖：等待節點是「已中止」，不是「已經過」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, stoppedWait())
    await heading()
    const n = await graphNode(/等 3 天/)
    expect(n.classList.contains('stopped')).toBe(true)
    expect(n.classList.contains('visited')).toBe(false)
    expect(n.querySelector('.n-state')!.textContent).toContain('已中止')
    expect(n.getAttribute('aria-label')).toContain('已中止')
    expect(n.getAttribute('aria-label')).not.toContain('已經過')
    const prev = await graphNode(/加入購物車/)
    expect(prev.classList.contains('visited')).toBe(true)
  })

  it('進階資訊：仍列出兩列原始軌跡（停止原因照實顯示），也沒有任何「已完成」字樣', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, stoppedWait())
    await heading()
    const t = advancedText()
    expect(t).toContain(REASON)
    expect(t).not.toContain('時間到了就自動繼續')
    expect(advanced().querySelectorAll('.tech-step')).toHaveLength(3)
  })
})

describe('其他節點類型被停止也只出現一次「已中止」', () => {
  it('發送訊息（訊息被取消）：只一步、已中止、不是已完成也不是已取消', async () => {
    freezeNow(NOW_LATE)
    const d = stoppedAt('send_1', 'SendMessageNode', '提醒信', {
      delivery_history: [delivery(1, { status: 'CANCELLED', delivery_id: null, cancel_reason: 'JOURNEY_STOPPED' })],
    })
    openTrace({}, d)
    await heading()
    const items = await itemsOf('發送訊息：提醒信')
    expect(items).toHaveLength(1)
    expect(norm(items[0])).toContain('已中止')
    expect(norm(items[0])).not.toContain('已完成')
    expect(items[0].classList.contains('stopped')).toBe(true)
    const n = await graphNode(/提醒信/)
    expect(n.classList.contains('stopped')).toBe(true)
    expect(n.getAttribute('aria-label')).toContain('已中止')
  })

  it('等事件：只一步、已中止', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, stoppedAt('wfe_1', 'WaitForEventNode', '等付款'))
    await heading()
    const items = await itemsOf('等付款')
    expect(items).toHaveLength(1)
    expect(norm(items[0])).toContain('已中止')
    expect(norm(items[0])).not.toContain('已完成')
  })

  it('條件判斷：只一步、已中止', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, stoppedAt('cond_1', 'ConditionNode', '是否高額'))
    await heading()
    const items = await itemsOf('是否高額')
    expect(items).toHaveLength(1)
    expect(norm(items[0])).toContain('已中止')
    expect(norm(items[0])).not.toContain('已完成')
  })
})

describe('其他情境不受影響', () => {
  it('正常等待結束（COMPLETED）：等待步驟照舊「已完成」、「等了 3 天，時間到了就自動繼續」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, completed())
    await heading()
    const waits = await itemsOf('等 3 天')
    expect(waits).toHaveLength(1)
    expect(norm(waits[0])).toContain('已完成')
    expect(norm(waits[0])).toContain('等了 3 天，時間到了就自動繼續')
    expect(norm(waits[0])).not.toContain('已中止')
    const n = await graphNode(/等 3 天/)
    expect(n.classList.contains('visited')).toBe(true)
  })

  it('等待結束後在後面的步驟被停止：等待步驟仍是已完成，只有停下那步已中止', async () => {
    freezeNow(NOW_LATE)
    const base = completed()
    openTrace({}, aborted({
      current_node_id: 'send_1', current_node_type: 'SendMessageNode', current_node_name: '提醒信',
      trace: [base.trace[0], base.trace[1], traceEntry(3, 'send_1', 'SendMessageNode', '提醒信', { exited_at: null, out_port: null, decision_reason: '已排入發送。' })],
      delivery_history: [],
    }))
    await heading()
    const w = (await itemsOf('等 3 天'))[0]
    expect(norm(w)).toContain('已完成')
    expect(norm(w)).toContain('時間到了就自動繼續')
    const s = (await itemsOf('發送訊息：提醒信'))[0]
    expect(norm(s)).toContain('已中止')
  })

  it('#264 被取消的發送（COMPLETED、CANCELLED）：仍是灰色「已取消」，圖節點「已取消」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, completed({ delivery_history: [delivery(1, { status: 'CANCELLED', delivery_id: null, cancel_reason: 'JOURNEY_STOPPED' })] }))
    await heading()
    const li = (await itemsOf('發送訊息：提醒信'))[0]
    expect(li.classList.contains('cancel')).toBe(true)
    expect(norm(li)).toContain('已取消')
    expect(norm(li)).not.toContain('已完成')
    const n = await graphNode(/提醒信/)
    expect(n.classList.contains('cancelled')).toBe(true)
  })

  it('等待中（WAITING，尚未停止）：目前在這裡，不是已中止', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, waiting())
    await heading()
    const w = (await itemsOf('等 3 天'))[0]
    expect(norm(w)).toContain('目前在這裡')
    expect(norm(w)).not.toContain('已中止')
  })
})
