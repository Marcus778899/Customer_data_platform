// @vitest-environment jsdom
/**
 * 登入後回原頁（auth.md §1、§3；journey-platform.md）：
 * 登入成功後，原頁連帶發出的所有請求都帶著 session，畫面要停在原頁，不能被後到的 401 送回登入頁。
 */
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AMY, mockApi, resetEnv, start, teardown } from '../shell/helpers'
import {
  DETAIL, EID, NOW_EARLY, VER, freezeNow, installPolyfills, journeyVersion, json, problem, unfreeze, waiting,
} from '../trace-plain-rewrite/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown(); unfreeze() })

const settle = () => new Promise((r) => setTimeout(r, 100))

async function login(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Email'), AMY.email)
  await user.type(screen.getByLabelText('密碼'), 'pw')
  await user.click(screen.getByRole('button', { name: '登入' }))
}

describe('登入後回原頁', () => {
  it('深層連結：登入後軌跡頁的所有請求都完成，畫面仍在軌跡頁，沒有被送回登入頁', async () => {
    freezeNow(NOW_EARLY)
    installPolyfills()
    const api = mockApi({
      me: null,
      routes: {
        [`GET ${DETAIL}`]: () => (api.me ? json(waiting()) : problem(401, 'UNAUTHENTICATED')),
        [`GET ${VER}`]: () => (api.me ? json(journeyVersion()) : problem(401, 'UNAUTHENTICATED')),
      },
    })
    const user = userEvent.setup()
    start(`/enrollments/${EID}`)
    await login(user)
    await screen.findByRole('heading', { level: 1, name: /旅程的進度/ })
    // 等版本與客戶資料請求都回來，再多等一個週期，讓任何後到的 401 都有機會生效
    await waitFor(() => expect(api.calls.some((c) => c.path.startsWith('/api/v1/profiles/'))).toBe(true))
    await settle()
    expect(screen.getByRole('heading', { level: 1, name: /旅程的進度/ })).toBeTruthy()
    expect(screen.queryByRole('form', { name: '登入' })).toBeNull()
    expect(window.location.pathname).toBe(`/enrollments/${EID}`)
  })

  it('一般登入：從登入頁登入後進到首頁，並停在首頁', async () => {
    installPolyfills()
    const api = mockApi({ me: null })
    const user = userEvent.setup()
    start('/login')
    await login(user)
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    await settle()
    expect(api.me).toEqual(AMY)
    expect(window.location.pathname).toBe('/')
    expect(screen.queryByRole('form', { name: '登入' })).toBeNull()
  })
})
