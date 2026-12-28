// @vitest-environment jsdom
/** entry-hold-ui 驗收條件 6：送審、核准對話框與審核頁列出會取消的等待人數與受眾名稱（journeys.md §4.3 cancelled_holds）。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AMY, JID, WANG, cleanup, deferred, dlg, expectNoIds, findDialog, hasControl, holdCalls, journeyBackend, journeyDetail,
  journeyVersion, json, main, mustAction, problem, resetEnv, screen, start, teardown, text, userEvent, waitFor, within,
} from './fixtures'
import type { Routes } from './fixtures'
import {
  COUNTS_PATH, DRAFT_PATH, NAME, SEG, audNode, audienceRoutes, countItem, eventNode, journey, openNode, queryTimeout,
} from '../canvas-audience-ui/fixtures'
import type { Def } from '../canvas-audience-ui/fixtures'
import { editorBackend, openEditor } from '../journey-canvas-ui/fixtures'
import { API, REVIEW_PATH, RID, review } from '../journey-review-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const LOST = '正在等待放行，發佈後會取消、不會進入'
const KEPT = '等待放行的客戶會保留'
const MAYBE = '如果這次改了入口，他們也不會進入'

const two = (): Def => {
  const d = journey(audNode())
  d.nodes[0].outputs = { next: ['aud_1', 'aud_2'] }
  d.nodes.push(audNode({ segment_id: SEG.birthday }, '進入壽星', 'aud_2'))
  return d
}
/** 上線中的 v3 */
const published = (def: Def = journey(audNode())) => () =>
  json(journeyVersion(3, '等 3 天', {
    nodes: def.nodes,
    audiences: [
      { segment_id: SEG.value, name: NAME.value, version: 3 },
      { segment_id: SEG.birthday, name: NAME.birthday, version: 4 },
    ],
  }))
const counted = (cancelled: [string, number][], items: ReturnType<typeof countItem>[] = []) => () =>
  json({ items, cancelled_holds: cancelled.map(([node_id, waiting_count]) => ({ node_id, waiting_count })), as_of: '2026-12-26T02:00:00Z' })
const removed = () => journey(eventNode())
const changed = () => journey(audNode({ segment_id: SEG.vip }))

describe('送審對話框', () => {
  async function openSubmit(def: Def, opts: { me?: typeof WANG; hold?: boolean; counts?: () => Response | Promise<Response>; routes?: Routes; pub?: Def } = {}) {
    const ed = editorBackend({
      def, me: opts.me ?? AMY, detail: { has_entry_hold: opts.hold ?? true },
      routes: {
        ...audienceRoutes(),
        [`GET ${API}/versions/3`]: published(opts.pub),
        [`GET ${COUNTS_PATH}`]: opts.counts ?? counted([['aud_1', 12480]]),
        [`POST ${DRAFT_PATH}/submit`]: () => json({ ...review(), revision: 4 }, 201),
        ...opts.routes,
      },
    })
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '送審' }))
    await findDialog(/送審/)
    return ed
  }
  async function submit(ed: Awaited<ReturnType<typeof openSubmit>>) {
    await userEvent.click(within(dlg()).getByRole('button', { name: '送審' }))
    await waitFor(() => expect(ed.api.calls.filter((c) => c.path === `${DRAFT_PATH}/submit`)).toHaveLength(1))
  }

  it('改了入口的受眾：人數、受眾名稱取自上線版本；編輯者請管理員先放行、沒有連結', async () => {
    const ed = await openSubmit(changed(), { counts: counted([['aud_1', 12480]], [countItem('aud_1', SEG.vip, NAME.vip, 12907)]) })
    await waitFor(() => expect(text(dlg())).toContain(LOST), { timeout: 8000 })
    await waitFor(() => expect(text(dlg())).toContain(NAME.value))
    const t = text(dlg())
    expect(t).toContain('12,480 人')
    expect(t).toContain('12,907 人')
    expect(t).toContain('這次改了這個入口')
    expect(t).toContain('請管理員先放行')
    expect(t).not.toContain(KEPT)
    expect(t.indexOf('12,907')).toBeLessThan(t.indexOf('12,480'))
    expect(hasControl(/先去處理/, dlg())).toBe(false)
    expect(holdCalls(ed.api)).toEqual([])
    expectNoIds()
    await submit(ed)
  })

  it('草稿拿掉受眾入口（只剩事件入口）：照樣查、看得到誰會被取消', async () => {
    const ed = await openSubmit(removed())
    await waitFor(() => expect(text(dlg())).toContain(LOST), { timeout: 8000 })
    await waitFor(() => expect(text(dlg())).toContain(NAME.value))
    expect(text(dlg())).toContain('12,480 人')
    expect(text(dlg())).toContain('這次移除了這個入口')
    await submit(ed)
  })

  it('開頁之後才開始暫停：開對話框時照樣看得到', async () => {
    let holding = false
    const ed = editorBackend({
      def: removed(),
      routes: {
        ...audienceRoutes(),
        [`GET ${API}`]: () => json(journeyDetail({ has_draft: true, has_entry_hold: holding })),
        [`GET ${API}/versions/3`]: published(),
        [`GET ${COUNTS_PATH}`]: counted([['aud_1', 12480]]),
      },
    })
    await openEditor()
    await waitFor(() => expect(ed.api.calls.some((c) => c.path === API)).toBe(true))
    holding = true
    await userEvent.click(await screen.findByRole('button', { name: '送審' }))
    await findDialog(/送審/)
    await waitFor(() => expect(text(dlg())).toContain('12,480 人'), { timeout: 8000 })
  })

  it('管理員：「先去處理這批客戶」到只看這個旅程的等待放行頁', async () => {
    await openSubmit(removed(), { me: WANG })
    await waitFor(() => expect(hasControl('先去處理這批客戶', dlg())).toBe(true), { timeout: 8000 })
    await userEvent.click(within(dlg()).getByText('先去處理這批客戶'))
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe(`/entry-holds?journey_id=${JID}`))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('兩個入口都取消：一個入口一塊；「先去處理這些客戶」只有一個', async () => {
    await openSubmit(removed(), { me: WANG, pub: two(), counts: counted([['aud_1', 12480], ['aud_2', 903]]) })
    await waitFor(() => expect(text(dlg())).toContain('903 人'), { timeout: 8000 })
    await waitFor(() => expect(text(dlg())).toContain(NAME.birthday))
    expect(text(dlg())).toContain('12,480 人')
    expect(text(dlg()).split(LOST)).toHaveLength(3)
    expect(within(dlg()).getAllByText(/先去處理/).map((e) => e.textContent?.trim())).toEqual(['先去處理這些客戶'])
  })

  it('有人在等但不會取消：寫「等待放行的客戶會保留」', async () => {
    const ed = await openSubmit(journey(audNode()), { counts: counted([], [countItem('aud_1', SEG.value, NAME.value, 12907)]) })
    await waitFor(() => expect(text(dlg())).toContain(KEPT), { timeout: 8000 })
    expect(text(dlg())).not.toContain(LOST)
    await submit(ed)
  })

  it('沒有等待放行的旅程：不提保留或取消', async () => {
    await openSubmit(journey(audNode()), { hold: false, counts: counted([], [countItem('aud_1', SEG.value, NAME.value, 8)]) })
    await waitFor(() => expect(text(dlg())).toContain('8 人'), { timeout: 8000 })
    expect(text(dlg())).not.toMatch(/等待放行/)
  })

  it.each([
    ['有受眾入口', () => journey(audNode())],
    ['拿掉了受眾入口', removed],
  ])('%s，算不出來（503）：多一句「他們也不會進入」，仍可送審', async (_t, def) => {
    const ed = await openSubmit(def(), { counts: queryTimeout })
    await waitFor(() => expect(text(dlg())).toContain(MAYBE), { timeout: 8000 })
    expect(text(dlg())).toContain('算太久')
    expect(within(dlg()).getByRole('button', { name: '再算一次' })).toBeTruthy()
    await submit(ed)
  })

  it('沒有人在等時的 503：不多那一句', async () => {
    await openSubmit(journey(audNode()), { hold: false, counts: queryTimeout })
    await waitFor(() => expect(text(dlg())).toContain('算太久'), { timeout: 8000 })
    expect(text(dlg())).not.toContain('等待放行')
  })

  it('只有事件入口、沒有人在等：不查人數', async () => {
    const ed = await openSubmit(removed(), { hold: false })
    await new Promise((r) => setTimeout(r, 200))
    expect(ed.api.calls.filter((c) => c.path === COUNTS_PATH)).toEqual([])
    expect(text(dlg())).not.toMatch(/等待放行|不會進入/)
  })

  it('節點面板的人數預覽只顯示已在受眾裡的人，不顯示會取消的人', async () => {
    editorBackend({
      def: journey(audNode()), detail: { has_entry_hold: true },
      routes: {
        ...audienceRoutes(),
        [`GET ${API}/versions/3`]: published(),
        [`GET ${COUNTS_PATH}`]: counted([['aud_1', 12480]], [countItem('aud_1', SEG.value, NAME.value, 12907)]),
      },
    })
    await openNode('進入沉睡客戶')
    await waitFor(() => expect(main()).toContain('12,907 人'), { timeout: 8000 })
    expect(main()).not.toContain('12,480')
    expect(main()).not.toContain(LOST)
  })
})

/** 審核中的旅程（管理員看別人送的） */
function pending(def: Def, opts: { me?: typeof WANG; hold?: boolean; counts?: () => Response | Promise<Response>; routes?: Routes } = {}) {
  return journeyBackend({
    me: opts.me ?? WANG, kind: 'pending', detail: { has_entry_hold: opts.hold ?? true },
    draft: { journey_id: JID, revision: 4, definition: def, layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: review() },
    routes: {
      ...audienceRoutes(),
      [`GET ${API}/versions/3`]: published(),
      [`GET ${COUNTS_PATH}`]: opts.counts ?? counted([['aud_1', 12480]]),
      ...opts.routes,
    },
  })
}
const openPath = async (path: string) => {
  start(path)
  await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
}
const openApprove = async (path: string) => {
  await openPath(path)
  await userEvent.click(await mustAction('核准並發佈'))
  await findDialog(/核准並發佈/)
}
const approvals = (b: ReturnType<typeof pending>) => b.api.calls.filter((c) => c.path === `${API}/reviews/${RID}/approve`)
const approve = async (b: ReturnType<typeof pending>) => {
  await userEvent.click(within(dlg()).getByRole('button', { name: '核准並發佈' }))
  await waitFor(() => expect(approvals(b)).toHaveLength(1))
}
const PATHS = [['審核頁', REVIEW_PATH], ['旅程頁', `/journeys/${JID}`]] as const

describe('核准對話框', () => {
  it.each(PATHS)('%s開：草稿拿掉受眾入口也看得到人數與受眾名稱，仍可核准', async (_t, path) => {
    const b = pending(removed())
    await openApprove(path)
    await waitFor(() => expect(text(dlg())).toContain(LOST), { timeout: 8000 })
    await waitFor(() => expect(text(dlg())).toContain(NAME.value))
    expect(text(dlg())).toContain('12,480 人')
    expect(text(dlg())).toContain('這次移除了這個入口')
    expectNoIds()
    await approve(b)
  })

  it('「先去處理這批客戶」關閉對話框、不核准', async () => {
    const b = pending(changed())
    await openApprove(`/journeys/${JID}`)
    await waitFor(() => expect(hasControl('先去處理這批客戶', dlg())).toBe(true), { timeout: 8000 })
    await userEvent.click(within(dlg()).getByText('先去處理這批客戶'))
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe(`/entry-holds?journey_id=${JID}`))
    expect(approvals(b)).toEqual([])
  })

  it.each([
    ['計算中', () => new Promise<Response>(() => {}), '計算中'],
    ['503', queryTimeout, MAYBE],
  ] as const)('%s：仍可核准', async (_t, route, want) => {
    const b = pending(removed(), { counts: route })
    await openApprove(`/journeys/${JID}`)
    await waitFor(() => expect(text(dlg())).toContain(want), { timeout: 8000 })
    await approve(b)
  })

  it('讀草稿失敗：說明查不到人數、可再算一次', async () => {
    let fail = true
    const def = journey(audNode())
    pending(def, {
      counts: counted([], [countItem('aud_1', SEG.value, NAME.value, 77)]),
      routes: {
        [`GET ${API}/draft`]: () =>
          fail
            ? problem(500, 'INTERNAL_ERROR')
            : json({ journey_id: JID, revision: 4, definition: def, layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: review() }),
      },
    })
    await openApprove(`/journeys/${JID}`)
    await waitFor(() => expect(text(dlg())).toMatch(/查不到(目前的)?人數/), { timeout: 8000 })
    expect(off(within(dlg()).getByRole('button', { name: '核准並發佈' }))).toBe(false)
    fail = false
    await userEvent.click(within(dlg()).getByRole('button', { name: '再算一次' }))
    await waitFor(() => expect(text(dlg())).toContain('77 人'), { timeout: 8000 })
  })
})
const off = (el: Element) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true

describe('審核頁', () => {
  it('草稿拿掉受眾入口：看得到會取消的人，但不多出「誰會進入」', async () => {
    pending(removed())
    await openPath(REVIEW_PATH)
    await waitFor(() => expect(main()).toContain(LOST), { timeout: 8000 })
    await waitFor(() => expect(main()).toContain(NAME.value))
    expect(main()).toContain('12,480 人')
    expect(screen.queryByRole('heading', { name: '誰會進入' })).toBeNull()
  })

  it('改了入口：「誰會進入」照舊，另有取消的一塊', async () => {
    pending(changed())
    await openPath(REVIEW_PATH)
    await waitFor(() => expect(main()).toContain(LOST), { timeout: 8000 })
    expect(screen.getByRole('heading', { name: '誰會進入' })).toBeTruthy()
    expect(hasControl('先去處理這批客戶')).toBe(true)
  })

  it('編輯者：沒有「先去處理」，寫請管理員先放行；不打 /entry-holds', async () => {
    const b = pending(removed(), { me: AMY })
    await openPath(REVIEW_PATH)
    await waitFor(() => expect(main()).toContain(LOST), { timeout: 8000 })
    expect(main()).toContain('請管理員先放行')
    expect(hasControl(/先去處理/)).toBe(false)
    expect(holdCalls(b.api)).toEqual([])
  })

  it('算不出來：有等待時多一句', async () => {
    pending(removed(), { counts: queryTimeout })
    await openPath(REVIEW_PATH)
    await waitFor(() => expect(main()).toContain(MAYBE), { timeout: 8000 })
    expect(screen.queryByRole('heading', { name: '誰會進入' })).toBeNull()
  })

  it('只有事件入口、沒有人在等：不多「誰會進入」，也沒有等待放行的說明', async () => {
    const gate = deferred<Response>()
    pending(removed(), { hold: false, counts: () => gate.promise })
    await openPath(REVIEW_PATH)
    await screen.findByRole('table')
    expect(screen.queryByRole('heading', { name: '誰會進入' })).toBeNull()
    expect(main()).not.toMatch(/等待放行|不會進入|計算中/)
  })
})
