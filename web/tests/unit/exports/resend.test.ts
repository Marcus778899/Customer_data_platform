// @vitest-environment jsdom
/** 第 2 輪第 7 項：換 CSRF 的檢查沿用原請求的時間上限；呼叫端說不行就不重送。 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDraft, createExport } from '../../../src/api/client'

afterEach(() => vi.restoreAllMocks())

const body = { segment_id: 's', segment_version: 1, identifiers: [], attributes: [] }
/** 第一次寫入回 CSRF_INVALID，之後都成功 */
function backend() {
  const calls: { path: string; signal: boolean }[] = []
  let writes = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    calls.push({ path: String(path), signal: !!init?.signal })
    if (String(path).endsWith('/auth/me')) return new Response('{}', { status: 200 })
    writes += 1
    return writes === 1
      ? new Response(JSON.stringify({ code: 'CSRF_INVALID' }), { status: 403 })
      : new Response('{}', { status: 200 })
  })
  return calls
}
const me = (calls: ReturnType<typeof backend>) => calls.find((c) => c.path.endsWith('/auth/me'))!

describe('換 CSRF 後的自動重送', () => {
  it('mayResend 在換到新值之後才問；說不行就不送，丟原本那個錯誤', async () => {
    const calls = backend()
    let asked = 0
    await expect(
      createExport(body, {
        mayResend: () => {
          asked = calls.length
          return false
        },
      }),
    ).rejects.toMatchObject({ status: 403, code: 'CSRF_INVALID' })
    expect(asked).toBe(2)
    expect(calls).toHaveLength(2)
  })
  it('不帶 mayResend：照舊重送一次', async () => {
    const calls = backend()
    await createExport(body)
    expect(calls).toHaveLength(3)
  })
  it('原請求有時間上限，檢查也有；原請求沒有的不變', async () => {
    const limited = backend()
    await createExport(body)
    expect(me(limited).signal).toBe(true)
    vi.restoreAllMocks()
    const unlimited = backend()
    await createDraft('x')
    expect(me(unlimited).signal).toBe(false)
  })
})
