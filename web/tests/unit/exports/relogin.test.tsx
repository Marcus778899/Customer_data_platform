// @vitest-environment jsdom
/** 第 3 輪：「重新登入」成功、失敗、元件已不在，以及焦點安置。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  ONE, PAGE, advance, body, button, dlg, exp, findDialog, held, noDialog, off, offline, open, press, problem, reader,
  ready, resetAll, screen, share, waitFor, type World,
} from '../../acceptance/export-records-ui/fixtures'

afterEach(resetAll)

const ME = '/api/v1/auth/me'
const heading = () => screen.getByRole('heading', { name: '放到出件區' })
const e401 = () => problem(401, 'UNAUTHENTICATED')

async function page() {
  const w = open({ exports: [exp({ readers: [share('agency_a')] })], readers: [reader('agency_a'), reader('callcenter_b')] })
  await ready()
  return w
}
/** 收回送出不明、再按遇到 401：對話框給「重新登入」 */
async function dialogNeedsLogin(w: World) {
  await press(/收回 agency_a/)
  await findDialog()
  w.on('DELETE', `${ONE}/readers/agency_a`, offline)
  await press('收回', dlg())
  await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
  w.on('DELETE', `${ONE}/readers/agency_a`, e401)
  await press('再試一次', dlg())
  await screen.findByRole('button', { name: '重新登入' })
}

describe('對話框的「重新登入」', () => {
  it('還登入著：對話框關掉', async () => {
    const w = await page()
    await dialogNeedsLogin(w)
    await press('重新登入')
    await noDialog()
    expect(window.location.pathname).toBe(PAGE)
  })

  it('確認不了：有說明，對話框還在', async () => {
    const w = await page()
    await dialogNeedsLogin(w)
    w.on('GET', ME, offline)
    await press('重新登入')
    await waitFor(() => expect(dlg().textContent).toContain('現在連不上伺服器，確認不了登入狀態'))
    expect(off(button('重新登入', dlg()))).toBe(false)
  })

  it('等的時候對話框已經關掉：結果回來不動後來打開的對話框', async () => {
    const w = await page()
    await dialogNeedsLogin(w)
    const slow = held(w, 'GET', ME, () => new Response('{}', { status: 200 }))
    await press('重新登入')
    await press('關閉', dlg())
    await noDialog()
    await waitFor(() => expect(screen.getByRole('button', { name: /放給一個帳號/ })).toBeTruthy())
    await press(/放給一個帳號/)
    await findDialog()
    await slow.release()
    await advance(1000)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('出件區的「重試」', () => {
  it('按下後先寫「正在確認」，焦點在標題', async () => {
    const w = await page()
    await press(/收回 agency_a/)
    await findDialog()
    w.on('DELETE', `${ONE}/readers/agency_a`, offline)
    await press('收回', dlg())
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
    w.on('GET', ONE, offline)
    await press('取消', dlg())
    await screen.findByRole('button', { name: '重試' })
    w.off()
    const slow = held(w, 'GET', ONE, () => problem(500, 'INTERNAL_ERROR'))
    await press('重試')
    await waitFor(() => expect(body()).toContain('正在確認'))
    expect(document.activeElement).toBe(heading())
    await slow.release()
    await waitFor(() => expect(body()).toContain('還不確定'))
  })
})

describe('下載提示的「重新登入」', () => {
  it('成功後提示消失，焦點放到「放到出件區」標題', async () => {
    const w = await page()
    w.onDownload = () => w.on('GET', ONE, e401)
    await press('下載 CSV')
    await advance(25_000)
    await screen.findByRole('button', { name: '重新登入' })
    w.off()
    await press('重新登入')
    await waitFor(() => expect(screen.queryByRole('button', { name: '重新登入' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(heading()))
  })
})
