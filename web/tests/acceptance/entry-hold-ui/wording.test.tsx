// @vitest-environment jsdom
/** entry-hold-ui review 建議 1、2（併在 suppression-list-ui 修）：403 只有 FORBIDDEN 才說角色變更；人數真的變多才寫變多。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  HOLDS, cleanup, countBox, dlg, hold, openHolds, openRelease, openSkip, problem, resetEnv, submitRelease, teardown, text, userEvent, waitFor,
  within,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const ID = hold().hold_id
const RELEASE = `POST ${HOLDS}/${ID}/release`

describe('403', () => {
  it.each([
    ['放行', RELEASE, async () => { await openRelease(); await submitRelease() }],
    ['略過', `POST ${HOLDS}/${ID}/skip`, async () => {
      await openSkip()
      await userEvent.click(within(dlg()).getByRole('button', { name: '略過 12,480 人' }))
    }],
  ] as const)('%s 回 CSRF_INVALID（重試後仍失敗）：不說角色變了', async (_n, path, act) => {
    openHolds({ routes: { [path]: () => problem(403, 'CSRF_INVALID') } })
    await act()
    await waitFor(() => expect(text(dlg())).toContain('沒有送出，請重新整理再試一次'))
    expect(text(dlg())).not.toContain('角色')
  })

  it('FORBIDDEN 照舊說角色已經變更', async () => {
    openHolds({ routes: { [RELEASE]: () => problem(403, 'FORBIDDEN') } })
    await openRelease()
    await submitRelease()
    await waitFor(() => expect(text(dlg())).toContain('你的角色已經變更'))
  })
})

describe('409 ENTRY_HOLD_CHANGED 後人數沒有變多', () => {
  it.each([
    ['一樣多', 12480],
    ['變少', 12000],
  ])('重讀%s：不寫變多，仍要重打人數', async (_n, now) => {
    const { world } = openHolds({ routes: { [RELEASE]: () => {
      world.patch(ID, { waiting_count: now })
      return problem(409, 'ENTRY_HOLD_CHANGED')
    } } })
    await openRelease()
    await submitRelease()
    await waitFor(() => expect(countBox().value).toBe(''))
    expect(text(dlg())).not.toContain('變多')
    expect(text(dlg())).toContain(now.toLocaleString('en-US'))
  })
})
