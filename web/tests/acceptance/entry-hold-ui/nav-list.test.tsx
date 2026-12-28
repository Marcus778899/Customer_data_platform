// @vitest-environment jsdom
/** entry-hold-ui 驗收條件 1：導覽與旅程列表的待處理數、「有客戶等待放行」標籤、非管理員不查清單。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AMY, HOLDS, JID, J2, NEWBIE, VIEWER, WANG, backend, bodyText, cleanup, control, expectNoIds, hold, holdCalls, holdWorld, holdsLink,
  journeyDetail, journeySummary, json, main, nav, openHolds, page, problem, resetEnv, screen, second, start, teardown, text, user,
  userEvent, waitFor, within, zero,
} from './fixtures'
import type { Hold, Routes } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const list = () =>
  json(page([
    journeySummary({ has_entry_hold: true }),
    journeySummary({ journey_id: J2, name: '沒有在等的旅程', has_entry_hold: false }),
  ]))

async function openList(holds: Hold[], me = WANG, routes: Routes = {}) {
  const w = holdWorld(holds)
  const api = backend({ ...w.routes, 'GET /api/v1/journeys': list, ...routes }, me)
  start('/journeys')
  await screen.findByRole('link', { name: '棄單挽回' })
  return api
}
const banner = (want: RegExp) =>
  waitFor(() => {
    const hit = screen.queryAllByRole('status').find((s) => want.test(text(s)))
    expect(hit, `沒有提示條 ${want}；頁面：${main()}`).toBeTruthy()
    return hit!
  })
const bannerGone = () => expect(main()).not.toMatch(/等你決定|入口還停著/)

describe('管理員：導覽的待處理數', () => {
  const four = [hold(), second(), zero(), second({ hold_id: '01JDHOLD000000000000000004', journey_name: '第四個' })]

  it('「旅程」下面的「等待放行」帶 open_count，寬、窄導覽與「選單」鈕都有', async () => {
    await openList(four)
    for (const name of ['主要導覽', '主要導覽（窄螢幕）']) {
      await waitFor(() => expect(within(holdsLink(name)).getByLabelText(/4 批/).textContent).toBe('4'))
      const links = within(nav(name)).getAllByRole('link')
      expect(links.indexOf(holdsLink(name))).toBe(1)
    }
    const menu = document.querySelector('header summary') as HTMLElement
    expect(within(menu).getByLabelText(/4 批/).textContent).toBe('4')
    await userEvent.click(holdsLink())
    await screen.findByRole('heading', { level: 1, name: '等待放行' })
    expect(window.location.pathname).toBe('/entry-holds')
    expect(holdsLink().getAttribute('aria-current')).toBe('page')
  })

  it('編輯畫布的圖示側欄：連結名稱帶批數', async () => {
    const w = holdWorld(four)
    backend({ ...w.routes, [`GET /api/v1/journeys/${JID}`]: () => json(journeyDetail({ has_draft: true })) }, WANG)
    start(`/journeys/${JID}/edit`)
    await waitFor(() => expect(within(nav()).getByRole('link', { name: /^等待放行.*4 批/ })).toBeTruthy())
  })

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['斷線', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('待處理數查不到（%s）：不顯示數字與提示條、不報錯，項目照常可點', async (_t, fail) => {
    const api = await openList(four, WANG, { [`GET ${HOLDS}`]: fail })
    await waitFor(() => expect(holdCalls(api).length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 50))
    expect(holdsLink().textContent?.trim()).toBe('等待放行')
    expect(holdsLink().getAttribute('href')).toBe('/entry-holds')
    expect(screen.queryAllByRole('alert')).toEqual([])
    bannerGone()
  })
})

describe('管理員：旅程列表的提示條', () => {
  it('好幾批（含 0 人的一批）：寫批數，「去處理」到等待放行頁', async () => {
    await openList([hold(), second(), zero()])
    const bar = await banner(/3 批客戶等你決定要不要進入旅程/)
    expectNoIds()
    await userEvent.click(control('去處理', bar))
    await waitFor(() => expect(window.location.pathname).toBe('/entry-holds'))
  })

  it('只有一批：直接寫人數與旅程', async () => {
    await openList([hold()])
    await banner(/12,480 人等你決定要不要進入「棄單挽回」/)
  })

  it('只有一批且 0 人：寫入口還停著', async () => {
    await openList([zero()])
    await banner(new RegExp(`「${NEWBIE}」的受眾入口還停著`))
    expect(main()).not.toContain('0 人等你決定')
  })

  it('沒有人在等：沒有提示條', async () => {
    const api = await openList([])
    await waitFor(() => expect(holdCalls(api).length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 50))
    bannerGone()
  })
})

describe('所有角色：旅程名稱下方的標示', () => {
  it.each([['管理員', WANG], ['編輯者', AMY], ['檢視者', VIEWER]])('%s：只有 has_entry_hold 的旅程標「有客戶等待放行」', async (_t, me) => {
    await openList([hold()], me)
    const cell = (name: string) => screen.getByRole('link', { name }).closest('td')!
    expect(cell('棄單挽回').textContent).toContain('有客戶等待放行')
    expect(cell('沒有在等的旅程').textContent).not.toContain('有客戶等待放行')
  })

  it.each([['編輯者', AMY], ['檢視者', VIEWER]])('%s：沒有導覽項目與提示條，完全不打 /entry-holds', async (_t, me) => {
    const api = await openList([hold(), second()], me)
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('link', { name: /^等待放行/ })).toBeNull()
    bannerGone()
    expect(holdCalls(api)).toEqual([])
  })
})

describe('非管理員直接開 /entry-holds', () => {
  it.each([['編輯者', AMY], ['檢視者', VIEWER], ['編輯者（帶 journey_id）', user()]] as const)('%s：整頁說明、不打清單', async (t, me) => {
    const { api } = openHolds({ me, path: t.includes('journey_id') ? `/entry-holds?journey_id=${JID}` : '/entry-holds' })
    await screen.findByRole('heading', { level: 1, name: '只有管理員能放行客戶' })
    expect(bodyText()).toContain(`你的角色是${me.role === 'VIEWER' ? '檢視者' : '編輯者'}`)
    expect(screen.getByRole('link', { name: '回旅程列表' })).toBeTruthy()
    expect(main()).not.toContain('12,480')
    expect(holdCalls(api)).toEqual([])
  })
})
