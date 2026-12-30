// @vitest-environment jsdom
/**
 * F-17 唯讀圖（docs/ui/uat-fix-v0.5.0.md 2.1「流程圖的線」）：只有真的會回到前面的線畫點狀、寫「再等一輪」。
 * 第一段逐格驗方向 × 有沒有繞回去；第二段各種排法驗「線與字在圖裡、不被卡片蓋住、點狀線被蓋掉不到三成」。
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { GraphSection } from '../../../src/graph/GraphSection'
import { buildModel } from '../../../src/graph/model'
import { defOf, draw, stubFlow, type Card, type Def, type Drawing } from './draw'
import { covered, entersCard, labelBox, lengthOf, overlapping, type Pt } from './geometry'

beforeAll(stubFlow)
afterEach(cleanup)

const near = (got: Pt[], want: number[]) => {
  expect(got.length, JSON.stringify(got)).toBe(want.length / 2)
  got.forEach((p, i) => {
    expect(Math.abs(p.x - want[2 * i]), `第 ${i} 點 ${JSON.stringify(got)}`).toBeLessThanOrEqual(1.5)
    expect(Math.abs(p.y - want[2 * i + 1]), `第 ${i} 點 ${JSON.stringify(got)}`).toBeLessThanOrEqual(1.5)
  })
}
const LEGEND = '點狀線＝回到前面節點的迴圈'
const legend = (def: Def) => {
  cleanup()
  render(<GraphSection def={def as never} overlay={null} label="流程圖" />)
  return screen.queryByText(LEGEND)
}

/** 來源固定在 (400,400)、目標在 (x,y)。loop：a→b 是回到前面的那條（b 是入口、b→a） */
const pair = (x: number, y: number, loop: boolean) =>
  defOf(loop ? 'b' : 'a', [
    { id: 'a', x: 400, y: 400, out: { yes: 'b' } },
    { id: 'b', x, y, out: loop ? { yes: 'a' } : {} },
  ])

interface Want { pts?: number[]; label: [number, number, string] | null }
const DIRS: [string, number, number, Want, Want][] = [
  // 名稱, 目標 x, y, 沒有繞回去, 回到前面
  ['右', 672, 400, { label: null }, { label: [600, 540, 'end'] }],
  ['右上', 672, 200, { label: null }, { label: [600, 392, 'end'] }],
  ['右下', 672, 600, { label: null }, { label: [600, 540, 'end'] }],
  ['左', 0, 400, { pts: [600, 460, 624, 460, 624, 544, -24, 544, -24, 460, 0, 460], label: null }, { pts: [600, 460, 644, 460, 644, 556, -32, 556, -32, 460, 0, 460], label: [306, 561, 'middle'] }],
  ['左上', 0, 200, { pts: [600, 460, 624, 460, 624, 544, -24, 544, -24, 260, 0, 260], label: null }, { pts: [600, 460, 644, 460, 644, 556, -32, 556, -32, 260, 0, 260], label: [306, 561, 'middle'] }],
  ['左下', 0, 600, { pts: [600, 460, 624, 460, 624, 744, -24, 744, -24, 660, 0, 660], label: null }, { pts: [600, 460, 644, 460, 644, 756, -32, 756, -32, 660, 0, 660], label: [306, 761, 'middle'] }],
  ['正下', 400, 600, { pts: [600, 460, 624, 460, 624, 576, 500, 576, 500, 600], label: null }, { pts: [600, 460, 644, 460, 644, 588, 524, 588, 524, 600], label: [584, 593, 'middle'] }],
  ['左下（重疊）', 300, 600, { pts: [600, 460, 624, 460, 624, 576, 400, 576, 400, 600], label: null }, { pts: [600, 460, 644, 460, 644, 588, 424, 588, 424, 600], label: [534, 593, 'middle'] }],
  ['右下（重疊）', 500, 600, { pts: [600, 460, 724, 460, 724, 576, 600, 576, 600, 600], label: null }, { pts: [600, 460, 744, 460, 744, 588, 624, 588, 624, 600], label: [684, 593, 'middle'] }],
  ['正上', 400, 200, { pts: [600, 460, 624, 460, 624, 344, 500, 344, 500, 320], label: null }, { pts: [600, 460, 644, 460, 644, 332, 524, 332, 524, 320], label: [584, 337, 'middle'] }],
  ['左上（重疊）', 300, 200, { pts: [600, 460, 624, 460, 624, 344, 400, 344, 400, 320], label: null }, { pts: [600, 460, 644, 460, 644, 332, 424, 332, 424, 320], label: [534, 337, 'middle'] }],
  ['右上（重疊）', 500, 200, { pts: [600, 460, 724, 460, 724, 344, 600, 344, 600, 320], label: null }, { pts: [600, 460, 744, 460, 744, 332, 624, 332, 624, 320], label: [684, 337, 'middle'] }],
]

/** 線與字都在圖的範圍裡 */
function expectInside(g: Drawing) {
  const { x, y, w, h } = g.frame
  for (const e of Object.values(g.edges)) {
    for (const p of e.pts) {
      expect(p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h, `${e.id} 的點 (${p.x},${p.y}) 出了圖 ${JSON.stringify(g.frame)}`).toBe(true)
    }
  }
  for (const l of g.labels) {
    const b = labelBox(l)
    expect(b.x >= x && b.x + b.w <= x + w && b.y >= y && b.y + b.h <= y + h, `${l.edge} 的字 ${JSON.stringify(b)} 出了圖`).toBe(true)
  }
}
function expectClear(g: Drawing) {
  for (const e of Object.values(g.edges)) {
    if (e.forward && !e.dotted) continue
    for (const [id, r] of Object.entries(g.cards)) expect(entersCard(e.pts, r), `${e.id} 穿過卡片 ${id}：${JSON.stringify(e.pts)}`).toBe(false)
  }
  for (const l of g.labels) {
    for (const [id, r] of Object.entries(g.cards)) expect(overlapping(labelBox(l), r), `${l.edge} 的字被 ${id} 蓋住 ${JSON.stringify(l)}`).toBe(false)
  }
}
function expectVisible(g: Drawing) {
  const all = Object.values(g.edges)
  for (const e of all.filter((e) => e.dotted)) {
    const share = covered(
      e.pts,
      all.filter((o) => !o.dotted).map((o) => ({ pts: o.pts, sameSource: o.source === e.source, sameTarget: o.target === e.target })),
    )
    expect(share, `${e.id} 被實線蓋掉 ${Math.round(share * 100)}%`).toBeLessThan(0.3)
  }
}
const dotted = (g: Drawing) => Object.values(g.edges).filter((e) => e.dotted).map((e) => e.id).sort()

describe.each(DIRS)('目標在%s', (_n, x, y, plain, loop) => {
  it.each([['沒有繞回去', false, plain], ['回到前面', true, loop]] as const)('%s', async (_t, isLoop, want) => {
    const def = pair(x, y, isLoop)
    const g = await draw(def)
    const e = g.edges['a:yes']
    expect(e.dotted).toBe(isLoop)
    if (want.pts) near(e.pts, want.pts)
    const mine = g.labels.filter((l) => l.edge === 'a:yes')
    if (want.label) {
      const [lx, ly, anchor] = want.label
      expect(mine).toHaveLength(1)
      expect(mine[0].anchor).toBe(anchor)
      expect(Math.abs(mine[0].x - lx), `字 x=${mine[0].x}`).toBeLessThanOrEqual(1.5)
      expect(Math.abs(mine[0].y - ly), `字 y=${mine[0].y}`).toBeLessThanOrEqual(1.5)
    } else expect(mine).toHaveLength(0)
    expect(g.labels.length).toBe(isLoop ? 1 : 0)
    if (isLoop) {
      // 反方向那一條是去程：實線
      expect(g.edges['b:yes'].dotted).toBe(false)
    }
    if (isLoop && !e.forward) expect(parseFloat(e.offset), `點的起點 ${e.offset}`).toBeCloseTo(-lengthOf(e.pts), 0)
    else expect(e.offset).toBe('')
    expectInside(g)
    expectClear(g)
    expectVisible(g)
    expect(!!legend(def)).toBe(isLoop)
  })
})

describe('往右回頭的字：來源上緣不到 24 就放下面', () => {
  it.each([[7, 'below'], [8, 'above']] as const)('另一張卡高出 %i px', async (up, where) => {
    // b 在 a 右邊、高 up；圖的上緣留 16，a 的上緣就是 16＋up
    const g = await draw(pair(672, 400 - up, true))
    expect(g.labels).toHaveLength(1)
    expect(g.labels[0].y).toBeCloseTo(where === 'above' ? 392 : 540, 0)
  })
})

/** a、b 互相接（a 是上面那張，入口是 start → a）；extra 另加卡片 */
const mutual = (by: number, extra: Card[] = [], aOut: Record<string, string> = {}, bOut: Record<string, string> = {}) =>
  defOf('s', [
    { id: 's', x: 0, y: 0, out: { yes: 'a' } },
    { id: 'a', x: 272, y: 0, out: { yes: 'b', ...aOut } },
    { id: 'b', x: 272, y: by, out: { yes: 'a', ...bOut } },
    ...extra,
  ])

describe('互相接、最右欄', () => {
  it.each([32, 48, 96, 150])('上下空隙 %i：去程實線、回程點狀，沒有共用路段', async (gap) => {
    const g = await draw(mutual(120 + gap))
    expect(dotted(g)).toEqual(['b:yes'])
    const d = gap === 32 ? { loop: 10, beside: 10 } : gap === 48 ? { loop: 12, beside: 18 } : { loop: 12, beside: 24 }
    const b = 120 + gap
    near(g.edges['b:yes'].pts, [472, b + 60, 516, b + 60, 516, 120 + d.loop, 396, 120 + d.loop, 396, 120])
    near(g.edges['a:yes'].pts, [472, 60, 496, 60, 496, b - d.beside, 372, b - d.beside, 372, b])
    expect(g.labels).toHaveLength(1)
    // 最右欄：右邊距 52，線離圖的邊緣 8
    expect(g.frame.x + g.frame.w - 516).toBeCloseTo(8, 0)
    expectInside(g)
    expectClear(g)
    expectVisible(g)
  })
})

describe('右邊隔壁同一排有卡片', () => {
  it.each([[32, 24, 12], [48, 40, 24], [72, 44, 24]])('欄距 %i：迴圈離卡片 %i、去程 %i', async (n, loop, beside) => {
    const g = await draw(mutual(152, [{ id: 'c', x: 472 + n, y: 76 }], { no: 'c' }))
    expect(dotted(g)).toEqual(['b:yes'])
    expect(g.edges['b:yes'].pts[1].x).toBeCloseTo(472 + loop, 0)
    expect(g.edges['a:yes'].pts[1].x).toBeCloseTo(472 + beside, 0)
    expectInside(g)
    expectClear(g)
    expectVisible(g)
  })
})

describe('兩張卡各接右邊欄的上一排、同排、下一排', () => {
  const ROWS: [string, number][] = [['上一排', -152], ['同排（上）', 0], ['同排（下）', 152], ['下一排', 304]]
  describe.each([32, 48, 72])('欄距 %i', (n) => {
    it.each(ROWS)('%s', async (_n, cy) => {
      const g = await draw(mutual(152, [{ id: 'c', x: 472 + n, y: cy }], { no: 'c' }, { no: 'c' }))
      expect(dotted(g)).toEqual(['b:yes'])
      expect(g.labels).toHaveLength(1)
      expectInside(g)
      expectClear(g)
      expectVisible(g)
    })
  })
})

describe('其他排法', () => {
  it('中間隔一張卡、那張往右凸出：線繞到它外面', async () => {
    const g = await draw(mutual(304, [{ id: 'c', x: 322, y: 152 }]))
    expect(dotted(g)).toEqual(['b:yes'])
    expect(g.edges['b:yes'].pts[1].x).toBeCloseTo(566, 0)
    expect(g.edges['a:yes'].pts[1].x).toBeCloseTo(546, 0)
    expectInside(g)
    expectClear(g)
    expectVisible(g)
  })

  it('從入口走不到的迴圈：一樣點狀、一樣有字', async () => {
    const def = defOf('s', [
      { id: 's', x: 0, y: 0 },
      { id: 'a', x: 272, y: 0, out: { yes: 'b' } },
      { id: 'b', x: 272, y: 152, out: { yes: 'a' } },
    ])
    const g = await draw(def)
    expect(dotted(g)).toEqual(['b:yes'])
    expect(g.labels).toHaveLength(1)
    expectInside(g)
    expectClear(g)
    expectVisible(g)
    expect(legend(def)).toBeTruthy()
  })

  it('兩個出口接同一個目標：兩條都點狀、重疊、字一個', async () => {
    const g = await draw(defOf('t', [
      { id: 't', x: 0, y: 0, out: { yes: 'a' } },
      { id: 'a', x: 272, y: 0, out: { yes: 't', no: 't' } },
    ]))
    expect(dotted(g)).toEqual(['a:no', 'a:yes'])
    expect(g.labels).toHaveLength(1)
    expectInside(g)
  })

  it('沒有繞回去的上下排與往左：沒有點狀線、沒有字、沒有圖例', async () => {
    const def = defOf('a', [
      { id: 'a', x: 272, y: 0, out: { yes: 'b' } },
      { id: 'b', x: 272, y: 152, out: { yes: 'c' } },
      { id: 'c', x: 0, y: 304 },
    ])
    const g = await draw(def)
    expect(dotted(g)).toEqual([])
    expect(g.labels).toEqual([])
    expectInside(g)
    expectClear(g)
    expect(legend(def)).toBeNull()
  })

  it('五組以上的高卡片：各列從自己那一列出來，上下緣用實際高度', async () => {
    const g = await draw(defOf('t', [
      { id: 't', x: 0, y: 0, out: { yes: 's' } },
      { id: 's', x: 272, y: 0, type: 'SplitTestNode', out: { v1: 'u', v2: 't', v3: 't' } },
      { id: 'u', x: 272, y: 244, out: { yes: 's' } },
    ]))
    expect(dotted(g)).toEqual(['s:v2', 's:v3', 'u:yes'])
    expect(g.cards.s.h).toBe(212)
    expect(g.edges['s:v2'].pts[0].y).toBeCloseTo(104, 0)
    expect(g.edges['s:v3'].pts[0].y).toBeCloseTo(132, 0)
    // 回到高卡片：接在它實際的下緣
    expect(g.edges['u:yes'].pts.at(-1)!.y).toBeCloseTo(212, 0)
    expectInside(g)
    expectClear(g)
    expectVisible(g)
  })
})

describe('往左的迴圈，隔壁在下一排：線不從任何卡片底下過', () => {
  // 來源 (800,400)、目標 (400,400)；底下那一段在 556。欄距 → 上下空隙 → 右／左實際用的距離
  const RIGHT: Record<string, number> = { '32/32': 24, '32/48': 40, '32/72': 44, '40/32': 24, '40/48': 44, '40/72': 44, '100/32': 24, '100/48': 44, '100/72': 44 }
  const LEFT: Record<string, number> = { '32/32': 24, '32/48': 32, '32/72': 32, '40/32': 32, '40/48': 32, '40/72': 32, '100/32': 32, '100/48': 32, '100/72': 32 }
  const loopLeft = (next: Card) =>
    defOf('b', [
      { id: 'b', x: 400, y: 400, out: { yes: 'a' } },
      { id: 'a', x: 800, y: 400, out: { yes: 'b' } },
      next,
    ])
  describe.each([32, 40, 100])('上下空隙 %i', (gap) => {
    it.each([32, 48, 72])('右邊，欄距 %i', async (n) => {
      const g = await draw(loopLeft({ id: 'n', x: 1000 + n, y: 520 + gap }))
      const e = g.edges['a:yes']
      expect(e.pts, `往左的折線：${e.d}`).toHaveLength(6)
      expect(e.dotted).toBe(true)
      expect(e.pts[1].x - 1000).toBeCloseTo(RIGHT[`${gap}/${n}`], 0)
      expect(e.pts[2].y).toBeCloseTo(556, 0)
      expectInside(g)
      expectClear(g)
      expectVisible(g)
    })
    it.each([32, 48, 72])('左邊，欄距 %i', async (n) => {
      const g = await draw(loopLeft({ id: 'n', x: 200 - n, y: 520 + gap }))
      const e = g.edges['a:yes']
      expect(e.pts, `往左的折線：${e.d}`).toHaveLength(6)
      expect(400 - e.pts[3].x).toBeCloseTo(LEFT[`${gap}/${n}`], 0)
      expect(e.pts[2].y).toBeCloseTo(556, 0)
      expectInside(g)
      expectClear(g)
      expectVisible(g)
    })
  })
})

describe('兩個「再等一輪」太近只寫一次（比字的中心）', () => {
  /** 兩張卡各有一條往右的回頭線到 t；字在來源卡右上方，兩個字的差就是兩張卡的差 */
  const two = (dx: number, dy: number) =>
    defOf('t', [
      // t 比兩張來源卡高：來源上緣不小於 24，兩個字都寫在上方
      { id: 't', x: 600, y: 200, out: { yes: 'p', no: 'q' } },
      { id: 'p', x: 0, y: 300, out: { yes: 't' } },
      { id: 'q', x: dx, y: 300 + dy, out: { yes: 't' } },
    ])
  it.each([
    [63, 0, 1], [64, 0, 2], [0, 15, 1], [0, 16, 2], [63, 15, 1], [63, 16, 2], [64, 15, 2], [0, 0, 1],
  ])('左右差 %i、上下差 %i → %i 個', async (dx, dy, n) => {
    const g = await draw(two(dx, dy))
    expect(dotted(g)).toEqual(['p:yes', 'q:yes'])
    expect(g.labels).toHaveLength(n)
    // 留先畫的那個
    expect(g.labels[0].edge).toBe('p:yes')
    expect(g.labels[0].x).toBeCloseTo(200, 0)
  })

  it.each([[63, 1], [64, 2]])('靠右的字中心是 x − 32：跟置中的字左右差 %i → %i 個', async (dx, n) => {
    // a→b 回到前面（字置中在 584,593）；r→t 往右回頭（字靠右在 r 的右緣、上緣減 8）
    const rx = 584 + dx - 168
    const g = await draw(defOf('b', [
      { id: 'b', x: 400, y: 600, out: { yes: 'a', no: 't' } },
      { id: 'a', x: 400, y: 400, out: { yes: 'b' } },
      { id: 't', x: 900, y: 601, out: { yes: 'r' } },
      { id: 'r', x: rx, y: 601, out: { yes: 't' } },
    ]))
    expect(g.labels).toHaveLength(n)
  })
})

describe('圖的邊距', () => {
  const margins = (def: Def) => {
    const m = buildModel(def, null)
    return {
      left: Math.min(...m.nodes.map((n) => n.x)),
      top: Math.min(...m.nodes.map((n) => n.y)),
      right: m.width - Math.max(...m.nodes.map((n) => n.x + 200)),
      bottom: m.height - Math.max(...m.nodes.map((n) => n.y + n.h)),
    }
  }
  it('全部往右：照舊 16', () => {
    expect(margins(pair(672, 400, false))).toEqual({ left: 16, top: 16, right: 16, bottom: 32 })
  })
  it('往右的回頭線（去程往左）：照去程加邊距，沒有往左的迴圈就不加底部', () => {
    expect(margins(pair(672, 400, true))).toEqual({ left: 40, top: 16, right: 52, bottom: 32 })
  })
  it.each([false, true])('有上下排的線（繞回去=%s）：左 40、右 52、底 32', (loop) => {
    expect(margins(pair(400, 600, loop))).toEqual({ left: 40, top: 16, right: 52, bottom: 32 })
  })
  it('往左但沒有繞回去：左 40、右 52、底 32', () => {
    expect(margins(pair(0, 400, false))).toEqual({ left: 40, top: 16, right: 52, bottom: 32 })
  })
  it('往左的迴圈：底部 60', () => {
    expect(margins(pair(0, 400, true))).toEqual({ left: 40, top: 16, right: 52, bottom: 60 })
  })
})

describe('buildModel 的 lane 與 back', () => {
  it('回到前面的是 loop、同一對反方向的是 beside、其他不傳', () => {
    const m = buildModel(mutual(152, [{ id: 'c', x: 544, y: 76 }], { no: 'c' }), null)
    const got = Object.fromEntries(m.edges.map((e) => [e.id, [e.back, (e as { lane?: string }).lane]]))
    expect(got).toEqual({
      's:yes': [false, undefined],
      'a:yes': [false, 'beside'],
      'a:no': [false, undefined],
      'b:yes': [true, 'loop'],
    })
  })
})
