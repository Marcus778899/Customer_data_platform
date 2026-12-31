/** uat-fix-journey-ui：流程圖幾何。只讀路徑字串與座標，不呼叫實作來算期望值。 */
export interface Pt { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** 折線頂點：M、每個 Q 的控制點（折角），以及後面不是接著 Q 的 L */
export function vertices(d: string): Pt[] {
  const cmds = [...d.matchAll(/([MLQ])([^MLQ]*)/g)].map((m) => ({ c: m[1], n: (m[2].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number) }))
  const out: Pt[] = []
  cmds.forEach((cmd, i) => {
    if (cmd.c === 'L' && cmds[i + 1]?.c === 'Q') return
    const p = { x: cmd.n[0], y: cmd.n[1] }
    const last = out[out.length - 1]
    if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 0.01) out.push(p)
  })
  return out
}

export const lengthOf = (pts: Pt[]) => pts.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0)

/** 折線每 0.5px 取一點 */
function sample(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  pts.slice(1).forEach((b, i) => {
    const a = pts[i]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5))
    for (let k = i === 0 ? 0 : 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })
  })
  return out
}

function distTo(p: Pt, pts: Pt[]): number {
  let best = Infinity
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const len = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len)) : 0
    best = Math.min(best, Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)))
  }
  return best
}

/**
 * 點狀線被蓋掉的比例：跟任一實線相差 2px 以內的長度 ÷ 點狀線全長。
 * 同一張卡出來還沒分開的那一段（sameSource）、進同一張卡已經合起來的那一段（sameTarget）不算被蓋掉。
 */
export function covered(dotted: Pt[], solids: { pts: Pt[]; sameSource: boolean; sameTarget: boolean }[]): number {
  const s = sample(dotted)
  const hit = s.map(() => false)
  for (const line of solids) {
    const near = s.map((p) => distTo(p, line.pts) <= 2)
    let from = 0
    let to = s.length
    if (line.sameSource) while (from < to && near[from]) from++
    if (line.sameTarget) while (to > from && near[to - 1]) to--
    for (let i = from; i < to; i++) if (near[i]) hit[i] = true
  }
  return hit.filter(Boolean).length / s.length
}

/** 折線有沒有穿進卡片（碰到邊緣不算） */
export function entersCard(pts: Pt[], r: Rect): boolean {
  return sample(pts).some((p) => p.x > r.x + 1.5 && p.x < r.x + r.w - 1.5 && p.y > r.y + 0.5 && p.y < r.y + r.h - 0.5)
}

/** 「再等一輪」約 64×16；y 是基線 */
export const labelBox = (l: { x: number; y: number; anchor: string }): Rect => ({
  x: l.anchor === 'end' ? l.x - 64 : l.x - 32,
  y: l.y - 13,
  w: 64,
  h: 16,
})
export const overlapping = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
