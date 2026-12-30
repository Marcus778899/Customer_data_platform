// @vitest-environment jsdom
/** 差異表裡看得到名稱的節點（沒有篩選的事件、單一條件的進入篩選）：查不到寫替代字，代碼收進進階資訊 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COUNTS_PATH, all, cleanup, counts, dictionaryRoutes, eventNode, flat, journey, json, leaf, problem, resetEnv, richDictionary, screen, teardown,
  waitFor, type Def, type Routes,
} from '../../acceptance/ratify-journey-ui/fixtures'
import { API, REVIEW_PATH, WANG, journeyBackend, review } from '../../acceptance/journey-review-ui/fixtures'
import { journeyVersion } from '../../acceptance/journey-customer-ui/fixtures'
import { JID, start } from '../../acceptance/journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const entry = (event: string, field: string): Def => journey(eventNode({ event_name: event, event_filter: all(leaf(`properties.${field}`, 'GT', 5)) }))
function openReview(draft: Def, base: Def, routes: Routes = {}) {
  journeyBackend({
    me: WANG,
    kind: 'pending',
    draft: { journey_id: JID, revision: 4, definition: draft, layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null, latest_review: review() },
    routes: {
      ...dictionaryRoutes(richDictionary()),
      [`GET ${API}/versions/3`]: () => json(journeyVersion(3, '等 3 天', { nodes: base.nodes, audiences: [] })),
      [`GET ${COUNTS_PATH}`]: () => counts([]),
      ...routes,
    },
  })
  start(REVIEW_PATH)
}

describe('審核頁差異表的名稱', () => {
  it('兩個查不到的欄位：寫替代字，代碼在進階資訊', async () => {
    openReview(entry('cart_item_added', 'ghost_a'), entry('cart_item_added', 'ghost_b'))
    const table = await screen.findByRole('table')
    expect(flat(table)).toContain('（還沒啟用的欄位 1）')
    expect(flat(table)).toContain('（還沒啟用的欄位 2）')
    expect(flat(table)).not.toContain('ghost_')
    const adv = document.querySelector('details.adv')!
    expect(adv.textContent).toContain('ghost_a')
    expect(adv.textContent).toContain('ghost_b')
  })

  it('欄位清單讀不到：黃底提示，不寫代碼', async () => {
    openReview(entry('cart_item_added', 'ghost_a'), entry('cart_item_added', 'ghost_b'), { 'GET /api/v1/fields': () => problem(500, 'INTERNAL_ERROR') })
    await waitFor(() => expect(flat(document.querySelector('.rv-note'))).toContain('有些名稱現在讀不到。'), { timeout: 10000 })
    expect(flat(screen.getByRole('table'))).toContain('（名稱讀不到的欄位）')
    expect(document.querySelector('details.adv')).toBeNull()
  })
})
