// @vitest-environment jsdom
/**
 * F-24 第 2 輪：「欄位管理 › 客戶欄位」的「用在」欄寬。1025 起多了側欄、內容寬跟 768 差不多，
 * 所以 641～1023 與 1025～1199 是 12em，1024 與 1200 以上是 20em。
 * 要靠瀏覽器截圖確認：1024～1280 量到的「欄位」欄寬、列高與不折行。
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import * as fields from '../field-registry-ui/fixtures'
import { cascaded, value } from './css'

afterEach(() => { cleanup(); fields.reset() })

describe('客戶欄位「用在」欄寬', () => {
  it.each([
    [641, '12em'], [768, '12em'], [1023, '12em'],
    [1024, '20em'],
    [1025, '12em'], [1100, '12em'], [1199, '12em'],
    [1200, '20em'], [1280, '20em'], [1440, '20em'],
  ] as [number, string][])('%i 寬 → %s', async (w, want) => {
    fields.mockApi()
    await fields.openFields(fields.user())
    const cell = (await fields.row('member_tier')).querySelector<HTMLElement>('td[data-label="用在"]')!
    const table = cell.closest('table')!
    const th = table.querySelectorAll('thead th')[3]
    expect(th.textContent, '前置條件：第 4 欄是「用在」').toContain('用在')
    const col = table.querySelectorAll('col')[3]
    const widths = [th, col, cell].flatMap((e) => (e ? [value(cascaded(e, w).width)] : [])).filter(Boolean)
    expect(widths[0]).toBe(want)
  })
})
