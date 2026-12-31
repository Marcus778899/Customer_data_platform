// @vitest-environment jsdom
/**
 * F-26（迴圈提醒一對起點、終點只一條）、F-27（固定的出口名看得到全文；A/B 組名照舊截斷）。
 * 要靠瀏覽器截圖確認：375～1440 的出口標籤沒有被切。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup, editorBackend, openEditor, resetEnv, screen, selectNode, teardown, userEvent, waitFor, within, type Def,
} from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'

beforeEach(() => { resetEnv(); mockLayout(); localStorage.clear() })
afterEach(() => { cleanup(); teardown(); restoreLayout(); vi.restoreAllMocks() })

type N = Def['nodes'][number]
const n = (id: string, type: string, name: string, outputs: Record<string, string> = {}, config: Record<string, unknown> = {}): N => ({ id, type, name, config, outputs })
const msg = { channel_id: 'mock_default', template_id: 't' }
const variants = (labels: string[]) => ({
  variants: labels.map((label, i) => ({ port: `v${i + 1}`, label, weight: Math.floor(100 / labels.length), is_control: i === 0 })),
  assignment_seed: 'STABLE',
})
const defOf = (...nodes: N[]): Def => ({
  name: '場景', description: null, settings: {}, entry_node: 'start',
  nodes: [
    n('start', 'StartNode', '開始', { next: 'src' }),
    n('src', 'EventSourceNode', '進入', { next: nodes[0].id }, { event_name: 'cart_item_added' }),
    ...nodes,
  ],
})
async function open(def: Def) {
  editorBackend({ def })
  await openEditor()
  await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(def.nodes.length))
}

describe('F-26：迴圈提醒', () => {
  const merge = (next: string) => n('m', 'MergeNode', '合流', { next })
  const split = (outs: Record<string, string>) => n('s', 'SplitTestNode', '分組', outs, variants(Object.keys(outs).map((_, i) => `組${i + 1}`)))
  const CASES: [string, Def, string[]][] = [
    ['兩個出口接同一張', defOf(merge('s'), n('s', 'SendMessageNode', '提醒', { sent: 'm', skipped: 'm' }, msg)), ['提醒>合流']],
    [
      '兩個出口接不同張',
      defOf(merge('m2'), n('m2', 'MergeNode', '合流二', { next: 's' }), n('s', 'SendMessageNode', '提醒', { sent: 'm', skipped: 'm2' }, msg)),
      ['提醒>合流', '提醒>合流二'],
    ],
    ['三個出口接同一張', defOf(merge('s'), split({ v1: 'm', v2: 'm', v3: 'm' })), ['分組>合流']],
    [
      '四個出口分兩張',
      defOf(merge('m2'), n('m2', 'MergeNode', '合流二', { next: 's' }), split({ v1: 'm', v2: 'm2', v3: 'm', v4: 'm2' })),
      ['分組>合流', '分組>合流二'],
    ],
    [
      '兩張不同的卡接回同一張',
      defOf(merge('c'), n('c', 'ConditionNode', '判斷', { yes: 'a', no: 'b' }), n('a', 'WaitDelayNode', '甲', { next: 'm' }, { duration: 'P1D' }), n('b', 'WaitDelayNode', '乙', { next: 'm' }, { duration: 'P1D' })),
      ['甲>合流', '乙>合流'],
    ],
    [
      '兩張同名的卡接回同一張：是兩對，寫兩條',
      defOf(merge('c'), n('c', 'ConditionNode', '判斷', { yes: 'a', no: 'b' }), n('a', 'WaitDelayNode', '等', { next: 'm' }, { duration: 'P1D' }), n('b', 'WaitDelayNode', '等', { next: 'm' }, { duration: 'P1D' })),
      ['等>合流', '等>合流'],
    ],
    ['自己接自己', defOf(n('w', 'WaitDelayNode', '重等', { next: 'w' }, { duration: 'P1D' })), ['重等>重等']],
    ['自己的兩個出口都接自己', defOf(n('c', 'ConditionNode', '判斷', { yes: 'c', no: 'c' })), ['判斷>判斷']],
    ['沒有迴圈', defOf(n('c', 'ConditionNode', '判斷', { yes: 'e', no: 'e' }), n('e', 'EndNode', '結束')), []],
  ]
  const notes = () => [...document.querySelectorAll('.loop-note')].map((e) => /「(.+)」會回到「(.+)」，/.exec(e.textContent ?? '')!.slice(1).join('>'))

  it.each(CASES)('%s', async (_n, def, want) => {
    const errors = vi.spyOn(console, 'error')
    await open(def)
    expect(notes().sort()).toEqual([...want].sort())
    for (const e of document.querySelectorAll('.loop-note')) {
      expect(e.textContent).toContain('客戶可能重複經過，圈數沒有上限。')
      expect(within(e as HTMLElement).getByRole('button', { name: '定位' })).toBeTruthy()
    }
    expect(errors.mock.calls.map((c) => c.join(' ')).filter((m) => /same key/.test(m))).toEqual([])
  })

  it('合併只影響提醒：兩條線都還在、都是點狀', async () => {
    await open(CASES[0][1])
    for (const port of ['sent', 'skipped']) {
      expect(document.querySelector(`[data-testid="rf__edge-s:${port}"] path.react-flow__edge-path.back`), port).toBeTruthy()
    }
  })

  it('改成接不同張之後，提醒跟著變兩條', async () => {
    await open(defOf(merge('m2'), n('m2', 'MergeNode', '合流二', { next: 's' }), n('s', 'SendMessageNode', '提醒', { sent: 'm', skipped: 'm' }, msg)))
    expect(notes()).toEqual(['提醒>合流'])
    await selectNode('提醒')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^被略過時/ }), 'm2')
    await waitFor(() => expect(notes().sort()).toEqual(['提醒>合流', '提醒>合流二']))
  })
})

describe('F-27：出口標籤', () => {
  const LONG = '高價值回流實驗組（含免運券）'
  const everything = () =>
    defOf(
      n('c', 'ConditionNode', '判斷', { yes: 'w1', no: 'w2' }),
      n('w1', 'WaitForEventNode', '等有時限', { occurred: 's', timeout: 's' }, { event_name: 'order_completed', timeout: 'P1D' }),
      n('w2', 'WaitForEventNode', '等沒時限', { occurred: 's' }, { event_name: 'order_completed' }),
      n('s', 'SendMessageNode', '提醒', { sent: 'ab', skipped: 'ab' }, msg),
      n('ab', 'SplitTestNode', '分組', { v1: 'mg', v2: 'mg' }, variants(['被略過時的對照組', LONG])),
      n('mg', 'MergeNode', '合流', { next: 'wd' }),
      n('wd', 'WaitDelayNode', '等', { next: 'g' }, { duration: 'P1D' }),
      n('g', 'ConditionNode', '再判斷', { yes: 'e1', no: 'e2' }),
      n('e1', 'EndNode', '結束'),
      n('e2', 'ExitNode', '退出'),
    )
  const tagsOf = (name: string) =>
    [...[...document.querySelectorAll('.react-flow__node')].find((x) => x.querySelector('.n-name')?.textContent === name)!.querySelectorAll<HTMLElement>('.port-tag')]

  it.each([
    ['判斷', ['是', '否']],
    ['等有時限', ['發生', '逾時']],
    ['提醒', ['送出後', '被略過']],
  ])('%s：標籤寫 %j（三個字以內，52px 放得下）', async (name, want) => {
    await open(everything())
    expect(tagsOf(name).map((t) => t.textContent)).toEqual(want)
    for (const t of tagsOf(name)) expect(t.textContent!.length, `${t.textContent} 超過三個字`).toBeLessThanOrEqual(3)
  })

  it('滑過去、讀屏、設定面板、文字版清單仍是完整的「被略過時」', async () => {
    await open(everything())
    expect(tagsOf('提醒')[1].title).toBe('被略過時')
    expect(screen.getByRole('button', { name: /從[「『]提醒[」』]的[「『]被略過時[」』]出口/ })).toBeTruthy()
    expect(document.body.textContent).toContain('被略過時（選填）：')
    await selectNode('提醒')
    expect(screen.getByRole('combobox', { name: /^被略過時/ })).toBeTruthy()
  })

  it('A/B 組名照原樣（含「被略過時」字樣也不改）、仍由樣式截斷；單一出口沒有標籤', async () => {
    await open(everything())
    expect(tagsOf('分組').map((t) => [t.textContent, t.title])).toEqual([['被略過時的對照組', '被略過時的對照組'], [LONG, LONG]])
    for (const name of ['等沒時限', '合流', '等', '進入', '開始']) expect(tagsOf(name), name).toHaveLength(0)
  })
})
