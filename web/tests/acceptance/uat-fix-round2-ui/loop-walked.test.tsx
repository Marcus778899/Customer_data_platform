// @vitest-environment jsdom
/**
 * 第 2 輪：兩條迴圈線重疊時，客戶走過的那一條拿到「再等一輪」並最後畫（藍色實際路線不被灰線蓋住）；
 * 都走過、都沒走過時跟原本一樣（第一個出口）。字的底不可以切到正下方不相干的實線。
 * 要靠瀏覽器截圖確認：旅程進度頁的藍線與箭頭、字後面的底。
 */
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { FlowGraph } from '../../../src/graph/FlowGraph'
import { buildModel, deriveOverlay } from '../../../src/graph/model'
import { defOf, draw, stubFlow, type Def } from '../uat-fix-journey-ui/draw'
import { entersCard, labelBox, vertices } from '../uat-fix-journey-ui/geometry'

beforeAll(stubFlow)
afterEach(cleanup)

type Trace = Parameters<typeof deriveOverlay>[1]
/** [節點, 走的出口]；最後一步還沒離開 */
const traceOf = (def: Def, steps: [string, string?][]) =>
  steps.map(([id, out], i) => ({
    seq: i + 1, node_id: id, node_type: def.nodes.find((n) => n.id === id)!.type, node_name: id,
    entered_at: '2026-10-18T02:00:00Z', exited_at: out ? '2026-10-18T02:00:00Z' : null, out_port: out ?? null,
    decision_reason: '', evaluated: {},
  })) as unknown as Trace

const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
const zOf = (el: Element) => Number((el.closest('svg') as SVGSVGElement | null)?.style.zIndex || 0)

const CASES = [
  ['發送：送出後／被略過時', 'SendMessageNode', ['sent', 'skipped']],
  ['條件：是／否', 'ConditionNode', ['yes', 'no']],
] as const

describe.each(CASES)('%s 接回同一張卡', (_n, type, [first, second]) => {
  const defWith = (reverse: boolean) => {
    const out: [string, string][] = [[first, 'm'], [second, 'm']]
    return defOf('m', [
      { id: 'm', x: 300, y: 0, out: { next: 'w' }, type: 'MergeNode' },
      { id: 'w', x: 572, y: 0, out: { next: 's' }, type: 'WaitDelayNode' },
      { id: 's', x: 400, y: 200, out: Object.fromEntries(reverse ? out.reverse() : out), type },
    ])
  }
  const lap = (port?: string): [string, string?][] => [['m', 'next'], ['w', 'next'], ['s', port]]

  it.each([
    [`走過「${second}」`, [...lap(second), ['m']], second, first],
    [`走過「${first}」`, [...lap(first), ['m']], first, second],
    ['兩條都走過（先後者）', [...lap(second), ...lap(first), ['m']], first, second],
    ['兩條都走過（先前者）', [...lap(first), ...lap(second), ['m']], first, second],
    ['兩條都沒走過', [['m', 'next'], ['w']], first, second],
  ] as [string, [string, string?][], string, string][])('%s → 字在該在的那條、那條最後畫', async (_c, steps, on, other) => {
    for (const reverse of [false, true]) {
      cleanup()
      const def = defWith(reverse)
      const overlay = deriveOverlay(def, traceOf(def, steps), 'WAITING')!
      const model = buildModel(def, overlay)
      const { container } = render(<FlowGraph model={model} label="流程圖" />)
      await waitFor(() => expect(container.querySelectorAll('path.react-flow__edge-path').length).toBe(model.edges.length))
      const edge = (port: string) => container.querySelector(`[data-testid="rf__edge-s:${port}"]`)!
      const texts = container.querySelectorAll('text.e-label')
      expect(texts, '字只寫一次').toHaveLength(1)
      expect(texts[0].closest('[data-testid^="rf__edge-"]')!.getAttribute('data-testid'), `鍵順序倒過來=${reverse}`).toBe(`rf__edge-s:${on}`)
      expect(zOf(edge(on))).toBeGreaterThanOrEqual(zOf(edge(other)))
      if (zOf(edge(on)) === zOf(edge(other))) expect(before(edge(other), edge(on)), `s:${on} 要最後畫`).toBe(true)
    }
  })
})

describe('字的底不切正下方的實線（同一排、往右的迴圈、字在卡片下面）', () => {
  // b 是入口在右邊：b→a 往左（實線，從卡片下方繞）、a→b 是往右的迴圈，字放在 a 右下方
  const pair = (bx: number) =>
    defOf('b', [
      { id: 'a', x: 400, y: 0, out: { yes: 'b' } },
      { id: 'b', x: bx, y: 0, out: { yes: 'a' } },
    ])

  it.each([672, 640, 900])('右邊那張在 x=%i', async (bx) => {
    const d = await draw(pair(bx))
    const dotted = d.edges['a:yes']
    const solid = d.edges['b:yes']
    expect(dotted.dotted, '前置條件').toBe(true)
    expect(solid.dotted, '前置條件').toBe(false)
    expect(d.labels).toHaveLength(1)
    const box = labelBox(d.labels[0])
    // 前置條件：實線有一段水平線從字的正下方（字框下緣到下面 4px）整段經過
    expect(
      solid.pts.some((p, i) => {
        const q = solid.pts[i - 1]
        return !!q && Math.abs(p.y - q.y) < 0.01 && p.y >= box.y + box.h && p.y <= box.y + box.h + 4 &&
          Math.min(p.x, q.x) <= box.x && Math.max(p.x, q.x) >= box.x + box.w
      }),
    ).toBe(true)
    const g = document.querySelector('[data-testid="rf__edge-a:yes"]')!
    const rect = g.querySelector('rect')!
    expect(rect, '字後面有底').not.toBeNull()
    const n = (k: string) => Number(rect.getAttribute(k))
    const bg = { x: n('x'), y: n('y'), w: n('width'), h: n('height') }
    const raw = vertices(document.querySelector('[data-testid="rf__edge-b:yes"] path.react-flow__edge-path')!.getAttribute('d')!)
    expect(entersCard(raw, bg), '實線穿過字的底，會缺一段').toBe(false)
    // 底仍蓋得住字
    const t = g.querySelector('text.e-label')!
    const own = labelBox({ x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), anchor: t.getAttribute('text-anchor')! })
    expect(bg.x).toBeLessThanOrEqual(own.x)
    expect(bg.x + bg.w).toBeGreaterThanOrEqual(own.x + own.w)
    expect(bg.y).toBeLessThanOrEqual(own.y + 2)
    expect(bg.y + bg.h).toBeGreaterThanOrEqual(own.y + own.h - 3)
  })
})
