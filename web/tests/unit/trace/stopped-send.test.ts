import { describe, expect, it } from 'vitest'
import type { EnrollmentDetail } from '../../../src/api/types'
import { buildSteps } from '../../../src/pages/trace/model'

const entry = (seq: number, exited_at: string | null, reason: string) => ({
  seq, node_id: 's', node_type: 'SendMessageNode', node_name: '提醒信', entered_at: '2026-10-19T07:00:00Z',
  exited_at, out_port: null, decision_reason: reason, evaluated: {},
})

describe('buildSteps：發送節點被停止', () => {
  it('取消的發送紀錄掛在被摺掉的未離開列時，停止列仍顯示「訊息已取消」', () => {
    const d = {
      status: 'ABORTED', terminated_at: null, wake_condition: null, current_node_id: 's',
      trace: [entry(1, null, '已排入發送。'), entry(2, '2026-10-19T07:20:00Z', '停止')],
      delivery_history: [{ trace_seq: 1, status: 'CANCELLED', cancel_reason: 'JOURNEY_STOPPED' }],
    } as unknown as EnrollmentDetail
    const steps = buildSteps(d, null, new Date('2026-10-19T08:00:00Z'))
    expect(steps).toHaveLength(1)
    expect(steps[0].kind).toBe('stopped')
    expect(steps[0].desc).toContain('訊息已取消')
  })
})
