import { describe, expect, it } from 'vitest'
import { foldStopped, isStopRow } from '../../../src/plain'

const row = (node_id: string, exited_at: string | null, out_port: string | null, decision_reason: string | null) => ({ node_id, exited_at, out_port, decision_reason })

describe('foldStopped', () => {
  const open = row('w', null, null, '處理中。')
  const stop = row('w', 'x', null, '旅程已停止：測試')
  it('ABORTED：停止列留下、同節點未離開列移除（不分順序）', () => {
    expect(foldStopped([open, stop], 'ABORTED')).toEqual([stop])
    expect(foldStopped([stop, open], 'ABORTED')).toEqual([stop])
  })
  it('非 ABORTED 或無停止列：不動', () => {
    expect(foldStopped([open, stop], 'COMPLETED')).toHaveLength(2)
    expect(foldStopped([open], 'ABORTED')).toEqual([open])
  })
  it('isStopRow 需已離開、無出口、原因開頭相符', () => {
    expect(isStopRow(stop)).toBe(true)
    expect(isStopRow(row('w', 'x', 'next', '旅程已停止：a'))).toBe(false)
    expect(isStopRow(open)).toBe(false)
  })
})
