// @vitest-environment jsdom
/** B3-1：人數到六位數時兩段各自不斷行；5 組以上的 A/B 卡片旅程頁有人數時高 116＋28×組數、出口不變；軌跡圖高度不變。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import {
  API, STATS3, branchVersion, json, loopEnrollment, nodeStats, openJourney, openTrace, resetEnv, stat, teardown, traceEntry, waitFor,
} from '../trace-branch-ui/fixtures'
import { mockGraphWidth, restoreGraphWidth } from '../node-card-unify/helpers'
import { box, boxes, expectStart, groups, manyHeight, manyOutlet, nodeEl, splitDef } from '../canvas-card-ui/fixtures'

beforeEach(() => { resetEnv(); mockGraphWidth() })
afterEach(() => { cleanup(); teardown(); restoreGraphWidth() })

describe.each([5, 10])('旅程頁有人數：%i 組', (n) => {
  const nodes = splitDef(groups(n)).nodes
  const open = async () => {
    const stats = nodeStats(3, nodes.filter((x) => x.id !== 'start').map((x) => stat(x.id, 128400, 128400, 4321)))
    openJourney({
      [`GET ${API}/versions/3`]: () => json(branchVersion(3, { nodes })),
      [`GET ${STATS3}`]: () => json(stats),
    })
    await waitFor(() => expect(boxes()).toHaveLength(nodes.length))
    await waitFor(() => expect(nodeEl('split_1').textContent).toContain('人數'))
  }

  it(`A/B 卡片高 ${116 + 28 * n}、一般卡 144、出口位置不變`, async () => {
    await open()
    expect(box('split_1').h).toBe(116 + 28 * n)
    expect(box('src_1').h).toBe(144)
    for (let i = 0; i < n; i++) await expectStart(`split_1:v${i + 1}`, 'split_1', manyOutlet(i))
  })

  it('「N 人數」「N 目前」各自一段，中間留空白', async () => {
    await open()
    for (const id of ['src_1', 'split_1']) {
      const spans = [...nodeEl(id).querySelectorAll('span')].map((s) => s.textContent)
      expect(spans).toContain('128,400 人數')
      expect(spans).toContain('4,321 目前')
      expect(nodeEl(id).textContent).toContain('128,400 人數 4,321 目前')
    }
  })
})

describe('軌跡圖的高度不變', () => {
  const nodes = splitDef(groups(5)).nodes
  const at = (seq: number) => traceEntry(seq, 'split_1', 'SplitTestNode', '分流測試', { out_port: 'v1' })
  it.each([
    ['只經過一次', 1, manyHeight(5)],
    ['經過兩次（多一行次數）', 2, manyHeight(5) + 24],
  ])('%s', async (_t, times, height) => {
    openTrace(loopEnrollment({ trace: Array.from({ length: times }, (_, i) => at(i + 1)) }), branchVersion(3, { nodes }))
    await waitFor(() => expect(boxes()).toHaveLength(nodes.length))
    expect(box('split_1').h).toBe(height)
  })
})
