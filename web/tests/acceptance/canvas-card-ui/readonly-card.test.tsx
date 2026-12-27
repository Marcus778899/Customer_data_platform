// @vitest-environment jsdom
/**
 * canvas-card-ui：唯讀圖（旅程頁、軌跡頁）的卡片、出口位置與編輯畫布一致，不重疊、整張看得到（驗收條件 1～4）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import {
  API, STATS3, branchVersion, json, loopEnrollment, nodeStats, openJourney, openTrace, resetEnv, stat, teardown, traceEntry, waitFor,
} from '../trace-branch-ui/fixtures'
import { mockGraphWidth, restoreGraphWidth } from '../node-card-unify/helpers'
import {
  LONG, box, boxes, edgeEnd, expectRows, expectStart, groups, head, manyHeight, manyOutlet, node, nodeEl, overlaps, split, splitDef,
  type Group, type N,
} from './fixtures'

beforeEach(() => { resetEnv(); mockGraphWidth() })
afterEach(() => { cleanup(); teardown(); restoreGraphWidth() })

const version = (nodes: N[]) => branchVersion(3, { nodes })
const statsFail = () => json({ title: 'x', status: 500 }, 500)
const ready = async (nodes: N[]) => {
  await waitFor(() => expect(boxes().length).toBe(nodes.length))
  await waitFor(() => expect(document.querySelectorAll('[data-testid^="rf__edge-"] path.react-flow__edge-path').length).toBeGreaterThan(1))
}
async function journey(nodes: N[], stats?: () => Response) {
  openJourney({ [`GET ${API}/versions/3`]: () => json(version(nodes)), [`GET ${STATS3}`]: stats ?? statsFail })
  await ready(nodes)
}

/** 圖的可捲動範圍要包住每張卡的實際高度 */
function expectGraphHolds() {
  const inner = document.querySelector<HTMLElement>('.graph .inner')!
  const bottom = Math.max(...boxes().map((b) => b.y + b.h))
  expect(Number.parseFloat(inner.style.height)).toBeGreaterThanOrEqual(bottom)
}

describe.each([5, 10])('旅程頁（沒有人數列）：%i 組', (n) => {
  const gs = groups(n)
  it('卡高與出口位置同編輯畫布，列出每一組', async () => {
    const def = splitDef(gs)
    await journey(def.nodes)
    expect(box('split_1').h).toBe(manyHeight(n))
    expect(box('src_1').h).toBe(120)
    expectRows('split_1', gs)
    for (let i = 0; i < n; i++) await expectStart(`split_1:v${i + 1}`, 'split_1', manyOutlet(i))
  })

  it('連進高卡片的線接在左緣實際高度的中點', async () => {
    await journey(splitDef(gs).nodes)
    await waitFor(() => {
      const p = edgeEnd('src_1:next', 'end', 'split_1')
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1.5)
      expect(Math.abs(p.y - manyHeight(n) / 2), `終點 y=${p.y}`).toBeLessThanOrEqual(1.5)
    })
  })
})

describe('旅程頁：版面', () => {
  it('長組名完整寫在卡片上，高度不變', async () => {
    const gs: Group[] = groups(5).map((g, i) => (i === 4 ? { ...g, label: LONG } : g))
    await journey(splitDef(gs).nodes)
    expectRows('split_1', gs)
    expect(box('split_1').h).toBe(212)
  })

  it('10 組卡片與同一欄的節點不重疊，圖的高度包得住整張卡', async () => {
    const nodes = [
      ...head('split_0'),
      split(groups(3), { v1: 'end_a', v2: 'split_1', v3: 'end_b' }, '第一層', 'split_0'),
      node('end_a', 'EndNode', '上面'),
      split(groups(10), { v1: 'end_1' }),
      node('end_b', 'EndNode', '下面'),
      node('end_1', 'EndNode', '結束 1'),
    ]
    await journey(nodes)
    expect(box('split_1').h).toBe(352)
    expect(overlaps({ split_1: 352 })).toEqual([])
    expectGraphHolds()
  })

  it('4 組：高 120、所有線仍從右緣中點出發、卡片上不列組名', async () => {
    const gs = groups(4)
    await journey(splitDef(gs).nodes)
    expect(box('split_1').h).toBe(120)
    for (let i = 0; i < 4; i++) await expectStart(`split_1:v${i + 1}`, 'split_1', 60)
    for (const g of gs) expect(nodeEl('split_1').textContent).not.toContain(g.label)
  })
})

/** 有人數或狀態列的圖：規格沒寫 5 組以上的高度，只查下限、出口間距與範圍 */
async function expectTallWithStatus(gs: Group[]) {
  const n = gs.length
  await waitFor(() => expect(box('split_1').h).toBeGreaterThanOrEqual(manyHeight(n)))
  expect(box('src_1').h).toBe(144)
  expectRows('split_1', gs)
  await waitFor(() => {
    const ys = gs.map((_, i) => edgeEnd(`split_1:v${i + 1}`, 'start', 'split_1').y)
    for (let i = 1; i < n; i++) expect(Math.abs(ys[i] - ys[i - 1] - 28), `出口 y：${ys.join(',')}`).toBeLessThanOrEqual(1)
    expect(ys[0]).toBeGreaterThan(14)
    expect(ys[n - 1]).toBeLessThan(box('split_1').h)
  })
  expect(overlaps()).toEqual([])
  expectGraphHolds()
}

describe('旅程頁（有人數列）與軌跡頁', () => {
  const gs = groups(10)
  const def = splitDef(gs)
  const stats = () =>
    json(nodeStats(3, def.nodes.filter((x) => x.id !== 'start').map((x) => stat(x.id, x.id === 'split_1' ? 4321 : 7, 7, 0))))

  it('旅程頁有人數：高卡片仍列出十組與人數', async () => {
    await journey(def.nodes, stats)
    await waitFor(() => expect(nodeEl('split_1').textContent).toContain('4,321'))
    await expectTallWithStatus(gs)
  })

  it('軌跡頁：高卡片列出十組，保留狀態字', async () => {
    openTrace(
      loopEnrollment({
        status: 'COMPLETED', current_node_id: null, current_node_type: null, current_node_name: null,
        trace: [
          traceEntry(1, 'src_1', 'EventSourceNode', '加入購物車'),
          traceEntry(2, 'split_1', 'SplitTestNode', '分流測試', { out_port: 'v2' }),
          traceEntry(3, 'end_2', 'EndNode', '結束 2', { out_port: null }),
        ],
      }),
      version(def.nodes),
    )
    await ready(def.nodes)
    expect(nodeEl('split_1').textContent).toContain('已經過')
    await expectTallWithStatus(gs)
  })
})
