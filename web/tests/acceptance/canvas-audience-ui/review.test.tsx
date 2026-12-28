// @vitest-environment jsdom
/**
 * canvas-audience-ui：審核頁的差異與摘要顯示受眾名稱與固定的版本、人數（驗收條件 6、7；journey-audience-api review 建議 8）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COUNTS_PATH, NAME, SEG, all, audNode, audienceRoutes, cleanup, countItem, counts, journey, json, problem, queryTimeout,
  resetEnv, screen, seg, teardown, userEvent, waitFor, within, expectNoSegmentId, quoted, bodyText,
} from './fixtures'
import { API, REVIEW_PATH, WANG, journeyBackend, review } from '../journey-review-ui/fixtures'
import { journeyVersion } from '../journey-customer-ui/fixtures'
import { start } from '../journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const draftDef = () => journey(audNode({ segment_id: SEG.value }), all(seg(SEG.active)))
/** v3：同一個入口，原本是 VIP 名單（固定第 1 版） */
const base = () => journeyVersion(3, '等 3 天', {
  nodes: journey(audNode({ segment_id: SEG.vip })).nodes,
  audiences: [{ segment_id: SEG.vip, name: NAME.vip, version: 1 }],
})

function openReview(routes: Parameters<typeof journeyBackend>[0] extends infer O ? NonNullable<O> extends { routes?: infer R } ? R : never : never = {}) {
  journeyBackend({
    me: WANG, kind: 'pending',
    draft: {
      journey_id: '01JCXYZJOURNEY0000000001', revision: 4, definition: draftDef(), layout: null,
      updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: review(),
    },
    routes: {
      ...audienceRoutes(undefined, { [SEG.value]: 3, [SEG.active]: 2 }),
      [`GET ${API}/versions/3`]: () => json(base()),
      [`GET ${COUNTS_PATH}`]: () => counts([countItem('aud_1', SEG.value, NAME.value, 1248, 3)]),
      ...routes,
    },
  })
  start(REVIEW_PATH)
}
const row = async (node: string) => {
  const table = await screen.findByRole('table')
  return within(table).getAllByRole('row').find((r) => r.textContent!.includes(node))!
}
const cell = (r: HTMLElement, i: number) => within(r).getAllByRole('cell')[i].textContent ?? ''

describe('差異與摘要', () => {
  it('受眾入口：之前與這次各寫受眾名稱與固定的版本', async () => {
    openReview()
    await waitFor(async () => expect(cell(await row('進入沉睡客戶'), 3)).toMatch(quoted('', NAME.value)))
    await waitFor(async () => {
      const r = await row('進入沉睡客戶')
      expect(cell(r, 2)).toMatch(quoted('', NAME.vip))
      expect(cell(r, 2)).toContain('第 1 版')
      expect(cell(r, 3)).toContain('第 3 版')
      expect(cell(r, 3)).not.toContain('第 5 版')
    })
    expectNoSegmentId()
  })

  it('條件節點判斷受眾：寫名稱與這次送審固定的版本（不是最新版、不是別的旅程用的版本）', async () => {
    openReview()
    await waitFor(async () => expect(cell(await row('分流判斷'), 3)).toMatch(quoted('在', NAME.active, '裡')))
    await waitFor(() => expect(bodyText()).toContain('第 2 版'))
    expect(bodyText()).not.toContain('第 5 版')
    expect(bodyText()).not.toContain('第 9 版')
    expectNoSegmentId()
  })

  it('受眾清單與明細取不到：照樣能看、不露 ID', async () => {
    openReview({
      'GET /api/v1/audiences': () => problem(500, 'INTERNAL_ERROR'),
      [`GET /api/v1/audiences/${SEG.active}`]: () => problem(500, 'INTERNAL_ERROR'),
      [`GET /api/v1/audiences/${SEG.value}`]: () => problem(500, 'INTERNAL_ERROR'),
      [`GET ${COUNTS_PATH}`]: queryTimeout,
    })
    await row('分流判斷')
    await waitFor(() => expect(bodyText()).toContain('算太久，現在沒有人數'), { timeout: 8000 })
    expectNoSegmentId()
  })
})

describe('審核頁人數', () => {
  it('顯示不會進入的人數', async () => {
    openReview()
    await waitFor(() => expect(bodyText()).toContain('1,248 人'))
    expect(bodyText()).toMatch(/已經在(受眾|[「『][^」』]+[」』])裡，不會進入/)
  })

  it('0 人', async () => {
    openReview({ [`GET ${COUNTS_PATH}`]: () => counts([countItem('aud_1', SEG.value, NAME.value, 0)]) })
    await waitFor(() => expect(bodyText()).toContain('目前沒有人在這個受眾裡'))
    expect(bodyText()).toContain('之後符合條件的人都會進入')
  })

  it('計算中', async () => {
    openReview({ [`GET ${COUNTS_PATH}`]: () => new Promise<Response>(() => {}) })
    await waitFor(() => expect(bodyText()).toContain('計算中'))
  })

  it('503：說明並可「再算一次」', async () => {
    let fail = true
    openReview({ [`GET ${COUNTS_PATH}`]: () => (fail ? queryTimeout() : counts([countItem('aud_1', SEG.value, NAME.value, 8)])) })
    await waitFor(() => expect(bodyText()).toContain('算太久，現在沒有人數'), { timeout: 8000 })
    fail = false
    await userEvent.click(screen.getByRole('button', { name: '再算一次' }))
    await waitFor(() => expect(bodyText()).toContain('8 人'))
  })
})
