// @vitest-environment jsdom
// 缺出口名的分組要留著（改別組再儲存不可以弄丟）；null 與純文字略過
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { variantsOf, type Def, type DefNode } from '../../../src/canvas/model'
import { NodePanel } from '../../../src/canvas/NodePanel'
import { audienceSummarize } from '../../../src/pages/review/audienceSummary'

afterEach(cleanup)

const A = { port: 'a', label: '甲', weight: 40 }
const C = { label: '丙', weight: 60 }
const node = { id: 's', type: 'SplitTestNode', name: '分流', config: { variants: [A, C, null, 'v9'] }, outputs: {} } as unknown as DefNode
const def: Def = { name: 'x', description: null, settings: {}, entry_node: 's', nodes: [node] }

describe('variantsOf', () => {
  it('只略過不是物件的項目', () => {
    expect(variantsOf(node)).toEqual([A, C])
  })

  it('面板改甲的比例，存出去的分組還有丙', () => {
    let saved = node
    const onChange = vi.fn((fn: (n: DefNode) => DefNode) => { saved = fn(saved) })
    const fn = vi.fn()
    render(
      <NodePanel node={node} def={def} audience={{} as never} onChange={onChange} changeDef={fn} onConnect={fn} onDelete={fn} onClose={fn} openSettings={fn} />,
    )
    fireEvent.change(screen.getAllByRole('textbox', { name: '權重 %' })[0], { target: { value: '30' } })
    expect(saved.config.variants).toEqual([{ ...A, weight: 30 }, C])
  })

  it('審核頁「上一版」的內容看得到丙', () => {
    const names = { event: String, field: String, condField: String, audience: () => null } as never
    const write = audienceSummarize('j', null, { nodes: [node] }, new Map(), names, String)
    expect(write(node, 'before')).toContain('丙')
  })
})
