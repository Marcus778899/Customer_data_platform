// @vitest-environment jsdom
/**
 * F-17 編輯畫布（docs/ui/uat-fix-v0.5.0.md 2.1）：點狀線只看旅程的接法（會不會回到前面），不看卡片位置；線旁不寫字。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, editorBackend, openEditor, resetEnv, teardown, waitFor, type Def } from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import { boxes } from '../canvas-card-ui/fixtures'
import { lengthOf, vertices } from './geometry'

beforeEach(() => { resetEnv(); mockLayout() })
afterEach(() => { cleanup(); teardown(); restoreLayout() })

const n = (id: string, type: string, outputs: Record<string, string>) => ({
  id, type, name: id, outputs,
  config: type === 'EventSourceNode' ? { event_name: 'cart_item_added' } : type === 'WaitDelayNode' ? { duration: 'PT1H' } : {},
})
const defOf = (nodes: ReturnType<typeof n>[]): Def => ({ name: '線', description: null, settings: {}, entry_node: 'start', nodes })

async function open(def: Def, at: Record<string, [number, number]>) {
  const edges = def.nodes.reduce((sum, x) => sum + Object.keys(x.outputs).length, 0)
  editorBackend({ def, layout: { nodes: Object.fromEntries(Object.entries(at).map(([id, [x, y]]) => [id, { x, y }])) } })
  await openEditor()
  await waitFor(() => expect(document.querySelectorAll('[data-testid^="rf__edge-"] path.react-flow__edge-path')).toHaveLength(edges))
  return (id: string) => {
    const p = document.querySelector<SVGPathElement>(`[data-testid="rf__edge-${id}"] path.react-flow__edge-path`)!
    return { dotted: p.classList.contains('back'), offset: p.style.strokeDashoffset, pts: vertices(p.getAttribute('d')!) }
  }
}
const box = (id: string) => boxes().find((b) => b.id === id)!

const HEAD = [n('start', 'StartNode', { next: 'src' }), n('src', 'EventSourceNode', { next: 'c' })]
const TOP: Record<string, [number, number]> = { start: [0, 0], src: [272, 0] }

describe('沒有繞回去：放在哪都是實線', () => {
  it.each([
    ['正下', [544, 200]],
    ['左下重疊', [444, 200]],
    ['右下重疊', [644, 200]],
    ['左下', [0, 200]],
    ['右下', [900, 200]],
  ] as const)('%s', async (_n, pos) => {
    const edge = await open(defOf([...HEAD, n('c', 'WaitDelayNode', { next: 'w' }), n('w', 'WaitDelayNode', {})]), { ...TOP, c: [544, 0], w: [...pos] })
    expect(edge('c:next').dotted).toBe(false)
    expect(edge('c:next').offset).toBe('')
    expect(document.body.textContent).not.toContain('再等一輪')
  })
})

describe('真的會回到前面', () => {
  it('上下互相接：回程點狀、走在去程外面；去程實線', async () => {
    const edge = await open(defOf([...HEAD, n('c', 'WaitDelayNode', { next: 'w' }), n('w', 'WaitDelayNode', { next: 'c' })]), {
      ...TOP, c: [544, 0], w: [544, 200],
    })
    const back = edge('w:next')
    const go = edge('c:next')
    expect([back.dotted, go.dotted]).toEqual([true, false])
    const right = box('c').x + 200
    expect(back.pts[1].x - right).toBeCloseTo(44, 0)
    expect(go.pts[1].x - right).toBeCloseTo(24, 0)
    expect(parseFloat(back.offset)).toBeCloseTo(-lengthOf(back.pts), 0)
    expect(document.body.textContent).not.toContain('再等一輪')
  })

  it('目標在右邊也是點狀（往右的不加 dashoffset）', async () => {
    const edge = await open(defOf([...HEAD, n('c', 'WaitDelayNode', { next: 'w' }), n('w', 'WaitDelayNode', { next: 'c' })]), {
      ...TOP, c: [900, 0], w: [544, 200],
    })
    expect(edge('w:next').dotted).toBe(true)
    expect(edge('w:next').offset).toBe('')
    expect(edge('c:next').dotted).toBe(false)
  })

  it('目標在左邊：點狀', async () => {
    const edge = await open(defOf([...HEAD, n('c', 'WaitDelayNode', { next: 'w' }), n('w', 'WaitDelayNode', { next: 'c' })]), {
      ...TOP, c: [544, 0], w: [816, 0],
    })
    expect(edge('w:next').dotted).toBe(true)
    expect(parseFloat(edge('w:next').offset)).toBeCloseTo(-lengthOf(edge('w:next').pts), 0)
  })
})
