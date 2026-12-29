// @vitest-environment jsdom
/** export-records-ui 第 3 次審查建議 1、2：寫入的結果確定後，之後真的過期要照常到登入頁；出件區的舊說明不留到下一次。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  EID, ONE, body, button, dlg, exp, findDialog, held, noDialog, offline, open, press, problem, reader, ready, resetAll,
  screen, share, waitFor, type World,
} from '../../acceptance/export-records-ui/fixtures'

afterEach(resetAll)

const DEL = `${ONE}/readers/agency_a`
const ME = '/api/v1/auth/me'
const e401 = () => problem(401, 'UNAUTHENTICATED')
const atLogin = () => waitFor(() => expect(window.location.pathname).toBe('/login'))

async function page() {
  const w = open({ exports: [exp({ readers: [share('agency_a')] })], readers: [reader('agency_a'), reader('callcenter_b')] })
  w.suppressedSince = null
  await ready()
  return w
}
async function revoke() {
  await press(/收回 agency_a/)
  await findDialog()
  await press('收回', dlg())
}
async function recountExpired(w: World) {
  w.on('GET', ONE, e401)
  w.on('GET', ME, e401)
  await press('再算一次')
  await atLogin()
}

describe('寫入結果確定後，之後真的過期', () => {
  it('不明 → 再試一次成功 → 再算一次遇到 401 → 登入頁', async () => {
    const w = await page()
    w.on('DELETE', DEL, offline)
    await revoke()
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
    w.on('DELETE', DEL, () => new Response(JSON.stringify(exp({ export_id: EID })), { status: 200 }))
    await press('再試一次', dlg())
    await noDialog()
    await recountExpired(w)
  })

  it('第一次送就 403 → 關閉 → 重讀成功 → 再算一次遇到 401 → 登入頁', async () => {
    const w = await page()
    w.on('DELETE', DEL, () => problem(403, 'FORBIDDEN'))
    await revoke()
    await waitFor(() => expect(dlg().textContent).toContain('角色'))
    await press(/關閉/, dlg())
    await noDialog()
    await waitFor(() => expect(screen.getByRole('button', { name: '再算一次' })).toBeTruthy())
    await recountExpired(w)
  })
})

describe('出件區不確定時的「重新登入」', () => {
  it('確認不了的說明跟著那張卡一起消失，下一次過期不會先出現', async () => {
    const w = await page()
    const note = '確認不了登入狀態'
    async function doubtNeedsLogin() {
      w.on('DELETE', DEL, offline)
      await revoke()
      await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
      w.on('GET', ONE, e401)
      await press(/取消|關閉/, dlg())
      await noDialog()
      await screen.findByRole('button', { name: '重新登入' })
    }
    await doubtNeedsLogin()
    w.on('GET', ME, offline)
    await press('重新登入')
    await waitFor(() => expect(body()).toContain(note))

    // 恢復之後又遇到一次
    w.on('GET', ONE, () => new Response(JSON.stringify({ export: w.get(), suppressed_since: null }), { status: 200 }))
    w.on('GET', ME, () => new Response('{}', { status: 200 }))
    const slow = held(w, 'GET', ME, () => new Response('{}', { status: 200 }))
    await press('重新登入')
    await slow.release()
    await waitFor(() => expect(button(/放給一個帳號/)).toBeTruthy())
    await doubtNeedsLogin()
    expect(body()).not.toContain(note)
  })
})
