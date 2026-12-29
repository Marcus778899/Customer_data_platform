// @vitest-environment jsdom
/** 第 2 輪定案 §4「兩種提示各管各的」。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  ONE, PAGE, act, advance, body, dlg, exp, findDialog, hasButton, held, heldAll, json, noDialog, norm, offline, oneNow, open, press, problem, reader,
  ready, resetAll, rowOf, screen, button, off, share, status, statuses, user, waitFor, within, type Opts,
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

const e401 = () => problem(401, 'UNAUTHENTICATED')
const ME = '/api/v1/auth/me'
const EVENTS_PATH = `${ONE}/events`
const bodyText = () => norm(document.body)

describe('「重新登入」的三個地方', () => {
  type World = Awaited<ReturnType<typeof page>>
  const two = (): Opts => ({
    exports: [exp({ readers: [share('agency_a'), share('callcenter_b')] })],
    events: [],
  })
  async function unsureThen401(w: World) {
    await press(/收回 agency_a/)
    await findDialog()
    w.on('DELETE', `${ONE}/readers/agency_a`, offline)
    await inDlg('收回')
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
  }
  const places: [string, (w: World) => Promise<void>][] = [
    ['下載提示', async (w) => {
      w.onDownload = () => w.on('GET', ONE, e401)
      await press('下載 CSV')
      await advance(25_000)
      await status('登入已經過期')
      w.off()
    }],
    ['對話框', async (w) => {
      await unsureThen401(w)
      w.on('DELETE', `${ONE}/readers/agency_a`, e401)
      await inDlg('再試一次')
      await waitFor(() => expect(dlg().textContent).toContain('登入已經過期'))
      w.off()
    }],
    ['出件區', async (w) => {
      await unsureThen401(w)
      w.on('GET', ONE, e401)
      await inDlg('取消')
      await noDialog()
      await waitFor(() => expect(bodyText()).toContain('登入已經過期'))
      await waitFor(() => expect(hasButton('重新登入')).toBe(true))
      w.off()
    }],
  ]

  describe.each(places)('%s', (place, reach) => {
    async function at() {
      const w = await page(two())
      await reach(w)
      await screen.findByRole('button', { name: '重新登入' })
      return w
    }

    it('還登入著：處理自己那一塊，重讀', async () => {
      const w = await at()
      const before = w.count('GET', ONE)
      await press('重新登入')
      await waitFor(() => expect(hasButton('重新登入')).toBe(false))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(w.count('GET', ONE)).toBeGreaterThan(before)
      await waitFor(() => expect(rowOf('callcenter_b')).toBeDefined())
      expect(window.location.pathname).toBe(PAGE)
      // R5：按鈕不見了，焦點放到出件區標題
      if (place !== '下載提示') {
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: '放到出件區' })))
      }
    })

    const down: [string, () => Response | Promise<Response>, string][] = [
      ['斷線', offline, '現在連不上伺服器，確認不了登入狀態'],
      ['500', () => problem(500, 'INTERNAL_ERROR'), '伺服器暫時無法回應，確認不了登入狀態'],
    ]
    it.each(down)('%s：照實說明，按鈕還在，可以再按', async (_, make, says) => {
      const w = await at()
      for (const p of [ME, ONE, EVENTS_PATH]) w.on('GET', p, make)
      await press('重新登入')
      await waitFor(() => expect(bodyText()).toContain(says))
      await advance(1000)
      expect(window.location.pathname).toBe(PAGE)
      expect(hasButton('重新登入')).toBe(true)
      expect(off(button('重新登入'))).toBe(false)
      expect(screen.queryByRole('dialog') !== null).toBe(place === '對話框')
      w.off()
      await press('重新登入')
      await waitFor(() => expect(hasButton('重新登入')).toBe(false))
    })

    it('等待中鎖住，連按只問一次', async () => {
      const w = await at()
      const slow = heldAll(w, 'GET', ME)
      const b = button('重新登入')
      await user().dblClick(b)
      await advance(500)
      await user().click(b)
      expect(slow.sent()).toBe(1)
      expect(b.isConnected).toBe(true)
      expect(off(b)).toBe(true)
      await slow.release(offline)
    })
  })

  it('對話框的「重新登入」成功：下載的提示不收', async () => {
    const w = await page(two())
    w.onDownload = () => w.on('GET', ONE, () => problem(500, 'INTERNAL_ERROR'))
    await press('下載 CSV')
    await advance(25_000)
    await status('現在讀不到下載紀錄')
    w.off()
    await unsureThen401(w)
    w.on('DELETE', `${ONE}/readers/agency_a`, e401)
    await inDlg('再試一次')
    await waitFor(() => expect(dlg().textContent).toContain('登入已經過期'))
    w.off()
    await inDlg('重新登入')
    await noDialog()
    await advance(1000)
    await status('現在讀不到下載紀錄')
  })

  it('對話框的「重新登入」很慢，先關掉再開另一個送出：後來的對話框不被關掉', async () => {
    const w = await page(two())
    await places[1][1](w)
    const me = heldAll(w, 'GET', ME)
    const probe = held(w, 'GET', ONE, oneNow(w))
    await inDlg('重新登入')
    await advance(100)
    w.off('GET', ONE)
    await inDlg('關閉')
    await noDialog()
    await press(/收回 callcenter_b/)
    await findDialog()
    const write = held(w, 'DELETE', `${ONE}/readers/callcenter_b`)
    await inDlg('收回')
    if (me.sent()) await me.release(() => json({ user_id: 'x', email: 'x@example.com', display_name: '陳柏翰', role: 'ADMIN' }))
    if (probe.sent()) await probe.release()
    await advance(1000)
    expect(screen.queryByRole('dialog'), '送出中的對話框被關掉了').not.toBeNull()
    await write.release(offline)
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
  })

  it('下載提示的「重新登入」很慢，這時打開收回並送出：正在送的對話框不被關掉', async () => {
    const w = await page(two())
    await places[0][1](w)
    const me = heldAll(w, 'GET', ME)
    const probe = held(w, 'GET', ONE, oneNow(w))
    await press('重新登入')
    await advance(100)
    // 只扣「重新登入」本身送的讀取；之後的照常
    w.off('GET', ONE)
    await press(/收回 agency_a/)
    await findDialog()
    const write = held(w, 'DELETE', `${ONE}/readers/agency_a`)
    await inDlg('收回')
    // 不管實作用哪一個請求確認登入，這時候全部回來
    if (me.sent()) await me.release(() => json({ user_id: 'x', email: 'x@example.com', display_name: '陳柏翰', role: 'ADMIN' }))
    if (probe.sent()) await probe.release()
    await advance(1000)
    expect(screen.queryByRole('dialog'), '送出中的對話框被關掉了').not.toBeNull()
    await write.release(offline)
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
  })
})

describe('「再算一次」與「更新畫面」互鎖', () => {
  async function both() {
    const w = await page({ suppressedSince: null })
    w.on('GET', ONE, () => { w.off(); return problem(404, 'EXPORT_NOT_FOUND') })
    await press('下載 CSV')
    await screen.findByRole('button', { name: '更新畫面' })
    return w
  }
  it.each([
    ['再算一次', '更新畫面'],
    ['更新畫面', '再算一次'],
  ])('「%s」進行中，「%s」鎖住', async (first, second) => {
    const w = await both()
    const slow = heldAll(w, 'GET', ONE)
    const a = button(first)
    const b = button(second)
    await user().click(a)
    await advance(500)
    expect(off(b), `「${second}」沒鎖住`).toBe(true)
    expect(b.getAttribute('aria-busy')).not.toBe('true')
    await user().click(b)
    await advance(500)
    expect(slow.sent()).toBe(1)
    await slow.release(offline)
    await waitFor(() => expect(off(button(second))).toBe(false))
  })
})
