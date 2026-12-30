/**
 * F-22「接下來會發生什麼」九種狀態 × 有沒有訊息在排隊；B-7「訊息有送出嗎」紀錄不齊時寫「已知」
 * （docs/ui/uat-fix-v0.5.0.md 2.1）。
 */
import { describe, expect, it } from 'vitest'
import { buildSummary } from '../../../src/pages/trace/model'
import { scene, sendStep } from '../ratify-trace-ui/fixtures'

const NOW = new Date('2026-10-18T10:00:00Z')
type Detail = Parameters<typeof buildSummary>[0]
const at = (n: number) => `2026-10-18T0${n}:00:00Z`
const row = (d: unknown, q: string) => {
  const r = buildSummary(d as Detail, null, 'failed', NOW).rows.find((x) => x.q === q)!
  return { strong: r.strong, rest: r.rest ?? '' }
}

const base = (status: string, queued: boolean) => {
  const { detail } = scene({ steps: [sendStep('a', at(1), '第一則')], records: [{ of: 'a', at: at(1), status: queued ? 'PENDING' : 'SENT' }] })
  return {
    ...detail,
    status,
    terminated_at: ['PENDING', 'ACTIVE', 'WAITING', 'SUSPENDED'].includes(status) ? null : '2026-10-18T09:00:00Z',
    wake_condition: status === 'WAITING' ? { type: 'TIMER', wake_at: '2026-10-21T02:00:00Z', event_name: null, signal_name: null, timeout_at: null } : null,
  }
}

const NO_NEW = (n: number) => ({ strong: '不會再有新的步驟。', rest: `還有 ${n} 則訊息在排隊，送出後這裡會更新。` })
const TABLE: [string, { strong: string | RegExp; rest: string | RegExp }, { strong: string | RegExp; rest: string | RegExp }][] = (() => {
  const same = (strong: string | RegExp, rest: string | RegExp): [{ strong: string | RegExp; rest: string | RegExp }, { strong: string | RegExp; rest: string | RegExp }] => [
    { strong, rest },
    { strong, rest },
  ]
  return [
    ['COMPLETED', { strong: '沒有後續步驟。', rest: '旅程已經完整走完。' }, NO_NEW(1)],
    ['GOAL_MET', { strong: '沒有後續步驟。', rest: '達成目標後，就不會再走後面的步驟。' }, NO_NEW(1)],
    ['EXITED', { strong: '沒有後續步驟。', rest: '提前離開後，就不會再走後面的步驟。' }, NO_NEW(1)],
    ['ABORTED', ...same('不會再有任何步驟。', /^原因：這個旅程已被停止（.+）。$/)],
    ['FAILED', ...same('不會自動繼續。', '需要技術人員處理，請不要重複操作。')],
    ['SUSPENDED', ...same('恢復前不會繼續。', '')],
    ['ACTIVE', ...same('通常幾秒內會到下一步。', '')],
    ['PENDING', ...same('通常幾秒內會到下一步。', '')],
    ['WAITING', ...same(/^預計 .+ 之後自動繼續。$/, '')],
  ]
})()

describe.each(TABLE)('%s', (status, quiet, queued) => {
  it.each([['沒有訊息在排隊', false, quiet], ['還有訊息在排隊', true, queued]] as const)('%s', (_n, isQueued, want) => {
    const got = row(base(status, isQueued), '接下來會發生什麼？')
    for (const key of ['strong', 'rest'] as const) {
      const w = want[key]
      if (typeof w === 'string') expect(got[key]).toBe(w)
      else expect(got[key]).toMatch(w)
    }
  })
})

it('N 照排隊的則數', () => {
  for (const status of ['COMPLETED', 'GOAL_MET', 'EXITED']) {
    const { detail } = scene({
      steps: [sendStep('a', at(1), '甲'), sendStep('b', at(2), '乙')],
      records: [{ of: 'a', at: at(1), status: 'PENDING' }, { of: 'b', at: at(2), status: 'PENDING' }],
    })
    expect(row({ ...detail, status }, '接下來會發生什麼？')).toEqual(NO_NEW(2))
  }
})

describe('B-7：已送出的則數', () => {
  const SENT = (held: number[], next: string | null, steps = [1, 2, 3]) =>
    scene({
      steps: steps.map((n) => sendStep(`s${n}`, at(n), `第${n}則`)),
      records: held.map((n) => ({ of: `s${n}`, at: at(n) })),
      next,
    }).detail
  const rest = (d: unknown) => row(d, '訊息有送出嗎？').rest

  it('更早的紀錄還沒載入：已知 N 則', () => {
    const got = rest(SENT([2, 3], 'c1'))
    expect(got).toContain('已知 2 則已送出。另有 1 則的結果沒有載入到')
    expect(got).not.toContain('共 2 則')
  })
  it('有步驟查不到紀錄：也是已知', () => {
    const got = rest(SENT([2, 3], null))
    expect(got).toContain('已知 2 則已送出。另有 1 則查不到發送紀錄')
    expect(got).not.toContain('共 2 則')
  })
  it('全部都有紀錄：仍寫「共」', () => {
    const got = rest(SENT([1, 2, 3], null))
    expect(got).toContain('共 3 則已送出。')
    expect(got).not.toContain('已知')
  })
})
