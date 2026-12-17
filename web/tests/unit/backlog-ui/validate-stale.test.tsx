// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/api/client', async (orig) => {
  const real = await orig<typeof import('../../../src/api/client')>()
  return {
    ...real,
    getDraft: vi.fn(),
    getJourney: vi.fn(() => new Promise(() => undefined)),
    getFieldKeys: vi.fn(() => new Promise(() => undefined)),
    validateDraft: vi.fn(),
    putDraft: vi.fn(),
  }
})
import * as api from '../../../src/api/client'
import { useDraftEditor } from '../../../src/canvas/useDraftEditor'

const DEF = {
  entry_node: 'start',
  nodes: [
    { id: 'start', type: 'StartNode', name: '開始', config: {}, outputs: { next: 'end' } },
    { id: 'end', type: 'EndNode', name: '結束', config: {}, outputs: {} },
  ],
}
const draft = { definition: DEF, layout: { nodes: { start: { x: 0, y: 0 }, end: { x: 300, y: 0 } } }, revision: 1, latest_review: null, updated_at: '2026-11-01T00:00:00Z', updated_by: null }

beforeEach(() => {
  vi.mocked(api.getDraft).mockResolvedValue(draft as never)
  vi.mocked(api.putDraft).mockResolvedValue(draft as never)
  vi.mocked(api.validateDraft).mockResolvedValue({ valid: false, errors: [{ field: 'f', message: 'm', rule: null, node_id: 'end' }], warnings: [] } as never)
})

async function validated() {
  const h = renderHook(() => useDraftEditor('J1'))
  await waitFor(() => expect(h.result.current.phase).toBe('ready'))
  await act(async () => { await h.result.current.validate() })
  expect(h.result.current.report?.errors).toHaveLength(1)
  expect(h.result.current.reportOpen).toBe(true)
  return h
}

describe('驗證結果何時過時（F-34）', () => {
  it('只移動節點位置：驗證結果與面板留著', async () => {
    const h = await validated()
    act(() => h.result.current.edit((d, l) => [d, { nodes: { ...l.nodes, end: { x: 500, y: 40 } } }]))
    expect(h.result.current.report?.errors).toHaveLength(1)
    expect(h.result.current.reportOpen).toBe(true)
  })

  it('旅程內容改了：清掉舊結果並關面板', async () => {
    const h = await validated()
    act(() => h.result.current.edit((d, l) => [{ ...d, nodes: d.nodes.map((n) => (n.id === 'end' ? { ...n, name: '改名' } : n)) }, l]))
    expect(h.result.current.report).toBeNull()
    expect(h.result.current.reportOpen).toBe(false)
  })
})
