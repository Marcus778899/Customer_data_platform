import { describe, expect, it } from 'vitest'
import type { JourneyNode } from '../../../src/api/types'
import { diffNodes, reviewRow } from '../../../src/pages/review/model'

const send = (config: Record<string, unknown>): JourneyNode => ({ id: 's', type: 'SendMessageNode', name: '提醒信', config, outputs: {} })
const diff = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  diffNodes({ nodes: [send(before)] }, { name: 'j', description: null, settings: {}, entry_node: 's', nodes: [send(after)] })
const base = { template_id: 't', channel_id: 'c' }

describe('訊息類型的比對', () => {
  it.each([
    ['沒有 → 明寫行銷', base, { ...base, message_type: 'MARKETING' }],
    ['null → 沒有', { ...base, message_type: null }, base],
    ['明寫行銷 → 沒有', { ...base, message_type: 'MARKETING' }, base],
  ])('%s：不算修改', (_t, a, b) => expect(diff(a, b)).toEqual([]))

  it.each([
    ['沒有 → 交易通知', base, { ...base, message_type: 'TRANSACTIONAL' }],
    ['交易通知 → 沒有', { ...base, message_type: 'TRANSACTIONAL' }, base],
  ])('%s：算修改', (_t, a, b) => expect(diff(a, b).map((c) => c.change)).toEqual(['modified']))

  it('節點沒有名稱時，審核紀錄用替代字', () => {
    const row = reviewRow({
      review_id: 'r', status: 'PENDING', base_version: null, submitted_by: null, submitted_at: '2026-01-01T00:00:00Z', note: null,
      reason: null, decided_by: null, decided_at: null, version: null,
      transactional_nodes: [{ node_id: 's', node_name: null, template_id: '', channel_id: '', change: 'NEW' }],
    } as unknown as Parameters<typeof reviewRow>[0])
    expect(row.transactional).toBe('交易通知：沒有名稱的發送節點（新標的）')
  })
})
