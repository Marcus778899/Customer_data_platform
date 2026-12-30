// @vitest-environment jsdom
/**
 * canvas-card-ui：編輯畫布的 A/B 分流卡片（驗收條件 1、2、4）。假設見 fixtures.tsx。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, editorBackend, openEditor, resetEnv, screen, selectNode, teardown, userEvent, waitFor, within, type Def } from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import {
  LONG, box, defOf, expectRows, expectStart, edgeEnd, fewOutlet, groups, handleTop, head, manyHeight, manyOutlet, node, nodeEl,
  split, splitDef, type Group,
} from './fixtures'

beforeEach(() => { resetEnv(); mockLayout() })
afterEach(() => { cleanup(); teardown(); restoreLayout() })

async function open(def: Def) {
  editorBackend({ def, revision: 1 })
  await openEditor()
  await waitFor(() => expect(document.querySelectorAll('.react-flow__node').length).toBe(def.nodes.length))
  await waitFor(() => expect(document.querySelectorAll('[data-testid^="rf__edge-"] path.react-flow__edge-path').length).toBeGreaterThan(1))
}
const card = () => within(nodeEl('split_1')).getByRole('button', { pressed: false })

describe.each([5, 10])('%i 組：一組一列、出口對齊那一列', (n) => {
  const gs = groups(n)
  it(`卡寬 200、高 ${72 + 28 * n}；其他節點仍高 120`, async () => {
    await open(splitDef(gs))
    expect(box('split_1').w).toBe(200)
    expect(box('split_1').h).toBe(manyHeight(n))
    expect(box('src_1').h).toBe(120)
    expect(box('end_1').h).toBe(120)
  })

  it('卡片寫出每一組的名稱與百分比，並看得到組數；組名只出現在卡片列上（出口旁不再重複）', async () => {
    await open(splitDef(gs))
    expectRows('split_1', gs)
    expect(nodeEl('split_1').textContent).toContain(`${n} 組`)
    expect(nodeEl('split_1').textContent).toContain('分流測試')
    for (const g of gs) expect((nodeEl('split_1').textContent ?? '').split(g.label).length - 1, `「${g.label}」出現次數`).toBe(1)
  })

  it('第 i 組出口在 y = 76＋28i，連線從那裡出發', async () => {
    await open(splitDef(gs))
    for (const [i, g] of gs.entries()) {
      expect(handleTop('分流測試', g.label), g.label).toBe(manyOutlet(i))
      await expectStart(`split_1:v${i + 1}`, 'split_1', manyOutlet(i))
    }
  })

  it('沒接線的出口也對齊自己那一列', async () => {
    await open(splitDef(gs, 2))
    for (const [i, g] of gs.entries()) expect(handleTop('分流測試', g.label), g.label).toBe(manyOutlet(i))
  })
})

describe('長組名', () => {
  it('名稱完整寫在卡片上（title 同），卡片不因此變高、出口位置不變', async () => {
    const gs: Group[] = groups(5).map((g, i) => (i === 2 ? { ...g, label: LONG } : g))
    await open(splitDef(gs))
    expectRows('split_1', gs)
    expect(box('split_1').h).toBe(212)
    expect(handleTop('分流測試', LONG)).toBe(manyOutlet(2))
  })
})

describe.each([2, 3, 4])('%i 組：照舊', (n) => {
  const gs = groups(n)
  it('高 120、出口等距、組名在出口旁、卡片只寫組數', async () => {
    await open(splitDef(gs))
    expect(box('split_1').h).toBe(120)
    for (const [i, g] of gs.entries()) {
      expect(handleTop('分流測試', g.label)).toBeCloseTo(fewOutlet(i, n), 5)
      await expectStart(`split_1:v${i + 1}`, 'split_1', fewOutlet(i, n))
      expect(within(nodeEl('split_1')).getByTitle(g.label).closest('.react-flow__handle'), `「${g.label}」在出口旁`).not.toBeNull()
    }
    const text = card().textContent ?? ''
    expect(text).toContain(`${n} 組`)
    for (const g of gs) {
      expect(text).not.toContain(g.label)
      expect(text).not.toContain(`${g.weight}%`)
    }
  })
})

describe('高卡片當目標', () => {
  it('連進 10 組卡片的線接在左緣實際高度的中點', async () => {
    const gs = groups(10)
    await open(splitDef(gs, 1))
    await waitFor(() => {
      const p = edgeEnd('src_1:next', 'end', 'split_1')
      expect(Math.abs(p.x)).toBeLessThanOrEqual(3)
      expect(Math.abs(p.y - manyHeight(10) / 2), `終點 y=${p.y}`).toBeLessThanOrEqual(1.5)
    })
  })
})

describe('面板增減組數（跨過 4／5）', () => {
  it('4 → 5：卡片立刻長高、列出五組，五個出口與連線換到各列', async () => {
    const gs = groups(4)
    await open(splitDef(gs))
    expect(box('split_1').h).toBe(120)
    await selectNode('分流測試')
    await userEvent.click(screen.getByRole('button', { name: '新增分組' }))
    const five = [...gs, { label: '組別 5', weight: 0 }]
    await waitFor(() => expect(box('split_1').h).toBe(212))
    expectRows('split_1', five)
    for (const [i, g] of five.entries()) expect(handleTop('分流測試', g.label), g.label).toBe(manyOutlet(i))
    for (let i = 0; i < 4; i++) await expectStart(`split_1:v${i + 1}`, 'split_1', manyOutlet(i))
  })

  it('5 → 4：卡片立刻回到 120，出口與連線回到等距', async () => {
    const gs = groups(5)
    await open(splitDef(gs, 4))
    expect(box('split_1').h).toBe(212)
    await selectNode('分流測試')
    await userEvent.click(screen.getAllByRole('button', { name: /^移除/ })[4])
    const four = gs.slice(0, 4)
    await waitFor(() => expect(box('split_1').h).toBe(120))
    for (const [i, g] of four.entries()) {
      expect(handleTop('分流測試', g.label), g.label).toBeCloseTo(fewOutlet(i, 4), 5)
      await expectStart(`split_1:v${i + 1}`, 'split_1', fewOutlet(i, 4))
      expect(nodeEl('split_1').querySelector('button[aria-pressed]')!.textContent).not.toContain(g.label)
    }
  })

  it('在面板改組名與權重，卡片那一列跟著改', async () => {
    const gs = groups(5)
    await open(defOf([...head('split_1'), split(gs, { v1: 'end_1' }), node('end_1', 'EndNode', '結束 1')]))
    await selectNode('分流測試')
    const name = screen.getAllByLabelText(/^組名/)[1]
    await userEvent.clear(name)
    await userEvent.type(name, '新名字')
    const weight = screen.getAllByLabelText('權重 %')[1]
    await userEvent.clear(weight)
    await userEvent.type(weight, '42')
    await waitFor(() => expectRows('split_1', gs.map((g, i) => (i === 1 ? { label: '新名字', weight: 42 } : g))))
  })
})
