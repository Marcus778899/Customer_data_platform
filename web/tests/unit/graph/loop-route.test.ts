// 迴圈走線的純函式（docs/ui/uat-fix-v0.5.0.md 2.1）：判斷、字的位置與去重、點的對齊、各區間邊界
import { describe, expect, it } from 'vitest'
import { dedupeLabels, laneOf, loopDash, loopLabel, routeEdge, type CardPos, type Lane, type LoopLabel } from '../../../src/graph/route'

const route = (a: CardPos, b: CardPos, others: CardPos[] = [], lane?: Lane) =>
  routeEdge({ x: a.x + 200, y: a.y + (a.h ?? 120) / 2 }, a, b, [a, b, ...others], lane)
const at = (x: number, y: number, anchor: LoopLabel['anchor'] = 'middle'): LoopLabel => ({ x, y, anchor })

describe('laneOf', () => {
  const lane = laneOf([{ from: 'b', to: 'a' }])
  it('迴圈本身、同一對的反方向、其他', () => {
    expect([lane('b', 'a'), lane('a', 'b'), lane('a', 'c'), lane('c', 'b')]).toEqual(['loop', 'beside', undefined, undefined])
  })
  it('節點 ID 接起來相同的不混淆', () => {
    expect(laneOf([{ from: 'a b', to: 'c' }])('a', 'b c')).toBeUndefined()
  })
})

describe('右側直線的區間邊界', () => {
  const a = { x: 0, y: 0 }
  const b = { x: 0, y: 320 }
  const out = (n: number, lane: Lane) => route(a, b, [{ x: 200 + n, y: 100 }], lane).points[1].x - 200
  it.each([
    [0, 0, 0],
    [15, 7.5, 3.75],
    [16, 8, 4],
    [31, 23, 11.5],
    [32, 24, 12],
    [35, 27, 15],
    [36, 28, 16],
    [44, 36, 24],
    [51, 43, 24],
    [52, 44, 24],
    [53, 44, 24],
  ])('隔壁 %d → loop %d、beside %d', (n, loop, beside) => {
    expect([out(n, 'loop'), out(n, 'beside')]).toEqual([loop, beside])
  })
  it('高度只碰到邊緣不算隔壁', () => {
    // 範圍是 0～440
    expect(route(a, b, [{ x: 232, y: 440 }], 'loop').points[1].x).toBe(244)
    expect(route(a, b, [{ x: 232, y: 439 }], 'loop').points[1].x).toBe(224)
  })
})

describe('往左的迴圈', () => {
  it('高卡片在路上：底下多 36', () => {
    const r = route({ x: 800, y: 0 }, { x: 0, y: 0 }, [{ x: 400, y: 0, h: 352 }], 'loop')
    expect(r.mid.y).toBe(388)
  })
  // 估深度用 44／32 的範圍，隔壁近時實際範圍較窄：只落在兩者之差裡的高卡片不該把底部往下拉
  it.each([
    ['右側', 1032],
    ['左側', 176],
  ])('%s：底部照實際位置重算', (_side, x) => {
    const r = route({ x: 800, y: 400 }, { x: 400, y: 400 }, [{ x, y: 400, h: 352 }], 'loop')
    expect(r.mid.y).toBe(556)
  })
})

describe('loopLabel', () => {
  it('往右：上緣 24 以上寫上方，不到 24 寫下方（高卡片用實際高度）', () => {
    expect(loopLabel(null, { x: 0, y: 24 })).toEqual(at(200, 16, 'end'))
    expect(loopLabel(null, { x: 0, y: 23, h: 212 })).toEqual(at(200, 255, 'end'))
  })
  it('往左與上下排：靠目標那一段橫線的中間、y＋5', () => {
    const left = route({ x: 400, y: 0 }, { x: 0, y: 0 }, [], 'loop')
    expect(loopLabel(left, { x: 400, y: 0 })).toEqual(at((left.points[2].x + left.points[3].x) / 2, left.points[2].y + 5))
    const down = route({ x: 0, y: 0 }, { x: 0, y: 200 }, [], 'loop')
    expect(loopLabel(down, { x: 0, y: 0 })).toEqual(at((down.points[2].x + down.points[3].x) / 2, down.points[2].y + 5))
  })
})

describe('dedupeLabels', () => {
  const kept = (...labels: (LoopLabel | null)[]) => dedupeLabels(labels).map((l) => l !== null)
  it.each([
    [63, 15, false],
    [-63, -15, false],
    [64, 0, true],
    [-64, 0, true],
    [0, 16, true],
    [0, -16, true],
  ])('差 (%d, %d) → 第二個%s寫', (dx, dy, second) => {
    expect(kept(at(100, 100), at(100 + dx, 100 + dy))).toEqual([true, second])
  })
  it('靠右的字比中心 x − 32', () => {
    expect(kept(at(132, 100, 'end'), at(163, 100))).toEqual([true, false])
    expect(kept(at(132, 100, 'end'), at(164, 100))).toEqual([true, true])
  })
  it('只跟寫出來的比；沒有字的位置照舊是 null', () => {
    expect(kept(at(0, 0), at(40, 0), at(80, 0), null)).toEqual([true, false, true, false])
  })
})

describe('loopDash', () => {
  it('往右與沒有折線的不加；其他從終點往回對齊', () => {
    expect(loopDash(null)).toBeUndefined()
    expect(loopDash(route({ x: 0, y: 0 }, { x: 400, y: 0 }))).toBeUndefined()
    const r = route({ x: 400, y: 0 }, { x: 0, y: 0 }, [], 'loop')
    expect(loopDash(r)).toEqual({ strokeDashoffset: -r.length })
  })
})
