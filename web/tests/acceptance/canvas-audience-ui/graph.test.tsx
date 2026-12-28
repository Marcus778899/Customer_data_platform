// @vitest-environment jsdom
/**
 * canvas-audience-ui：唯讀圖的受眾入口（驗收條件 5）；outputs 鍵順序不影響自動排版（驗收條件 8）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  audNode, cleanup, journey, json, openEditor, open, resetEnv, saveDraftNow, screen, selectNode, sleep, teardown, userEvent,
  waitFor, within, expectNoSegmentId,
} from './fixtures'
import {
  API, STATS3, branchVersion, openJourney, resetEnv as resetReadonly, teardown as teardownReadonly,
} from '../trace-branch-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import { mockGraphWidth, restoreGraphWidth } from '../node-card-unify/helpers'
import { boxes, defOf, head, node } from '../canvas-card-ui/fixtures'
import type { Def, Editor } from './fixtures'

describe('唯讀圖（旅程頁）的受眾入口', () => {
  beforeEach(() => { resetReadonly(); mockGraphWidth() })
  afterEach(() => { cleanup(); teardownReadonly(); restoreGraphWidth() })

  it.each([['有名稱', '進入沉睡客戶'], ['沒有名稱', null]])('%s：來源卡、白話名稱與說明、一個出口', async (_t, name) => {
    const nodes = journey(audNode({}, name)).nodes
    openJourney({
      [`GET ${API}/versions/3`]: () => json(branchVersion(3, { nodes, audiences: [] })),
      [`GET ${STATS3}`]: () => json({ title: 'x', status: 500 }, 500),
    })
    await waitFor(() => expect(boxes().length).toBe(nodes.length))
    const el = document.querySelector<HTMLElement>('.react-flow__node[data-id="aud_1"]')!
    const button = el.querySelector('button')!
    const label = `${button.getAttribute('aria-label')} ${button.textContent}`
    expect(label).toContain('來源')
    expect(label).not.toContain('動作')
    expect(label).not.toContain('AudienceSourceNode')
    expect(label).toMatch(name ? /進入沉睡客戶/ : /受眾|進入/)
    if (name) expect(button.querySelector('.n-type')!.textContent).toMatch(/受眾|進入/)
    expect(el.querySelectorAll('.react-flow__handle.source').length).toBe(1)
    expectNoSegmentId()
  })
})

describe('outputs 鍵順序打亂', () => {
  beforeEach(() => { resetEnv(); mockLayout() })
  afterEach(() => { cleanup(); teardown(); restoreLayout() })

  const wait = (id: string, next: string) => node(id, 'WaitDelayNode', `等 ${id}`, { next }, { duration: 'PT1H' })
  /** 條件兩個出口、分流三組：出口的鍵順序若影響排版，上下位置會對調 */
  const def = (reversed: boolean): Def => {
    const keys = <T extends Record<string, string>>(o: T) => (reversed ? Object.fromEntries(Object.entries(o).reverse()) : o)
    return defOf([
      ...head('cond'),
      node('cond', 'ConditionNode', '是 VIP？', keys({ yes: 'split_1', no: 'w_no' }), { condition: { op: 'AND', children: [] } }),
      node('split_1', 'SplitTestNode', '分組', keys({ v1: 'w_a', v2: 'w_b', v3: 'w_c' }), {
        variants: [{ port: 'v1', label: 'A', weight: 30 }, { port: 'v2', label: 'B', weight: 30 }, { port: 'v3', label: 'C', weight: 40 }],
      }),
      wait('w_a', 'end_1'), wait('w_b', 'end_1'), wait('w_c', 'end_1'), wait('w_no', 'end_1'),
      node('end_1', 'EndNode', '結束'),
    ])
  }
  const positions = () => Object.fromEntries(boxes().map((b) => [b.id, { x: b.x, y: b.y }]))
  async function load(d: Def, layout: unknown = null): Promise<Editor> {
    const ed = open(d, {})
    ed.state.layout = layout
    await openEditor()
    await waitFor(() => expect(boxes().length).toBe(d.nodes.length))
    await sleep(100)
    return ed
  }

  it('自動排版結果相同', async () => {
    await load(def(false))
    const a = positions()
    cleanup()
    await load(def(true))
    expect(positions()).toEqual(a)
  })

  it('存過的自動版面讀回來（鍵順序已變）仍當成自動版面：刪節點後照樣重新排版', async () => {
    await load(def(false))
    const saved = positions()
    cleanup()

    const after = async (reversed: boolean) => {
      const ed = await load(def(reversed), { nodes: saved })
      expect(positions()).toEqual(saved)
      await selectNode('等 w_a')
      const panel = screen.getByRole('complementary', { name: /等 w_a/ })
      await userEvent.click(within(panel).getByRole('button', { name: '刪除節點' }))
      await saveDraftNow()
      await waitFor(() => expect(ed.puts().length).toBe(1))
      const out = ed.lastPut().layout!.nodes
      cleanup()
      return out
    }
    const original = await after(false)
    expect(original, '這個情境要能分辨自動與手動版面：刪節點後自動版面應有節點移動').not.toEqual(
      Object.fromEntries(Object.entries(saved).filter(([id]) => id !== 'w_a')),
    )
    expect(await after(true)).toEqual(original)
  })
})
