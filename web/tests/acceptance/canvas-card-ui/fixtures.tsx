/**
 * canvas-card-ui 共用（docs/ui/audience-surge.md「元件」.cnode.many、「自行決定」A/B 多組；設計稿 audience-surge/index.html `ab-many`）。
 * 規格：5 組以上節點高 = 72＋28×組數，第 i 組（從 0 起）出口 y = 76＋28i；2～4 組照舊（高 120，出口等距）。
 *
 * 對 worker 的假設（規格沒寫死、測試必須定下來的，全部列在這裡）：
 *   - 卡片高與出口位置看得到的地方：`.react-flow__node[data-id]` 的 style 寬高與 translate；編輯畫布出口圓點外層
 *     `.react-flow__handle` 的 style.top（現有做法，px，相對卡片上緣）；連線 path 的起訖座標。
 *   - 組名、百分比寫在卡片節點元素內：組名是一個只含組名的元素（title = 完整組名），它的父元素是那一列、含「NN%」。
 *   - 唯讀圖（旅程頁、軌跡頁）沒有人數／狀態列時，高度與出口 y 與編輯畫布相同；有人數／狀態列時規格沒寫高度，
 *     只要求：高 >= 72＋28×組數、出口彼此相距 28、都落在卡片內。
 */
import { expect } from 'vitest'
import { waitFor } from '@testing-library/react'
import type { Def } from '../journey-canvas-ui/fixtures'

export const manyHeight = (n: number) => 72 + 28 * n
export const manyOutlet = (i: number) => 76 + 28 * i
/** 2～4 組（現況）：卡高 120，出口等距 */
export const fewOutlet = (i: number, n: number) => (120 * (i + 1)) / (n + 1)

export const LONG = '加購價專區與紅利點數加倍再送門市體驗邀請與生日禮'

export interface Group {
  label: string
  weight: number
}
const WEIGHTS: Record<number, number[]> = {
  2: [35, 65],
  3: [20, 30, 50],
  4: [10, 20, 30, 40],
  5: [10, 15, 20, 25, 30],
  10: [5, 6, 7, 8, 9, 11, 12, 13, 14, 15],
}
export const groups = (n: number): Group[] => WEIGHTS[n].map((weight, i) => ({ label: `方案${String.fromCharCode(65 + i)}`, weight }))

export const variants = (gs: Group[]) => gs.map((g, i) => ({ port: `v${i + 1}`, label: g.label, weight: g.weight, is_control: i === 0 }))

export type N = Def['nodes'][number]
export const node = (id: string, type: string, name: string | null, outputs: Record<string, string> = {}, config: Record<string, unknown> = {}): N => ({ id, type, name, outputs, config })
export const split = (gs: Group[], outputs: Record<string, string> = {}, name = '分流測試', id = 'split_1') =>
  node(id, 'SplitTestNode', name, outputs, { variants: variants(gs), assignment_seed: 'STABLE' })
export const defOf = (nodes: N[]): Def => ({ name: '分流旅程', description: null, settings: {}, entry_node: 'start', nodes })
export const head = (next: string) => [
  node('start', 'StartNode', null, { next: 'src_1' }),
  node('src_1', 'EventSourceNode', '加入購物車', { next }, { event_name: 'cart_item_added' }),
]
/** 開始 → 進入事件 → A/B 分流；前 connected 組各接一個「結束」 */
export function splitDef(gs: Group[], connected = gs.length, name = '分流測試'): Def {
  const outputs = Object.fromEntries(gs.slice(0, connected).map((_, i) => [`v${i + 1}`, `end_${i + 1}`]))
  return defOf([
    ...head('split_1'),
    split(gs, outputs, name),
    ...gs.slice(0, connected).map((_, i) => node(`end_${i + 1}`, 'EndNode', `結束 ${i + 1}`)),
  ])
}

export interface Box {
  id: string
  x: number
  y: number
  w: number
  h: number
}
export const nodeEl = (id: string) => {
  const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)
  if (!el) throw new Error(`畫布上沒有節點 ${id}`)
  return el
}
function toBox(el: HTMLElement): Box {
  const m = /translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(el.style.transform)
  return {
    id: el.getAttribute('data-id')!,
    x: m ? Number(m[1]) : Number.NaN,
    y: m ? Number(m[2]) : Number.NaN,
    w: Number.parseFloat(el.style.width),
    h: Number.parseFloat(el.style.height),
  }
}
export const box = (id: string) => toBox(nodeEl(id))
export const boxes = () => [...document.querySelectorAll<HTMLElement>('.react-flow__node')].map(toBox)

/** 兩兩重疊的節點；heights 給「規格應有的高度」，避免卡片實際畫得比 style 高卻被當成沒重疊 */
export function overlaps(heights: Record<string, number> = {}): string[] {
  const bs = boxes()
  const out: string[] = []
  for (let i = 0; i < bs.length; i++) {
    for (let j = i + 1; j < bs.length; j++) {
      const [a, b] = [bs[i], bs[j]]
      const ah = Math.max(a.h, heights[a.id] ?? 0)
      const bh = Math.max(b.h, heights[b.id] ?? 0)
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + bh && b.y < a.y + ah) out.push(`${a.id}(y=${a.y},h=${ah}) 與 ${b.id}(y=${b.y},h=${bh})`)
    }
  }
  return out
}

/** 連線起點／終點相對某節點左上角的位置 */
export function edgeEnd(edgeId: string, which: 'start' | 'end', nodeId: string): { x: number; y: number } {
  const p = document.querySelector<SVGPathElement>(`[data-testid="rf__edge-${edgeId}"] path.react-flow__edge-path`)
  if (!p) throw new Error(`找不到邊 ${edgeId}`)
  const nums = (p.getAttribute('d') ?? '').match(/-?\d+(?:\.\d+)?/g)!.map(Number)
  const [x, y] = which === 'start' ? nums.slice(0, 2) : nums.slice(-2)
  const b = box(nodeId)
  return { x: x - b.x, y: y - b.y }
}

/** 某出口的起點：右緣（x=200）、y 如預期（唯讀圖接點有 0.5 的誤差，容許 1.5） */
export async function expectStart(edgeId: string, nodeId: string, y: number) {
  await waitFor(() => {
    const p = edgeEnd(edgeId, 'start', nodeId)
    expect(Math.abs(p.x - 200), `${edgeId} 起點 x=${p.x}`).toBeLessThanOrEqual(1.5)
    expect(Math.abs(p.y - y), `${edgeId} 起點 y=${p.y}，應為 ${y}`).toBeLessThanOrEqual(1.5)
  })
}

/** 編輯畫布：出口圓點相對卡片上緣的 top（px） */
export function handleTop(nodeName: string, label: string): number {
  const aria = `從『${nodeName}』的『${label}』出口拉線到下一步`
  const btn = [...document.querySelectorAll<HTMLElement>('button[aria-label]')].find((b) => b.getAttribute('aria-label') === aria)
  if (!btn) throw new Error(`找不到出口「${aria}」`)
  return Number.parseFloat(btn.closest<HTMLElement>('.react-flow__handle')!.style.top)
}

/** 節點元素內，文字剛好是 text 的元素 */
export const exact = (id: string, text: string) =>
  [...nodeEl(id).querySelectorAll<HTMLElement>('*')].filter((e) => e.textContent?.trim() === text && !e.closest('.react-flow__handle'))

export const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '')

/** 卡片一組一列：每組的完整組名（含 title）與百分比在同一列、順序同定義 */
export function expectRows(id: string, gs: Group[]) {
  let last = -1
  for (const g of gs) {
    const names = exact(id, g.label)
    expect(names.length, `卡片上找不到組名「${g.label}」`).toBeGreaterThan(0)
    const name = names[names.length - 1]
    expect(name.getAttribute('title') ?? name.parentElement!.getAttribute('title'), `「${g.label}」的 title`).toBe(g.label)
    expect(squash(name.parentElement!.textContent), `「${g.label}」那一列`).toBe(squash(`${g.label}${g.weight}%`))
    const at = (nodeEl(id).textContent ?? '').indexOf(g.label)
    expect(at, `「${g.label}」的順序`).toBeGreaterThan(last)
    last = at
  }
}
