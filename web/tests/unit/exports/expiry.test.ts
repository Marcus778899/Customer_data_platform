/** 到期重讀的排程（docs/ui/uat-fix-v0.5.0.md 2.3） */
import { describe, expect, it } from 'vitest'
import { nextRead, waitFor, type ReadLog } from '../../../src/pages/exports/useExport'

const CSV = Date.parse('2026-12-28T07:00:00Z')
const LIST = CSV + 3_600_000
const iso = (ms: number) => new Date(ms).toISOString()
const e = (over = {}) => ({
  status: 'READY' as const,
  csv_available: true,
  csv_expires_at: iso(CSV),
  expires_at: iso(LIST),
  ...over,
})
const csvKey = `csv:${iso(CSV)}`
const listKey = `list:${iso(LIST)}`
const log = (over: Partial<ReadLog> = {}): ReadLog => ({ auto: {}, ...over })

describe('nextRead', () => {
  it('到期後多等 1 秒', () => {
    expect(nextRead(e(), log())).toEqual({ key: csvKey, at: CSV + 1000 })
  })

  it.each([-1000, -1])('到期前 %i 毫秒讀過：不影響', (offset) => {
    expect(nextRead(e(), log({ endedAt: CSV + offset }))?.at).toBe(CSV + 1000)
  })

  it.each([0, 1000, 60_000])('到期後 %i 毫秒讀過：隔 30 秒', (offset) => {
    expect(nextRead(e(), log({ endedAt: CSV + offset }))?.at).toBe(CSV + offset + 30_000)
  })

  it('兩次自動讀之間隔 30 秒，就算換了期限', () => {
    const soon = e({ csv_available: false, expires_at: iso(CSV + 5000) })
    expect(nextRead(soon, log({ autoEndedAt: CSV + 1000, endedAt: CSV + 1000 }))?.at).toBe(CSV + 31_000)
  })

  it('讀滿 4 次改排名單期限，兩個都用完就不排', () => {
    expect(nextRead(e(), log({ auto: { [csvKey]: 3 } }))?.key).toBe(csvKey)
    expect(nextRead(e(), log({ auto: { [csvKey]: 4 } }))).toEqual({ key: listKey, at: LIST + 1000 })
    expect(nextRead(e(), log({ auto: { [csvKey]: 4, [listKey]: 4 } }))).toBeNull()
  })

  it('CSV 已過期只排名單期限', () => {
    expect(nextRead(e({ csv_available: false }), log())?.key).toBe(listKey)
  })

  it.each(['PREPARING', 'FAILED', 'EXPIRED'] as const)('%s 不排', (status) => {
    expect(nextRead(e({ status }), log())).toBeNull()
  })
})

describe('waitFor', () => {
  it('不小於 0、最多 24 小時', () => {
    expect(waitFor(1000, 2000)).toBe(0)
    expect(waitFor(3000, 2000)).toBe(1000)
    expect(waitFor(40 * 86_400_000, 0)).toBe(86_400_000)
  })
})
