// @vitest-environment jsdom
/** 到期重讀的排程（docs/ui/uat-fix-v0.5.0.md 2.3） */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getExport } from '../../../src/api/client'
import type { ExportView } from '../../../src/api/types'
import { nextRead, useExport, waitFor, type ReadLog } from '../../../src/pages/exports/useExport'

vi.mock('../../../src/api/client', () => ({ getExport: vi.fn() }))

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
  it('不小於 0、最多 10 分鐘', () => {
    expect(waitFor(1000, 2000)).toBe(0)
    expect(waitFor(3000, 2000)).toBe(1000)
    expect(waitFor(40 * 86_400_000, 0)).toBe(600_000)
  })
})

describe('自動重讀：休眠與沒有休眠', () => {
  const HOUR = 3_600_000
  const START = CSV - 8 * HOUR
  /** 每次讀取的時刻 */
  let reads: number[] = []

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(START)
    reads = []
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  /** 分小段走：React 的 effect 要等 act 結束才跑，下一個計時器才排得上 */
  const advance = async (ms: number) => {
    for (let left = ms; left > 0; left -= 10_000) await act(() => vi.advanceTimersByTimeAsync(Math.min(left, 10_000)))
  }
  const serve = (over: () => object) =>
    vi.mocked(getExport).mockImplementation(async () => {
      reads.push(Date.now())
      return { export: { ...e(), ...over() }, suppressed_since: null } as unknown as ExportView
    })

  it('睡過期限、沒有收到回到前景：10 分鐘內會讀並換成已過期', async () => {
    // 名單期限放很遠，這一條只看 CSV 那一個期限
    serve(() => ({ csv_available: Date.now() < CSV, expires_at: iso(CSV + 720 * HOUR) }))
    const { result } = renderHook(() => useExport('x'))
    await advance(HOUR)
    expect(reads).toEqual([START])

    // 系統時間跳 10 小時，計時器沒有跟著走
    vi.setSystemTime(Date.now() + 10 * HOUR)
    await advance(600_000)
    expect(reads).toHaveLength(2)
    expect(result.current.view?.export.csv_available).toBe(false)
  })

  it('沒有休眠：到期前不讀，之後每個期限 4 次、間隔 30 秒', async () => {
    // 後端一直說可以用，讀取次數最多的情況
    serve(() => ({}))
    renderHook(() => useExport('x'))
    await advance(8 * HOUR)
    expect(reads).toEqual([START])
    await advance(2 * HOUR)
    const after = (due: number) => [1000, 31_000, 61_000, 91_000].map((ms) => due + ms)
    expect(reads).toEqual([START, ...after(CSV), ...after(LIST)])
  })
})
