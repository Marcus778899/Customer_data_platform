// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../src/api/client'
import { failureMessage } from '../../src/pages/fields/model'
import { useActions } from '../../src/pages/fields/useActions'
import type { FieldDefinition } from '../../src/api/types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useActions.saved()', () => {
  it('對話框存好後清掉先前直接動作的失敗提示、關閉並重新載入', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
    const reload = vi.fn()
    const { result } = renderHook(() => useActions(reload))
    act(() => result.current.ignoreField({ field_id: 'f1', key: 'k' } as FieldDefinition))
    await waitFor(() => expect(result.current.failed).not.toBeNull())
    act(() => result.current.setOpen({ kind: 'event', event: null }))
    act(() => result.current.saved())
    expect(result.current.failed).toBeNull()
    expect(result.current.open).toBeNull()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('failureMessage', () => {
  it('404 依欄位或事件、400 附請求編號，其他照舊', () => {
    expect(failureMessage(new ApiError(404, 'EVENT_DEFINITION_NOT_FOUND', null))).toContain('這個事件已經不存在')
    expect(failureMessage(new ApiError(404, null, null))).toContain('這個欄位已經不存在')
    expect(failureMessage(new ApiError(400, 'VALIDATION_FAILED', 'R9'))).toContain('請求編號 R9')
    expect(failureMessage(new ApiError(500, null, null))).toBe('沒有儲存成功，你填的內容還在。請再試一次。')
  })
})
