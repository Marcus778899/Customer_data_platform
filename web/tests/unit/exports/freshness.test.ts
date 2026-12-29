// @vitest-environment jsdom
/** 第 2 輪定案 §1、§5：誰的結果算數。把 useExport 的過期判斷拿掉，這裡要失敗。 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as client from '../../../src/api/client'
import type { ExportList, ExportView } from '../../../src/api/types'
import { createClock } from '../../../src/pages/exports/model'
import { useDownload } from '../../../src/pages/exports/useDownload'
import { useExport } from '../../../src/pages/exports/useExport'

const view = (readers: string[], suppressed: number | null = 3, over: Partial<ExportList> = {}): ExportView => ({
  export: { status: 'READY', csv_available: true, readers: readers.map((name) => ({ name })), ...over } as ExportList,
  suppressed_since: suppressed,
})
const names = (v?: ExportView) => v?.export.readers.map((r) => r.name)

let waiting: { ok: (v: ExportView) => void; fail: (e: unknown) => void }[]
beforeEach(() => {
  waiting = []
  vi.spyOn(client, 'getExport').mockImplementation(() => new Promise((ok, fail) => waiting.push({ ok, fail })))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function loaded() {
  const hook = renderHook(() => useExport('e'))
  await waitFor(() => expect(waiting).toHaveLength(1))
  await act(async () => waiting.shift()!.ok(view(['a', 'b'])))
  return hook
}

describe('取號', () => {
  it('比畫面上那一份舊的丟掉；丟掉的不影響之後的', () => {
    const c = createClock()
    const [first, second, third] = [c.ticket(), c.ticket(), c.ticket()]
    expect(c.accept(second)).toBe(true)
    expect(c.accept(first)).toBe(false)
    expect(c.accept(third)).toBe(true)
  })
})

describe('晚回來的舊讀取', () => {
  it('(a) 寫入成功後，之前送出的讀取才回來', async () => {
    const { result } = await loaded()
    const at = result.current.ticket()
    act(() => result.current.applyWrite(view(['b']).export))
    act(() => result.current.apply(view(['a', 'b']), at))
    expect(names(result.current.view)).toEqual(['b'])
  })

  it('(b) 已經關掉的對話框的讀取，寫入之後才回來', async () => {
    const { result } = await loaded()
    const dialog = result.current.ticket()
    act(() => void result.current.reload())
    await act(async () => waiting.shift()!.ok(view(['b'])))
    act(() => result.current.apply(view(['a', 'b']), dialog))
    expect(names(result.current.view)).toEqual(['b'])
  })

  it('(c) 結果不明後，舊讀取丟掉而且不影響進行中的重讀', async () => {
    const { result } = await loaded()
    const old = result.current.ticket()
    act(() => result.current.markDoubt('a'))
    act(() => void result.current.reload())
    act(() => result.current.apply(view(['a', 'b']), old))
    expect(result.current.doubt).toEqual({ name: 'a', checking: true })
    await act(async () => waiting.shift()!.ok(view(['b'])))
    expect(result.current.doubt).toBeUndefined()
    expect(names(result.current.view)).toEqual(['b'])
  })

  it('舊讀取晚回來的是失敗：一樣丟掉', async () => {
    const { result } = await loaded()
    act(() => void result.current.reload())
    act(() => result.current.applyWrite(view(['b']).export))
    await act(async () => waiting.shift()!.fail(new client.ApiError(404, 'EXPORT_NOT_FOUND', null)))
    expect(result.current.error).toBeUndefined()
    expect(names(result.current.view)).toEqual(['b'])
  })

  it('重讀失敗才是不確定', async () => {
    const { result } = await loaded()
    act(() => result.current.markDoubt('a'))
    act(() => void result.current.reload())
    await act(async () => waiting.shift()!.fail(new client.ApiError(0, null, null)))
    expect(result.current.doubt).toMatchObject({ name: 'a', checking: false, error: { status: 0 } })
  })
})

describe('401、403 要不要留在原頁：收到回應時才判斷', () => {
  const leaves = (hook: Awaited<ReturnType<typeof loaded>>) => {
    const gate = hook.result.current.stay.redirectOn401
    return typeof gate === 'function' ? gate() : gate
  }

  it('同一個 stay：送出之後才變成不明，也留下；確認完回到既有處理', async () => {
    const hook = await loaded()
    const { result } = hook
    const stay = result.current.stay
    expect(leaves(hook)).toBe(true)
    act(() => result.current.markDoubt('a'))
    expect(leaves(hook)).toBe(false)
    act(() => void result.current.reload())
    await act(async () => waiting.shift()!.ok(view(['a'])))
    expect(leaves(hook)).toBe(true)
    expect(result.current.stay).toBe(stay)
  })

  it('開著的對話框送過東西：留下', async () => {
    const hook = await loaded()
    hook.result.current.sentRef.current = true
    expect(leaves(hook)).toBe(false)
  })

  it('沒給名稱時沿用原本不確定的帳號', async () => {
    const { result } = await loaded()
    act(() => result.current.markDoubt('a'))
    act(() => result.current.markDoubt(null))
    expect(result.current.doubt?.name).toBe('a')
  })
})

describe('§5', () => {
  it.each([3, null])('寫入後「做好之後才被封鎖」沿用原值 %s，不變成 0', async (n) => {
    const { result } = await loaded()
    act(() => result.current.apply(view(['a'], n), result.current.ticket()))
    act(() => result.current.applyWrite(view(['b']).export))
    expect(result.current.view?.suppressed_since).toBe(n)
  })

  it('下載時發現 CSV 過期，把讀到的套到頁面上', async () => {
    const expired = view([], 3, { csv_available: false })
    vi.mocked(client.getExport).mockResolvedValue(expired)
    vi.spyOn(client, 'listExportEvents').mockResolvedValue({ items: [], next_cursor: null })
    const fresh = vi.fn()
    const { result } = renderHook(() => useDownload('e', 'me', { ticket: () => 7, fresh, started: () => undefined }))
    await act(() => result.current.download())
    expect(fresh).toHaveBeenCalledWith(expired, 7)
  })
})
