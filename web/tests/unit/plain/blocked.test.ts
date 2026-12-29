import { describe, expect, it } from 'vitest'
import { blockedAt, messageTypeText } from '../../../src/plain'

const step = (out_port: string | null, evaluated: Record<string, unknown> = {}, node_type = 'SendMessageNode') => ({ node_type, out_port, evaluated })
const del = (status: string, skip_reason: string | null) => ({ status, skip_reason })

describe('blockedAt', () => {
  it.each([
    ['走到節點就擋下', step('skipped'), del('SKIPPED', 'SUPPRESSED'), 'atNode'],
    ['送出前擋下', step('sent'), del('SKIPPED', 'SUPPRESSED'), 'beforeSend'],
    ['其他略過原因', step('sent'), del('SKIPPED', 'FREQUENCY_CAP'), null],
    ['已送出', step('sent'), del('SENT', null), null],
    ['沒有紀錄、出口 skipped', step('skipped'), undefined, 'atNode'],
    ['沒有紀錄、軌跡帶原因', step('skipped', { skip_reason: 'SUPPRESSED' }), undefined, 'atNode'],
    ['沒有紀錄、別的原因', step('skipped', { skip_reason: 'CONSENT' }), undefined, null],
    ['沒有紀錄、出口 sent', step('sent'), undefined, null],
    ['不是發送節點', step('skipped', {}, 'ConditionNode'), undefined, null],
  ] as const)('%s', (_t, t, d, want) => expect(blockedAt(t, d)).toBe(want))

  it('舊紀錄的類型不可當成行銷', () => expect(messageTypeText(null)).toBe('沒有記錄'))
})
