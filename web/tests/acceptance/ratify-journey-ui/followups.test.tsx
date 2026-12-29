// @vitest-environment jsdom
/**
 * 1.1「其他待辦」①：canvas-message-type-ui 審查建議 2 的 5 處（現在行為正確，補上測試鎖住）；
 * ②：A 旅程晚到的放行成功不可蓋掉 B 旅程頁的提示。
 */
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  J2, JID, RELEASE_TITLE, WANG, cleanup, deferred, dlg, findDialog, flashWith, hold, holdWorld, journeyBackend, journeyDetail,
  journeyVersion, json, mustAction, problem, resetEnv, resolved, screen, second, start, submitRelease, teardown, text, userEvent, waitFor,
} from '../entry-hold-ui/fixtures'
import { COUNTS_PATH, audNode, journey, queryTimeout } from '../canvas-audience-ui/fixtures'
import { API, REVIEW_PATH, review } from '../journey-review-ui/fixtures'
import { THREE } from '../canvas-message-type-ui/fixtures'
import { loopEnrollment, openTrace, traceEntry } from '../trace-branch-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

/** 送審時上線的是 v2，現在上線的是 v3；清單全部沒改 */
function movedBackend() {
  const rv = review({ base_version: 2, transactional_nodes: THREE().map((n) => ({ ...n, change: 'UNCHANGED' })) })
  journeyBackend({
    me: WANG, kind: 'pending',
    draft: { journey_id: JID, revision: 4, definition: journey(audNode()), layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: rv },
    routes: {
      [`GET ${API}/versions/2`]: () => json(journeyVersion(2, '等 3 天')),
      [`GET ${COUNTS_PATH}`]: () => json({ items: [], cancelled_holds: [], as_of: '2026-11-07T03:00:00Z' }),
    },
  })
}
const MOVED = '跟送審時的 v2 相同；現在上線的是 v3，沒有跟它比過。'

describe('① 審核頁與核准對話框的版本', () => {
  it('審核頁：清單拿到上線版本與比對版本', async () => {
    movedBackend()
    start(REVIEW_PATH)
    await waitFor(() => expect(text()).toContain(MOVED))
  })
  it('審核頁：「核准前上線的仍是」寫目前上線的版本', async () => {
    movedBackend()
    start(REVIEW_PATH)
    await waitFor(() => expect(text()).toContain('核准前上線的仍是 v3。'))
  })
  it('核准對話框：清單拿到比對版本', async () => {
    movedBackend()
    start(`/journeys/${JID}`)
    await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
    await userEvent.click(await mustAction('核准並發佈'))
    await findDialog(/核准並發佈/)
    await waitFor(() => expect(text(dlg())).toContain(MOVED))
  })
})

describe('① 草稿拿掉受眾入口、人數算太久：等待放行的兩句', () => {
  const HELD = '這個旅程還有客戶在等待放行，如果這次改了入口，他們也不會進入。'
  const UNKNOWN = '如果這個旅程有客戶在等待放行，而這次改了入口，他們也不會進入。'
  it.each([['有', HELD], ['不知道', UNKNOWN]])('等待%s', async (kind, want) => {
    let failing = false
    const d = journey(audNode())
    d.nodes = d.nodes.filter((n) => n.id !== 'aud_1')
    d.nodes[0].outputs = { next: 'wait_1' }
    const detail = journeyDetail({ journey_id: JID, has_entry_hold: kind === '有', review_status: 'PENDING', latest_review: review() })
    journeyBackend({
      me: WANG, kind: 'pending',
      draft: { journey_id: JID, revision: 4, definition: d, layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: review() },
      routes: {
        ...holdWorld(kind === '有' ? [hold()] : []).routes,
        [`GET ${API}`]: () => (failing ? problem(500, 'INTERNAL_ERROR') : json(detail)),
        [`GET ${COUNTS_PATH}`]: queryTimeout,
      },
    })
    start(`/journeys/${JID}`)
    await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
    const button = await mustAction('核准並發佈')
    failing = kind === '不知道'
    await userEvent.click(button)
    await findDialog(/核准並發佈/)
    await waitFor(() => expect(text(dlg())).toContain(`算太久，現在沒有人數${want}`), { timeout: 10000 })
  })
})

describe('① 有送出、有取消、紀錄不齊：取消那句後面接補句', () => {
  it('旅程進度摘要卡', async () => {
    const send = (seq: number) => traceEntry(seq, 'send_normal', 'SendMessageNode', '一般提醒', { out_port: 'sent' })
    const record = (trace_seq: number, over: Record<string, unknown>) => ({
      trace_seq, node_id: 'send_normal', node_name: '一般提醒', template_id: 't', channel_id: 'mock_default', idempotency_key: `k${trace_seq}`,
      message_type: 'MARKETING', attempted_at: '2026-10-18T02:00:00Z', skip_reason: null, cancel_reason: null, ...over,
    })
    openTrace(
      loopEnrollment({
        status: 'COMPLETED', current_node_id: null, trace: [send(1), send(2), send(3)], delivery_history_next_cursor: null,
        delivery_history: [record(2, { status: 'CANCELLED', cancel_reason: 'JOURNEY_STOPPED' }), record(1, { status: 'SENT' })],
      }),
    )
    await waitFor(() => expect(text()).toMatch(/另有 1 則[^。]*取消、沒有送出。另有 1 則/))
  })
})

describe('② 放行的結果晚到', () => {
  const go = (path: string) =>
    act(() => {
      window.history.pushState(null, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

  it('A 旅程的成功晚到，B 旅程頁的提示還在', async () => {
    const gate = deferred<Response>()
    let held = true
    const w = holdWorld([hold(), second()])
    const OTHER = `/api/v1/journeys/${J2}`
    journeyBackend({
      me: WANG, detail: { has_entry_hold: true },
      routes: {
        ...w.routes,
        [`POST /api/v1/entry-holds/${hold().hold_id}/release`]: () => gate.promise.then((r) => { held = false; return r }),
        [`GET ${OTHER}`]: () => json(journeyDetail({ journey_id: J2, name: '生日月專屬優惠', has_entry_hold: true })),
        [`GET ${OTHER}/versions/3`]: () => json(journeyVersion(3, '等 3 天', { journey_id: J2 })),
      },
    })
    start(`/journeys/${JID}`)
    await userEvent.click(await screen.findByRole('button', { name: /^放行/ }))
    await findDialog(RELEASE_TITLE)
    await submitRelease()

    go(`/journeys/${J2}`)
    await screen.findByRole('heading', { level: 1, name: /生日月專屬優惠/ })
    await userEvent.click(await screen.findByRole('button', { name: /^放行/ }))
    await findDialog(RELEASE_TITLE)
    await submitRelease('903')
    await flashWith('已放行 903 人')

    expect(held).toBe(true)
    await act(async () => {
      gate.resolve(json(resolved('RELEASED')))
      await new Promise((r) => setTimeout(r, 100))
    })
    expect(held).toBe(false)
    expect(text()).toContain('已放行 903 人')
    expect(text()).not.toContain('已放行 12,480 人')
  })
})
