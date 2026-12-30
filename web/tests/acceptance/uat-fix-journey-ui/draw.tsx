/**
 * 用 buildModel 排一份定義、畫出唯讀圖，再把線與字換回「存的座標」。
 * 卡片一律沒有人數（高 120），所以位置只會整張平移。
 */
import { cleanup, render, waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { FlowGraph } from '../../../src/graph/FlowGraph'
import { buildModel, type GraphModel } from '../../../src/graph/model'
import { vertices, type Pt, type Rect } from './geometry'

export type Def = Parameters<typeof buildModel>[0]
export interface Card { id: string; x: number; y: number; type?: string; out?: Record<string, string> }

export function stubFlow() {
  const g = globalThis as Record<string, unknown>
  g.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  g.DOMMatrixReadOnly ??= class { m22 = 1 }
}

const SPLIT5 = [1, 2, 3, 4, 5].map((i) => ({ port: `v${i}`, label: `組${i}`, weight: 20, is_control: i === 1 }))

export function defOf(entry: string, cards: Card[]): Def {
  return {
    name: '流程圖', description: null, settings: {}, entry_node: entry,
    nodes: cards.map((c) => ({
      id: c.id,
      type: c.type ?? 'ConditionNode',
      name: c.id,
      config: c.type === 'SplitTestNode' ? { variants: SPLIT5, assignment_seed: 'STABLE' } : {},
      outputs: c.out ?? {},
    })),
    layout: { nodes: Object.fromEntries(cards.map((c) => [c.id, { x: c.x, y: c.y }])) },
  } as unknown as Def
}

export interface Edge {
  id: string
  source: string
  target: string
  d: string
  pts: Pt[]
  dotted: boolean
  offset: string
  forward: boolean
}
export interface Label { x: number; y: number; anchor: string; edge: string }
export interface Drawing {
  model: GraphModel
  edges: Record<string, Edge>
  labels: Label[]
  cards: Record<string, Rect>
  /** 圖的範圍（換成存的座標） */
  frame: Rect
}

export async function draw(def: Def): Promise<Drawing> {
  cleanup()
  const model = buildModel(def, null)
  const { container } = render(<FlowGraph model={model} label="流程圖" />)
  await waitFor(() => expect(container.querySelectorAll('path.react-flow__edge-path').length).toBe(model.edges.length))
  const saved = def.layout!.nodes
  const first = model.nodes[0]
  const dx = first.x - saved[first.id].x
  const dy = first.y - saved[first.id].y
  const cards = Object.fromEntries(model.nodes.map((n) => [n.id, { x: n.x - dx, y: n.y - dy, w: 200, h: n.h }]))
  const edges: Record<string, Edge> = {}
  const labels: Label[] = []
  for (const e of model.edges) {
    const g = container.querySelector(`[data-testid="rf__edge-${e.id}"]`)!
    const path = g.querySelector<SVGPathElement>('path.react-flow__edge-path')!
    const d = path.getAttribute('d')!
    edges[e.id] = {
      id: e.id,
      source: e.source,
      target: e.target,
      d,
      pts: vertices(d).map((p) => ({ x: p.x - dx, y: p.y - dy })),
      dotted: path.classList.contains('back'),
      offset: path.style.strokeDashoffset,
      forward: cards[e.target].x >= cards[e.source].x + 200,
    }
    for (const t of g.querySelectorAll('text.e-label')) {
      expect(t.textContent).toBe('再等一輪')
      labels.push({ x: Number(t.getAttribute('x')) - dx, y: Number(t.getAttribute('y')) - dy, anchor: t.getAttribute('text-anchor') ?? 'start', edge: e.id })
    }
  }
  return { model, edges, labels, cards, frame: { x: -dx, y: -dy, w: model.width, h: model.height } }
}
