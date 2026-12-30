/**
 * F-17 走線的數字（docs/ui/uat-fix-v0.5.0.md 2.1「流程圖的線」）。routeEdge 的第五個參數 lane 是規格定的介面。
 * 卡片 200×120，出口在右緣中點。期望值照規格手算。
 */
import { describe, expect, it } from 'vitest'
import { routeEdge, type CardPos, type Pt, type Route } from '../../../src/graph/route'
import * as card from '../../../src/graph/card'

type Lane = 'loop' | 'beside' | undefined
const route = (a: CardPos, b: CardPos, others: CardPos[] = [], lane?: Lane) =>
  (routeEdge as (from: Pt, a: CardPos, b: CardPos, cards: readonly CardPos[], lane?: Lane) => Route)(
    { x: a.x + 200, y: a.y + (a.h ?? 120) / 2 }, a, b, [a, b, ...others], lane,
  )
const p = (...xy: number[]) => Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] }))

const A = { x: 400, y: 400 }

it('新常數', () => {
  const c = card as unknown as Record<string, number>
  expect([c.LOOP_OUT, c.LOOP_RIGHT, c.LOOP_LEFT]).toEqual([36, 44, 32])
})

describe('上下排：八種位置 × 三種 lane', () => {
  // 名稱, 目標, loop 的點, beside 的點, 不傳的點
  it.each([
    ['正下', { x: 400, y: 600 }, p(600, 460, 644, 460, 644, 588, 524, 588, 524, 600), p(600, 460, 624, 460, 624, 576, 500, 576, 500, 600), p(600, 460, 624, 460, 624, 576, 500, 576, 500, 600)],
    ['左下（重疊）', { x: 300, y: 600 }, p(600, 460, 644, 460, 644, 588, 424, 588, 424, 600), p(600, 460, 624, 460, 624, 576, 400, 576, 400, 600), p(600, 460, 624, 460, 624, 576, 400, 576, 400, 600)],
    ['右下（重疊）', { x: 500, y: 600 }, p(600, 460, 744, 460, 744, 588, 624, 588, 624, 600), p(600, 460, 724, 460, 724, 576, 600, 576, 600, 600), p(600, 460, 724, 460, 724, 576, 600, 576, 600, 600)],
    ['正上', { x: 400, y: 200 }, p(600, 460, 644, 460, 644, 332, 524, 332, 524, 320), p(600, 460, 624, 460, 624, 344, 500, 344, 500, 320), p(600, 460, 624, 460, 624, 344, 500, 344, 500, 320)],
    ['左上（重疊）', { x: 300, y: 200 }, p(600, 460, 644, 460, 644, 332, 424, 332, 424, 320), p(600, 460, 624, 460, 624, 344, 400, 344, 400, 320), p(600, 460, 624, 460, 624, 344, 400, 344, 400, 320)],
    ['右上（重疊）', { x: 500, y: 200 }, p(600, 460, 744, 460, 744, 332, 624, 332, 624, 320), p(600, 460, 724, 460, 724, 344, 600, 344, 600, 320), p(600, 460, 724, 460, 724, 344, 600, 344, 600, 320)],
  ])('%s', (_n, b, loop, beside, plain) => {
    expect(route(A, b, [], 'loop').points).toEqual(loop)
    expect(route(A, b, [], 'beside').points).toEqual(beside)
    expect(route(A, b).points).toEqual(plain)
  })
})

describe('上下排：右側直線離右緣多遠（loop／beside）', () => {
  const B = { x: 400, y: 720 }
  it.each([
    [12, 6, 3], [16, 8, 4], [28, 20, 10], [32, 24, 12], [40, 32, 20], [48, 40, 24], [52, 44, 24], [72, 44, 24],
  ])('隔壁 %i → %i／%i', (n, loop, beside) => {
    const next = { x: 600 + n, y: 500 }
    expect(route(A, B, [next], 'loop').points[1].x - 600).toBe(loop)
    expect(route(A, B, [next], 'beside').points[1].x - 600).toBe(beside)
    expect(route(A, B, [next]).points[1].x - 600, '不傳 lane 不看隔壁').toBe(24)
  })
  it('高度沒碰到線經過的範圍的不算隔壁', () => {
    for (const y of [200, 900]) expect(route(A, B, [{ x: 632, y }], 'loop').points[1].x).toBe(644)
  })
  it('高度只跟其中一張卡碰到也算', () => {
    for (const y of [300, 800]) expect(route(A, B, [{ x: 632, y }], 'loop').points[1].x, `${y}`).toBe(624)
  })
})

describe('橫線離目標多遠（loop／beside／不傳）', () => {
  // 空隙 → loop, beside, 不傳
  const TABLE = [
    [8, 2, 2, 4], [16, 4, 4, 8], [23, 5.75, 5.75, 11.5], [24, 6, 6, 12], [32, 10, 10, 16], [40, 12, 14, 20], [48, 12, 18, 24], [60, 12, 24, 24], [96, 12, 24, 24],
  ]
  it.each(TABLE)('往下，空隙 %d', (gap, loop, beside, plain) => {
    const b = { x: 400, y: 520 + gap }
    expect(b.y - route(A, b, [], 'loop').points[2].y).toBe(loop)
    expect(b.y - route(A, b, [], 'beside').points[2].y).toBe(beside)
    expect(b.y - route(A, b).points[2].y).toBe(plain)
  })
  it.each(TABLE)('往上，空隙 %d', (gap, loop, beside, plain) => {
    const b = { x: 400, y: 280 - gap }
    const bottom = b.y + 120
    expect(route(A, b, [], 'loop').points[2].y - bottom).toBe(loop)
    expect(route(A, b, [], 'beside').points[2].y - bottom).toBe(beside)
    expect(route(A, b).points[2].y - bottom).toBe(plain)
  })
  it('高度重疊（沒有空隙）照 12 與 24', () => {
    const b = { x: 500, y: 460 }
    expect(route(A, b, [], 'loop').points[2].y).toBe(448)
    expect(route(A, b, [], 'beside').points[2].y).toBe(436)
  })
  it('中間有左右跟橫線重疊的卡：空隙從它量', () => {
    const b = { x: 400, y: 700 }
    const mid = { x: 340, y: 540 } // 右緣 540，下緣 660，離目標 40
    expect(b.y - route(A, b, [mid], 'loop').points[2].y).toBe(12)
    expect(b.y - route(A, b, [mid], 'beside').points[2].y).toBe(14)
  })
  it('左右沒跟橫線重疊的卡不影響空隙', () => {
    const b = { x: 400, y: 700 }
    expect(b.y - route(A, b, [{ x: 0, y: 560 }], 'beside').points[2].y).toBe(24)
  })
})

describe('上下排：右緣依序試三種', () => {
  it('中間那張往右凸出：用它的右緣', () => {
    const c = { x: 500, y: 540 }
    const b = { x: 400, y: 700 }
    expect(route(A, b, [c], 'loop').points[1].x).toBe(744)
    expect(route(A, b, [c], 'beside').points[1].x).toBe(724)
  })
  it('比較右邊的那張走不通、來源卡片走得通：用來源卡片', () => {
    const b = { x: 500, y: 700 }
    const d = { x: 660, y: 540 }
    expect(route(A, b, [d], 'loop').points[1].x).toBe(644)
  })
  it('凸出的卡有兩張：由左到右，第一個走得通的；隔壁照那一種自己看', () => {
    const b = { x: 400, y: 700 }
    const c = { x: 500, y: 540 }
    const e = { x: 720, y: 540 }
    expect(route(A, b, [e, c], 'loop').points[1].x).toBe(712)
  })
  it('都走不通：用比較右邊的那張，隔壁照它看', () => {
    const b = { x: 400, y: 700 }
    const f = { x: 610, y: 400 } // 擋在來源出口的橫線上
    expect(route(A, b, [f], 'loop').points[1].x).toBe(605)
  })
})

describe('往左', () => {
  const B = { x: 0, y: 400 }
  it.each([
    ['左', 400, 556, 544],
    ['左上', 200, 556, 544],
    ['左下', 600, 756, 744],
  ])('%s：loop 右 44、左 32、底下 36；beside 與不傳都是 24', (_n, y, loopBottom, bottom) => {
    const b = { x: 0, y }
    const end = y + 60
    expect(route(A, b, [], 'loop').points).toEqual(p(600, 460, 644, 460, 644, loopBottom, -32, loopBottom, -32, end, 0, end))
    for (const lane of ['beside', undefined] as const) {
      expect(route(A, b, [], lane).points, `${lane}`).toEqual(p(600, 460, 624, 460, 624, bottom, -24, bottom, -24, end, 0, end))
    }
  })
  // 右側同上下排的規則；左側 32 與（隔壁 − 8）取小的，隔壁不到 16 時是隔壁 ÷ 2
  it.each([
    [12, 6, 6], [16, 8, 8], [28, 20, 20], [40, 32, 32], [48, 40, 32], [72, 44, 32],
  ])('隔壁 %i → 右 %i、左 %i', (n, right, left) => {
    const a = { x: 800, y: 400 }
    const b = { x: 400, y: 400 }
    const pts = route(a, b, [{ x: 1000 + n, y: 400 }, { x: 200 - n, y: 400 }], 'loop').points
    expect(pts[1].x - 1000).toBe(right)
    expect(400 - pts[3].x).toBe(left)
    const beside = route(a, b, [{ x: 1000 + n, y: 400 }, { x: 200 - n, y: 400 }], 'beside').points
    expect([beside[1].x - 1000, 400 - beside[3].x]).toEqual([24, 24])
  })
  it('目標在左邊很遠、同一排隔壁沒有：B 以外不影響', () => {
    expect(route(A, B, [], 'loop').points[3].x).toBe(-32)
  })
})

describe('往右不受 lane 影響', () => {
  it.each(['loop', 'beside'] as const)('%s 跟不傳一樣', (lane) => {
    for (const y of [200, 400, 600]) expect(route(A, { x: 672, y }, [], lane).d).toBe(route(A, { x: 672, y }).d)
  })
})
