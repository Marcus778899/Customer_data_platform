// @vitest-environment jsdom
/** 「載入更早紀錄」載到的紀錄要算進摘要卡、步驟，跟表格看的是同一份資料 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, resetEnv, screen, teardown, userEvent, waitFor, within } from '../../acceptance/journey-canvas-ui/fixtures'
import { openTrace } from '../../acceptance/trace-branch-ui/fixtures'
import { EID, enrollmentDetail, journeyVersion, json, problem, traceEntry } from '../../acceptance/journey-customer-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

// 同一個節點走五次：前三次送出（紀錄在更早的批次），後兩次走到節點就擋下
const step = (seq: number) =>
  traceEntry(seq, 's1', 'SendMessageNode', '加購優惠', seq <= 4 ? { out_port: 'sent' } : { out_port: 'skipped', evaluated: { skip_reason: 'SUPPRESSED' } })
const record = (seq: number, status = 'SENT') => ({
  idempotency_key: `k${seq}`, node_id: 's1', trace_seq: seq, node_name: '加購優惠', template_id: 't', channel_id: 'mock_default',
  channel_type: 'MOCK', message_type: 'MARKETING', status, skip_reason: status === 'SKIPPED' ? 'SUPPRESSED' : null,
  attempted_at: '2026-10-18T02:00:00Z', delivery_id: null,
})
const detail = enrollmentDetail({
  status: 'COMPLETED', wake_condition: null, terminated_at: '2026-10-18T09:00:00Z',
  trace: [2, 3, 4, 5, 6].map(step),
  delivery_history: [record(6, 'SKIPPED'), record(5, 'SKIPPED')],
  delivery_history_next_cursor: 'c1',
})

const q3 = () => screen.getByRole('heading', { name: '訊息有送出嗎？' }).parentElement!.textContent!
const unconfirmed = () => screen.queryAllByText(/這一步查不到訊息的發送紀錄/).length
const rows = () => within(screen.getByRole('table')).getAllByRole('row').length - 1
const more = () => userEvent.click(screen.getByRole('button', { name: '載入更早紀錄' }))

async function open(pages: (cursor: string) => Response) {
  openTrace(detail, journeyVersion(3))
  const prev = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes(`/enrollments/${EID}/deliveries`)
      ? Promise.resolve(pages(new URL(String(input), 'http://x').searchParams.get('cursor')!))
      : prev(input, init))
  await screen.findByRole('button', { name: '載入更早紀錄' })
}

describe('載入更早紀錄', () => {
  it('未載入、載入一部分、全部載完三段', async () => {
    await open((c) => (c === 'c1' ? json({ items: [record(4)], next_cursor: 'c2' }) : json({ items: [record(3), record(2)], next_cursor: null })))
    expect(q3()).toContain('已知 2 則沒有發。')
    expect(q3()).toContain('另有 3 則的結果沒有載入到')
    expect(q3()).not.toContain('都沒有發')
    expect(unconfirmed()).toBe(3)

    await more()
    await waitFor(() => expect(rows()).toBe(3))
    expect(q3()).toContain('已知送出 1 則，2 則沒有發。')
    expect(q3()).toContain('另有 2 則的結果沒有載入到')
    expect(unconfirmed()).toBe(2)

    await more()
    await waitFor(() => expect(rows()).toBe(5))
    expect(q3()).toContain('送出 3 則，2 則沒有發。')
    expect(q3()).not.toMatch(/已知|沒有載入到|查不到/)
    expect(unconfirmed()).toBe(0)
  })

  it('載入失敗：維持原本的說法', async () => {
    await open(() => problem(500, 'INTERNAL_ERROR'))
    const before = q3()
    await more()
    await screen.findByText('載入更早紀錄失敗')
    expect(q3()).toBe(before)
  })
})
