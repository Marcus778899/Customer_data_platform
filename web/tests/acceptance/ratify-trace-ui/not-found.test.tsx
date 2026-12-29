// @vitest-environment jsdom
/** A13-3：找不到這筆進度時寫「請求編號」。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import { ENR, EID, resetEnv, start, teardown } from '../trace-branch-ui/fixtures'
import { backend, json, problemWithId } from '../journey-customer-ui/fixtures'
import { norm } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

async function openMissing(res: () => Response) {
  backend({ [`GET ${ENR}`]: res })
  start(`/enrollments/${EID}`)
  await screen.findByRole('heading', { name: '找不到這筆進度' })
  return norm(screen.getByRole('alert'))
}

describe('找不到這筆進度', () => {
  it('有 request_id：寫「請求編號」', async () => {
    const t = await openMissing(() => problemWithId(404, 'ENROLLMENT_NOT_FOUND', 'REQ-TRACE-404'))
    expect(t).toMatch(/請求編號 ?REQ-TRACE-404/)
    expect(t).not.toContain('錯誤代碼')
    expect(t).not.toContain('請求代碼')
  })

  it('沒有 request_id：不寫那一行', async () => {
    const t = await openMissing(() => json({ type: 'about:blank', title: 'x', status: 404, code: 'ENROLLMENT_NOT_FOUND', detail: 'd' }, 404))
    expect(t).not.toMatch(/請求編號|錯誤代碼/)
  })
})
