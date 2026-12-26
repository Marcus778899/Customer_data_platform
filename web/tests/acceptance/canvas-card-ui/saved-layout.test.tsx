// @vitest-environment jsdom
/**
 * canvas-card-ui：改版前存下的版面座標（qa FAIL 問題 1；驗收條件 3「5 組以上的卡片不蓋到其他節點」，手動與自動版面都適用）。
 * manager 定的規則：
 *   - 沒手動拖過的舊版面（卡片一律 120 高時自動排出的座標）：當成自動版面重排，之後加節點、接線仍自動重排。
 *   - 手動拖過的版面：卡片變高（開舊座標，或面板 4 → 5）不可蓋住下方節點；只要求不重疊、左右位置與上下順序不變，怎麼讓開不限。
 *     「上下順序」這裡只比同一欄（水平範圍重疊）的卡。使用者自己擺成重疊的不要求修（不測）。
 *   - 只打開不改，不可顯示未儲存。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  chooseLabel, cleanup, editorBackend, library, libraryItem, openEditor, resetEnv, screen, selectNode, teardown, userEvent, waitFor,
  waitForPut, type Def,
} from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import {
  STATS3, API, branchVersion, json, loopEnrollment, nodeStats, openJourney, openTrace, resetEnv as resetReadonly, stat,
  teardown as teardownReadonly, traceEntry,
} from '../trace-branch-ui/fixtures'
import { mockGraphWidth, restoreGraphWidth } from '../node-card-unify/helpers'
import { box, boxes, defOf, edgeEnd, expectStart, groups, head, manyHeight, manyOutlet, node, overlaps, split } from './fixtures'

type Pos = Record<string, { x: number; y: number }>

/** 開始 → 進入事件 → 條件；是 → 訊息 → 結束 2；否 → A/B 分流（第一組 → 結束 1） */
const def = (n: number) =>
  defOf([
    ...head('cond'),
    node('cond', 'ConditionNode', '是 VIP？', { yes: 'msg', no: 'split_1' }, { condition: { op: 'AND', children: [] } }),
    node('msg', 'SendMessageNode', '提醒', { sent: 'end_2' }, { template_id: 'a', channel_id: 'mock_default' }),
    split(groups(n), { v1: 'end_1' }),
    node('end_1', 'EndNode', '結束 1'),
    node('end_2', 'EndNode', '結束 2'),
  ])

/** 改版前（分流卡也是 120 高）自動排版存下的座標；與 4 組時的自動版面相同，下面第一條測試讀回來確認 */
const OLD_AUTO: Pos = {
  start: { x: 0, y: 76 }, src_1: { x: 272, y: 76 }, cond: { x: 544, y: 76 },
  split_1: { x: 816, y: 0 }, msg: { x: 816, y: 152 }, end_1: { x: 1088, y: 0 }, end_2: { x: 1088, y: 152 },
}
/** 手動版面：同上，但使用者拖走了「開始」 */
const DRAGGED: Pos = { ...OLD_AUTO, start: { x: 0, y: 300 } }
/** 手動版面：分流卡夾在中間，下方那張只有部分水平重疊 */
const MIDDLE: Pos = {
  start: { x: 0, y: 0 }, src_1: { x: 272, y: 0 }, cond: { x: 544, y: 0 },
  msg: { x: 816, y: 0 }, split_1: { x: 816, y: 152 }, end_2: { x: 920, y: 304 }, end_1: { x: 1192, y: 0 },
}
const MANUAL: [string, Pos][] = [['分流卡在上、訊息在下', DRAGGED], ['分流卡夾在中間', MIDDLE]]

const positions = (): Pos => Object.fromEntries(boxes().map((b) => [b.id, { x: b.x, y: b.y }]))
const settled = () => new Promise((r) => setTimeout(r, 300))
const heights = (n: number) => ({ split_1: manyHeight(n) })

/** 讀回來確認：這份座標配上高卡片真的會重疊（測的是那個情境） */
function savedOverlaps(saved: Pos, n: number): boolean {
  const s = saved.split_1
  return Object.entries(saved).some(
    ([id, p]) => id !== 'split_1' && Math.abs(p.x - s.x) < 200 && p.y < s.y + manyHeight(n) && s.y < p.y + 120,
  )
}

/** 左右位置與同一欄的上下順序不變（唯讀圖整張平移過，比相對於「開始」的左右距離） */
function expectKept(saved: Pos) {
  const now = positions()
  for (const [id, p] of Object.entries(saved)) expect(now[id].x - now.start.x, `${id} 左右位置`).toBeCloseTo(p.x - saved.start.x, 5)
  for (const [a, p] of Object.entries(saved)) {
    for (const [b, q] of Object.entries(saved)) {
      if (p.y < q.y && Math.abs(p.x - q.x) < 200) expect(now[a].y, `${a} 仍在 ${b} 上方`).toBeLessThan(now[b].y)
    }
  }
}

describe('編輯畫布', () => {
  beforeEach(() => { resetEnv(); mockLayout() })
  afterEach(() => { cleanup(); teardown(); restoreLayout() })

  async function open(d: Def, layout: Pos | null) {
    const ed = editorBackend({ def: d, revision: 1, layout: layout ? { nodes: layout } : null })
    await openEditor()
    await waitFor(() => expect(boxes().length).toBe(d.nodes.length))
    return ed
  }
  /** 同一份定義沒存版面時的畫面（＝目前的自動版面） */
  async function autoOf(d: Def): Promise<Pos> {
    await open(d, null)
    await settled()
    const auto = positions()
    cleanup()
    teardown()
    resetEnv()
    return auto
  }
  function expectClean(puts: () => unknown[]) {
    const bar = screen.getAllByRole('status').map((e) => e.textContent ?? '')
    expect(bar.some((t) => /已儲存（\d\d:\d\d）/.test(t)), `狀態字：${bar.join('｜')}`).toBe(true)
    expect(bar.join('')).not.toContain('有未儲存的變更')
    expect(screen.getByRole('button', { name: /^儲存草稿/ }).getAttribute('aria-disabled')).toBe('true')
    expect(puts()).toHaveLength(0)
  }

  it('前提：OLD_AUTO 就是改版前的自動版面（4 組時卡高 120，座標相同）', async () => {
    expect(await autoOf(def(4))).toEqual(OLD_AUTO)
  })

  describe.each([5, 10])('沒手動拖過的舊版面，%i 組', (n) => {
    it('打開就按目前的卡片高度重排、不蓋到其他節點；不顯示未儲存', async () => {
      expect(savedOverlaps(OLD_AUTO, n), '前提').toBe(true)
      const auto = await autoOf(def(n))
      const ed = await open(def(n), OLD_AUTO)
      await settled()
      expect(overlaps(heights(n))).toEqual([])
      expect(positions()).toEqual(auto)
      expectClean(ed.puts)
    })

    it.each([
      ['節點庫加節點', async () => { await userEvent.click(libraryItem(library(), '等待')) }, (d: Def) => d.nodes.length === 8],
      [
        '面板接線',
        async () => {
          await selectNode('分流測試')
          await chooseLabel('方案B', 'end_2')
        },
        (d: Def) => d.nodes.find((x) => x.id === 'split_1')!.outputs.v2 === 'end_2',
      ],
    ])('之後%s仍整張自動重排，存下的座標也是', async (_, change, changed) => {
      const ed = await open(def(n), OLD_AUTO)
      await change()
      const put = await waitForPut((b) => changed(b.definition), ed)
      const shown = positions()
      expect(put.layout!.nodes).toEqual(shown)
      expect(overlaps(heights(n))).toEqual([])
      cleanup()
      teardown()
      resetEnv()
      expect(shown).toEqual(await autoOf(put.definition))
    })
  })

  describe.each(MANUAL)('手動版面（%s）', (_, saved) => {
    it.each([5, 10])('打開舊座標，%i 組：不重疊、左右與上下順序不變、線接在移動後的卡上、不顯示未儲存', async (n) => {
      expect(savedOverlaps(saved, n), '前提').toBe(true)
      const ed = await open(def(n), saved)
      await settled()
      expect(overlaps(heights(n))).toEqual([])
      expectKept(saved)
      await expectStart('split_1:v1', 'split_1', manyOutlet(0))
      await waitFor(() => expect(Math.abs(edgeEnd('cond:no', 'end', 'split_1').y - manyHeight(n) / 2)).toBeLessThanOrEqual(3))
      expectClean(ed.puts)
    })

    it('面板把 4 組加到 5 組：不蓋住下方節點、左右與上下順序不變', async () => {
      await open(def(4), saved)
      expect(overlaps(), '前提：4 組時不重疊').toEqual([])
      await selectNode('分流測試')
      await userEvent.click(screen.getByRole('button', { name: '新增分組' }))
      await waitFor(() => expect(box('split_1').h).toBe(212))
      await waitFor(() => expect(overlaps(heights(5))).toEqual([]))
      expectKept(saved)
    })
  })

  it('手動版面本來就留夠空間：使用者擺的位置原樣不動', async () => {
    const roomy: Pos = { ...DRAGGED, msg: { x: 816, y: 400 }, end_2: { x: 1088, y: 400 } }
    await open(def(10), roomy)
    await settled()
    expect(positions()).toEqual(roomy)
  })
})

describe('唯讀圖（已存版面的版本）', () => {
  beforeEach(() => { resetReadonly(); mockGraphWidth() })
  afterEach(() => { cleanup(); teardownReadonly(); restoreGraphWidth() })

  const version = (n: number, layout: Pos) => branchVersion(3, { nodes: def(n).nodes, layout: { nodes: layout } })
  const stats = (n: number) =>
    json(nodeStats(3, def(n).nodes.filter((x) => x.id !== 'start').map((x) => stat(x.id, 7, 7, 0))))

  const PAGES: [string, (n: number, layout: Pos) => Promise<void>][] = [
    ['旅程頁', async (n, layout) => {
      openJourney({ [`GET ${API}/versions/3`]: () => json(version(n, layout)), [`GET ${STATS3}`]: () => json({ title: 'x', status: 500 }, 500) })
      await waitFor(() => expect(boxes().length).toBe(7))
    }],
    ['旅程頁（有人數列）', async (n, layout) => {
      openJourney({ [`GET ${API}/versions/3`]: () => json(version(n, layout)), [`GET ${STATS3}`]: () => stats(n) })
      await waitFor(() => expect(box('src_1').h).toBe(144))
    }],
    ['軌跡頁', async (n, layout) => {
      openTrace(
        loopEnrollment({
          status: 'COMPLETED', current_node_id: null, current_node_type: null, current_node_name: null,
          trace: [
            traceEntry(1, 'src_1', 'EventSourceNode', '加入購物車'),
            traceEntry(2, 'cond', 'ConditionNode', '是 VIP？', { out_port: 'no' }),
            traceEntry(3, 'split_1', 'SplitTestNode', '分流測試', { out_port: 'v1' }),
            traceEntry(4, 'end_1', 'EndNode', '結束 1', { out_port: null }),
          ],
        }),
        version(n, layout),
      )
      await waitFor(() => expect(boxes().length).toBe(7))
    }],
  ]

  function expectGraphHolds() {
    const inner = document.querySelector<HTMLElement>('.graph .inner')!
    expect(Number.parseFloat(inner.style.height)).toBeGreaterThanOrEqual(Math.max(...boxes().map((b) => b.y + b.h)))
  }

  describe.each(PAGES)('%s', (_, show) => {
    it.each([5, 10])('沒手動拖過的舊版面，%i 組：不重疊、整張卡在圖內', async (n) => {
      await show(n, OLD_AUTO)
      await waitFor(() => expect(box('split_1').h).toBeGreaterThanOrEqual(manyHeight(n)))
      expect(overlaps(heights(n))).toEqual([])
      expectGraphHolds()
    })

    it.each(MANUAL)('手動版面（%s）10 組：不重疊、左右與上下順序不變', async (_name, saved) => {
      await show(10, saved)
      await waitFor(() => expect(box('split_1').h).toBeGreaterThanOrEqual(manyHeight(10)))
      expect(overlaps(heights(10))).toEqual([])
      expectKept(saved)
      expectGraphHolds()
    })
  })

  it('手動版面本來就留夠空間：相對位置原樣不動', async () => {
    const roomy: Pos = { ...DRAGGED, msg: { x: 816, y: 400 }, end_2: { x: 1088, y: 400 } }
    await PAGES[0][1](10, roomy)
    const now = positions()
    for (const [id, p] of Object.entries(roomy)) {
      expect({ x: now[id].x - now.start.x, y: now[id].y - now.start.y }, id).toEqual({ x: p.x - roomy.start.x, y: p.y - roomy.start.y })
    }
  })
})
