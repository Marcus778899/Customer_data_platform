// @vitest-environment jsdom
/** 已處理清單的「誰、什麼時候」：系統取消的那一筆也照第一行時間、第二行「系統」 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { EntryHold } from '../../../src/api/types'
import { DoneTable } from '../../../src/pages/entry-holds/DoneTable'

afterEach(cleanup)

it('系統取消', () => {
  const at = new Date()
  at.setHours(0, 5, 0, 0)
  const item = {
    hold_id: 'h', journey_id: 'j', journey_name: '旅程', segment_name: '受眾', status: 'CANCELLED', waiting_count: 1,
    resolved_by: null, resolved_at: at.toISOString(), note: null,
  } as unknown as EntryHold
  render(<DoneTable items={[item]} more={false} />)
  const cell = document.querySelector('td[data-label="處理"]')!
  expect(cell.textContent).toBe('今天 00:05系統')
  expect(cell.querySelector('small')!.textContent).toBe('系統')
})
