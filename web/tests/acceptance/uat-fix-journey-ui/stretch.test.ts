/**
 * F-17 上下拉開（docs/ui/uat-fix-v0.5.0.md 2.1「model.ts 的上下間距」）：有存過位置時，
 * y 換成 round((y − 最上面那張的 y) × (卡高＋32) ÷ (120＋32))；卡高 144 時是 176／152，120 時不變。
 */
import { describe, expect, it } from 'vitest'
import { buildModel, type TraceOverlay } from '../../../src/graph/model'
import type { Def } from './draw'

const variants = [1, 2, 3, 4, 5].map((i) => ({ port: `v${i}`, label: `組${i}`, weight: 20, is_control: i === 1 }))
/** 開始 → 中間（一般或五組分流）→ 結束，一直線 */
function chain(tall: boolean, layout: Record<string, [number, number]> | null): Def {
  return {
    name: 'x', description: null, settings: {}, entry_node: 's',
    nodes: [
      { id: 's', type: 'StartNode', name: 's', config: {}, outputs: { next: 'm' } },
      tall
        ? { id: 'm', type: 'SplitTestNode', name: 'm', config: { variants }, outputs: { v1: 'e' } }
        : { id: 'm', type: 'WaitDelayNode', name: 'm', config: {}, outputs: { next: 'e' } },
      { id: 'e', type: 'EndNode', name: 'e', config: {}, outputs: {} },
    ],
    layout: layout && { nodes: Object.fromEntries(Object.entries(layout).map(([id, [x, y]]) => [id, { x, y }])) },
  } as unknown as Def
}
const STATS = ['s', 'm', 'e'].map((node_id) => ({ node_id, entered: 1, visits: 1, current: 0, out_ports: {} })) as never
const TRACE: TraceOverlay = { visited: new Set(['s']), current: null, taken: new Set() }

const KINDS = [
  // 名稱, overlay, stats, 一般卡高, 五組卡高
  ['有人數', null, STATS, 144, 256],
  ['沒有人數', null, undefined, 120, 212],
  ['軌跡', TRACE, undefined, 144, 212],
] as const

/** 各卡上緣相對最上面那張 */
function tops(def: Def, overlay: TraceOverlay | null, stats: never) {
  const m = buildModel(def, overlay, stats)
  const y = Object.fromEntries(m.nodes.map((n) => [n.id, n.y]))
  const min = Math.min(...Object.values(y))
  expect(min, '最上面的卡仍留 16').toBe(16)
  return [y.s - min, y.m - min, y.e - min]
}
const scale = (y: number, cardH: number) => Math.round((y * (cardH + 32)) / 152)

describe.each(KINDS)('%s', (_n, overlay, stats, cardH, tallH) => {
  describe.each([false, true])('五組以上=%s', (tall) => {
    const t = (layout: Record<string, [number, number]> | null) => tops(chain(tall, layout), overlay, stats as never)

    it('有存位置：照比例拉開', () => {
      expect(t({ s: [0, 0], m: [272, 152], e: [544, 456] })).toEqual([0, scale(152, cardH), scale(456, cardH)])
    })

    it('整張圖平移後相對位置不變', () => {
      expect(t({ s: [-500, -333], m: [-228, -181], e: [44, 123] })).toEqual([0, scale(152, cardH), scale(456, cardH)])
    })

    it('沒存位置：不拉', () => {
      // 自動排版一直線、中心對齊
      const down = tall ? (tallH - cardH) / 2 : 0
      expect(t(null)).toEqual([down, 0, down])
    })

    it('只存一部分：照樣拉開（沒存的那張用自動排版的位置一起算）', () => {
      // m 沒存，自動排版放在上緣 16
      expect(t({ s: [0, 320], e: [544, 168] })).toEqual([scale(304, cardH), 0, scale(152, cardH)])
    })
  })
})

it('先減、再乘、再取整數', () => {
  // (47 − (−3)) × 176／152 = 57.9 → 58；兩邊先各自取整會變 57
  expect(tops(chain(false, { s: [0, -3], m: [272, 47], e: [544, -3] }), null, STATS)).toEqual([0, 58, 0])
})
