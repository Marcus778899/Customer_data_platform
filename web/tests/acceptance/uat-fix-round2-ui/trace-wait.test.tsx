// @vitest-environment jsdom
/**
 * F-28：停在「等事件」這一步、狀態等待中時，步驟寫「正在等客戶的下一個動作，已等 {多久}。」，
 * 時間寫「{時間} 開始 · 最晚等到 {時間}」，沒設時限只寫開始。
 * 時限過了還沒處理：跟摘要卡一樣不另分一種（摘要卡照寫那個時間並註明可能晚幾分鐘），文案與時間行照舊。
 * 後端實際把等事件的時限放在 wake_at（timeout_at 是 null）；契約寫的是 timeout_at。兩種都要讀得到。
 */
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  NOW_EARLY, VER, aborted, completed, freezeNow, heading, journeyVersion, json, norm, openTrace, resetEnv, stepItems, teardown,
  timeline, traceEntry, unfreeze, waiting,
} from '../trace-plain-rewrite/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown(); unfreeze() })

const def = () =>
  journeyVersion({
    nodes: journeyVersion().nodes.map((n) =>
      n.id === 'wait_1'
        ? { id: 'wfe_1', type: 'WaitForEventNode', name: '等下單', config: { event_name: 'order_completed', timeout: 'P3D' }, outputs: { occurred: 'send_1', timeout: 'end_1' } }
        : n.id === 'src_1' ? { ...n, outputs: { next: 'wfe_1' } } : n,
    ),
  })
const openWith = (d: unknown) => openTrace({ [`GET ${VER}`]: () => json(def()) }, d)

/** 10/18 10:00（本地）進入，停在這一步 */
function atStep(id: string, type: string, name: string, over: Record<string, unknown> = {}) {
  const base = waiting()
  return waiting({
    current_node_id: id, current_node_type: type, current_node_name: name,
    trace: [base.trace[0], traceEntry(2, id, type, name, { exited_at: null, out_port: null, decision_reason: '處理中。' })],
    ...over,
  })
}
const wake = (wake_at: string | null, timeout_at: string | null = null) => ({
  type: 'EVENT', wake_at, event_name: 'order_completed', signal_name: null, timeout_at,
})
const waitEvent = (over: Record<string, unknown> = {}) => atStep('wfe_1', 'WaitForEventNode', '等下單', over)

async function current() {
  await heading()
  const li = stepItems(await timeline()).find((x) => norm(x).includes('目前在這裡'))!
  expect(li, '要有「目前在這裡」那一步').toBeTruthy()
  return li
}
/** 步驟裡「…開始…」那一行 */
const timeLine = (li: HTMLElement) =>
  [...li.querySelectorAll('*')].filter((e) => e.children.length === 0).map((e) => norm(e).trim()).find((t) => / 開始/.test(t))

const OLD = '這一步正在處理中，通常幾秒內會到下一步。'
const NEW = (waited: string) => `正在等客戶的下一個動作，已等 ${waited}。`
const UNTIL = '今天 10:00 開始 · 最晚等到 10/21（三）10:00'

describe('等事件、等待中', () => {
  it.each([
    ['有時限（後端實際回的 wake_at）', wake('2026-10-21T02:00:00Z'), UNTIL],
    ['有時限（契約的 timeout_at）', wake(null, '2026-10-21T02:00:00Z'), UNTIL],
    ['沒有時限', wake(null), '今天 10:00 開始'],
    ['時限已過、還沒處理', wake('2026-10-18T02:30:00Z'), '今天 10:00 開始 · 最晚等到 今天 10:30'],
  ])('%s', async (_n, wake_condition, time) => {
    freezeNow(NOW_EARLY)
    openWith(waitEvent({ wake_condition }))
    const li = await current()
    expect(norm(li)).toContain(NEW('1 小時'))
    expect(norm(li)).not.toContain('正在處理中')
    expect(norm(li)).not.toContain('幾秒內')
    expect(norm(li)).not.toContain('預計')
    expect(timeLine(li)).toBe(time)
  })

  it('剛進來（不到 1 分鐘）', async () => {
    freezeNow(new Date('2026-10-18T02:00:20Z'))
    openWith(waitEvent({ wake_condition: wake('2026-10-21T02:00:00Z') }))
    expect(norm(await current())).toContain(NEW('不到 1 分鐘'))
  })

  it('等了好幾天', async () => {
    freezeNow(new Date('2026-10-20T05:00:00Z'))
    openWith(waitEvent({ wake_condition: wake('2026-10-21T02:00:00Z') }))
    expect(norm(await current())).toContain(NEW('2 天 3 小時'))
  })
})

describe('其他步驟不變', () => {
  it('等一段時間', async () => {
    freezeNow(NOW_EARLY)
    openTrace({}, waiting())
    const li = await current()
    expect(norm(li)).toContain('正在等待，已等 1 小時。時間到了就會自動繼續，不需要任何人操作。')
    expect(timeLine(li)).toBe('今天 10:00 開始 · 預計 10/21（三）10:00 繼續')
  })

  it.each([
    ['條件', 'cond_1', 'ConditionNode', 'ACTIVE'],
    ['發送', 'send_1', 'SendMessageNode', 'ACTIVE'],
    ['等事件但狀態是處理中（事件剛到）', 'wfe_1', 'WaitForEventNode', 'ACTIVE'],
  ])('處理中：%s', async (_n, id, type, status) => {
    freezeNow(NOW_EARLY)
    openWith(atStep(id, type, '某步', { status, wake_condition: null }))
    const li = await current()
    expect(norm(li)).toContain(OLD)
    expect(timeLine(li)).toBe('今天 10:00 開始')
  })

  it.each([
    ['已中止', () => aborted({ current_node_id: 'wfe_1', current_node_type: 'WaitForEventNode', current_node_name: '等下單', trace: waitEvent().trace })],
    ['已走完', () => completed()],
  ])('旅程已結束（%s）：不寫正在等', async (_n, make) => {
    freezeNow(new Date('2026-10-22T04:00:00Z'))
    openWith(make())
    await heading()
    const text = norm(await timeline())
    expect(text).not.toContain('正在等客戶')
    expect(text).not.toContain('最晚等到')
    expect(text).not.toContain('目前在這裡')
  })
})
