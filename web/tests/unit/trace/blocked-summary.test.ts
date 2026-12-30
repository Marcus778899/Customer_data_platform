import { describe, expect, it } from 'vitest'
import type { Delivery, EnrollmentDetail } from '../../../src/api/types'
import { buildSummary, unseenSteps } from '../../../src/pages/trace/model'

process.env.TZ = 'Asia/Taipei'
const NOW = new Date('2026-10-20T10:00:00Z')

type Kind = 'sent' | 'blocked' | 'failed' | 'unseen' | 'pending' | 'cancelled' | 'skipped'

/** 同一個發送節點走很多次（迴圈）：紀錄只能靠 trace_seq 對應。blocked = 走到節點就擋下；unseen = 排入了但手上沒有紀錄 */
function detail(kinds: Kind[], over: Partial<EnrollmentDetail> = {}): EnrollmentDetail {
  const at = '2026-10-18T02:00:00Z'
  return {
    enrollment_id: 'E1', status: 'COMPLETED', terminated_at: at, masked_paths: [], delivery_history_next_cursor: null,
    current_node_id: 's', current_node_type: 'SendMessageNode', current_node_name: '提醒', wake_condition: null,
    trace: kinds.map((k, i) => ({
      seq: i + 1, node_id: 's', node_type: 'SendMessageNode', node_name: '提醒', entered_at: at, exited_at: at,
      out_port: k === 'blocked' ? 'skipped' : 'sent', decision_reason: '', evaluated: k === 'blocked' ? { skip_reason: 'SUPPRESSED' } : {},
    })),
    delivery_history: kinds.flatMap((k, i) =>
      k === 'unseen'
        ? []
        : [{
            trace_seq: i + 1, node_name: '提醒', attempted_at: at, message_type: 'MARKETING',
            status: k === 'sent' ? 'SENT' : k === 'failed' ? 'FAILED' : k === 'pending' ? 'PENDING' : k === 'cancelled' ? 'CANCELLED' : 'SKIPPED',
            skip_reason: k === 'blocked' ? 'SUPPRESSED' : null,
          } as Delivery],
    ),
    ...over,
  } as EnrollmentDetail
}
const q3 = (d: EnrollmentDetail) => {
  const row = buildSummary(d, null, 'loading', NOW).rows[2]
  return [row.strong, row.rest]
}

const NOT_LOADED = '另有 1 則的結果沒有載入到，請在下方的「訊息發送紀錄」載入更早紀錄。'
const NO_RECORD = '另有 1 則查不到發送紀錄，無法確認有沒有送出。'
const MIXED = '1 則因為當時客戶在封鎖名單上沒有發，1 則發送失敗。'
const LATEST = '最近一則送出的是「提醒」，已於 10/18（日）10:00 送出。'
const ONLY_SENT = '沒有發的是因為當時客戶在封鎖名單上；最近一則送出的是「提醒」，已於 10/18（日）10:00 送出。'

describe('摘要卡「訊息有送出嗎」的組合表', () => {
  it.each<[string, Kind[], string | null, string, string]>([
    ['未送出、只有封鎖', ['blocked'], null, '沒有，當時客戶在封鎖名單上。', '1 則行銷訊息沒有發。旅程照常走完。'],
    ['未送出、只有封鎖、不齊', ['blocked', 'unseen'], 'c1', '已知 1 則沒有發。', `因為當時客戶在封鎖名單上。旅程照常走完。${NOT_LOADED}`],
    ['未送出、混合', ['blocked', 'failed'], null, '沒有送出。', MIXED],
    ['未送出、混合、不齊', ['blocked', 'failed', 'unseen'], null, '已知 2 則沒有送出。', `${MIXED}${NO_RECORD}`],
    ['有送出、只有封鎖', ['sent', 'blocked'], null, '送出 1 則，1 則沒有發。', ONLY_SENT],
    ['有送出、只有封鎖、不齊', ['sent', 'blocked', 'unseen'], 'c1', '已知送出 1 則，1 則沒有發。', `${ONLY_SENT}${NOT_LOADED}`],
    ['有送出、混合', ['sent', 'blocked', 'failed'], null, '送出 1 則，2 則沒有發。', `${MIXED}${LATEST}`],
    ['有送出、混合、不齊', ['sent', 'blocked', 'failed', 'unseen'], null, '已知送出 1 則，2 則沒有發。', `${MIXED}${LATEST}${NO_RECORD}`],
  ])('%s', (_t, kinds, cursor, strong, rest) => {
    expect(q3(detail(kinds, { delivery_history_next_cursor: cursor }))).toEqual([strong, rest])
  })

  it('中止：「之後不會再有新的訊息」放在補句後面', () => {
    expect(q3(detail(['blocked', 'unseen'], { status: 'ABORTED' }))[1]).toBe(`因為當時客戶在封鎖名單上。${NO_RECORD}之後不會再有新的訊息。`)
  })

  it('有排隊中的：照原本的說法', () => {
    const [strong, rest] = q3(detail(['blocked', 'pending', 'unseen'], { status: 'ACTIVE' }))
    expect(strong).toBe('還在排隊。')
    expect(rest).not.toContain('另有 1 則查不到')
  })

  // A12-4 規格沒寫的混合情況：走哪一句照原本的判斷順序，N 只算那一句講的那一種
  it.each<[string, Kind[], string, string]>([
    ['失敗＋取消', ['failed', 'cancelled', 'unseen'], '已知 1 則發送失敗。', '結果記在下方的訊息發送紀錄。'],
    ['略過＋取消', ['skipped', 'cancelled', 'cancelled', 'unseen'], '已知 1 則沒有發。', '原因見下方的訊息發送紀錄。'],
    ['失敗＋略過', ['failed', 'failed', 'skipped', 'unseen'], '已知 2 則發送失敗。', '結果記在下方的訊息發送紀錄。'],
  ])('紀錄不齊、混合結果：%s', (_t, kinds, strong, rest) => {
    expect(q3(detail(kinds))).toEqual([strong, `${rest}${NO_RECORD}`])
  })

  it('有下一頁、但這一步比手上最舊一筆晚：查不到，不叫人去載入', () => {
    const d = detail(['sent', 'unseen'], { delivery_history_next_cursor: 'c1' })
    d.trace[1].entered_at = '2026-10-18T02:00:00.001Z'
    expect(unseenSteps(d)).toEqual({ earlier: [], noResult: [d.trace[1]] })
    expect(q3(d)[1]).toContain(NO_RECORD)
    expect(q3(d)[1]).not.toContain('沒有載入到')
  })

  it('沒有封鎖的說法，紀錄不齊時接同一個補句', () => {
    expect(q3(detail(['sent', 'sent', 'unseen'], { delivery_history_next_cursor: 'c1' }))[1]).toContain(`已知 2 則已送出。${NOT_LOADED}`)
  })

  it('一筆紀錄都沒有、卻排入過：不寫「還沒走到」「不會送出」', () => {
    for (const status of ['ACTIVE', 'ABORTED', 'FAILED'] as const) {
      const [strong, rest] = q3(detail(['unseen'], { status }))
      expect(strong).toBe('查不到發送結果。')
      expect(rest).toContain(NO_RECORD.replace('另有', '有'))
      expect(rest).not.toContain(NO_RECORD)
    }
  })
})
