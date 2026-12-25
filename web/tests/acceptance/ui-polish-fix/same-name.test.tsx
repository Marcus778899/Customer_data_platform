// @vitest-environment jsdom
/**
 * ui-polish-fix 驗收條件 5：客戶改名後，旅程進度頁、列表頁、客戶頁顯示同一個姓名。
 * 依 docs/contracts/journey-engine.md §4.1（profile_identifier 列）：姓名一律先用 profile_name（目前姓名），
 * 沒有值才用 trigger_snapshot 裡的姓名，快照原值只放「進階資訊」。
 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  EID, JID, PID, backend, enrollmentDetail, enrollmentSummary, journeyVersion, json, page, profileDetail, resetEnv, start, teardown,
} from '../journey-customer-ui/fixtures'
import {
  NOW_EARLY, advancedText, freezeNow, heading, json as tjson, mainText, norm, openTrace, resetEnv as resetTrace, unfreeze, waiting,
} from '../trace-plain-rewrite/fixtures'

beforeEach(() => {
  resetEnv()
  resetTrace()
})
afterEach(() => {
  cleanup()
  teardown()
  unfreeze()
})

const crumb = () => norm([...screen.getByRole('navigation', { name: '麵包屑' }).querySelectorAll('ol > li')][1])
const snapshot = (name: string) => ({ ...waiting().trigger_snapshot, profile_snapshot: { name } })
const otherName = () =>
  tjson({
    profile_id: PID, identifiers: [], created_at: '2026-05-03T03:20:00Z', updated_at: '2026-11-01T08:00:00Z',
    attributes: {}, masked_paths: [], as_of: '2026-11-01T08:05:12Z',
  })

async function open(over: Record<string, unknown>) {
  freezeNow(NOW_EARLY)
  openTrace({ [`GET /api/v1/profiles/${PID}`]: otherName }, waiting(over))
  await heading()
}
async function shows(name: string) {
  await waitFor(() => expect(crumb()).toBe(name))
  expect(mainText()).toContain(`客戶：${name}`)
}

describe('旅程進度頁：目前姓名優先', () => {
  it('改名後顯示新名；快照的舊名只留在進階資訊', async () => {
    await open({ profile_name: '王新名', trigger_snapshot: snapshot('王舊名') })
    await shows('王新名')
    expect(mainText()).not.toContain('王舊名')
    expect(advancedText()).toContain('王舊名')
  })

  it('快照姓名是遮罩值、目前姓名是明文：用目前姓名，不標「已遮罩」', async () => {
    await open({
      profile_name: '王新名', trigger_snapshot: snapshot('王＊＊'),
      masked_paths: ['trigger_snapshot.profile_snapshot.name'],
    })
    await shows('王新名')
    expect(mainText()).not.toContain('部分資料已遮罩')
  })

  it.each([['null', null], ['空白字串', '   ']])('profile_name 為 %s：退回快照姓名', async (_label, value) => {
    await open({ profile_name: value, trigger_snapshot: snapshot('王舊名') })
    await shows('王舊名')
  })
})

describe('三頁同一個姓名', () => {
  it('列表頁 → 旅程進度頁 → 客戶頁都是改名後的姓名', async () => {
    const detail = enrollmentDetail({
      profile_name: '王新名',
      trigger_snapshot: { ...enrollmentDetail().trigger_snapshot, profile_snapshot: { name: '王舊名' } },
    })
    backend({
      'GET /api/v1/enrollments': () => json(page([enrollmentSummary({ profile_name: '王新名' })])),
      [`GET /api/v1/enrollments/${EID}`]: () => json(detail),
      [`GET /api/v1/journeys/${JID}/versions/3`]: () => json(journeyVersion()),
      [`GET /api/v1/profiles/${PID}`]: () => json(profileDetail({ attributes: { name: '王新名' }, masked_paths: [] })),
      [`GET /api/v1/profiles/${PID}/enrollments`]: () => json(page([enrollmentSummary({ profile_name: '王新名' })])),
    })
    start('/enrollments')
    const table = await screen.findByRole('table')
    expect(within(table).getByText('王新名')).toBeTruthy()

    const link = within(table).getAllByRole('link').find((a) => a.getAttribute('href') === `/enrollments/${EID}`)!
    await userEvent.click(link)
    await screen.findByRole('heading', { level: 1, name: /旅程的進度/ })
    await waitFor(() => expect(crumb()).toBe('王新名'))

    await userEvent.click(within(screen.getByRole('navigation', { name: '麵包屑' })).getByRole('link', { name: '王新名' }))
    expect(await screen.findByRole('heading', { level: 1, name: '王新名' })).toBeTruthy()
  })
})
