// @vitest-environment jsdom
/**
 * ui-polish-fix 驗收條件 4（#361）：出口標籤與小地圖不蓋住節點卡文字。
 * 依 docs/ui/audience.md 元件表與設計稿 fx-node：出口名是圓點旁的 `.port-tag`（取代邊上的標籤，全名在 title），
 * 小地圖與縮放鈕移到畫布外的底列 `.cv-foot`；375 不顯示。1440／1024 的樣式見 css-rules.test.ts。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, editorBackend, openEditor, resetEnv, screen, teardown, waitFor, type Def } from '../journey-canvas-ui/fixtures'
import { BOX, mockLayout, nodeRects, restoreLayout } from '../canvas-fit-fix/fixtures'

const ORIG = { ...BOX }
beforeEach(() => {
  resetEnv()
  mockLayout()
})
afterEach(() => {
  cleanup()
  teardown()
  restoreLayout()
  BOX.w = ORIG.w
  BOX.h = ORIG.h
})

const LONG = '高價值回流實驗組（含免運券）'
const node = (id: string, type: string, outputs: Record<string, unknown>, name: string | null, config: Record<string, unknown> = {}) => ({ id, type, name, config, outputs })
const msg = { channel_id: 'mock_default', template_id: 't' }
/** 比 1000px 畫布寬（小地圖會出現），含條件與 A/B 分流 */
const scene = (): Def => ({
  name: '場景', description: null, settings: {}, entry_node: 'start',
  nodes: [
    node('start', 'StartNode', { next: 'src_1' }, null),
    node('src_1', 'EventSourceNode', { next: 'cond_1' }, '進入', { event_name: 'cart_item_added' }),
    node('cond_1', 'ConditionNode', { yes: 'split_1', no: 'b1' }, '是VIP嗎'),
    node('split_1', 'SplitTestNode', { v1: 'a1', v2: 'a2' }, '優惠券測試', {
      variants: [
        { port: 'v1', label: '對照組', weight: 50, is_control: true },
        { port: 'v2', label: LONG, weight: 50 },
      ],
      assignment_seed: 'STABLE',
    }),
    node('a1', 'SendMessageNode', { sent: 'm1' }, '甲1', msg),
    node('a2', 'SendMessageNode', { sent: 'm1' }, '甲2', msg),
    node('b1', 'SendMessageNode', { sent: 'b2' }, '乙1', msg),
    node('b2', 'SendMessageNode', { sent: 'm1' }, '乙2', msg),
    node('m1', 'MergeNode', { next: 'w1' }, '合流'),
    node('w1', 'WaitDelayNode', { next: 'w2' }, '等一天', { duration: 'P1D' }),
    node('w2', 'WaitDelayNode', { next: 'e1' }, '再等一天', { duration: 'P1D' }),
    node('e1', 'EndNode', {}, '結束', {}),
  ],
})

async function open() {
  editorBackend({ def: scene(), revision: 1 })
  await openEditor()
  await waitFor(() => expect(nodeRects().length).toBeGreaterThan(0))
  await new Promise((r) => setTimeout(r, 300))
}
const cardNode = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.react-flow__node')].find((n) => n.querySelector('.n-name')?.textContent === name)!
const tags = (name: string) => [...cardNode(name).querySelectorAll<HTMLElement>('.port-tag')]

describe('#361 出口名在圓點旁，不在連線上', () => {
  it('多出口節點：每個出口一個標籤，全名放 title', async () => {
    await open()
    expect(tags('是VIP嗎').map((t) => [t.textContent, t.title])).toEqual([['是', '是'], ['否', '否']])
    expect(tags('優惠券測試').map((t) => t.title)).toEqual(['對照組', LONG])
    for (const t of tags('優惠券測試')) expect(t.textContent).toBe(t.title)
    for (const t of document.querySelectorAll('.port-tag')) expect(t.closest('button.cnode'), '標籤不可放在節點卡裡').toBeNull()
  })

  it('單一出口不放標籤；連線上不再畫出口名', async () => {
    await open()
    expect(tags('進入')).toHaveLength(0)
    expect(tags('等一天')).toHaveLength(0)
    expect(document.querySelectorAll('.react-flow__edge').length, '前置條件：連線有畫出來').toBeGreaterThan(0)
    expect(document.querySelectorAll('.canvas-wrap .e-label')).toHaveLength(0)
  })
})

describe('#361 小地圖與縮放鈕移到畫布外', () => {
  it('寬畫布：小地圖與縮放鈕都在畫布下方的底列，不浮在圖上', async () => {
    await open()
    const map = document.querySelector('.react-flow__minimap')
    expect(map, '前置條件：圖比畫布寬，小地圖要顯示').toBeTruthy()
    const zoom = screen.getByRole('group', { name: '縮放' })
    for (const [name, el] of [['小地圖', map!], ['縮放列', zoom]] as const) {
      expect(el.closest('.canvas-wrap'), `${name}不可在畫布裡`).toBeNull()
      expect(el.closest('.cv-foot'), `${name}要在底列 .cv-foot`).toBeTruthy()
    }
    const wrap = document.querySelector('.canvas-wrap')!
    expect(wrap.compareDocumentPosition(zoom) & Node.DOCUMENT_POSITION_FOLLOWING, '底列排在畫布下方').toBeTruthy()
  })

  it('375：沒有縮放列與小地圖', async () => {
    BOX.w = 375
    await open()
    expect(screen.queryByRole('group', { name: '縮放' })).toBeNull()
    expect(document.querySelector('.react-flow__minimap')).toBeNull()
  })
})
