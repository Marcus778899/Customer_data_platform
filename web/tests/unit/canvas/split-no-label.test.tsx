// @vitest-environment jsdom
// 草稿只驗結構，分組的 label 缺欄位或 null 存得進去：面板要打得開
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NodePanel } from '../../../src/canvas/NodePanel'
import type { Def, DefNode } from '../../../src/canvas/model'

afterEach(cleanup)

const nodeWith = (second: Record<string, unknown>) =>
  ({
    id: 's',
    type: 'SplitTestNode',
    name: '分流',
    config: { variants: [{ port: 'a', label: '甲', weight: 40 }, { port: 'b', weight: 30, ...second }, { port: 'c', label: '丙', weight: 30 }] },
    outputs: {},
  }) as unknown as DefNode

describe.each([
  ['缺欄位', {}],
  ['null', { label: null }],
])('第 2 組的 label %s', (_n, second) => {
  it('面板打得開，移除鈕叫「移除第 2 組」', () => {
    const node = nodeWith(second)
    const def: Def = { name: 'x', description: null, settings: {}, entry_node: 's', nodes: [node] }
    const fn = vi.fn()
    render(
      <NodePanel node={node} def={def} audience={{} as never} onChange={fn} changeDef={fn} onConnect={fn} onDelete={fn} onClose={fn} openSettings={fn} />,
    )
    const names = screen.getAllByRole('button', { name: /^移除/ }).map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual(['移除「甲」', '移除第 2 組', '移除「丙」'])
  })
})
