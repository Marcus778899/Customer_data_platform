// @vitest-environment jsdom
/**
 * B-9 回歸：A/B 分組沒有組名時，點節點面板要打得開，那一組的移除鈕叫「移除第 N 組」。
 * 草稿 PUT 只驗結構，label 缺欄位或 null 存得進去（組名要到送審驗證才擋）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, editorBackend, openEditor, resetEnv, screen, selectNode, teardown, within, type Def } from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import { groups, splitDef } from '../canvas-card-ui/fixtures'

beforeEach(() => { resetEnv(); mockLayout() })
afterEach(() => { cleanup(); teardown(); restoreLayout() })

/** 3 組分流；第 2 組的 label 換成指定的值，'missing' = 整個欄位拿掉 */
function defWith(label: 'missing' | null | string): Def {
  const def = splitDef(groups(3))
  const variants = def.nodes.find((n) => n.id === 'split_1')!.config.variants as Record<string, unknown>[]
  if (label === 'missing') delete variants[1].label
  else variants[1].label = label
  return def
}

describe.each([
  ['缺 label 欄位', 'missing'],
  ['label 是 null', null],
  ['label 是空字串', ''],
  ['label 只有空白', '   '],
] as const)('第 2 組%s', (_n, label) => {
  it('點節點：面板打得開，移除鈕叫「移除第 2 組」，其他組照組名', async () => {
    const def = defWith(label)
    // 先確認造出來的真的是這個情境
    const second = (def.nodes.find((n) => n.id === 'split_1')!.config.variants as object[])[1]
    expect('label' in second).toBe(label !== 'missing')
    editorBackend({ def, revision: 1 })
    await openEditor()
    await selectNode('分流測試')
    const panel = (await screen.findByText(/分組（2 到 10 組/)).closest('fieldset')!
    const buttons = within(panel).getAllByRole('button', { name: /^移除/ })
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['移除「方案A」', '移除第 2 組', '移除「方案C」'])
    expect(within(panel).getAllByLabelText(/^組名/)).toHaveLength(3)
    expect(document.body.textContent).not.toContain('這個頁面無法顯示')
  })
})
