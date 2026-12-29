// @vitest-environment jsdom
/**
 * A9-1～A9-3：發佈前人數。入口會不會取消 × 旅程有等待、沒有、不知道 × 0 人、有人 × 一個、兩個入口，
 * 送審、核准、審核頁、面板預覽。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COUNTS_PATH, NAME, SEG, audNode, audienceRoutes, cleanup, computing, countItem, expectedFailure, expectedItem, flat, journey, json,
  open, openEditor, openNode, problem, queryTimeout, resetEnv, screen, teardown, userEvent, waitFor, within,
  type Action, type Def, type Hold,
} from './fixtures'
import { JID, journeyDetail, start } from '../journey-canvas-ui/fixtures'
import { API, REVIEW_PATH, WANG, brief, journeyBackend, mustAction, review } from '../journey-review-ui/fixtures'
import { hold as holdRow, holdWorld } from '../entry-hold-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const ENTRY = [
  { node: 'aud_1', segment: SEG.value, name: NAME.value },
  { node: 'aud_2', segment: SEG.birthday, name: NAME.birthday },
]
const draftDef = (entries: number): Def => {
  const d = journey(audNode())
  if (entries === 2) {
    d.nodes[0].outputs = { next: ['aud_1', 'aud_2'] }
    d.nodes.push(audNode({ segment_id: SEG.birthday }, '進入壽星', 'aud_2'))
  }
  return d
}
interface Case { hold: Hold; cancelled: boolean; count: number; entries: number }
const matrix = (holds: Hold[], counts = [1248, 0]): Case[] =>
  holds.flatMap((hold) =>
    [false, true].flatMap((cancelled) => counts.flatMap((count) => [1, 2].map((entries) => ({ hold, cancelled, count, entries })))),
  )
const title = (c: Case) => `等待${c.hold}・第一個入口${c.cancelled ? '會' : '不會'}取消・${c.count} 人・${c.entries} 個入口`

/** 取消的只有第一個入口 */
const countsOf = (c: Case) => () =>
  json({
    items: ENTRY.slice(0, c.entries).map((e, i) => countItem(e.node, e.segment, e.name, c.count && c.count + i)),
    cancelled_holds: c.cancelled ? [{ node_id: 'aud_1', waiting_count: 77 }] : [],
    as_of: '2026-12-20T02:00:00Z',
  })
const itemsOf = (c: Case, publish = true) =>
  ENTRY.slice(0, c.entries).map((e, i) =>
    expectedItem({ count: c.count && c.count + i, name: e.name, entries: c.entries, cancelled: c.cancelled && i === 0, hold: c.hold, publish }),
  )
async function expectItems(scope: () => Element, c: Case) {
  const want = itemsOf(c)
  await waitFor(() => {
    for (const w of want) expect(flat(scope())).toContain(w)
  })
}

/** 送審對話框；hold = 不知道：開頁後讀旅程失敗 */
async function openSubmit(hold: Hold, counts: () => Response | Promise<Response>, entries: number) {
  let failing = false
  open(draftDef(entries), {
    routes: {
      [`GET /api/v1/journeys/${JID}`]: () =>
        failing ? problem(500, 'INTERNAL_ERROR') : json(journeyDetail({ journey_id: JID, has_draft: true, has_entry_hold: hold === '有' })),
      [`GET ${API}/versions/3`]: () => json({ journey_id: JID, version: 3, nodes: [], audiences: [] }),
      [`GET ${COUNTS_PATH}`]: counts,
    },
  })
  await openEditor()
  await screen.findByRole('button', { name: '送審' })
  failing = hold === '不知道'
  await userEvent.click(screen.getByRole('button', { name: '送審' }))
  return screen.findByRole('dialog', { name: /送審/ })
}

const pendingDraft = (entries: number) => ({
  journey_id: JID, revision: 4, definition: draftDef(entries), layout: null,
  updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: review(),
})
interface Backend { hold: Hold; entries: number; counts: () => Response | Promise<Response>; draftFails?: boolean }
function reviewBackend(o: Backend) {
  let failing = false
  const detail = journeyDetail({
    journey_id: JID, has_draft: true, review_status: 'PENDING', latest_review: brief(review()), has_entry_hold: o.hold === '有',
  })
  journeyBackend({
    me: WANG, kind: 'pending', draft: pendingDraft(o.entries),
    routes: {
      ...holdWorld(o.hold === '有' ? [holdRow()] : []).routes,
      ...audienceRoutes(),
      [`GET ${API}`]: () => (failing ? problem(500, 'INTERNAL_ERROR') : json(detail)),
      [`GET ${COUNTS_PATH}`]: o.counts,
      ...(o.draftFails && { [`GET ${API}/draft`]: () => problem(500, 'INTERNAL_ERROR') }),
    },
  })
  return () => { failing = o.hold === '不知道' }
}
async function openApprove(o: Backend) {
  const arm = reviewBackend(o)
  start(`/journeys/${JID}`)
  await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
  const button = await mustAction('核准並發佈')
  arm()
  await userEvent.click(button)
  return screen.findByRole('dialog', { name: /核准並發佈/ })
}
async function openReviewPage(o: Backend) {
  reviewBackend(o)
  start(REVIEW_PATH)
  await screen.findByRole('heading', { level: 1, name: /審核/ })
  return () => document.querySelector('main')!
}

describe('A9-1 送審對話框', () => {
  it.each(matrix(['有', '沒有', '不知道']).map((c) => [title(c), c] as const))('%s', async (_t, c) => {
    const dlg = await openSubmit(c.hold, countsOf(c), c.entries)
    await expectItems(() => dlg, c)
  })
})

describe('A9-1 核准對話框（旅程頁）', () => {
  it.each(matrix(['有', '沒有', '不知道'], [1248]).map((c) => [title(c), c] as const))('%s', async (_t, c) => {
    const dlg = await openApprove({ hold: c.hold, entries: c.entries, counts: countsOf(c) })
    await expectItems(() => dlg, c)
  })
})

describe('A9-1 審核頁', () => {
  it.each(matrix(['有', '沒有'], [1248]).map((c) => [title(c), c] as const))('%s', async (_t, c) => {
    const main = await openReviewPage({ hold: c.hold, entries: c.entries, counts: countsOf(c) })
    await expectItems(main, c)
  })
})

describe('面板裡的預覽：原句不變（有客戶在等待也一樣）', () => {
  it.each([[1248], [0]])('%i 人', async (count) => {
    const c: Case = { hold: '有', cancelled: false, count, entries: 1 }
    open(draftDef(1), {
      routes: {
        [`GET /api/v1/journeys/${JID}`]: () => json(journeyDetail({ journey_id: JID, has_draft: true, has_entry_hold: true })),
        [`GET ${COUNTS_PATH}`]: countsOf(c),
      },
    })
    const panel = await openNode('進入沉睡客戶')
    await waitFor(() => expect(flat(panel)).toContain(itemsOf(c, false)[0]))
  })
})

const hang = () => new Promise<Response>(() => {})
describe('A9-2 計算中：不寫「這些人不會進入」', () => {
  const expectComputing = async (scope: () => Element, entries: number) => {
    const names = ENTRY.slice(0, entries).map((e) => e.name)
    await waitFor(() => expect(flat(scope())).toContain(computing(names)))
    expect(flat(scope())).not.toContain('這些人不會進入')
  }
  it.each([1, 2])('送審：%i 個入口', async (entries) => {
    const dlg = await openSubmit('沒有', hang, entries)
    await expectComputing(() => dlg, entries)
  })
  it.each([1, 2])('核准：%i 個入口', async (entries) => {
    const dlg = await openApprove({ hold: '有', entries, counts: hang })
    await expectComputing(() => dlg, entries)
  })
  it.each([1, 2])('審核頁：%i 個入口', async (entries) => {
    const main = await openReviewPage({ hold: '沒有', entries, counts: hang })
    await expectComputing(main, entries)
  })
  it('面板預覽', async () => {
    open(draftDef(1), { routes: { [`GET ${COUNTS_PATH}`]: hang } })
    const panel = await openNode('進入沉睡客戶')
    await expectComputing(() => panel, 1)
  })
})

describe('A9-3 算不出來', () => {
  const ERRORS = [['算太久', true, queryTimeout], ['其他失敗', false, () => problem(500, 'INTERNAL_ERROR')]] as const
  const cases = (holds: Hold[]) => holds.flatMap((hold) => ERRORS.flatMap(([label, timeout, route]) => [1, 2].map((entries) => [hold, label, entries, timeout, route] as const)))
  const expectFailure = async (scope: () => Element, o: { timeout: boolean; action: Action; entries: number; hold: Hold }) => {
    const names = ENTRY.slice(0, o.entries).map((e) => e.name)
    const want = expectedFailure({ ...o, names, publish: true })
    await waitFor(() => expect(flat(scope())).toContain(want), { timeout: 10000 })
  }

  it.each(cases(['有', '沒有', '不知道']))('送審：等待%s・%s・%i 個入口', async (hold, _l, entries, timeout, route) => {
    const dlg = await openSubmit(hold, route, entries)
    await expectFailure(() => dlg, { timeout, action: '發佈', entries, hold })
  })
  it.each(cases(['有', '沒有', '不知道']))('核准：等待%s・%s・%i 個入口', async (hold, _l, entries, timeout, route) => {
    const dlg = await openApprove({ hold, entries, counts: route })
    await expectFailure(() => dlg, { timeout, action: '核准', entries, hold })
  })
  it.each(cases(['有', '沒有']))('審核頁：等待%s・%s・%i 個入口', async (hold, _l, entries, timeout, route) => {
    const main = await openReviewPage({ hold, entries, counts: route })
    await expectFailure(main, { timeout, action: '核准', entries, hold })
  })

  it('面板預覽算太久：原句不變', async () => {
    open(draftDef(1), {
      routes: {
        [`GET /api/v1/journeys/${JID}`]: () => json(journeyDetail({ journey_id: JID, has_draft: true, has_entry_hold: true })),
        [`GET ${COUNTS_PATH}`]: queryTimeout,
      },
    })
    const panel = await openNode('進入沉睡客戶')
    const want = expectedFailure({ timeout: true, action: '發佈', names: [NAME.value], hold: '有', publish: false })
    await waitFor(() => expect(flat(panel)).toContain(want), { timeout: 10000 })
  })

  it.each([['有', true], ['沒有', false]] as const)('核准對話框讀不到草稿、等待%s', async (_l, held) => {
    const dlg = await openApprove({ hold: held ? '有' : '沒有', entries: 1, counts: hang, draftFails: true })
    const want = held
      ? '現在查不到人數核准時已經在受眾裡的人，不會因為這次發佈進入。這個旅程還有客戶在等待放行，如果這次改了入口，他們也不會進入。'
      : '現在查不到人數核准時已經在受眾裡的人，一樣不會進入。'
    await waitFor(() => expect(flat(dlg)).toContain(want), { timeout: 10000 })
    expect(within(dlg).getByRole('button', { name: '再算一次' })).toBeTruthy()
  })
})

