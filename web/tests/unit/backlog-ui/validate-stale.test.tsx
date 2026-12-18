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
    submitDraft: vi.fn(),
  }
})
import * as api from '../../../src/api/client'
import { ApiError } from '../../../src/api/client'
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

const rename = <D extends { nodes: { id: string }[] }, L>(d: D, l: L): [D, L] => [{ ...d, nodes: d.nodes.map((n) => (n.id === 'end' ? { ...n, name: '改名' } : n)) }, l]
const ISSUE = { field: 'f', message: 'm', rule: null, node_id: 'end' }

async function blocked() {
  vi.mocked(api.submitDraft).mockRejectedValue(new ApiError(400, 'VALIDATION_FAILED', null, undefined, null, [ISSUE as never]))
  const h = renderHook(() => useDraftEditor('J1'))
  await waitFor(() => expect(h.result.current.phase).toBe('ready'))
  await act(async () => { await h.result.current.submit('') })
  expect(h.result.current.banner).toEqual({ kind: 'submitBlocked', count: 1 })
  expect(h.result.current.report?.errors).toHaveLength(1)
  return h
}

describe('送審被擋（F-34）', () => {
  it('改內容後：結果與「有 N 個錯誤」橫幅一起消失', async () => {
    const h = await blocked()
    act(() => h.result.current.edit((d, l) => rename(d, l)))
    expect(h.result.current.report).toBeNull()
    expect(h.result.current.banner).toBeNull()
  })

  it('只移動位置：橫幅與結果保留', async () => {
    const h = await blocked()
    act(() => h.result.current.edit((d, l) => [d, { nodes: { ...l.nodes, end: { x: 9, y: 9 } } }]))
    expect(h.result.current.report?.errors).toHaveLength(1)
    expect(h.result.current.banner).toEqual({ kind: 'submitBlocked', count: 1 })
  })
})

describe('驗證途中改了內容（F-34）', () => {
  it('回來的舊結果不顯示、不開面板；改內容前回來的照常顯示', async () => {
    let resolve!: (v: never) => void
    vi.mocked(api.validateDraft).mockReturnValueOnce(new Promise((r) => { resolve = r as never }))
    const h = renderHook(() => useDraftEditor('J1'))
    await waitFor(() => expect(h.result.current.phase).toBe('ready'))
    let p!: Promise<void>
    act(() => { p = h.result.current.validate() })
    await waitFor(() => expect(api.validateDraft).toHaveBeenCalled())
    act(() => h.result.current.edit((d, l) => rename(d, l)))
    await act(async () => { resolve({ valid: false, errors: [ISSUE], warnings: [] } as never); await p })
    expect(h.result.current.report).toBeNull()
    expect(h.result.current.reportOpen).toBe(false)
  })
})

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
