// @vitest-environment jsdom
/** 併入項：欄位管理的 404、400 錯誤句（docs/ui/audience-surge.md「追認」與設計稿 rt-list）。假後端沿用 field-registry-ui。 */
import { cleanup, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  dialog, mockApi, norm, openEvents, openFields, press, problem, reset, row, textbox, user,
} from '../field-registry-ui/fixtures'

afterEach(() => { cleanup(); reset() })

const GONE_FIELD = '這個欄位已經不存在，可能剛被別人改過。請關閉後重新整理。'
const GONE_EVENT = '這個事件已經不存在，可能剛被別人改過。請關閉後重新整理。'
const BAD = '有內容不符合規則，沒有儲存。請檢查標紅的欄位；都沒有標紅時，請把請求編號給技術人員。'

async function failedEdit(kind: 'field' | 'event', status: number, code: string) {
  const api = mockApi()
  const u = user()
  if (kind === 'field') await openFields(u)
  else await openEvents(u)
  await press(u, await row(kind === 'field' ? 'phone' : 'order_completed'), /^修改/)
  const d = await dialog()
  api.override = (c) => (c.method === 'PATCH' ? problem(status, code) : null)
  await u.clear(textbox(d, /^顯示名稱/))
  await u.type(textbox(d, /^顯示名稱/), '新的名稱')
  await press(u, d, '儲存')
  return d
}

describe('欄位管理的錯誤句', () => {
  it('欄位 404：說欄位已經不存在，不說「再試一次」', async () => {
    const d = await failedEdit('field', 404, 'FIELD_NOT_FOUND')
    await waitFor(() => expect(norm(d.textContent)).toContain(GONE_FIELD))
    expect(norm(d.textContent)).not.toContain('沒有儲存成功')
    expect(textbox(d, /^顯示名稱/).value).toBe('新的名稱')
  })

  it('事件 404：寫「這個事件」', async () => {
    const d = await failedEdit('event', 404, 'EVENT_DEFINITION_NOT_FOUND')
    await waitFor(() => expect(norm(d.textContent)).toContain(GONE_EVENT))
    expect(norm(d.textContent)).not.toContain('沒有儲存成功')
  })

  it.each(['field', 'event'] as const)('%s 400：說內容不符合規則，附請求編號', async (kind) => {
    const d = await failedEdit(kind, 400, 'VALIDATION_FAILED')
    await waitFor(() => expect(norm(d.textContent)).toContain(BAD))
    expect(norm(d.textContent)).toContain('REQ-VALIDATION_FAILED')
    expect(norm(d.textContent)).not.toContain('沒有儲存成功')
  })

  it('5xx 照舊', async () => {
    const d = await failedEdit('field', 500, 'INTERNAL_ERROR')
    await waitFor(() => expect(norm(d.textContent)).toContain('沒有儲存成功，你填的內容還在。請再試一次。'))
  })
})
