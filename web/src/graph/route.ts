// 兩張流程圖共用的連線路徑（docs/ui/canvas-interaction.md §1「路徑」、docs/ui/uat-fix-v0.5.0.md 2.1）：只用絕對座標指令 M L C Q。
// 目標在來源右邊：曲線；目標在左邊（不同欄）：從來源右側出、在所有卡片下方繞過去、接目標左緣中點；
// 同一欄：從來源右側出、在欄外上下走、接目標上緣（目標在下）或下緣（目標在上）中點。
// 迴圈跟它的去程不能走同一條路：lane 是 'loop'（會回到前面）或 'beside'（同一對卡片的反方向）時走法另算。
import { CARD_H, CARD_W, LOOP_LEFT, LOOP_OUT, LOOP_RIGHT, ROUTE_OUT } from './card'

export interface Pt {
  x: number
  y: number
}
/** 卡片左上角；h 省略時是一般高度 */
export interface CardPos extends Pt {
  h?: number
}
const heightOf = (p: CardPos) => p.h ?? CARD_H
export type RouteKind = 'forward' | 'back' | 'column'
export type Lane = 'loop' | 'beside' | undefined
/** 移除鈕相對路線中點的偏好方向 */
export type Side = 'up' | 'down' | 'right'

export interface Route {
  d: string
  kind: RouteKind
  /** 路徑頂點（曲線以起訖點代表），算長度與找中點用 */
  points: Pt[]
  end: Pt
  /** 標籤與移除鈕的錨點 */
  mid: Pt
  side: Side
  /** 路徑長度（流程座標） */
  length: number
}

const RADIUS = 8
const SMALL_GAP = 48

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const lengthOf = (pts: Pt[]) => pts.slice(1).reduce((n, p, i) => n + dist(pts[i], p), 0)
const fmt = (n: number) => String(Math.round(n * 100) / 100)
const at = (p: Pt) => `${fmt(p.x)} ${fmt(p.y)}`

/** 折線加圓角：只有 M、L、Q 指令，Q 的控制點就是折角 */
export function polyPath(pts: Pt[], radius = RADIUS): string {
  let d = `M${at(pts[0])}`
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]
    const cur = pts[i]
    const next = pts[i + 1]
    const r = Math.min(radius, dist(prev, cur) / 2, dist(cur, next) / 2)
    if (r < 0.5) {
      d += ` L${at(cur)}`
      continue
    }
    const a = { x: cur.x + ((prev.x - cur.x) / dist(prev, cur)) * r, y: cur.y + ((prev.y - cur.y) / dist(prev, cur)) * r }
    const b = { x: cur.x + ((next.x - cur.x) / dist(next, cur)) * r, y: cur.y + ((next.y - cur.y) / dist(next, cur)) * r }
    d += ` L${at(a)} Q${at(cur)} ${at(b)}`
  }
  return `${d} L${at(pts[pts.length - 1])}`
}

/** 連線分類：目標整張卡在來源右邊＝forward；整張卡在左邊＝back；左右有重疊＝同一欄 */
export function routeKind(a: Pt, b: Pt): RouteKind {
  if (b.x >= a.x + CARD_W) return 'forward'
  if (b.x <= a.x - CARD_W) return 'back'
  return 'column'
}

/** 「會回到前面」只看旅程的接法（loops 來自 findLoops），跟卡片放在哪無關 */
export function laneOf(loops: readonly { from: string; to: string }[]): (source: string, target: string) => Lane {
  const pairs = new Set(loops.map((l) => JSON.stringify([l.from, l.to])))
  return (source, target) =>
    pairs.has(JSON.stringify([source, target])) ? 'loop' : pairs.has(JSON.stringify([target, source])) ? 'beside' : undefined
}

/** 隔壁距離 n 時迴圈離卡片多遠：max 與（n − 8）取小的；n 不到 16 時是一半 */
const loopOut = (n: number, max: number) => (n < 16 ? n / 2 : Math.min(max, n - 8))

/** 上下排的直線離右緣多遠 */
function columnOut(lane: Lane, n: number): number {
  if (!lane) return ROUTE_OUT
  const loop = loopOut(n, LOOP_RIGHT)
  if (lane === 'loop') return loop
  return loop < ROUTE_OUT ? loop / 2 : Math.min(ROUTE_OUT, loop - 12)
}

/** 有 lane 的上下排：橫線離目標多遠。gap < 0 表示沒有空隙 */
function laneDrop(lane: 'loop' | 'beside', gap: number): number {
  const max = lane === 'loop' ? 12 : 24
  if (gap < 0) return max
  return gap < 24 ? gap / 4 : Math.min(max, (gap - 12) / 2)
}

/** 右緣 edge 到右邊最近一張卡的距離（高度碰到 top～bottom 的才算） */
const rightNeighbor = (cards: readonly CardPos[], edge: number, top: number, bottom: number) =>
  Math.min(Infinity, ...cards.filter((p) => p.x >= edge && p.y < bottom && p.y + heightOf(p) > top).map((p) => p.x - edge))

/** 左緣 edge 到左邊最近一張卡的距離 */
const leftNeighbor = (cards: readonly CardPos[], edge: number, top: number, bottom: number) =>
  Math.min(Infinity, ...cards.filter((p) => p.x + CARD_W <= edge && p.y < bottom && p.y + heightOf(p) > top).map((p) => edge - p.x - CARD_W))

/** 上下排有 lane 時的兩個轉折：直線的 x、橫線的 y。右緣依序試三種 */
function columnLane(lane: 'loop' | 'beside', from: Pt, a: CardPos, b: CardPos, endX: number, cards: readonly CardPos[]) {
  const ha = heightOf(a)
  const hb = heightOf(b)
  const down = b.y > a.y
  const top = Math.min(a.y, b.y)
  const bottom = Math.max(a.y + ha, b.y + hb)
  const others = cards.filter((p) => p.x !== a.x || p.y !== a.y)
  const sourceGap = down ? b.y - (a.y + ha) : a.y - (b.y + hb)
  const build = (edge: number) => {
    const xr = edge + columnOut(lane, rightNeighbor(cards, edge, top, bottom))
    const lo = Math.min(endX, xr)
    const hi = Math.max(endX, xr)
    // 空隙：目標到來源那一側最近一張卡（來源一定算，別的卡要跟橫線左右重疊）
    const between = others
      .filter((p) => p.x < hi && p.x + CARD_W > lo)
      .map((p) => (down ? b.y - (p.y + heightOf(p)) : p.y - (b.y + hb)))
      .filter((n) => n >= 0)
    const gap = sourceGap < 0 ? sourceGap : Math.min(sourceGap, ...between)
    const yy = down ? b.y - laneDrop(lane, gap) : b.y + hb + laneDrop(lane, gap)
    const hit = others.some((p) => {
      const h = heightOf(p)
      const across = from.y > p.y && from.y < p.y + h && p.x < xr && p.x + CARD_W > from.x
      const along = xr > p.x && xr < p.x + CARD_W && Math.max(from.y, yy) > p.y && Math.min(from.y, yy) < p.y + h
      return across || along
    })
    return { xr, yy, hit }
  }
  const own = a.x + CARD_W
  const bulging = cards
    .filter((p) => p.x + CARD_W > own && p.y < bottom && p.y + heightOf(p) > top)
    .map((p) => p.x + CARD_W)
    .sort((m, n) => m - n)
  const first = build(Math.max(a.x, b.x) + CARD_W)
  if (!first.hit) return first
  for (const edge of [own, ...bulging]) {
    const next = build(edge)
    if (!next.hit) return next
  }
  return first
}

/**
 * @param from 來源出口的流程座標（來源卡右緣）
 * @param a 來源卡左上角；@param b 目標卡左上角
 * @param cards 所有卡的左上角（繞行時避開）
 * @param lane 只影響不是往右的線；不傳走法不變
 */
export function routeEdge(from: Pt, a: CardPos, b: CardPos, cards: readonly CardPos[], lane?: Lane): Route {
  const kind = routeKind(a, b)
  const [ha, hb] = [heightOf(a), heightOf(b)]
  if (kind === 'forward') {
    const end = { x: b.x, y: b.y + hb / 2 }
    const c = Math.max(32, (end.x - from.x) / 2)
    return {
      d: `M${at(from)} C${fmt(from.x + c)} ${fmt(from.y)} ${fmt(end.x - c)} ${fmt(end.y)} ${at(end)}`,
      kind,
      points: [from, end],
      end,
      mid: { x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 },
      side: 'up',
      length: dist(from, end),
    }
  }
  if (kind === 'back') {
    const end = { x: b.x, y: b.y + hb / 2 }
    // 底下那一段：兩張卡與左右範圍內的卡片之中最低的下緣再往下 out
    const lowest = (x1: number, x2: number, out: number) =>
      Math.max(a.y + ha, b.y + hb, ...cards.filter((p) => p.x + CARD_W > x2 && p.x < x1).map((p) => p.y + heightOf(p))) + out
    let x1 = from.x + ROUTE_OUT
    let x2 = end.x - ROUTE_OUT
    let out = ROUTE_OUT
    if (lane === 'loop') {
      const right = a.x + CARD_W
      const top = Math.min(a.y, b.y)
      // 線走多深要看隔壁多遠、隔壁算不算又要看多深：先用最大的距離估
      const deepest = lowest(right + LOOP_RIGHT, b.x - LOOP_LEFT, LOOP_OUT)
      x1 = right + loopOut(rightNeighbor(cards, right, top, deepest), LOOP_RIGHT)
      x2 = b.x - loopOut(leftNeighbor(cards, b.x, top, deepest), LOOP_LEFT)
      out = LOOP_OUT
    }
    const yc = lowest(x1, x2, out)
    const points = [from, { x: x1, y: from.y }, { x: x1, y: yc }, { x: x2, y: yc }, { x: x2, y: end.y }, end]
    return { d: polyPath(points), kind, points, end, mid: { x: (x1 + x2) / 2, y: yc }, side: 'down', length: lengthOf(points) }
  }
  const down = b.y > a.y
  const end = { x: b.x + CARD_W / 2 + (lane === 'loop' ? 24 : 0), y: down ? b.y : b.y + hb }
  let xr = Math.max(a.x, b.x) + CARD_W + ROUTE_OUT
  let yy: number
  if (lane) ({ xr, yy } = columnLane(lane, from, a, b, end.x, cards))
  else {
    const gap = down ? b.y - (a.y + ha) : a.y - (b.y + hb)
    const near = down ? b.y - ROUTE_OUT : b.y + hb + ROUTE_OUT
    yy = gap >= SMALL_GAP || gap < 0 ? near : down ? (a.y + ha + b.y) / 2 : (b.y + hb + a.y) / 2
  }
  const points = [from, { x: xr, y: from.y }, { x: xr, y: yy }, { x: end.x, y: yy }, end]
  return { d: polyPath(points), kind, points, end, mid: { x: xr, y: (from.y + yy) / 2 }, side: 'right', length: lengthOf(points) }
}

/** 「再等一輪」的位置 */
export interface LoopLabel extends Pt {
  anchor: 'end' | 'middle'
}

/** @param route 往右的線傳 null（字在來源卡片右上方，上緣不到 24 就放下方）；其他寫在靠目標那一段橫線的中間 */
export function loopLabel(route: Route | null, a: CardPos): LoopLabel {
  if (!route || route.kind === 'forward') return { x: a.x + CARD_W, y: a.y >= 24 ? a.y - 8 : a.y + heightOf(a) + 20, anchor: 'end' }
  const [, , p, q] = route.points
  return { x: (p.x + q.x) / 2, y: p.y + 5, anchor: 'middle' }
}

/** 兩個字左右差不到 64、上下差不到 16 只寫先畫的那個（比字的中心；靠右的中心是 x − 32） */
export function dedupeLabels(labels: readonly (LoopLabel | null)[]): (LoopLabel | null)[] {
  const kept: Pt[] = []
  return labels.map((l) => {
    if (!l) return null
    const c = { x: l.anchor === 'end' ? l.x - 32 : l.x, y: l.y }
    if (kept.some((k) => Math.abs(k.x - c.x) < 64 && Math.abs(k.y - c.y) < 16)) return null
    kept.push(c)
    return l
  })
}

/** 兩條點狀線走到同一段時點要疊在一起，不然會填成實線：從終點往回對齊（往右的不用） */
export const loopDash = (route: Route | null) =>
  route && route.kind !== 'forward' ? { strokeDashoffset: -route.length } : undefined

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * 移除鈕在畫面（像素）的位置：長線（畫面上 >= 160px）用膠囊鈕放在中點上方 28px，短線用 44px 圓鈕放在中點；
 * 偏好位置超出可見範圍就換另一側，最後仍夾在可見範圍內（視覺評審問題 1）。
 * @param mid 路線中點的畫面座標；@param box 可見範圍；@param size 按鈕寬高
 */
export function placeRemove(mid: Pt, side: Side, long: boolean, box: Rect, size: { w: number; h: number }): Pt {
  const gap = 28
  const sideX = gap + size.w / 2
  const cands: Pt[] = long
    ? side === 'right'
      ? [{ x: mid.x + sideX, y: mid.y }, { x: mid.x - sideX, y: mid.y }]
      : side === 'down'
        ? [{ x: mid.x, y: mid.y + gap }, { x: mid.x, y: mid.y - gap }]
        : [{ x: mid.x, y: mid.y - gap }, { x: mid.x, y: mid.y + gap }]
    : [mid]
  const inside = (p: Pt) => p.x - size.w / 2 >= box.left && p.x + size.w / 2 <= box.right && p.y - size.h / 2 >= box.top && p.y + size.h / 2 <= box.bottom
  const hit = cands.find(inside) ?? cands[0]
  return {
    x: Math.min(Math.max(hit.x, box.left + size.w / 2), Math.max(box.left + size.w / 2, box.right - size.w / 2)),
    y: Math.min(Math.max(hit.y, box.top + size.h / 2), Math.max(box.top + size.h / 2, box.bottom - size.h / 2)),
  }
}
