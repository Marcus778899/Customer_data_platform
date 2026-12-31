// @vitest-environment jsdom
// 兩張卡接回同一張又排成同一排：兩個字都在，經過別條線的字的那一段挖空，箭頭不挖
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { FlowGraph } from '../../../src/graph/FlowGraph'
import { buildModel } from '../../../src/graph/model'
import { defOf, draw, stubFlow } from '../../acceptance/uat-fix-journey-ui/draw'

beforeAll(stubFlow)
afterEach(cleanup)

const two = () =>
  defOf('m', [
    { id: 'm', x: 0, y: 0, out: { yes: 'p' } },
    { id: 'p', x: 272, y: 0, out: { yes: 'q', no: 'm' } },
    { id: 'q', x: 544, y: 0, out: { no: 'm' } },
  ])
const one = () =>
  defOf('m', [
    { id: 'm', x: 0, y: 0, out: { yes: 'p' } },
    { id: 'p', x: 272, y: 0, out: { no: 'm' } },
  ])

const rectOf = (r: Element) => ({ x: +r.getAttribute('x')!, y: +r.getAttribute('y')!, width: +r.getAttribute('width')!, height: +r.getAttribute('height')! })

describe('點狀線經過別條線的字', () => {
  it('兩個字都在；經過的那一段挖在字的位置，箭頭那塊補回來', async () => {
    await draw(two())
    const bgs = [...document.querySelectorAll('rect.e-bg')].map(rectOf)
    expect(bgs).toHaveLength(2)
    const masks = [...document.querySelectorAll('mask')]
    expect(masks.length).toBeGreaterThan(0)
    for (const m of masks) {
      const rects = [...m.querySelectorAll('rect')]
      const holes = rects.filter((r) => r.getAttribute('fill') === 'black').map(rectOf)
      const own = rectOf(m.parentElement!.querySelector('rect.e-bg')!)
      expect(holes.length).toBeGreaterThan(0)
      for (const h of holes) {
        expect(bgs).toContainEqual(h)
        expect(h, '不挖自己的字').not.toEqual(own)
      }
      expect(rects.at(-1)!.getAttribute('fill'), '最後補回箭頭').toBe('white')
      expect(m.parentElement!.querySelector(`g[mask="url(#${m.id})"] path.react-flow__edge-path`)).not.toBeNull()
    }
  })

  it('只有一條迴圈：沒有遮罩', async () => {
    await draw(one())
    expect(document.querySelector('mask')).toBeNull()
  })

  it('同一頁兩張圖，遮罩 id 不相撞', async () => {
    const model = buildModel(two(), null)
    render(<><FlowGraph model={model} label="甲" /><FlowGraph model={model} label="乙" /></>)
    await new Promise((r) => setTimeout(r, 100))
    const ids = [...document.querySelectorAll('mask')].map((m) => m.id)
    expect(ids.length).toBeGreaterThan(1)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
