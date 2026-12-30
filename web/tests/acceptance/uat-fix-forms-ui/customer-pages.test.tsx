// @vitest-environment jsdom
/** B-10 客戶頁、客戶搜尋的灰底說明：docs/ui/uat-fix-v0.5.0.md 2.2。整句比對。 */
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  PID, backend, gotoNav, json, page, profileDetail, profileSummary, resetEnv, start, teardown,
} from '../journey-customer-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => {
  cleanup()
  teardown()
})

const paragraphs = () => [...document.querySelectorAll('main p')].map((p) => p.textContent)
const routes = {
  [`GET /api/v1/profiles/${PID}`]: () => json(profileDetail()),
  [`GET /api/v1/profiles/${PID}/enrollments`]: () => json(page([])),
}

describe('B-10 灰底說明', () => {
  it('客戶頁', async () => {
    backend(routes)
    start(`/customers/${PID}`)
    await screen.findByRole('heading', { name: '客戶屬性' })
    expect(paragraphs()).toContain('標「已遮罩」的值，在這個平台上看不到完整內容，也不能複製。')
    expect(document.body.textContent).not.toContain('白名單')
  })

  it('搜尋頁的最後一句', async () => {
    backend({
      ...routes,
      'GET /api/v1/profiles/search': () =>
        json({ items: [profileSummary(), profileSummary({ profile_id: '01JCX7K2M4N8P3Q6R9S5T7H9KMN' })] }),
    })
    start('/')
    await gotoNav('客戶')
    await userEvent.type(await screen.findByLabelText('搜尋客戶'), 'a@b.com')
    await userEvent.click(screen.getByRole('button', { name: '搜尋' }))
    await screen.findByRole('table')
    expect(paragraphs()).toContain(
      '同一位客戶只列一次；「比對方式」是命中的識別碼類型。長 ID 只顯示頭尾，完整值在客戶頁。標「已遮罩」的值看不到完整內容。',
    )
    expect(document.body.textContent).not.toContain('白名單')
  })
})
