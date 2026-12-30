// @vitest-environment jsdom
/**
 * F-25：「再等一輪」後面要有一塊跟圖同色的底，線在字的兩側斷開。兩種做法都可以：
 *   (a) 字下面墊一個跟圖同色的矩形；(b) 字加跟圖同色的粗描邊（paint-order: stroke，寬 8 以上）。
 * 不管哪一種，經過那四個字的線都要畫在底與字的「下面」（同一張卡兩個出口的點狀線重疊，後畫的那條不可以蓋回字上），
 * 或者那條線自己用 mask／clip-path 挖掉。
 * 要靠瀏覽器截圖確認：底真的蓋住虛線、字沒有糊掉（旅程頁、旅程進度頁、看全圖、縮放）。
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { FlowGraph } from '../../../src/graph/FlowGraph'
import { buildModel } from '../../../src/graph/model'
import { defOf, stubFlow, type Card, type Def } from '../uat-fix-journey-ui/draw'
import { entersCard, labelBox, vertices } from '../uat-fix-journey-ui/geometry'
import { cascaded, inherited, value } from './css'

beforeAll(stubFlow)
afterEach(cleanup)

const W = 1440
const graphBg = () => value('var(--color-graph-bg)')

/** 畫的先後：外層 svg 的 z-index 在前，同層照 DOM 順序 */
const zOf = (el: Element) => Number((el.closest('svg') as SVGSVGElement | null)?.style.zIndex || 0)
const before = (a: Element, b: Element) =>
  zOf(a) !== zOf(b) ? zOf(a) < zOf(b) : !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
const masked = (path: Element) => {
  for (let n: Element | null = path; n && n.tagName !== 'svg'; n = n.parentElement) {
    const s = cascaded(n, W)
    if (n.hasAttribute('mask') || n.hasAttribute('clip-path') || s.mask || s['clip-path']) return true
  }
  return false
}
const paint = (el: Element, prop: string) => value(cascaded(el, W)[prop] ?? el.getAttribute(prop) ?? undefined)

function expectBacked(container: HTMLElement) {
  const texts = [...container.querySelectorAll<SVGTextElement>('text.e-label')]
  expect(texts.length, '圖上要有「再等一輪」').toBeGreaterThan(0)
  const paths = [...container.querySelectorAll('path.react-flow__edge-path')]
  for (const t of texts) {
    expect(t.textContent).toBe('再等一輪')
    const box = labelBox({ x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), anchor: t.getAttribute('text-anchor') ?? 'start' })
    const crossing = paths.filter((p) => entersCard(vertices(p.getAttribute('d')!), box) && !masked(p))
    const rect = [...container.querySelectorAll('rect')].find((r) => {
      const n = (a: string) => Number(r.getAttribute(a))
      return (
        before(r, t) &&
        paint(r, 'fill') === graphBg() &&
        n('x') <= box.x + 2 &&
        n('y') <= box.y + 2 &&
        n('x') + n('width') >= box.x + box.w - 2 &&
        n('y') + n('height') >= box.y + box.h - 3
      )
    })
    const halo =
      value(inherited(t, 'stroke', W)) === graphBg() &&
      (inherited(t, 'paint-order', W) ?? '').startsWith('stroke') &&
      parseFloat(value(inherited(t, 'stroke-width', W)) ?? '0') >= 8
    expect(!!rect || halo, '字後面要有跟圖同色的底（矩形，或寬 8 以上的描邊）').toBe(true)
    const under = rect ?? t
    for (const p of crossing) {
      expect(before(p, under), `線 ${p.getAttribute('id')} 畫在「再等一輪」上面，字會被劃過`).toBe(true)
    }
    expect(value(inherited(t, 'fill', W)), '字不可以跟底同色').not.toBe(graphBg())
  }
}

const card = (id: string, x: number, y: number, out: Record<string, string> = {}, type?: string): Card => ({ id, x, y, out, type })
/** b 是入口、b→a、a→b：a→b 是回到前面的那條 */
const pair = (x: number, y: number) => defOf('b', [card('a', 400, 400, { yes: 'b' }), card('b', x, y, { yes: 'a' })])
const DEFS: [string, Def][] = [
  ['往右', pair(672, 400)],
  ['往左', pair(0, 400)],
  ['上下排：往上', pair(400, 200)],
  ['上下排：往下', pair(400, 600)],
  [
    '兩個出口都接回上排同一張卡（uat 的重現）',
    defOf('m', [
      card('m', 300, 0, { next: 'w' }, 'MergeNode'),
      card('w', 572, 0, { next: 's' }, 'WaitDelayNode'),
      card('s', 400, 200, { sent: 'm', skipped: 'm' }, 'SendMessageNode'),
    ]),
  ],
]

const statsOf = (def: Def) => def.nodes.map((n) => ({ node_id: n.id, entered: 2, visits: 2, current: 1, out_ports: {} }))
const overlayOf = (def: Def) => ({ visited: new Set(def.nodes.map((n) => n.id)), current: def.nodes[0].id, taken: new Set<string>() })
const PAGES: [string, (d: Def) => ReturnType<typeof buildModel>][] = [
  ['旅程頁（沒人數）', (d) => buildModel(d, null)],
  ['旅程頁（有人數）', (d) => buildModel(d, null, statsOf(d))],
  ['旅程進度頁', (d) => buildModel(d, overlayOf(d))],
]

const pct = () => Number(/(\d+)%/.exec(document.querySelector('.pct')!.textContent!)![1])
function zoomTo(target: number) {
  for (let i = 0; i < 30 && pct() !== target; i++) fireEvent.click(screen.getByRole('button', { name: pct() > target ? '縮小' : '放大' }))
  expect(pct()).toBe(target)
}

async function show(model: ReturnType<typeof buildModel>) {
  const { container } = render(<FlowGraph model={model} label="流程圖" />)
  await waitFor(() => expect(container.querySelectorAll('path.react-flow__edge-path').length).toBe(model.edges.length))
  return container
}

describe.each(PAGES)('%s', (_p, modelOf) => {
  it.each(DEFS)('%s：縮放 100%、60%、看全圖都有底，線不蓋到字', async (_n, def) => {
    const c = await show(modelOf(def))
    zoomTo(100)
    expectBacked(c)
    zoomTo(60)
    expectBacked(c)
    fireEvent.click(screen.getByRole('button', { name: '看全圖' }))
    expectBacked(c)
  })
})

describe('不該變的', () => {
  it('兩個出口接回同一張卡：字仍只寫一次', async () => {
    const c = await show(buildModel(DEFS[4][1], null))
    expect(c.querySelectorAll('text.e-label')).toHaveLength(1)
  })
  it('沒有迴圈的旅程：沒有字、沒有墊底的矩形、線沒有虛線', async () => {
    const c = await show(buildModel(defOf('a', [card('a', 0, 0, { yes: 'b' }), card('b', 272, 0, { yes: 'c' }), card('c', 0, 200)]), null))
    expect(c.querySelectorAll('text.e-label')).toHaveLength(0)
    expect(c.querySelectorAll('g.react-flow__edge rect')).toHaveLength(0)
    expect(c.querySelectorAll('path.react-flow__edge-path.back')).toHaveLength(0)
  })
})
