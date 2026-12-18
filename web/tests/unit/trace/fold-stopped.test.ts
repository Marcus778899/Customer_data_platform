import { describe, expect, it } from 'vitest'
import { foldStopped, isStopRow } from '../../../src/plain'

const row = (seq: number, node_id: string, exited_at: string | null, out_port: string | null) => ({ seq, node_id, exited_at, out_port })

describe('foldStopped', () => {
  const open = row(2, 'w', null, null)
  const stop = row(3, 'w', 'x', null)
  it('ABORTED：停止列留下、同節點未離開列移除（不分順序），不看原因文字', () => {
    const a = foldStopped([open, stop], 'ABORTED')
    expect(a.trace).toEqual([stop])
    expect(a.stopAt).toBe(stop)
    expect(a.folded.get(3)).toEqual([2])
    const b = foldStopped([row(2, 'w', 'x', null), row(3, 'w', null, null)], 'ABORTED')
    expect(b.trace).toEqual([row(2, 'w', 'x', null)])
    expect(b.folded.get(2)).toEqual([3])
  })
  it('非 ABORTED 或無停止列：不動', () => {
    expect(foldStopped([open, stop], 'COMPLETED').trace).toHaveLength(2)
    expect(foldStopped([open], 'ABORTED')).toMatchObject({ trace: [open], stopAt: open })
  })
  it('迴圈：先前正常離開的同節點列保留', () => {
    const earlier = row(1, 'w', 'y', 'next')
    expect(foldStopped([earlier, open, stop], 'ABORTED').trace).toEqual([earlier, stop])
  })
  it('isStopRow 需已離開且無出口', () => {
    expect(isStopRow(stop)).toBe(true)
    expect(isStopRow(row(1, 'w', 'x', 'next'))).toBe(false)
    expect(isStopRow(open)).toBe(false)
  })
})
