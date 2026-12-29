// @vitest-environment jsdom
/** 第 2 輪定案 §4「兩種提示各管各的」。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  ONE, PAGE, act, advance, body, dlg, exp, findDialog, hasButton, noDialog, norm, offline, open, press, problem, reader,
  ready, resetAll, rowOf, share, status, statuses, user, waitFor, within, type Opts,
} from './fixtures'

afterEach(resetAll)

const inDlg = (label: string) => press(label, dlg())
const SHARED = 'callcenter_b 現在讀得到這份名單了'
const UNSHARED = '已經收回。'
const goto = async (path: string) => {
  await act(async () => {
    window.history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
}

async function page(opts: Opts = {}) {
  const w = open({
    exports: [exp({ readers: [share('agency_a'), share('gone_a', 'MISSING')] })],
    readers: [reader('agency_a'), reader('callcenter_b'), reader('gone_a')],
    ...opts,
  })
  await ready()
  return w
}
async function giveTo(name = 'callcenter_b') {
  await press(/放給一個帳號/)
  await findDialog()
  await user().click(await within(dlg()).findByRole('radio', { name: new RegExp(`^${name}`) }))
  await inDlg('放給這個帳號')
  await noDialog()
}
async function takeBack(name = 'agency_a') {
  await press(new RegExp(`收回 ${name}`))
  await findDialog()
  await inDlg('收回')
  await noDialog()
}

describe('下載的提示：放、收回成功不收', () => {
  it.each([
    ['放', giveTo],
    ['收回', takeBack],
  ])('%s 成功後，「再看一次」還在，兩種提示同時出現', async (_, write) => {
    const w = await page()
    w.onDownload = () => w.on('GET', ONE, () => problem(500, 'INTERNAL_ERROR'))
    await press('下載 CSV')
    await advance(25_000)
    await status('現在讀不到下載紀錄')
    w.off()
    await write()
    await advance(2000)
    await status('現在讀不到下載紀錄')
    expect(hasButton('再看一次')).toBe(true)
    await status(_ === '放' ? SHARED : UNSHARED)
  })
})

describe('出件區的成功提示', () => {
  it('按「下載 CSV」不收', async () => {
    const w = await page()
    await giveTo()
    await status(SHARED)
    w.onDownload = () => { setTimeout(() => w.record(), 1000) }
    await press('下載 CSV')
    await advance(1000)
    await status(SHARED)
    await advance(25_000)
    await status(SHARED)
    await status('已經開始下載')
  })

  const openers: [string, RegExp][] = [
    ['放給一個帳號', /放給一個帳號/],
    ['收回', /收回 agency_a/],
    ['重新放', /重新放給 gone_a/],
    ['移除', /移除 gone_a/],
  ]
  it.each(openers)('打開「%s」對話框就收掉', async (_, name) => {
    await page()
    await giveTo()
    await status(SHARED)
    await press(name)
    await findDialog()
    await inDlg('取消')
    await noDialog()
    expect(statuses().join(' ')).not.toContain(SHARED)
  })

  it('離開就收掉', async () => {
    await page()
    await giveTo()
    await status(SHARED)
    await goto('/exports')
    await advance(1000)
    await goto(PAGE)
    await ready()
    expect(body()).not.toContain(SHARED)
  })

  it.each([
    ['放', giveTo, SHARED, [share('agency_a')]],
    ['收回', () => takeBack(), UNSHARED, [share('agency_a'), share('gone_a', 'MISSING')]],
  ] as const)('%s：重讀到的狀態跟它說的不一樣就收掉', async (_, write, text, then) => {
    const w = await page({ suppressedSince: null })
    await write()
    await status(text)
    w.patch({ readers: [...then] })
    await press('再算一次')
    await waitFor(() => expect(statuses().join(' ')).not.toContain(text))
  })

  it.each([
    ['放', giveTo, SHARED],
    ['收回', () => takeBack(), UNSHARED],
  ] as const)('%s：重讀到的狀態一致就留著', async (_, write, text) => {
    await page({ suppressedSince: null })
    await write()
    await status(text)
    await press('再算一次')
    await advance(2000)
    await status(text)
  })

  it('連續收回兩個帳號：第二次的提示也拿到焦點', async () => {
    await page({ exports: [exp({ readers: [share('agency_a'), share('callcenter_b')] })] })
    await takeBack('agency_a')
    const first = await status('agency_a 再來讀就讀不到')
    await waitFor(() => expect(first.contains(document.activeElement)).toBe(true))
    await takeBack('callcenter_b')
    const second = await status('callcenter_b 再來讀就讀不到')
    await waitFor(() => expect(second.contains(document.activeElement)).toBe(true))
    expect(rowOf('callcenter_b')).toBeUndefined()
  })
})

describe('A2 的「重新登入」', () => {
  async function atA2() {
    const w = await page({ events: [] })
    w.onDownload = () => w.on('GET', ONE, () => problem(401, 'UNAUTHENTICATED'))
    await press('下載 CSV')
    await advance(25_000)
    await status('登入已經過期')
    w.off()
    return w
  }

  it('別的分頁已經登入：重讀單筆與「誰做過什麼」', async () => {
    const w = await atA2()
    w.record()
    w.patch({ csv_available: false })
    expect(norm(document.querySelector('main'))).toContain('還沒有人下載')
    await press('重新登入')
    await waitFor(() => expect(norm(document.querySelector('main'))).not.toContain('還沒有人下載'))
    await waitFor(() => expect(body()).toContain('CSV 已過期'))
    expect(window.location.pathname).toBe(PAGE)
  })

  it('登入檢查失敗（斷線）：要說明，不可按了沒反應', async () => {
    const w = await atA2()
    w.on('GET', ONE, offline)
    w.on('GET', '/api/v1/auth/me', offline)
    await press('重新登入')
    await waitFor(() => expect(body()).toMatch(/連不上|無法確認|確認不了|暫時/))
    expect(window.location.pathname).toBe(PAGE)
    expect(hasButton('重新登入')).toBe(true)
  })
})
