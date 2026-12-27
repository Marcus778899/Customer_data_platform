// 已存版面遇到高卡片：掃隨機圖與多種版面，確認不重疊、左右與上下順序不變、不需要時不動
import { describe, expect, it } from 'vitest'
import { cardHeights, fillLayout, isAutoLayout, layoutAll, type Def, type Layout } from '../../../src/canvas/model'
import { buildModel } from '../../../src/graph/model'
import { pushDown, type Positions } from '../../../src/graph/settle'
import type { JourneyVersion, NodeStat } from '../../../src/api/types'

/** 固定種子的亂數 */
function rng(seed: number) {
  let s = seed
  return (n: number) => {
    s = (s * 48271) % 2147483647
    return s % n
  }
}
function randomDef(r: (n: number) => number): Def {
  const size = 3 + r(10)
  const groups = Array.from({ length: size }, () => (r(3) === 0 ? 5 + r(6) : r(3) === 0 ? 2 + r(3) : 0))
  groups[1 + r(size - 1)] = 10
  return {
    name: 'x',
    description: null,
    settings: {},
    entry_node: 'n0',
    nodes: groups.map((k, i) => {
      const ports = k ? Array.from({ length: k }, (_, j) => `v${j + 1}`) : ['next']
      const outputs: Record<string, string> = {}
      for (const port of ports) if (i + 1 < size && r(3) > 0) outputs[port] = `n${i + 1 + r(size - i - 1)}`
      const config = k ? { variants: ports.map((port) => ({ port, label: port, weight: 1 })) } : {}
      return { id: `n${i}`, type: k ? 'SplitTestNode' : 'MergeNode', name: null, config, outputs }
    }),
  }
}
/** 格點附近亂放：同欄堆疊、部分水平重疊、也有使用者自己疊在一起的 */
const scatter = (def: Def, r: (n: number) => number): Layout => ({
  nodes: Object.fromEntries(def.nodes.map((n) => [n.id, { x: r(4) * 272 + (r(3) === 0 ? r(199) : 0), y: r(6) * 152 + (r(4) === 0 ? r(150) : 0) }])),
})

const overlapY = (ya: number, ha: number, yb: number, hb: number) => ya < yb + hb && yb < ya + ha

/** saved 上沒有自己疊在一起（以 120 高看）的兩張，讓開後不可重疊；同欄上下順序、左右位置不變 */
function check(saved: Positions, now: Positions, height: (id: string) => number, seed: number) {
  const ids = Object.keys(saved)
  for (const a of ids) {
    expect(now[a].x, `seed ${seed} ${a}`).toBe(saved[a].x)
    expect(now[a].y, `seed ${seed} ${a}`).toBeGreaterThanOrEqual(saved[a].y)
    for (const b of ids) {
      const p = saved[a]
      const q = saved[b]
      if (a === b || Math.abs(p.x - q.x) >= 200) continue
      if (p.y < q.y) expect(now[a].y, `seed ${seed} 順序 ${a} ${b}`).toBeLessThan(now[b].y)
      if (!overlapY(p.y, 120, q.y, 120)) expect(overlapY(now[a].y, height(a), now[b].y, height(b)), `seed ${seed} 重疊 ${a} ${b}`).toBe(false)
    }
  }
}

describe('手動版面', () => {
  /** 高卡片與手動版面的組合；讓開規則（pushDown）不跑 dagre，可以掃很多組 */
  const sample = (seed: number) => {
    const r = rng(seed)
    const def = randomDef(r)
    return { def, saved: scatter(def, r), h: cardHeights(def) }
  }
  const settle = (p: Positions, h: Record<string, number>) => pushDown(p, (id) => h[id], 120, 32)

  it('隨機圖與版面：讓開後不重疊、順序不變；再套一次不變', () => {
    let checked = 0
    for (let seed = 1; seed <= 3000; seed++) {
      const { saved, h } = sample(seed)
      const now = settle(saved.nodes, h)
      // 上面那張被推走時，跟它自己疊在一起的卡會跟著移，可能再蓋到別張：只檢查沒有使用者重疊的版面
      const piled = Object.values(saved.nodes).some((p, i, all) =>
        all.some((q, j) => i !== j && Math.abs(p.x - q.x) < 200 && overlapY(p.y, 120, q.y, 120)),
      )
      if (!piled) {
        checked++
        check(saved.nodes, now, (id) => h[id], seed)
      } else for (const [id, p] of Object.entries(saved.nodes)) expect(now[id].x).toBe(p.x)
      expect(settle(now, h), `seed ${seed}`).toEqual(now)
    }
    // 確認真的掃到沒有使用者重疊的版面
    expect(checked).toBeGreaterThan(500)
  })

  // 每組要跑 dagre，組數少；讓開規則本身由上一條大量掃
  it('編輯畫布開手動版面＝套讓開規則；再開一次不變', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const { def, saved, h } = sample(seed)
      const now = fillLayout(def, saved)
      expect(now.nodes, `seed ${seed}`).toEqual(settle(saved.nodes, h))
      expect(fillLayout(def, now), `seed ${seed}`).toEqual(now)
    }
  })

  it('同一欄一疊沒重疊的 10 組卡：依序讓開', () => {
    const pos = { a: { x: 0, y: 0 }, b: { x: 0, y: 152 }, c: { x: 100, y: 304 }, far: { x: 600, y: 152 } }
    const out = pushDown(pos, (id) => (id === 'far' ? 120 : 352), 120, 32)
    expect(out).toEqual({ a: { x: 0, y: 0 }, b: { x: 0, y: 384 }, c: { x: 100, y: 768 }, far: { x: 600, y: 152 } })
  })

  it('使用者自己疊的兩張：不分開，一起移', () => {
    const pos = { tall: { x: 0, y: 0 }, a: { x: 0, y: 160 }, b: { x: 20, y: 200 } }
    const out = pushDown(pos, (id) => (id === 'tall' ? 352 : 120), 120, 32)
    expect([out.a.y, out.b.y]).toEqual([384, 424])
  })

  it('沒有高卡片：原樣', () => {
    const def = randomDef(rng(3))
    for (const n of def.nodes) n.config = {}
    const saved = scatter(def, rng(9))
    expect(fillLayout(def, saved)).toEqual(saved)
  })
})

describe('改版前的自動版面與唯讀圖', () => {
  const stats = (def: Def): NodeStat[] => def.nodes.map((n) => ({ node_id: n.id, entered: 1, visits: 1, current: 0, out_ports: {} }))
  const overlaps = (def: Def, saved: Layout | null, withStats: boolean) => {
    const m = buildModel({ ...def, version: 1, layout: saved } as unknown as JourneyVersion, null, withStats ? stats(def) : undefined)
    return m.nodes.flatMap((a) =>
      m.nodes.filter((b) => a.id < b.id && Math.abs(a.x - b.x) < 200 && overlapY(a.y, a.h, b.y, b.h)).map((b) => `${a.id}/${b.id}`),
    )
  }
  it('隨機圖：120 高排出的版面換成目前的自動版面，兩種圖都不重疊', { timeout: 60000 }, () => {
    for (let seed = 1; seed <= 40; seed++) {
      const def = randomDef(rng(seed))
      const old = layoutAll(def, () => 120)
      const now = fillLayout(def, old)
      expect(now, `seed ${seed}`).toEqual(layoutAll(def))
      expect(isAutoLayout(def, now)).toBe(true)
      for (const saved of [old, now, null]) {
        expect(overlaps(def, saved, false), `seed ${seed}`).toEqual([])
        expect(overlaps(def, saved, true), `seed ${seed} 有人數列`).toEqual([])
      }
    }
  })
})
