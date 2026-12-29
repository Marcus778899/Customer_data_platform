// @vitest-environment jsdom
/** 驗收條件 2～4：核准對話框、審核頁、審核紀錄的交易通知；只改訊息類型的變更摘要。一律用 Review.transactional_nodes。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  JID, cleanup, json, problem, resetEnv, screen, start, teardown, userEvent, waitFor, within,
} from '../journey-canvas-ui/fixtures'
import { journeyVersion } from '../journey-customer-ui/fixtures'
import {
  API, REF_WANG, REVIEW_PATH, RID, WANG, AMY, journeyBackend, mustAction, review,
} from '../journey-review-ui/fixtures'
import { CANNOT, CLAIMS_NONE, THREE, dlg, dtext, item, main, text, txn } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

type N = { id: string; type: string; name: string | null; config: Record<string, unknown>; outputs: Record<string, unknown> }
const v3 = () => journeyVersion(3, '等 3 天').nodes as N[]
/** v3 的節點，只換提醒信（send_1）的 config */
const withSend = (config: Record<string, unknown>) =>
  v3().map((n) => (n.id === 'send_1' ? { ...n, config: { ...n.config, ...config } } : n))
const draftOf = (nodes: N[], latest_review: unknown) => ({
  journey_id: JID, revision: 4, definition: { name: '棄單挽回', description: null, settings: {}, entry_node: 'start', nodes },
  layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review,
})

type Routes = NonNullable<Parameters<typeof journeyBackend>[0]>['routes']
function backend(list?: unknown[], opts: { me?: typeof WANG; nodes?: N[]; base?: N[]; routes?: Routes } = {}) {
  // list 省略 = 回應沒有這個欄位（JSON 序列化會丟掉 undefined）
  const rv = review({ transactional_nodes: list })
  return journeyBackend({
    me: opts.me ?? WANG, kind: 'pending', draft: draftOf(opts.nodes ?? withSend({ message_type: 'TRANSACTIONAL' }), rv),
    routes: {
      ...(opts.base && { [`GET ${API}/versions/3`]: () => json(journeyVersion(3, '等 3 天', { nodes: opts.base })) }),
      ...opts.routes,
    },
  })
}
async function openReview(list?: unknown[], opts: Parameters<typeof backend>[1] = {}) {
  const b = backend(list, opts)
  start(REVIEW_PATH)
  await screen.findByRole('heading', { name: /這次改了什麼|這次送審的內容/ })
  return b
}
async function openApprove(path: string) {
  start(path)
  await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
  await userEvent.click(await mustAction('核准並發佈'))
  await screen.findByRole('dialog', { name: /核准並發佈/ })
}
const noValidate = (b: ReturnType<typeof backend>) => expect(b.api.calls.filter((c) => c.path.endsWith('/validate'))).toEqual([])
const PATHS = [['旅程頁', `/journeys/${JID}`], ['審核頁', REVIEW_PATH]] as const

describe('審核頁', () => {
  it.each([['管理員', WANG], ['送審的編輯者', AMY]])('%s：變更摘要上方逐一列出', async (_t, me) => {
    const b = await openReview(THREE(), { me })
    await waitFor(() => expect(main()).toContain('付款完成通知'))
    expect(main()).toMatch(/3 個節點.*交易通知.*封鎖名單上的人也會收到/)
    expect(main()).toContain('不是促銷')
    expect(text(item('付款完成通知'))).toContain('新標的')
    expect(text(item('出貨通知'))).toContain('換過內容')
    expect(text(item('出貨通知'))).toContain('shipping_v3')
    expect(text(item('驗證碼'))).toContain('沒有改')
    expect(main().indexOf('付款完成通知')).toBeLessThan(main().search(/這次改了什麼/))
    noValidate(b)
  })

  it('[]：寫這次送審沒有交易通知', async () => {
    await openReview([], { nodes: withSend({}) })
    expect(main()).toMatch(/這次送審沒有交易通知/)
    expect(main()).toContain('封鎖名單上的人不會收到這個旅程的任何訊息')
  })

  it('沒有拿到清單：照實說，不說沒有', async () => {
    await openReview(undefined)
    expect(main()).toMatch(CANNOT)
    expect(main()).not.toMatch(CLAIMS_NONE)
    expect(main()).not.toContain('任何訊息')
  })
})

describe('核准對話框', () => {
  it.each(PATHS)('%s開：列出清單，仍可核准', async (_t, path) => {
    const b = backend(THREE())
    await openApprove(path)
    await waitFor(() => expect(item('付款完成通知', dlg())).toBeTruthy())
    expect(dtext()).toMatch(/3 個節點.*交易通知/)
    expect(dtext()).toContain('不是促銷')
    expect(text(item('出貨通知', dlg()))).toContain('換過內容')
    noValidate(b)
    await userEvent.click(within(dlg()).getByRole('button', { name: '核准並發佈' }))
    await waitFor(() => expect(b.api.calls.filter((c) => c.path === `${API}/reviews/${RID}/approve`)).toHaveLength(1))
  })


  it.each(PATHS)('%s開：沒有拿到清單照實說、不說沒有；[] 則整塊不顯示', async (_t, path) => {
    backend(undefined)
    await openApprove(path)
    await waitFor(() => expect(dtext()).toMatch(CANNOT))
    expect(dtext()).not.toMatch(CLAIMS_NONE)

    cleanup()
    teardown()
    resetEnv()
    const b = backend([], { nodes: withSend({}) })
    await openApprove(path)
    await waitFor(() => expect(b.api.calls.some((c) => c.path === `${API}/draft`)).toBe(true))
    await new Promise((r) => setTimeout(r, 100))
    expect(dtext()).not.toContain('交易通知')
  })


  it('草稿讀取中不說沒有；讀不到說列不出交易通知；再讀成功就列出', async () => {
    backend(THREE(), { routes: { [`GET ${API}/draft`]: () => new Promise<Response>(() => {}) } })
    await openApprove(`/journeys/${JID}`)
    expect(dtext()).not.toMatch(CLAIMS_NONE)
    cleanup()
    teardown()
    resetEnv()

    let fail = true
    const nodes = withSend({ message_type: 'TRANSACTIONAL' })
    backend(THREE(), {
      routes: { [`GET ${API}/draft`]: () => (fail ? problem(500, 'INTERNAL_ERROR') : json(draftOf(nodes, review({ transactional_nodes: THREE() })))) },
    })
    await openApprove(`/journeys/${JID}`)
    await waitFor(() => expect(dtext()).toMatch(CANNOT), { timeout: 8000 })
    expect(dtext()).not.toMatch(CLAIMS_NONE)
    fail = false
    await userEvent.click(within(dlg()).getAllByRole('button', { name: /再試一次|再算一次|重新讀取|重試/ })[0])
    await waitFor(() => expect(item('付款完成通知', dlg())).toBeTruthy())
    expect(dtext()).not.toMatch(CANNOT)
  })
})

describe('變更摘要看得出訊息類型', () => {
  const row = async () => {
    const cell = await screen.findByRole('cell', { name: '提醒信' })
    const cells = within(cell.closest('tr')!).getAllByRole('cell')
    return { change: text(cells[1]), before: text(cells[2]), after: text(cells[3]) }
  }
  it.each([['上線版沒有類型', {}], ['上線版是 MARKETING', { message_type: 'MARKETING' }]])('%s → 交易通知', async (_t, base) => {
    await openReview([txn('send_1', '提醒信', 'NEW')], { base: withSend(base) })
    const r = await row()
    expect(r.change).toContain('修改')
    expect(r.before).toContain('行銷訊息')
    expect(r.before).not.toContain('交易通知')
    expect(r.after).toContain('交易通知')
    expect(r.after).not.toContain('行銷訊息')
    expect(r.after).toContain('tpl_cart_reminder')
  })

  it('交易通知 → 行銷訊息', async () => {
    await openReview([], { base: withSend({ message_type: 'TRANSACTIONAL' }), nodes: withSend({ message_type: 'MARKETING' }) })
    const r = await row()
    expect(r.before).toContain('交易通知')
    expect(r.after).toContain('行銷訊息')
    expect(text(document.querySelector('table'))).not.toMatch(/TRANSACTIONAL|MARKETING/)
  })
})

describe('審核紀錄', () => {
  const rec = (id: string, over: Record<string, unknown>) =>
    review({ review_id: id, status: 'APPROVED', decided_by: REF_WANG, decided_at: '2026-11-07T03:00:00Z', version: 3, ...over })
  async function openHistory(reviews: Record<string, unknown>[], detail: Record<string, unknown> = {}) {
    journeyBackend({ me: WANG, reviews, detail })
    start(`/journeys/${JID}`)
    await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
    await userEvent.click(await mustAction('審核紀錄'))
    await screen.findByRole('heading', { level: 1, name: /審核紀錄/ })
    await waitFor(() => expect(document.querySelector('ol.timeline li')).toBeTruthy())
    return [...document.querySelectorAll('ol.timeline li')].map((li) => text(li))
  }

  it('有交易通知的那一筆多一行：名稱與新標的／換過內容；沒改的只寫名稱', async () => {
    const [row] = await openHistory([rec('r1', { transactional_nodes: THREE(), reason: '可以' })])
    expect(row).toContain('交易通知')
    expect(row).toContain('付款完成通知（新標的）')
    expect(row).toContain('出貨通知（換過內容）')
    expect(row).toContain('驗證碼')
    expect(row).not.toContain('驗證碼（')
    expect(row).toContain('可以')
  })

  it('管理金鑰直接建立的版本也顯示', async () => {
    const [row] = await openHistory([
      rec('r1', { submitted_by: null, decided_by: null, revision: null, note: null, reason: '管理金鑰建立', transactional_nodes: [txn('s', '驗證碼', 'NEW')] }),
    ])
    expect(row).toContain('管理金鑰')
    expect(row).toMatch(/交易通知.*驗證碼（新標的）/)
  })

  it.each([['送審中', 'PENDING'], ['退回', 'REJECTED'], ['撤回', 'WITHDRAWN']])('%s的紀錄也看得到當次的清單', async (_t, status) => {
    const [row] = await openHistory([rec('r1', { status, version: null, transactional_nodes: [txn('s', '到貨通知', 'NEW')] })])
    expect(row).toMatch(/交易通知.*到貨通知/)
  })

  it('[] 與沒有欄位：不加這一行、不說沒有；各筆清單不串到別筆；停止那一列沒有', async () => {
    const rows = await openHistory(
      [
        rec('r3', { transactional_nodes: [txn('s', '到貨通知', 'NEW')] }),
        rec('r2', { transactional_nodes: [], version: 2 }),
        rec('r1', { version: 1 }),
      ],
      { status: 'ABORTED', stopped_at: '2026-11-08T03:00:00Z', stopped_by: REF_WANG, stop_reason: '活動結束' },
    )
    expect(rows).toHaveLength(4)
    expect(rows[0]).not.toContain('交易通知')
    expect(rows[1]).toMatch(/交易通知.*到貨通知/)
    expect(rows[2]).not.toContain('交易通知')
    expect(rows[3]).not.toContain('交易通知')
  })
})
