// @vitest-environment jsdom
// 結果不明後按取消、重開對話框再送得到 409：自己名下的結果可能就是上一次送成的
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  HOLDS, cleanup, dlg, findDialog, hold, openHolds, openRelease, problem, resetEnv, resolved, submitRelease, teardown, text,
  userEvent, within,
} from '../../acceptance/entry-hold-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const ID = hold().hold_id

async function reopenAfterUnsure(by: { user_id: string; display_name: string } | null) {
  let sent = 0
  const { world } = openHolds({
    routes: {
      [`POST ${HOLDS}/${ID}/release`]: () => (sent++ === 0 ? problem(500, 'INTERNAL_ERROR') : problem(409, 'ENTRY_HOLD_CLOSED')),
    },
  })
  await openRelease()
  await submitRelease()
  await within(dlg()).findByRole('button', { name: '再放行一次' })
  await userEvent.click(within(dlg()).getByRole('button', { name: '取消' }))
  await openRelease()
  world.patch(ID, { ...resolved('RELEASED'), ...(by ? { resolved_by: by } : {}) })
  await submitRelease()
  await findDialog(/這批客戶已經放行了/)
  return text(dlg())
}

it('自己名下：不說沒有送出', async () => {
  expect(await reopenAfterUnsure(null)).not.toContain('沒有送出')
})

it('別人名下：照實說這次沒有送出', async () => {
  expect(await reopenAfterUnsure({ user_id: 'someone-else', display_name: '陳大文' })).toContain('你這次的操作沒有送出')
})
