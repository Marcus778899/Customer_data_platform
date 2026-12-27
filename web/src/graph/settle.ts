// 卡片長高（5 組以上的 A/B 分流）後，已存版面上被蓋住的卡片往下讓開。只改顯示用的座標，左右位置與同欄上下順序不變。
import { CARD_H, CARD_W } from './card'

export type Positions = Record<string, { x: number; y: number }>

/**
 * 由上往下處理，只讓「因為有卡片比一般高才重疊」的卡往下移，移動會往下傳遞。
 * 以一般卡高就已重疊的（使用者自己擺的）不分開，上面那張移動時跟著移。
 * @param heightOf 各卡實際高度；@param base 這張圖的一般卡高；@param gap 讓開後留的間距
 */
export function pushDown(saved: Positions, heightOf: (id: string) => number, base: number, gap: number): Positions {
  const order = Object.keys(saved).sort((a, b) => saved[a].y - saved[b].y)
  const out: Positions = {}
  for (const id of order) {
    const q = saved[id]
    let y = q.y
    // 被某張推下去後可能又碰到先前看過的那張：推到不再變動為止
    for (let before = -Infinity; before !== y; ) {
      before = y
      for (const [other, placed] of Object.entries(out)) {
        const p = saved[other]
        if (Math.abs(p.x - q.x) >= CARD_W) continue
        const dy = q.y - p.y
        const piled = dy < CARD_H
        if (piled) y = Math.max(y, placed.y + dy)
        // 本來自己疊著、但已被別張推開到超過一般卡高的，也不能停在高卡片中間
        const bottom = placed.y + heightOf(other)
        if ((!piled || y - placed.y >= CARD_H) && y < bottom && (heightOf(other) > base || placed.y > p.y)) y = bottom + gap
      }
    }
    out[id] = { x: q.x, y }
  }
  return out
}
