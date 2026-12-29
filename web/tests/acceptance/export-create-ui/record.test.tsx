// @vitest-environment jsdom
/** 單筆頁：export-records-ui 第 3 次 review 建議 1（兩個順序之後登入過期要到登入頁）、建議 2（出件區舊說明不留到下一次）。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  EVENTS, ONE, READERS, dlg, exp, findDialog, inDialog, offline, open, press, problem, ready, resetAll, sees, share,
  advance, norm, screen, type World,
} from '../export-records-ui/fixtures'

afterEach(resetAll)

const atLogin = () => window.location.pathname === '/login'
const ME = '/api/v1/auth/me'
async function recountWith401(w: World) {
  w.on('GET', ONE, fail401)
  await press('再算一次')
  await advance(2000)
}
const fail401 = () => problem(401, 'UNAUTHENTICATED')
const open1 = () => open({ exports: [exp({ readers: [share('agency_a')] })], suppressedSince: null })
async function unshare() {
  await press('收回 agency_a 的這份名單')
  await findDialog()
  await press('收回', dlg())
  await advance(500)
}

describe('建議 1：之後登入過期要到登入頁', () => {
  it('結果不明 → 再試一次成功 → 再算一次遇到 401', async () => {
    const w = open1()
    await ready()
    w.on('DELETE', `${ONE}/readers/agency_a`, offline)
    await unshare()
    await inDialog(/不確定/)
    w.off('DELETE', `${ONE}/readers/agency_a`)
    await press('再試一次', dlg())
    await advance(1000)
    expect(screen.queryByRole('dialog')).toBeNull()
    await recountWith401(w)
    expect(atLogin()).toBe(true)
  })

  it('第一次送就 403 → 關閉 → 重讀成功 → 再算一次遇到 401', async () => {
    const w = open1()
    await ready()
    w.on('DELETE', `${ONE}/readers/agency_a`, () => problem(403, 'FORBIDDEN'))
    await unshare()
    await press('關閉', dlg())
    await advance(1000)
    await recountWith401(w)
    expect(atLogin()).toBe(true)
  })
})

describe('建議 2：出件區的舊說明不會留到下一次', () => {
  const card = () => norm(screen.getByRole('heading', { level: 2, name: '放到出件區' }).closest('section'))

  it('「確認不了登入狀態」之後恢復正常，下一次登入過期時不會先出現', async () => {
    const w = open1()
    await ready()
    const lost = () => {
      for (const p of [ONE, EVENTS, READERS]) w.on('GET', p, fail401)
    }
    const back = () => {
      for (const p of [ONE, EVENTS, READERS]) w.off('GET', p)
    }
    w.on('DELETE', `${ONE}/readers/agency_a`, offline)
    await unshare()
    lost()
    await press('取消', dlg())
    await advance(1000)
    expect(card()).toContain('登入已經過期')
    w.on('GET', ME, () => problem(500, 'INTERNAL_ERROR'))
    await press('重新登入', screen.getByRole('heading', { level: 2, name: '放到出件區' }).closest('section')!)
    await advance(1000)
    expect(card()).toContain('確認不了登入狀態')
    // 恢復正常：重讀成功
    back()
    w.off('GET', ME)
    await press('再算一次')
    await advance(2000)
    await sees('agency_a')
    expect(card()).not.toContain('確認不了登入狀態')
    // 下一次又遇到：再收回一次，結果不明後重讀又是 401
    w.on('DELETE', `${ONE}/readers/agency_a`, offline)
    await unshare()
    lost()
    await press('取消', dlg())
    await advance(1000)
    expect(card()).toContain('登入已經過期')
    expect(card(), '上一次的說明不可以沒按就出現').not.toContain('確認不了登入狀態')
  })
})
