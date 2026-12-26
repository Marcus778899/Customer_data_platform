// @vitest-environment jsdom
/**
 * canvas-card-ui：5 組以上的卡片不蓋到其他節點；自動排版、選取後平移、看全圖、連線繞行都用實際高度（驗收條件 3）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, editorBackend, library, libraryItem, openEditor, resetEnv, screen, selectNode, teardown, userEvent, waitFor, type Def } from '../journey-canvas-ui/fixtures'
import { mockLayout, nodeRects, restoreLayout, viewport } from '../canvas-fit-fix/fixtures'
import { edgePoints } from '../canvas-connect-drag/helpers'
import { box, boxes, defOf, edgeEnd, groups, head, manyHeight, node, overlaps, split } from './fixtures'

const savedMM = (window as unknown as { matchMedia?: unknown }).matchMedia
beforeEach(() => { resetEnv(); mockLayout() })
afterEach(() => {
  cleanup()
  teardown()
  restoreLayout()
  ;(window as unknown as { matchMedia?: unknown }).matchMedia = savedMM
})

async function open(def: Def, layout: Record<string, { x: number; y: number }> | null = null) {
  editorBackend({ def, revision: 1, layout: layout ? { nodes: layout } : null })
  await openEditor()
  await waitFor(() => expect(boxes().length).toBe(def.nodes.length))
}
const settled = () => new Promise((r) => setTimeout(r, 300))

/** 根分流三路：中間那一路是另一個分流，同一欄上下都有卡片 */
const stacked = (inner: number) => {
  const root = split(groups(3), { v1: 'send_a', v2: 'split_1', v3: 'send_b' }, '第一層', 'split_0')
  return defOf([
    ...head('split_0'),
    root,
    node('send_a', 'SendMessageNode', '上面', {}, { template_id: 'a', channel_id: 'mock_default' }),
    split(groups(inner), { v1: 'end_1' }),
    node('send_b', 'SendMessageNode', '下面', {}, { template_id: 'b', channel_id: 'mock_default' }),
    node('end_1', 'EndNode', '結束 1'),
  ])
}

describe('自動排版', () => {
  it.each([5, 10])('%i 組的卡片與同一欄、後面的節點都不重疊', async (n) => {
    await open(stacked(n))
    expect(box('split_1').h).toBe(manyHeight(n))
    expect(overlaps({ split_1: manyHeight(n) })).toEqual([])
  })

  it('兩張 10 組卡片同一欄也不重疊', async () => {
    const gs = groups(10)
    await open(
      defOf([
        ...head('split_0'),
        split(groups(2), { v1: 'split_1', v2: 'split_2' }, '第一層', 'split_0'),
        split(gs),
        split(gs, {}, '另一個分流', 'split_2'),
      ]),
    )
    expect(overlaps({ split_1: manyHeight(10), split_2: manyHeight(10) })).toEqual([])
  })

  it('沒手動拖過版面時，面板把中間那張從 4 組加到 5 組，仍不蓋到上下的節點', async () => {
    await open(stacked(4))
    await selectNode('分流測試')
    await userEvent.click(screen.getByRole('button', { name: '新增分組' }))
    await waitFor(() => expect(box('split_1').h).toBe(212))
    await waitFor(() => expect(overlaps({ split_1: 212 })).toEqual([]))
  })
})

describe('高卡片旁邊新增節點', () => {
  it('節點庫新增的卡放在高卡片所在欄時往下讓開，不重疊', async () => {
    const def = defOf([...head('end_x'), node('end_x', 'EndNode', '錨點'), split(groups(10))])
    await open(def, { start: { x: 0, y: 0 }, src_1: { x: 0, y: 300 }, end_x: { x: 272, y: 150 }, split_1: { x: 544, y: 0 } })
    await selectNode('錨點')
    await userEvent.click(libraryItem(library(), '等待'))
    await waitFor(() => expect(boxes().length).toBe(5))
    expect(overlaps({ split_1: manyHeight(10) })).toEqual([])
  })
})

describe('連線避開與接上高卡片', () => {
  const back = () =>
    defOf([
      ...head('merge_1'),
      node('merge_1', 'MergeNode', '合流點', { next: 'split_1' }),
      split(groups(10), { v1: 'send_1' }),
      node('send_1', 'SendMessageNode', '提醒', { sent: 'merge_1' }, { template_id: 'a', channel_id: 'mock_default' }),
    ])

  it('往左的回頭線繞到高卡片下方，不穿過它', async () => {
    await open(back(), { start: { x: -544, y: 0 }, src_1: { x: -272, y: 0 }, merge_1: { x: 0, y: 0 }, split_1: { x: 272, y: 0 }, send_1: { x: 544, y: 0 } })
    await waitFor(() => expect(document.querySelector('[data-testid="rf__edge-send_1:sent"] path')).not.toBeNull())
    const low = Math.max(...edgePoints('send_1:sent').map((p) => p[1]))
    expect(low, '繞行段要在 10 組卡片下緣之下').toBeGreaterThan(box('split_1').y + manyHeight(10))
  })

  it('同一欄往上接高卡片：終點在它的下緣中點', async () => {
    const def = defOf([
      ...head('split_1'),
      split(groups(10)),
      node('send_1', 'SendMessageNode', '提醒', { sent: 'split_1' }, { template_id: 'a', channel_id: 'mock_default' }),
    ])
    await open(def, { start: { x: -272, y: 0 }, src_1: { x: 0, y: 0 }, split_1: { x: 272, y: 0 }, send_1: { x: 272, y: 500 } })
    await waitFor(() => {
      const p = edgeEnd('send_1:sent', 'end', 'split_1')
      expect(Math.abs(p.x - 100)).toBeLessThanOrEqual(3)
      expect(Math.abs(p.y - manyHeight(10)), `終點 y=${p.y}`).toBeLessThanOrEqual(3)
    })
  })
})

const inside = (id: string) => {
  const b = box(id)
  const v = viewport()
  return { top: v.y + b.y * v.zoom, bottom: v.y + (b.y + manyHeight(10)) * v.zoom }
}

describe('看全圖與選取後平移', () => {
  it('看全圖：下方的 10 組卡片整張在畫布內', async () => {
    const def = defOf([...head('split_1'), split(groups(10))])
    await open(def, { start: { x: 0, y: 0 }, src_1: { x: 272, y: 0 }, split_1: { x: 544, y: 600 } })
    await settled()
    await userEvent.click(screen.getByRole('button', { name: '看全圖' }))
    await waitFor(() => {
      expect(inside('split_1').top).toBeGreaterThanOrEqual(0)
      expect(inside('split_1').bottom).toBeLessThanOrEqual(600)
    })
    expect(nodeRects().length).toBe(3)
  })

  it('面板在圖下方（<= 1100px）時，選取底部超出畫布的 10 組卡片會平移到整張看得到', async () => {
    ;(window as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({
      matches: /max-width:\s*1100px/.test(q), media: q, onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    })
    const def = defOf([...head('split_1'), split(groups(10))])
    await open(def, { start: { x: 0, y: 0 }, src_1: { x: 272, y: 0 }, split_1: { x: 544, y: 400 } })
    await settled()
    expect(inside('split_1').bottom, '前提：選取前卡片底部在畫布外').toBeGreaterThan(600)
    await selectNode('分流測試')
    await waitFor(() => {
      expect(inside('split_1').top).toBeGreaterThanOrEqual(0)
      expect(inside('split_1').bottom).toBeLessThanOrEqual(600)
    })
  })
})
