// @vitest-environment jsdom
/**
 * canvas-card-ui：有人數列的唯讀圖（旅程頁），高卡片要把人數列算進高度（驗收條件 1、3）。
 * 規格沒寫這種卡的高度：組名列之外只剩 10px，放不下 16px 的人數字，所以只要求比沒有人數列的 72＋28×組數
 * 至少多一行字（16px），其他卡片依這個高度讓開。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import {
  STATS3, API, branchVersion, json, nodeStats, openJourney, resetEnv, stat, teardown, waitFor,
} from '../trace-branch-ui/fixtures'
import { mockGraphWidth, restoreGraphWidth } from '../node-card-unify/helpers'
import { box, boxes, defOf, groups, head, manyHeight, node, nodeEl, overlaps, split } from './fixtures'

type Pos = Record<string, { x: number; y: number }>

const NODES = defOf([
  ...head('cond'),
  node('cond', 'ConditionNode', '是 VIP？', { yes: 'msg', no: 'split_1' }, { condition: { op: 'AND', children: [] } }),
  node('msg', 'SendMessageNode', '提醒', { sent: 'end_2' }, { template_id: 'a', channel_id: 'mock_default' }),
  split(groups(10), { v1: 'end_1' }),
  node('end_1', 'EndNode', '結束 1'),
  node('end_2', 'EndNode', '結束 2'),
]).nodes

/** 改版前（分流卡也是 120 高）的自動版面，同 saved-layout.test.tsx */
const OLD_AUTO: Pos = {
  start: { x: 0, y: 76 }, src_1: { x: 272, y: 76 }, cond: { x: 544, y: 76 },
  split_1: { x: 816, y: 0 }, msg: { x: 816, y: 152 }, end_1: { x: 1088, y: 0 }, end_2: { x: 1088, y: 152 },
}
const CASES: [string, Pos][] = [
  ['沒手動拖過的舊版面（整張重排）', OLD_AUTO],
  ['手動版面（往下讓開）', { ...OLD_AUTO, start: { x: 0, y: 300 } }],
]

beforeEach(() => { resetEnv(); mockGraphWidth() })
afterEach(() => { cleanup(); teardown(); restoreGraphWidth() })

describe.each(CASES)('旅程頁有人數列：%s', (_, layout) => {
  it('高卡片多留人數列的高度，不蓋到其他節點、整張在圖內', async () => {
    const stats = nodeStats(3, NODES.filter((x) => x.id !== 'start').map((x) => stat(x.id, 7, 7, 0)))
    openJourney({
      [`GET ${API}/versions/3`]: () => json(branchVersion(3, { nodes: NODES, layout: { nodes: layout } })),
      [`GET ${STATS3}`]: () => json(stats),
    })
    await waitFor(() => expect(box('src_1').h).toBe(144))
    expect(boxes()).toHaveLength(NODES.length)
    expect(nodeEl('split_1').textContent).toContain('人數')

    const least = manyHeight(10) + 16
    expect(box('split_1').h).toBeGreaterThanOrEqual(least)
    expect(overlaps({ split_1: least })).toEqual([])
    const bottom = Math.max(...boxes().map((b) => b.y + b.h))
    expect(Number.parseFloat(document.querySelector<HTMLElement>('.graph .inner')!.style.height)).toBeGreaterThanOrEqual(bottom)
  })
})
