// @vitest-environment jsdom
/**
 * canvas-audience-ui：條件節點的受眾條件（加、改、移除、與欄位混用）、試算、事件篩選裡的受眾列（驗收條件 3）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  NAME, SEG, all, choose, cleanup, combo, eventNode, journey, leaf, nodeById, open, openEditor, openNode, nodeButton, pickAudience,
  resetEnv, seg, teardown, userEvent, waitFor, waitForPut, within, expectNoSegmentId, quoted,
} from './fixtures'
import type { PutBody } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const YES = '這位客戶會符合：走「是」'
const NO = '這位客戶不會符合：走「否」'
const condition = (b: PutBody) => nodeById(b.definition, 'cond_1')!.config.condition
const tier = () => leaf('tier', 'EQ', 'gold')
const openCond = async (cond: unknown) => {
  const ed = open(journey(eventNode(), cond))
  const panel = await openNode('分流判斷')
  return { ed, panel }
}

describe('受眾條件列', () => {
  it('「加入受眾條件」→ 選受眾、在／不在；跟欄位條件混用；可移除', async () => {
    const { ed, panel } = await openCond(all(tier()))
    await userEvent.click(within(panel).getByRole('button', { name: '加入受眾條件' }))
    const side = () => within(panel).getByLabelText('是否在受眾裡') as HTMLSelectElement
    expect([...side().options].map((o) => o.textContent)).toEqual(['在這個受眾裡', '不在這個受眾裡'])
    expect(side().selectedOptions[0].textContent).toBe('在這個受眾裡')
    await pickAudience('受眾', NAME.active, panel)
    let put = await waitForPut((b) => JSON.stringify(condition(b)).includes(SEG.active), ed)
    expect(condition(put)).toEqual(all(tier(), seg(SEG.active, true)))

    await choose(side(), ['不在這個受眾裡'])
    put = await waitForPut((b) => JSON.stringify(condition(b)).includes('"is_member":false'), ed)
    expect(condition(put)).toEqual(all(tier(), seg(SEG.active, false)))

    await choose(combo('受眾', panel), [NAME.vip])
    put = await waitForPut((b) => JSON.stringify(condition(b)).includes(SEG.vip), ed)
    expect(condition(put)).toEqual(all(tier(), seg(SEG.vip, false)))

    await userEvent.click(within(panel).getAllByRole('button', { name: '移除這個條件' })[1])
    put = await waitForPut((b) => !JSON.stringify(condition(b)).includes('segment'), ed)
    expect(condition(put)).toEqual(all(tier()))
  })

  it('已存的受眾條件顯示得出來、可改（不再是「畫面無法編輯」）', async () => {
    const { panel } = await openCond(all(seg(SEG.active, false)))
    await waitFor(() => expect(combo('受眾', panel).selectedOptions[0].textContent).toBe(NAME.active))
    expect((within(panel).getByLabelText('是否在受眾裡') as HTMLSelectElement).selectedOptions[0].textContent).toBe('不在這個受眾裡')
    expect((within(panel).getByLabelText('是否在受眾裡') as HTMLSelectElement).disabled).toBe(false)
    expect(panel.textContent).not.toContain('畫面無法編輯')
    expectNoSegmentId()
  })

  it('鍵盤移除前一列後，焦點到遞補上來的受眾列第一個控制項', async () => {
    const { panel } = await openCond(all(tier(), seg(SEG.active)))
    await waitFor(() => expect(combo('受眾', panel)).toBeTruthy())
    const remove = within(panel).getAllByRole('button', { name: '移除這個條件' })[0]
    remove.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(document.activeElement).toBe(within(panel).getByLabelText('是否在受眾裡')))
  })

  it('節點卡：只判斷受眾時寫「在『X』裡」；面板的白話句寫得出受眾名稱', async () => {
    const { panel } = await openCond(all(seg(SEG.active)))
    await waitFor(() => expect(nodeButton('分流判斷').textContent).toMatch(quoted('在', NAME.active, '裡')))
    await waitFor(() => expect(panel.querySelector('.cond-sentence')!.textContent).toContain(NAME.active))
    expectNoSegmentId()
  })
})

describe('試算', () => {
  const box = (panel: HTMLElement) => panel.querySelector<HTMLElement>('.try-box')!
  const verdict = (panel: HTMLElement) => box(panel).querySelector('.try-verdict')?.textContent ?? ''
  /** 樣本輸入：label 含受眾名稱的下拉 */
  const member = async (panel: HTMLElement, name: string, want: '在' | '不在') => {
    const el = await waitFor(() => within(box(panel)).getByRole('combobox', { name: new RegExp(name) }) as HTMLSelectElement)
    const hit = [...el.options].find((o) => (o.textContent ?? '').startsWith(want))
    expect(hit, `樣本沒有「${want}」：${[...el.options].map((o) => o.textContent).join('／')}`).toBeTruthy()
    await userEvent.selectOptions(el, hit!.value)
  }
  const sample = async (panel: HTMLElement, label: RegExp, value: string) => {
    const input = within(box(panel)).getByRole('textbox', { name: label })
    await userEvent.clear(input)
    await userEvent.type(input, value)
  }

  it.each([
    [true, '在', YES], [true, '不在', NO], [false, '在', NO], [false, '不在', YES],
  ] as const)('is_member=%s，樣本「%s」', async (isMember, choice, want) => {
    const { panel } = await openCond(all(seg(SEG.active, isMember)))
    await member(panel, NAME.active, choice)
    await waitFor(() => expect(verdict(panel)).toContain(want))
    expect(box(panel).textContent).not.toContain('不支援')
    expectNoSegmentId()
  })

  it('跟欄位條件混用：兩條都要成立', async () => {
    const { panel } = await openCond(all(tier(), seg(SEG.active)))
    await waitFor(() => expect(within(box(panel)).getByRole('textbox', { name: /會員分級/ })).toBeTruthy())
    await sample(panel, /會員分級/, 'gold')
    await member(panel, NAME.active, '在')
    await waitFor(() => expect(verdict(panel)).toContain(YES))
    await member(panel, NAME.active, '不在')
    await waitFor(() => expect(verdict(panel)).toContain(NO))
    expect(verdict(panel)).toContain(NAME.active)
  })

  it('範例客戶：會符合的那位「在」、不會符合的那位「不在」', async () => {
    const { panel } = await openCond(all(seg(SEG.active)))
    await waitFor(() => expect(box(panel).querySelector('.try-ex .yes')!.textContent).toContain(NAME.active))
    const yes = box(panel).querySelector('.try-ex .yes dd')!.textContent ?? ''
    const no = box(panel).querySelector('.try-ex .no dd')!.textContent ?? ''
    expect(yes).toContain('在')
    expect(yes).not.toContain('不在')
    expect(no).toContain('不在')
  })

  it('沒選受眾的列不列入試算：其他條件照樣判斷，草稿保留那一列', async () => {
    const { ed, panel } = await openCond(all(tier(), seg('')))
    await waitFor(() => expect(within(box(panel)).getByRole('textbox', { name: /會員分級/ })).toBeTruthy())
    await sample(panel, /會員分級/, 'gold')
    await waitFor(() => expect(verdict(panel)).toContain(YES))
    expect(box(panel).textContent).not.toContain('不支援')
    expect(within(box(panel)).queryAllByRole('combobox')).toEqual([])
    await userEvent.clear(within(panel).getByLabelText('名稱'))
    await userEvent.type(within(panel).getByLabelText('名稱'), '改名')
    const put = await waitForPut((b) => nodeById(b.definition, 'cond_1')!.name === '改名', ed)
    expect(condition(put)).toEqual(all(tier(), seg('')))
  })

  it('只有沒選受眾的列：不給判斷結果', async () => {
    const { panel } = await openCond(all(seg('')))
    await waitFor(() => expect(within(panel).getByLabelText('是否在受眾裡')).toBeTruthy())
    expect(verdict(panel)).toBe('')
  })
  // 回歸（qa 第 1 輪，manager 判定第 1、2、5 點）：沒算進去的列要讓人知道
  const SKIPPED = /另有 \d+ 項條件還沒填完，沒有算進去。/
  const skipped = (n: number) => `另有 ${n} 項條件還沒填完，沒有算進去。`
  const removeButtons = (panel: HTMLElement) => within(panel).getAllByRole('button', { name: '移除這個條件' })

  describe.each([['全部符合', 'AND'], ['任一符合', 'OR']] as const)('沒算進去的項數：%s', (_label, op) => {
    it.each([
      ['沒選受眾的列', [seg('')], 1],
      ['沒填值的欄位條件', [leaf('tier', 'EQ')], 1],
      ['欄位與受眾都沒填完', [leaf('tier', 'EQ'), seg('')], 2],
    ] as const)('%s', async (_name, unfilled, n) => {
      const { panel } = await openCond({ op, children: [tier(), ...unfilled] })
      await waitFor(() => expect(within(box(panel)).getByRole('textbox', { name: /會員分級/ })).toBeTruthy())
      expect(removeButtons(panel)).toHaveLength(1 + unfilled.length)
      await sample(panel, /會員分級/, 'gold')
      await waitFor(() => expect(verdict(panel)).toContain(YES))
      expect(box(panel).textContent).toContain(skipped(n))
    })
  })

  it('沒選受眾的列選了受眾之後，不再註明沒算進去', async () => {
    const { panel } = await openCond(all(tier(), seg('')))
    await waitFor(() => expect(box(panel).textContent).toContain(skipped(1)))
    await pickAudience('受眾', NAME.active, panel)
    await member(panel, NAME.active, '在')
    expect(box(panel).textContent).not.toMatch(SKIPPED)
  })

  it('全部填完：不出現「沒有算進去」', async () => {
    const { panel } = await openCond(all(tier(), seg(SEG.active)))
    await member(panel, NAME.active, '在')
    expect(box(panel).textContent).not.toMatch(SKIPPED)
  })

  it('只有沒選受眾的列：提示同時講到欄位與受眾', async () => {
    const { panel } = await openCond(all(seg('')))
    await waitFor(() => expect(within(panel).getByLabelText('是否在受眾裡')).toBeTruthy())
    expect(box(panel).textContent).toContain('欄位')
    expect(box(panel).textContent).toContain('受眾')
    expect(verdict(panel)).toBe('')
  })
})

describe('事件篩選裡的受眾列維持不能編輯', () => {
  it('顯示「畫面無法編輯」，沒有受眾下拉', async () => {
    open(journey(eventNode({ event_filter: all(leaf('properties.cart_total', 'GT', 500), seg(SEG.active)) })))
    await openEditor()
    const panel = await openNode('進入點')
    await waitFor(() => expect(panel.textContent).toContain('畫面無法編輯'))
    expect(within(panel).queryByLabelText('是否在受眾裡')).toBeNull()
    expect(within(panel).queryByRole('button', { name: '加入受眾條件' })).toBeNull()
  })
})
