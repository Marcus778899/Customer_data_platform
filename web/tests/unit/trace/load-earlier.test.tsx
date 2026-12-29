// @vitest-environment jsdom
/** 「載入更早紀錄」載到的紀錄要算進摘要卡、步驟，跟表格看的是同一份資料 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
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
const unconfirmed = () => screen.queryAllByText(/這一步的發送紀錄還沒有載入到/).length
const notFound = () => screen.queryAllByText(/這一步查不到訊息的發送紀錄/).length
const rows = () => within(screen.getByRole('table')).getAllByRole('row').length - 1
const more = () => userEvent.click(screen.getByRole('button', { name: '載入更早紀錄' }))

async function open(pages: (cursor: string) => Response | Promise<Response>, reloaded?: () => unknown) {
  openTrace(detail, journeyVersion(3))
  const prev = globalThis.fetch
  let loads = 0
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x')
    if (url.pathname.endsWith(`/enrollments/${EID}/deliveries`)) return Promise.resolve(pages(url.searchParams.get('cursor')!))
    if (reloaded && url.pathname.endsWith(`/enrollments/${EID}`) && ++loads > 1) return Promise.resolve(json(reloaded()))
    return prev(input, init)
  })
  await screen.findByRole('button', { name: '載入更早紀錄' })
}
const refresh = () => userEvent.click(screen.getByRole('button', { name: '重新整理' }))
const page = (seqs: number[], next: string | null) => json({ items: seqs.map((n) => record(n)), next_cursor: next })

describe('載入更早紀錄', () => {
  it('未載入、載入一部分、全部載完三段', async () => {
    await open((c) => (c === 'c1' ? json({ items: [record(4)], next_cursor: 'c2' }) : json({ items: [record(3), record(2)], next_cursor: null })))
    expect(q3()).toContain('已知 2 則沒有發。')
    expect(q3()).toContain('另有 3 則的結果沒有載入到')
    expect(q3()).not.toContain('都沒有發')
    expect(unconfirmed()).toBe(3)
    expect(notFound()).toBe(0)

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

  it('下一頁帶回已有的那一筆：則數與列數只算一次', async () => {
    await open(() => page([5, 4, 3, 2], null))
    await more()
    await waitFor(() => expect(rows()).toBe(5))
    expect(q3()).toContain('送出 3 則，2 則沒有發。')
  })

  it('第一頁之後才處理完的那則：重新整理並載完後補上', async () => {
    let late = false
    await open(
      () => page([3, 2], null),
      () => ((late = true), { ...detail, delivery_history: [record(6, 'SKIPPED'), record(5, 'SKIPPED'), record(4)] }),
    )
    await more()
    await waitFor(() => expect(rows()).toBe(4))
    expect(q3()).toContain('已知送出 2 則，2 則沒有發。')
    expect(q3()).toContain('另有 1 則查不到發送紀錄')
    await refresh()
    await waitFor(() => expect(late && rows() === 3).toBe(true))
    await more()
    await waitFor(() => expect(rows()).toBe(5))
    expect(q3()).not.toMatch(/已知|查不到/)
  })

  it('載入中連按：只送出一次請求', async () => {
    const pages = vi.fn(() => new Promise<Response>(() => {}))
    await open(pages)
    await more()
    await userEvent.click(screen.getByRole('button', { name: '載入中…' }))
    expect(pages).toHaveBeenCalledTimes(1)
  })

  it('載入途中重新整理，舊回應晚到：按鈕可以再按、新載入的列不被蓋掉', async () => {
    let release!: (r: Response) => void
    let calls = 0
    await open(
      () => (++calls === 1 ? new Promise<Response>((r) => (release = r)) : page([4], 'c2')),
      () => detail,
    )
    await more()
    await refresh()
    await screen.findByRole('button', { name: '載入更早紀錄' })
    await more()
    await waitFor(() => expect(rows()).toBe(3))
    await act(async () => release(page([3, 2], null)))
    expect(rows()).toBe(3)
    expect(screen.getByRole('button', { name: '載入更早紀錄' })).toBeTruthy()
  })

  it('載入失敗後重新整理：錯誤框消失、按鈕回來', async () => {
    await open(() => problem(500, 'INTERNAL_ERROR'), () => detail)
    await more()
    await screen.findByText('載入更早紀錄失敗')
    await refresh()
    await waitFor(() => expect(screen.queryByText('載入更早紀錄失敗')).toBeNull())
    expect(screen.getByRole('button', { name: '載入更早紀錄' })).toBeTruthy()
  })
})
