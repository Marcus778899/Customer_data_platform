// @vitest-environment jsdom
/** 儲存回 400 且 errors[].field = definition：對不到任何條件卡，要在頁首說明（audience.md §5、§6） */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../../src/App'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const audience = {
  segment_id: 'S1', name: '台北客戶', description: null, version: 1, updated_by: null, updated_at: '2026-12-20T02:00:00Z',
  definition: { tree: { type: 'attribute', field: 'city', operator: 'EQ', value: '台北市' }, exclusions: [] },
  used_by_count: { audiences: 1, journeys: 0 }, references: [], used_by: { audiences: [], journeys: [] },
  created_by: null, created_at: '2026-12-20T02:00:00Z',
}
const city = {
  field_id: 'F1', scope: 'PROFILE', event_name: null, key: 'city', ref: 'city', display_name: '居住城市', data_type: 'STRING',
  sensitivity: 'PII', status: 'ACTIVE', allowed_values: [], operators: ['EQ'],
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

it('整體訊息顯示在頁首，已填的內容還在', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = new URL(input, 'http://localhost').pathname
      if (path === '/api/v1/auth/me') return json({ user_id: 'u', email: 'a@b.c', display_name: 'A', role: 'EDITOR' })
      if (init?.method === 'PUT') {
        return json({ code: 'VALIDATION_FAILED', errors: [{ field: 'definition', message: '引用它的受眾會超過條件上限。' }] }, 400)
      }
      if (path === '/api/v1/audiences/S1') return json(audience)
      if (path === '/api/v1/fields') return json({ items: [city] })
      if (path.endsWith('/estimate')) return json({ count: 1, matched: 1, excluded: 0, total: 2, as_of: '2026-12-20T02:00:00Z' })
      if (path.endsWith('/sample')) return json({ items: [], columns: [], as_of: '2026-12-20T02:00:00Z' })
      return json({ items: [], next_cursor: null })
    }),
  )
  window.history.pushState({}, '', '/audience/S1/edit')
  render(<App />)
  const user = userEvent.setup()
  const value = await screen.findByLabelText<HTMLInputElement>('值')
  await user.type(value, '南港')
  await user.click(screen.getByRole('button', { name: '儲存受眾' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('引用它的受眾會超過條件上限。'))
  expect(screen.getByRole('alert').textContent).toContain('還不能儲存')
  expect(screen.queryByRole('button', { name: /^看條件/ })).toBeNull()
  expect(value.value).toBe('台北市南港')
})
