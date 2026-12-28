// @vitest-environment jsdom
/**
 * canvas-audience-ui：送審、核准對話框顯示「已經在受眾裡、不會進入」的人數（驗收條件 6；journeys.md §4.2「送審前人數」）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COUNTS_PATH, DRAFT_PATH, NAME, SEG, audNode, cleanup, countItem, counts, deferred, journey, json, open, openEditor, openNode,
  pickAudience, queryTimeout, resetEnv, screen, teardown, userEvent, waitFor, within, nodeButton, expectNoSegmentId,
} from './fixtures'
import { API, RID, WANG, journeyBackend, mustAction, callsTo, review } from '../journey-review-ui/fixtures'
import { REVIEW_PATH, JOURNEY_URL } from '../journey-review-ui/fixtures'
import { start } from '../journey-canvas-ui/fixtures'
import type { Def } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const WONT = /已經在(受眾|[「『][^」』]+[」』])裡，不會進入/
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ')
const one = (n: number) => counts([countItem('aud_1', SEG.value, NAME.value, n)])
const two = (): Def => {
  const d = journey(audNode())
  d.nodes[0].outputs = { next: ['aud_1', 'aud_2'] }
  d.nodes.push(audNode({ segment_id: SEG.birthday }, '進入壽星', 'aud_2'))
  return d
}
const submitted = () => json({ ...review({ base_version: null }), revision: 4 }, 201)

describe('送審對話框', () => {
  async function openSubmit(countsRoute: () => Response | Promise<Response>, d: Def = journey(audNode())) {
    const ed = open(d, { routes: { [`GET ${COUNTS_PATH}`]: countsRoute, [`POST ${DRAFT_PATH}/submit`]: submitted } })
    await openEditor()
    await waitFor(() => expect(nodeButton('進入沉睡客戶')).toBeTruthy())
    await userEvent.click(screen.getByRole('button', { name: '送審' }))
    return { ed, dlg: await screen.findByRole('dialog', { name: /送審/ }) }
  }
  async function confirm(ed: ReturnType<typeof open>, dlg: HTMLElement) {
    await userEvent.click(within(dlg).getByRole('button', { name: '送審' }))
    await waitFor(() => expect(ed.api.calls.filter((c) => c.path === `${DRAFT_PATH}/submit`).length).toBe(1))
  }

  it('有人已在受眾裡：「1,248 人」「已經在受眾裡，不會進入」', async () => {
    const { ed, dlg } = await openSubmit(() => one(1248))
    await waitFor(() => expect(text(dlg)).toContain('1,248 人'))
    expect(text(dlg)).toMatch(WONT)
    expect(text(dlg)).toContain('發佈之後才符合條件的人，才會開始走')
    expectNoSegmentId()
    await confirm(ed, dlg)
  })

  it('兩個受眾入口：一個入口一行、寫得出是哪個受眾', async () => {
    const { dlg } = await openSubmit(
      () => counts([countItem('aud_1', SEG.value, NAME.value, 1248), countItem('aud_2', SEG.birthday, NAME.birthday, 903)]),
      two(),
    )
    await waitFor(() => expect(text(dlg)).toContain('903 人'))
    const t = text(dlg)
    expect(t).toContain('1,248 人')
    expect(t).toMatch(new RegExp(`1,248 人\\s*已經在[「『]${NAME.value}[」』]裡`))
    expect(t).toMatch(new RegExp(`903 人\\s*已經在[「『]${NAME.birthday}[」』]裡`))
  })

  it('0 人', async () => {
    const { ed, dlg } = await openSubmit(() => one(0))
    await waitFor(() => expect(text(dlg)).toContain('目前沒有人在這個受眾裡'))
    expect(text(dlg)).toContain('0 人')
    expect(text(dlg)).toContain('之後符合條件的人都會進入')
    expect(text(dlg)).not.toMatch(WONT)
    await confirm(ed, dlg)
  })

  it('計算中：可以先送審', async () => {
    const gate = deferred<Response>()
    const { ed, dlg } = await openSubmit(() => gate.promise.then((r) => r.clone()))
    await waitFor(() => expect(text(dlg)).toContain('計算中'))
    await confirm(ed, dlg)
    gate.resolve(one(1))
  })

  it('503：「算太久，現在沒有人數」＋「再算一次」；仍可送審', async () => {
    let fail = true
    const { ed, dlg } = await openSubmit(() => (fail ? queryTimeout() : one(77)))
    await waitFor(() => expect(text(dlg)).toContain('算太久，現在沒有人數'), { timeout: 8000 })
    expect(text(dlg)).toContain('不會進入')
    fail = false
    await userEvent.click(within(dlg).getByRole('button', { name: '再算一次' }))
    await waitFor(() => expect(text(dlg)).toContain('77 人'))
    await confirm(ed, dlg)
  })

  it('503 不重算也能直接送審', async () => {
    const { ed, dlg } = await openSubmit(queryTimeout)
    await waitFor(() => expect(text(dlg)).toContain('算太久'), { timeout: 8000 })
    await confirm(ed, dlg)
  })

  it('有未儲存的受眾變更：對話框的人數是要送審那份內容的', async () => {
    const ed: ReturnType<typeof open> = open(journey(audNode()), {
      routes: {
        [`GET ${COUNTS_PATH}`]: () => {
          const id = ed.state.definition.nodes.find((n) => n.id === 'aud_1')!.config.segment_id
          return counts([id === SEG.vip ? countItem('aud_1', SEG.vip, NAME.vip, 42) : countItem('aud_1', SEG.value, NAME.value, 1248)])
        },
      },
    })
    await openNode('進入沉睡客戶')
    await pickAudience('哪個受眾', NAME.vip)
    await userEvent.click(screen.getByRole('button', { name: '送審' }))
    const dlg = await screen.findByRole('dialog', { name: /送審/ })
    await waitFor(() => expect(text(dlg)).toContain('42 人'), { timeout: 8000 })
    expect(text(dlg)).not.toContain('1,248')
  })
})

describe('核准對話框', () => {
  const backend = (countsRoute: () => Response | Promise<Response>, routes: Record<string, () => Response> = {}) =>
    journeyBackend({
      me: WANG, kind: 'pending',
      draft: {
        journey_id: '01JCXYZJOURNEY0000000001', revision: 4, definition: journey(audNode()), layout: null,
        updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: review(),
      },
      routes: { [`GET ${COUNTS_PATH}`]: countsRoute, ...routes },
    })
  async function openApprove(path: string) {
    start(path)
    await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
    await userEvent.click(await mustAction('核准並發佈'))
    return screen.findByRole('dialog', { name: /核准並發佈/ })
  }
  const approve = async (dlg: HTMLElement) => userEvent.click(within(dlg).getByRole('button', { name: '核准並發佈' }))

  it.each([['審核頁', REVIEW_PATH], ['旅程頁', JOURNEY_URL]])('%s開的對話框顯示人數', async (_t, path) => {
    const b = backend(() => one(1248))
    const dlg = await openApprove(path)
    await waitFor(() => expect(text(dlg)).toContain('1,248 人'))
    expect(text(dlg)).toMatch(WONT)
    expectNoSegmentId()
    await approve(dlg)
    await waitFor(() => expect(callsTo(b.api, 'POST', `${API}/reviews/${RID}/approve`).length).toBe(1))
  })

  it('0 人', async () => {
    backend(() => one(0))
    const dlg = await openApprove(REVIEW_PATH)
    await waitFor(() => expect(text(dlg)).toContain('目前沒有人在這個受眾裡'))
  })

  it.each([
    ['計算中', () => new Promise<Response>(() => {}), '計算中'],
    ['503', queryTimeout, '算太久，現在沒有人數'],
  ] as const)('%s：仍可核准', async (_t, route, want) => {
    const b = backend(route)
    const dlg = await openApprove(REVIEW_PATH)
    await waitFor(() => expect(text(dlg)).toContain(want), { timeout: 8000 })
    await approve(dlg)
    await waitFor(() => expect(callsTo(b.api, 'POST', `${API}/reviews/${RID}/approve`).length).toBe(1))
  })

  it('核准回 503 AUDIENCE_QUERY_TIMEOUT：說明沒有發佈、可「再核准一次」', async () => {
    let n = 0
    const b = backend(() => one(5), {
      [`POST ${API}/reviews/${RID}/approve`]: () => (n++ === 0 ? queryTimeout() : json({ ...review(), status: 'APPROVED', version: 4 })),
    })
    const dlg = await openApprove(REVIEW_PATH)
    await approve(dlg)
    await waitFor(() => expect(document.querySelector('[role="dialog"]')!.textContent).toContain('沒有發佈'))
    const again = within(document.querySelector<HTMLElement>('[role="dialog"]')!)
    expect(window.location.pathname).toBe(REVIEW_PATH)
    await userEvent.click(again.getByRole('button', { name: '再核准一次' }))
    await waitFor(() => expect(callsTo(b.api, 'POST', `${API}/reviews/${RID}/approve`).length).toBe(2))
    await waitFor(() => expect(window.location.pathname).toBe(JOURNEY_URL))
  })
})
