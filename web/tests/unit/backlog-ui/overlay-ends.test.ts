import { describe, expect, it } from 'vitest'
import type { Delivery, JourneyVersion, TraceEntry } from '../../../src/api/types'
import { buildModel, deriveOverlay } from '../../../src/graph/model'
import { unknownChoice } from '../../../src/canvas/NodePanel'
import { choiceText, sortChoices } from '../../../src/canvas/FieldOptions'

const def = {
  entry_node: 'e',
  layout: null,
  nodes: [
    { id: 'e', type: 'EventSourceNode', name: '進入', config: {}, outputs: { next: 'w' } },
    { id: 'w', type: 'WaitDelayNode', name: '等', config: {}, outputs: { next: 's' } },
    { id: 's', type: 'SendMessageNode', name: '提醒', config: {}, outputs: null },
  ],
} as unknown as JourneyVersion

const entry = (seq: number, node_id: string, node_type: string, exited: boolean): TraceEntry =>
  ({ seq, node_id, node_type, node_name: null, entered_at: '2026-10-20T02:00:00Z', exited_at: exited ? '2026-10-20T02:01:00Z' : null, out_port: exited ? 'next' : null, evaluated: {}, decision_reason: '' }) as TraceEntry
const cancelled = (seq: number, reason: Delivery['cancel_reason']) =>
  ({ idempotency_key: `k${seq}`, trace_seq: seq, status: 'CANCELLED', cancel_reason: reason }) as Delivery
const stateOf = (m: ReturnType<typeof buildModel>, id: string) => m.nodes.find((n) => n.id === id)!.data

describe('deriveOverlay：節點最後一次經過的結局', () => {
  const trace = [entry(1, 'e', 'EventSourceNode', true), entry(2, 'w', 'WaitDelayNode', true), entry(3, 's', 'SendMessageNode', true)]

  it('被取消的發送節點是 cancelled 並帶原因白話；沒有原因不帶', () => {
    const m = buildModel(def, deriveOverlay(def, trace, 'COMPLETED', [cancelled(3, 'JOURNEY_STOPPED')]))
    expect(stateOf(m, 's')).toMatchObject({ state: 'cancelled', cancelNote: '旅程被停止' })
    expect(stateOf(m, 'w').state).toBe('visited')
    const none = buildModel(def, deriveOverlay(def, trace, 'COMPLETED', [cancelled(3, null)]))
    expect(stateOf(none, 's').cancelNote).toBeUndefined()
  })

  it('停下的那一步優先：ABORTED→stopped、FAILED→failed，即使訊息被取消', () => {
    const open = [trace[0], trace[1], { ...trace[2], exited_at: null, out_port: null }]
    expect(stateOf(buildModel(def, deriveOverlay(def, open, 'ABORTED', [cancelled(3, 'JOURNEY_STOPPED')])), 's').state).toBe('stopped')
    expect(stateOf(buildModel(def, deriveOverlay(def, open, 'FAILED', [])), 's').state).toBe('failed')
  })

  it('終態前的目前位置仍是 current；沒有取消的紀錄全是 visited', () => {
    const open = [trace[0], { ...trace[1], exited_at: null, out_port: null }]
    expect(stateOf(buildModel(def, deriveOverlay(def, open, 'WAITING', [])), 'w').state).toBe('current')
    expect(stateOf(buildModel(def, deriveOverlay(def, trace, 'COMPLETED', [])), 's').state).toBe('visited')
  })

  it('迴圈：以最後一次經過為準（先被取消、後來正常經過 → visited）', () => {
    const loop = [...trace, entry(4, 's', 'SendMessageNode', true)]
    const m = buildModel(def, deriveOverlay(def, loop, 'COMPLETED', [cancelled(3, 'ENROLLMENT_ENDED')]))
    expect(stateOf(m, 's').state).toBe('visited')
  })
})

describe('欄位下拉選項排序與文字', () => {
  it('白話名（代碼）；沒有白話名只顯示代碼', () => {
    expect(choiceText({ code: 'tier', label: '會員等級' })).toBe('會員等級（tier）')
    expect(choiceText({ code: 'cart_id', label: 'cart_id' })).toBe('cart_id')
  })
  it('白話名在前（保留原順序），其餘照字母序', () => {
    const c = (code: string, label = code) => ({ value: code, code, label })
    expect(sortChoices([c('zzz'), c('tier', '會員等級'), c('aaa'), c('city', '居住城市')]).map((x) => x.code)).toEqual(['tier', 'city', 'aaa', 'zzz'])
  })
  it('不在建議清單的既有欄位也是「白話名（代碼）」，事件屬性去掉前綴', () => {
    expect(choiceText(unknownChoice('tier'))).toBe('會員等級（tier）')
    expect(choiceText(unknownChoice('trigger.properties.cart_total'))).toBe('購物車金額（cart_total）')
    expect(choiceText(unknownChoice('trigger.properties.cart_id'))).toBe('cart_id')
  })
})
