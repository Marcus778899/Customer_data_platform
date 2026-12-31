// @vitest-environment jsdom
/**
 * 第 2 輪補測（改壞了原本沒有測試抓得到）：
 *   唯讀流程圖的框（.graphbox）自成一層，裡面浮著的東西從選單列下面經過（F-32）；
 *   640 以下受眾列表人數那一格先留兩行高，數字與時間回來時列高不變（F-31）。
 */
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { FlowGraph } from '../../../src/graph/FlowGraph'
import { buildModel } from '../../../src/graph/model'
import { defOf, stubFlow } from '../uat-fix-journey-ui/draw'
import * as au from '../audience-builder-ui/fixtures'
import { cascaded, inherited, value } from './css'

beforeAll(stubFlow)
afterEach(() => { cleanup(); document.body.innerHTML = '' })

/** 元素落在整頁的哪一層：從外往內第一個「自成一層」的祖先決定 */
function layer(el: Element, width: number): number {
  const chain: Element[] = []
  for (let n: Element | null = el; n; n = n.parentElement) chain.unshift(n)
  for (const n of chain) {
    const s = cascaded(n, width)
    const positioned = !!s.position && s.position !== 'static'
    const parent = n.parentElement ? cascaded(n.parentElement, width).display : undefined
    const z = value(s['z-index'])
    if ((positioned || /flex|grid/.test(parent ?? '')) && z && z !== 'auto') return Number(z)
    if (s.position === 'fixed' || s.position === 'sticky' || s.isolation === 'isolate' || (!!s.transform && s.transform !== 'none')) return 0
  }
  return 0
}

// 1025 起選單改在側欄，沒有「上方選單列」可蓋
describe.each([375, 768, 1024])('%i 寬：流程圖', (w) => {
  it('浮在圖上的淡出邊與圖裡的東西都在選單列下面', async () => {
    document.body.innerHTML = '<header class="top"></header>'
    const model = buildModel(defOf('a', [{ id: 'a', x: 0, y: 0, out: { yes: 'b' } }, { id: 'b', x: 272, y: 0 }]), null)
    const { container } = render(<FlowGraph model={model} label="流程圖" />)
    await waitFor(() => expect(container.querySelector('.react-flow__node')).not.toBeNull())
    const top = document.querySelector('header.top')!
    const nav = layer(top, w)
    expect(nav, '前置條件').toBeGreaterThan(0)
    const box = container.querySelector('.graphbox')!
    expect(box.querySelector('.cvfade'), '前置條件').not.toBeNull()
    for (const el of box.querySelectorAll('*')) expect(layer(el, w), `${el.getAttribute('class')}`).toBeLessThan(nav)
  })
})

describe('受眾列表：640 以下人數格先留兩行高', () => {
  /** em／rem／px、var、calc 的加法與乘法 → px */
  function px(v: string, em: number): number {
    const expr = value(v)!.replace(/calc/g, '').replace(/([\d.]+)rem/g, (_, n) => `${Number(n) * 16}`)
      .replace(/([\d.]+)em/g, (_, n) => `${Number(n) * em}`).replace(/([\d.]+)px/g, '$1')
    expect(expr, `看不懂的高度：${v}`).toMatch(/^[\d.\s()+*/-]+$/)
    return Function(`return (${expr})`)() as number
  }

  it.each([375, 640])('%i 寬：等候中、計算中就留好大字人數＋小字時間兩行', async (w) => {
    au.reset()
    const api = au.mockApi()
    api.override = (c) => (c.method === 'GET' && /\/audiences\/[^/]+\/estimate$/.test(c.path) ? au.deferred().promise : null)
    au.start()
    const cells = await waitFor(() => {
      const found = [...document.querySelectorAll<HTMLElement>('table.au-list .au-cell')]
      expect(found.some((c) => c.textContent!.includes('計算中'))).toBe(true)
      expect(found.some((c) => c.textContent!.includes('等候中'))).toBe(true)
      return found
    })
    const big = px(value(inherited(cells[0], 'font-size', w))!, 16)
    const lineHeight = Number(value(cascaded(document.body, w)['line-height']))
    const need = big * 1.3 + px('var(--text-xs)', big) * lineHeight
    for (const c of cells) {
      const s = cascaded(c, w)
      const declared = s['min-height'] ?? s.height
      expect(declared, '沒有留高度').toBeTruthy()
      expect(px(declared!, big)).toBeGreaterThanOrEqual(need - 0.5)
    }
  })
})
