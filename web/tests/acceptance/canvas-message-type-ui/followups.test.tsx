// @vitest-environment jsdom
/** 驗收條件 7：entry-hold-ui 審查建議 3（導覽數字）、4（讀旅程／草稿失敗仍說明）、5（放行提示換頁不再出現）。 */
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  J2, JID, RELEASE_TITLE, WANG, cleanup, dlg, findDialog, flashWith, hold, holdWorld, holdsLink, journeyBackend,
  journeyDetail, journeyVersion, json, mustAction, problem, resetEnv, screen, start, submitRelease, teardown, text, userEvent, waitFor, within,
} from '../entry-hold-ui/fixtures'
import { COUNTS_PATH, DRAFT_PATH, audNode, audienceRoutes, eventNode, journey } from '../canvas-audience-ui/fixtures'
import { editorBackend, openEditor } from '../journey-canvas-ui/fixtures'
import { API, RID, review } from '../journey-review-ui/fixtures'
import { openSubmit } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const MAYBE = '他們也不會進入'

describe('建議 3：停止、核准後導覽的待處理數跟著更新', () => {
  function world() {
    let set: (o: Record<string, unknown>) => void = () => {}
    const w = holdWorld([hold()])
    const cancel = () => { w.patch(hold().hold_id, { status: 'CANCELLED' }); set({ has_entry_hold: false }) }
    return { w, cancel, bind: (s: typeof set) => { set = s } }
  }
  const linkText = () => text(holdsLink())

  it('旅程頁停止旅程', async () => {
    const h = world()
    const b = journeyBackend({
      me: WANG, detail: { has_entry_hold: true },
      routes: {
        ...h.w.routes,
        [`POST ${API}/stop`]: () => { h.cancel(); return json(journeyDetail({ status: 'ABORTED', stopped_at: '2026-11-07T03:00:00Z', stop_reason: 'x', stopped_by: null })) },
      },
    })
    h.bind(b.setDetail)
    start(`/journeys/${JID}`)
    await waitFor(() => expect(linkText()).toContain('1'))
    await userEvent.click(await mustAction('停止旅程'))
    await findDialog(/停止「棄單挽回」/)
    const boxes = within(dlg()).getAllByRole('textbox')
    await userEvent.type(boxes[0], '活動結束')
    await userEvent.type(boxes[1], '棄單挽回')
    await userEvent.click(within(dlg()).getByRole('button', { name: '停止旅程' }))
    await waitFor(() => expect(linkText()).not.toContain('1'))
  })

  it('旅程頁核准（不換頁）', async () => {
    const h = world()
    const b = journeyBackend({
      me: WANG, kind: 'pending', detail: { has_entry_hold: true },
      routes: {
        ...h.w.routes,
        [`POST ${API}/reviews/${RID}/approve`]: () => { h.cancel(); b.setDetail({ review_status: null, latest_review: null }); return json(review({ status: 'APPROVED', version: 4 })) },
      },
    })
    h.bind(b.setDetail)
    start(`/journeys/${JID}`)
    await waitFor(() => expect(linkText()).toContain('1'))
    await userEvent.click(await mustAction('核准並發佈'))
    await findDialog(/核准並發佈/)
    await userEvent.click(within(dlg()).getByRole('button', { name: '核准並發佈' }))
    await waitFor(() => expect(linkText()).not.toContain('1'))
  })
})

describe('建議 4：讀旅程／草稿失敗時仍說明', () => {
  it('送審對話框：開頁後才開始暫停、入口已拿掉、重讀旅程失敗，仍查人數並列出會取消的人', async () => {
    let reads = 0
    const ed = editorBackend({
      def: journey(eventNode()),
      routes: {
        ...audienceRoutes(),
        [`GET /api/v1/journeys/${JID}`]: () =>
          ++reads === 1 ? json(journeyDetail({ journey_id: JID, has_draft: true, has_entry_hold: false })) : problem(500, 'INTERNAL_ERROR'),
        [`GET ${API}/versions/3`]: () => json(journeyVersion(3, '等 3 天', { nodes: journey(audNode()).nodes })),
        [`GET ${COUNTS_PATH}`]: () => json({ items: [], cancelled_holds: [{ node_id: 'aud_1', waiting_count: 4321 }], as_of: '2026-12-26T02:00:00Z' }),
      },
    })
    await openEditor()
    await openSubmit()
    await waitFor(() => expect(text(dlg())).toContain('4,321'), { timeout: 8000 })
    expect(text(dlg())).toContain('不會進入')
    expect(ed.api.calls.some((c) => c.path === `${DRAFT_PATH}/audience-counts`)).toBe(true)
  })

  async function approveDraftFails(has_entry_hold: boolean) {
    journeyBackend({
      me: WANG, kind: 'pending', detail: { has_entry_hold },
      routes: { ...holdWorld(has_entry_hold ? [hold()] : []).routes, [`GET ${API}/draft`]: () => problem(500, 'INTERNAL_ERROR') },
    })
    start(`/journeys/${JID}`)
    await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
    await userEvent.click(await mustAction('核准並發佈'))
    await findDialog(/核准並發佈/)
    await waitFor(() => expect(text(dlg())).toContain('查不到人數'), { timeout: 8000 })
  }
  it('核准對話框讀草稿失敗、有暫停：補「他們也不會進入」', async () => {
    await approveDraftFails(true)
    expect(text(dlg())).toContain(MAYBE)
    expect(text(dlg())).toContain('等待放行')

    // 沒有暫停就不寫
    cleanup()
    teardown()
    resetEnv()
    await approveDraftFails(false)
    expect(text(dlg())).not.toContain(MAYBE)
  })
})

describe('建議 5：放行成功提示換頁後不再出現', () => {
  it('換到別的旅程頁再回來', async () => {
    let set: (o: Record<string, unknown>) => void = () => {}
    const w = holdWorld([hold()], () => set({ has_entry_hold: false }))
    const OTHER = `/api/v1/journeys/${J2}`
    const b = journeyBackend({
      me: WANG, detail: { has_entry_hold: true },
      routes: {
        ...w.routes,
        [`GET ${OTHER}`]: () => json(journeyDetail({ journey_id: J2, name: '生日月專屬優惠' })),
        [`GET ${OTHER}/versions/3`]: () => json(journeyVersion(3, '等 3 天', { journey_id: J2 })),
      },
    })
    set = b.setDetail
    start(`/journeys/${JID}`)
    await userEvent.click(await screen.findByRole('button', { name: /^放行/ }))
    await findDialog(RELEASE_TITLE)
    await submitRelease()
    await flashWith('已放行 12,480 人')
    act(() => {
      window.history.pushState(null, '', `/journeys/${J2}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await screen.findByRole('heading', { level: 1, name: /生日月專屬優惠/ })
    act(() => window.history.back())
    await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
    await new Promise((r) => setTimeout(r, 100))
    expect(text()).not.toContain('已放行 12,480 人')
  })
})
