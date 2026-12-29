// 5 組以上 A/B 分流卡片的幾何：高度、出口、回頭線、選單起點、讓位（驗收測試沒碰到的邏輯）
import { describe, expect, it } from 'vitest'
import { cardHeights, nudgeFree, placeNew, topologyKey, type Def } from '../../../src/canvas/model'
import { placeLinkMenu } from '../../../src/canvas/menu'
import { cardHeight, outletY } from '../../../src/graph/card'
import { backEdgeY } from '../../../src/graph/FlowGraph'
import { buildModel, deriveOverlay } from '../../../src/graph/model'
import { routeEdge } from '../../../src/graph/route'
import type { JourneyVersion, TraceEntry } from '../../../src/api/types'

const variants = (n: number) => Array.from({ length: n }, (_, i) => ({ port: `v${i + 1}`, label: `組 ${i + 1}`, weight: 10 }))
const def = (n: number): Def => ({
  name: 'x',
  description: null,
  settings: {},
  entry_node: 's',
  nodes: [{ id: 's', type: 'SplitTestNode', name: null, config: { variants: variants(n) }, outputs: {} }],
})

describe('cardHeight／outletY', () => {
  it('4 組照舊、5 組起依組數長高；有人數列或次數列再加高', () => {
    expect([cardHeight(4), cardHeight(5), cardHeight(10)]).toEqual([120, 212, 352])
    expect([cardHeight(4, true), cardHeight(5, true)]).toEqual([144, 256])
    expect([cardHeight(4, 'note'), cardHeight(5, 'note')]).toEqual([144, 236])
    expect(outletY(3, 4)).toBe(96)
    expect([outletY(0, 5), outletY(9, 10)]).toEqual([76, 328])
  })
})

describe('讓開高卡片', () => {
  const layout = { nodes: { s: { x: 0, y: 0 } } }
  it('下半部也算占用', () => {
    const h = cardHeights(def(10))
    expect(nudgeFree(layout, ['s'], { x: 0, y: 300 }, h).y).toBeGreaterThanOrEqual(360)
    expect(nudgeFree(layout, ['s'], { x: 0, y: 300 }).y).toBe(300)
    expect(placeNew({ nodes: { ...layout.nodes, a: { x: -272, y: 200 } } }, 'a', ['s', 'a'], h).y).toBeGreaterThanOrEqual(360)
  })
  it('跨過 4／5 組時排版鍵改變，改組名不變', () => {
    expect(topologyKey(def(5))).not.toBe(topologyKey(def(4)))
    expect(topologyKey(def(4))).toBe(topologyKey(def(3)))
  })
})

describe('回頭線', () => {
  it('唯讀圖：一般卡照舊；高卡片時曲線最低點在卡片下緣之下', () => {
    expect(backEdgeY(100, 100, 120, null)).toBe(180)
    for (const [s, t, under] of [
      [76, 176, 352],
      [500, 60, 620],
    ] as const) {
      const y = backEdgeY(s, t, 120, under)
      expect((s + t) / 8 + (y * 3) / 4).toBeGreaterThan(under)
    }
  })
  it('編輯畫布：往左的線繞到中間高卡片下方', () => {
    const r = routeEdge({ x: 800, y: 60 }, { x: 600, y: 0 }, { x: 0, y: 0 }, [{ x: 300, y: 0, h: 352 }])
    expect(r.mid.y).toBe(376)
  })
})

describe('放開後的選單起點', () => {
  it('虛線從高卡片那一組的列出發', () => {
    const menu = placeLinkMenu({
      press: null,
      pointer: { x: 500, y: 50 },
      box: { left: 0, top: 0, w: 1000, h: 800 },
      flow: { x: 0, y: 0 },
      from: { id: 's', port: 'v8' },
      node: { x: 10, y: 20 },
      outputs: 10,
      index: 7,
      viewport: { x: 0, y: 0, zoom: 1 },
    })
    expect(menu?.start).toEqual({ x: 210, y: 20 + 272 })
  })
})

describe('軌跡圖的高度', () => {
  const version = { ...def(5), version: 1, layout: null } as unknown as JourneyVersion
  const entry = (seq: number) => ({ seq, node_id: 's', node_type: 'SplitTestNode', out_port: null, exited_at: 'x' }) as unknown as TraceEntry
  it('只有要寫「第 N 次經過」時才多留一列', () => {
    const at = (trace: TraceEntry[]) => buildModel(version, deriveOverlay(version, trace, 'COMPLETED')).nodes[0].h
    expect(at([entry(1)])).toBe(212)
    expect(at([entry(1), entry(2)])).toBe(236)
  })
  it('旅程頁有人數：多留兩行', () => {
    const stats = [{ node_id: 's', entered: 1, visits: 1, current: 0, out_ports: {} }]
    expect(buildModel(version, null, stats).nodes[0].h).toBe(256)
  })
})
