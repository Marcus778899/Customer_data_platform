// @vitest-environment jsdom
/** 第 2 輪定案 §1「誰的結果算數」、§2「出件區那一塊有三種狀態」。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  EVENTS, ONE, PAGE, READERS, SEG, advance, body, button, dlg, ev, eventsNow, exp, findDialog, hasButton, held, heldAll, json, main, noDialog,
  norm, off, offline, oneNow, open, press, problem, reader, ready, resetAll, act, rowOf, screen, share, status, user, waitFor, within,
  type Opts, type World,
} from './fixtures'

afterEach(resetAll)

const url = (name: string) => `${ONE}/readers/${name}`
const inDlg = (label: string) => press(label, dlg())
const enabled = (label: string) => waitFor(() => expect(off(button(label, dlg()))).toBe(false))
const outbound = () => norm(screen.getByRole('heading', { name: '放到出件區' }).closest('section'))
/** 任何一句「誰讀得到／沒有人讀得到」的斷言 */
const CLAIMS = /可以讀|沒有人讀得到|沒有人能|沒有放給任何|還沒有放給/
const CHECKING = /正在(確認|重讀|讀)/
const UNSURE = /不確定/
const two = () => [share('agency_a'), share('callcenter_b')]
const gone = (w: World, name = 'agency_a') => w.patch({ readers: w.get().readers.filter((r) => r.name !== name) })

async function page(opts: Opts = {}) {
  const w = open(opts)
  await ready()
  return w
}
async function openUnshare(name = 'agency_a') {
  await press(new RegExp(`收回 ${name}`))
  await findDialog()
}
async function revoke(name = 'agency_a') {
  await openUnshare(name)
  await inDlg('收回')
  await noDialog()
}
const stillGone = async (name = 'agency_a') => {
  await advance(2000)
  expect(rowOf(name)).toBeUndefined()
  expect(rowOf('callcenter_b')).toBeDefined()
}

describe('晚回來的舊讀取不可以蓋掉新結果', () => {
  it('(a) 收回成功後，對話框打開時送出的讀取才回來', async () => {
    const w = await page({ exports: [exp({ readers: two() })] })
    const old = held(w, 'GET', ONE, oneNow(w))
    await revoke()
    await status('已經收回')
    await old.release()
    await stillGone()
    await status('已經收回')
  })

  it('(b) 放的對話框還在讀就取消，接著收回', async () => {
    const w = await page({ exports: [exp({ readers: two() })] })
    const old = held(w, 'GET', ONE, oneNow(w))
    await press(/放給一個帳號/)
    await findDialog()
    await inDlg('取消')
    await noDialog()
    await revoke()
    await old.release()
    await stillGone()
  })

  it('(c) 收回結果不明後取消，舊讀取先回來：不可丟掉進行中的重讀', async () => {
    const w = await page({ exports: [exp({ readers: two() })] })
    const old = held(w, 'GET', ONE, oneNow(w))
    await openUnshare()
    w.on('DELETE', url('agency_a'), () => { gone(w); return offline() })
    await inDlg('收回')
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
    const again = held(w, 'GET', ONE, oneNow(w))
    await inDlg('取消')
    await noDialog()
    await waitFor(() => expect(again.sent()).toBe(1))
    await old.release()
    expect(outbound()).not.toMatch(CLAIMS)
    await again.release()
    await waitFor(() => expect(rowOf('callcenter_b')).toBeDefined())
    await stillGone()
  })

  it.each([
    ['重讀還沒回來', false],
    ['重讀已經失敗', true],
  ])('結果不明之前送出的讀取後來才成功，不算已經確認（%s）', async (_, failFirst) => {
    const w = await page({ exports: [exp({ readers: two() })] })
    const old = held(w, 'GET', ONE, oneNow(w))
    await openUnshare()
    w.on('DELETE', url('agency_a'), () => { gone(w); return offline() })
    await inDlg('收回')
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
    const again = held(w, 'GET', ONE, oneNow(w))
    await inDlg('取消')
    await noDialog()
    await waitFor(() => expect(again.sent()).toBe(1))
    if (failFirst) await again.release(offline)
    await old.release()
    await advance(2000)
    expect(outbound()).not.toMatch(CLAIMS)
    expect(outbound()).toContain('agency_a')
    if (failFirst) expect(hasButton('重試')).toBe(true)
  })

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['404', () => problem(404, 'EXPORT_NOT_FOUND')],
    ['斷線', offline],
  ])('舊讀取晚回來的是失敗（%s）：一樣丟掉', async (_, make) => {
    const w = await page({ exports: [exp({ readers: two() })] })
    const old = held(w, 'GET', ONE, oneNow(w))
    await revoke()
    await advance(1000)
    await old.release(make)
    await stillGone()
    expect(screen.getByRole('heading', { level: 1, name: SEG })).toBeTruthy()
    expect(main()).not.toMatch(/找不到這份名單|沒有更新到|暫時讀不到這份名單|不確定/)
  })

  it('下載途中送出的讀取晚回來（那次讀到 CSV 已過期，舊畫面不可套回去）', async () => {
    const w = await page({ exports: [exp({ readers: two() })] })
    w.patch({ csv_available: false })
    const old = held(w, 'GET', ONE, oneNow(w))
    await press('下載 CSV')
    await waitFor(() => expect(old.sent()).toBe(1))
    await revoke()
    await old.release()
    await stillGone()
  })

  it('「重新登入」的讀取晚回來', async () => {
    const w = await page({ exports: [exp({ readers: two() })] })
    w.onDownload = () => w.on('GET', ONE, () => problem(401, 'UNAUTHENTICATED'))
    await press('下載 CSV')
    await advance(25_000)
    await screen.findByRole('button', { name: '重新登入' })
    w.off()
    const old = held(w, 'GET', ONE, oneNow(w))
    await press('重新登入')
    await waitFor(() => expect(old.sent()).toBe(1))
    await revoke()
    await old.release()
    await stillGone()
  })

  it('手動「再算一次」的讀取晚回來', async () => {
    const w = await page({ exports: [exp({ readers: two() })], suppressedSince: null })
    const old = held(w, 'GET', ONE, oneNow(w))
    await press('再算一次')
    await waitFor(() => expect(old.sent()).toBe(1))
    await revoke()
    await old.release()
    await stillGone()
  })

  /** 下載的 ③ 約 10 秒，期間可以收回：④ 的讀取比 DELETE 晚送出、可能比它早或晚回來 */
  async function revokingWhileDownloadRechecks() {
    const w = await page({ exports: [exp({ readers: two() })] })
    w.onDownload = () => {}
    await press('下載 CSV')
    await waitFor(() => expect(w.downloads).toHaveLength(1))
    await openUnshare()
    await advance(500)
    const write = held(w, 'DELETE', url('agency_a'))
    await inDlg('收回')
    // ④ 讀到「CSV 已過期」會套用到畫面，而它帶的帳號清單還是收回前的
    w.patch({ csv_available: false })
    const late = held(w, 'GET', ONE, oneNow(w))
    await advance(13_000)
    expect(late.sent()).toBe(1)
    return { w, write, late }
  }

  it('寫入在收到回應時才算數：送出之後、回應之前送出的讀取不可蓋掉它', async () => {
    const { w, write, late } = await revokingWhileDownloadRechecks()
    await write.release(() => { gone(w); return json(w.get()) })
    await noDialog()
    await late.release()
    await stillGone()
  })

  it('結果不明在判定那一刻取號：判定前送出的讀取後來成功，不算確認', async () => {
    const { w, write, late } = await revokingWhileDownloadRechecks()
    await write.release(() => { gone(w); return offline() })
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
    const again = held(w, 'GET', ONE, oneNow(w))
    await inDlg('取消')
    await noDialog()
    await waitFor(() => expect(again.sent()).toBe(1))
    await again.release(offline)
    await late.release()
    await advance(2000)
    expect(outbound()).not.toMatch(CLAIMS)
    expect(hasButton('重試')).toBe(true)
  })

  it('「誰做過什麼」只認最後送出的那一次', async () => {
    const w = await page({ exports: [exp({ readers: two() })], events: [] })
    const old = held(w, 'GET', EVENTS, eventsNow(w))
    await revoke('agency_a')
    await waitFor(() => expect(old.sent()).toBe(1))
    await revoke('callcenter_b')
    await waitFor(() => expect(main()).toContain('從 callcenter_b 收回'))
    await old.release()
    await advance(2000)
    expect(main()).toContain('從 callcenter_b 收回')
    expect(main()).toContain('從 agency_a 收回')
  })

  it('重讀紀錄時，正在「載入更多」的舊結果作廢', async () => {
    const many = Array.from({ length: 25 }, (_, i) => ev('SHARED', { reader: `acct_${String(i).padStart(2, '0')}` }))
    const w = await page({ exports: [exp({ readers: two() })], events: many })
    const older = held(w, 'GET', EVENTS, () => json({ items: many.slice(20), next_cursor: null }))
    await press('載入更多')
    await waitFor(() => expect(older.sent()).toBe(1))
    await revoke()
    await waitFor(() => expect(main()).toContain('從 agency_a 收回'))
    await older.release()
    await advance(2000)
    expect(main()).not.toContain('放給 acct_24')
    expect(main()).not.toContain('匯出，放進名單')
    await press('載入更多')
    await waitFor(() => expect(main()).toContain('放給 acct_24'))
  })
})

interface Op {
  title: string
  opts: () => Opts
  method: 'PUT' | 'DELETE'
  send: string
  start: () => Promise<void>
  /** 後端其實做了 */
  apply: (w: World) => void
}
const missing = (): Opts => ({ exports: [exp({ readers: [share('agency_a', 'MISSING'), share('callcenter_b')] })] })
const OPS: Op[] = [
  {
    title: '放', opts: () => ({ exports: [exp({ readers: [share('callcenter_b')] })] }), method: 'PUT', send: '放給這個帳號',
    start: async () => {
      await press(/放給一個帳號/)
      await findDialog()
      await user().click(await within(dlg()).findByRole('radio', { name: /^agency_a/ }))
    },
    apply: (w) => w.patch({ readers: [share('agency_a'), share('callcenter_b')] }),
  },
  {
    title: '重新放', opts: missing, method: 'PUT', send: '重新放',
    start: async () => { await press(/重新放給 agency_a/); await findDialog() },
    apply: (w) => w.patch({ readers: [share('agency_a'), share('callcenter_b')] }),
  },
  {
    title: '收回', opts: () => ({ exports: [exp({ readers: two() })] }), method: 'DELETE', send: '收回',
    start: () => openUnshare(), apply: (w) => gone(w),
  },
  {
    title: '移除', opts: missing, method: 'DELETE', send: '移除',
    start: async () => { await press(/移除 agency_a/); await findDialog() }, apply: (w) => gone(w),
  },
]

describe.each(OPS)('$title 結果不明後取消', (o) => {
  async function cancelled() {
    const w = await page(o.opts())
    await o.start()
    w.on(o.method, url('agency_a'), () => { o.apply(w); return offline() })
    await enabled(o.send)
    await inDlg(o.send)
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有'))
    const again = held(w, 'GET', ONE, oneNow(w))
    await inDlg('取消')
    await noDialog()
    await waitFor(() => expect(again.sent()).toBe(1))
    return { w, again }
  }
  const unknown = (says: RegExp) => {
    expect(outbound()).toMatch(says)
    expect(outbound()).not.toMatch(CLAIMS)
    expect(outbound()).toContain('agency_a')
    expect(screen.queryByRole('button', { name: /收回 |重新放給 |移除 / })).toBeNull()
  }
  const known = async () => {
    const row = () => (rowOf('agency_a') ? norm(rowOf('agency_a')) : '')
    if (o.method === 'PUT') await waitFor(() => expect(row()).toContain('可以讀'))
    else {
      await waitFor(() => expect(rowOf('callcenter_b')).toBeDefined())
      expect(rowOf('agency_a')).toBeUndefined()
    }
  }

  it('重讀還沒回來：正在確認；回來就照新的清單', async () => {
    const { again } = await cancelled()
    unknown(CHECKING)
    await again.release()
    await known()
  })

  it('重讀失敗：還不確定＋重試；重試成功就照新的清單', async () => {
    const { again } = await cancelled()
    await again.release(offline)
    unknown(UNSURE)
    expect(hasButton('重試')).toBe(true)
    expect(hasButton(/放給一個帳號/)).toBe(true)
    await press('重試')
    await known()
  })

  it('重讀失敗時打開「放給一個帳號」讀到新結果，也算確認了', async () => {
    const { again } = await cancelled()
    await again.release(offline)
    await press(/放給一個帳號/)
    await findDialog()
    await waitFor(() => expect(within(dlg()).queryAllByRole('radio').length).toBeGreaterThan(0))
    // 帳號都放過時，底下的鈕是「關閉」
    await press(/^(取消|關閉)$/, dlg())
    await noDialog()
    await known()
  })
})

describe('「關閉並更新」之後的重讀', () => {
  const cases: [string, RegExp, () => Opts, (w: World) => void][] = [
    ['移除', /移除 agency_a/, () => ({ exports: [exp({ readers: [share('agency_a', 'MISSING')] })] }), (w) => w.patch({ readers: [share('agency_a')] })],
    ['重新放', /重新放給 agency_a/, missing, (w) => w.patch({ readers: [share('agency_a'), share('callcenter_b')] })],
  ]
  it.each(cases)('%s：還沒回來寫正在確認、失敗寫還不確定；都不列舊狀態', async (_, name, opts, change) => {
    const w = await page(opts())
    change(w)
    await press(name)
    await findDialog()
    await waitFor(() => expect(hasButton('關閉並更新', dlg())).toBe(true))
    const slow = held(w, 'GET', ONE, oneNow(w))
    w.on('GET', READERS, offline)
    await inDlg('關閉並更新')
    await noDialog()
    await waitFor(() => expect(slow.sent()).toBe(1))
    expect(outbound()).toMatch(CHECKING)
    expect(outbound()).not.toMatch(CLAIMS)
    expect(outbound()).toContain('agency_a')
    await slow.release(offline)
    await waitFor(() => expect(hasButton('重試')).toBe(true))
    expect(outbound()).toMatch(UNSURE)
    expect(outbound()).not.toMatch(CLAIMS)
    expect(outbound()).toContain('agency_a')
    w.off()
    await press('重試')
    await waitFor(() => expect(norm(rowOf('agency_a'))).toContain('可以讀'))
  })
})

describe('沒有不明寫入時的手動更新', () => {
  const busy = (b: HTMLElement, label: string) => {
    expect(b.isConnected).toBe(true)
    expect(off(b)).toBe(true)
    expect(norm(b) !== label || b.getAttribute('aria-busy') === 'true' || b.querySelector('[role="status"]') !== null, '看不出在進行').toBe(true)
  }
  const notUpdated = () => {
    expect(body()).toMatch(/沒有更新到|沒能更新|更新失敗/)
    expect(body()).toMatch(/先前|之前|上次/)
  }

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['斷線', offline],
  ])('再算一次（%s）：進行中鎖住；失敗保留原內容並說明，可以再按', async (_, make) => {
    const w = await page({ suppressedSince: null })
    const slow = held(w, 'GET', ONE, oneNow(w))
    const b = button('再算一次')
    await user().dblClick(b)
    await advance(500)
    expect(slow.sent()).toBe(1)
    busy(b, '再算一次')
    const reads = w.count('GET', ONE)
    await slow.release(make)
    await waitFor(notUpdated)
    expect(main()).toContain('暫時算不出來')
    expect(main()).toContain('1,190')
    expect(off(button('再算一次'))).toBe(false)
    w.suppressedSince = 3
    await press('再算一次')
    await waitFor(() => expect(main()).toContain('現在會給'))
    expect(w.count('GET', ONE)).toBeGreaterThan(reads)
    expect(body()).not.toMatch(/沒有更新到|沒能更新|更新失敗/)
  })

  it('更新畫面：進行中鎖住；失敗保留原內容並說明，可以再按', async () => {
    const w = await page()
    w.on('GET', ONE, () => { w.off(); return problem(404, 'EXPORT_NOT_FOUND') })
    await press('下載 CSV')
    const b = await screen.findByRole('button', { name: '更新畫面' })
    const slow = held(w, 'GET', ONE, oneNow(w))
    await user().dblClick(b)
    await advance(500)
    expect(slow.sent()).toBe(1)
    busy(b, '更新畫面')
    await slow.release(() => problem(500, 'INTERNAL_ERROR'))
    await waitFor(notUpdated)
    expect(screen.getByRole('heading', { level: 1, name: SEG })).toBeTruthy()
    expect(main()).toContain('1,187')
    const reads = w.count('GET', ONE)
    await press(/更新畫面|重試|再試一次/)
    await waitFor(() => expect(w.count('GET', ONE)).toBeGreaterThan(reads))
    await waitFor(() => expect(body()).not.toMatch(/沒有更新到|沒能更新|更新失敗/))
  })
})

describe('§5：放、收回之後的人數與下載發現過期', () => {
  it.each([
    ['放', 'PUT', 'callcenter_b'],
    ['收回', 'DELETE', 'agency_a'],
  ])('%s 成功後，做好之後才被封鎖的人數不變成 0（重讀回來前後都是）', async (_, method, name) => {
    const w = await page({ exports: [exp({ readers: [share('agency_a')] })], readers: [reader('agency_a'), reader('callcenter_b')] })
    if (method === 'PUT') {
      await press(/放給一個帳號/)
      await findDialog()
      await user().click(await within(dlg()).findByRole('radio', { name: new RegExp(`^${name}`) }))
      await inDlg('放給這個帳號')
    } else await openUnshare(name)
    const slow = held(w, 'GET', ONE, oneNow(w))
    if (method === 'DELETE') await inDlg('收回')
    await noDialog()
    await advance(1000)
    const same = () => {
      expect(main()).toContain('1,187')
      expect(main()).toContain('做好之後又有 3 人被封鎖')
    }
    same()
    if (slow.sent()) await slow.release()
    same()
    expect(w.count(method, url(name))).toBe(1)
  })

  it.each([
    ['① 就發現', false],
    ['交給瀏覽器之後才發現', true],
  ])('下載時 CSV 過期（%s）：這一頁跟著更新', async (_, after) => {
    const w = await page()
    if (after) w.onDownload = () => w.patch({ csv_available: false })
    else w.patch({ csv_available: false })
    await press('下載 CSV')
    await advance(25_000)
    await waitFor(() => expect(main()).toContain('CSV 已過期'))
    expect(off(button('下載 CSV'))).toBe(true)
  })
})

const e401 = () => problem(401, 'UNAUTHENTICATED')
const e403 = () => problem(403, 'FORBIDDEN')
const DENIED: [string, () => Response][] = [['401', e401], ['403', e403]]
const title = () => screen.getByRole('heading', { name: '放到出件區' })
/** 沒有被帶走：網址、這一頁的標題都還在 */
async function stayed() {
  await advance(1000)
  expect(window.location.pathname).toBe(PAGE)
  expect(screen.getByRole('heading', { level: 1, name: SEG })).toBeTruthy()
}
async function revokeUnsure(w: World, name = 'agency_a') {
  await openUnshare(name)
  w.on('DELETE', url(name), offline)
  await inDlg('收回')
  await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有收回'))
}

describe('收回已不明，更早送出的讀取這時才回 401／403：留在原頁', () => {
  it.each(DENIED)('開頁時送出的紀錄與帳號清單（%s）', async (_, make) => {
    let events!: ReturnType<typeof heldAll>
    const w = await page({
      exports: [exp({ readers: two() })],
      before: (world) => { events = heldAll(world, 'GET', EVENTS) },
    })
    await revokeUnsure(w)
    await events.release(make)
    await stayed()
    expect(dlg().textContent).toContain('不確定有沒有收回')
  })

  const later_: [string, string][] = [['紀錄', EVENTS], ['帳號清單', READERS]]
  it.each(DENIED.flatMap(([c, make]) => later_.map(([n, path]) => [n, c, path, make] as const)))(
    '上次成功後送出的%s重讀（%s）', async (_, __, path, make) => {
      const w = await page({ exports: [exp({ readers: two() })] })
      const after = heldAll(w, 'GET', path)
      await revoke('callcenter_b')
      await waitFor(() => expect(after.sent()).toBeGreaterThan(0))
      await revokeUnsure(w)
      await after.release(make)
      await stayed()
      expect(dlg().textContent).toContain('不確定有沒有收回')
    })

  it.each(DENIED)('「再算一次」送出的讀取（%s）', async (_, make) => {
    const w = await page({ exports: [exp({ readers: two() })], suppressedSince: null })
    const recount = held(w, 'GET', ONE, oneNow(w))
    await press('再算一次')
    await waitFor(() => expect(recount.sent()).toBe(1))
    await revokeUnsure(w)
    await recount.release(make)
    await stayed()
    expect(dlg().textContent).toContain('不確定有沒有收回')
  })
})

describe('結果剛剛不明、對話框還開著：背後就寫不確定', () => {
  it.each(OPS)('$title', async (o) => {
    const w = await page(o.opts())
    await o.start()
    w.on(o.method, url('agency_a'), offline)
    await enabled(o.send)
    await inDlg(o.send)
    await waitFor(() => expect(dlg().textContent).toContain('不確定有沒有'))
    expect(outbound()).toMatch(UNSURE)
    expect(outbound()).not.toMatch(CLAIMS)
    expect(outbound()).toContain('agency_a')
  })

  it('不明、重讀失敗後打開「放給一個帳號」，讀回來之前背後仍寫不確定', async () => {
    const w = await page({ exports: [exp({ readers: two() })] })
    await revokeUnsure(w)
    w.on('GET', ONE, offline)
    await inDlg('取消')
    await noDialog()
    await waitFor(() => expect(hasButton('重試')).toBe(true))
    w.off()
    const slow = held(w, 'GET', ONE, oneNow(w))
    await press(/放給一個帳號/)
    await findDialog()
    await waitFor(() => expect(slow.sent()).toBe(1))
    expect(outbound()).toMatch(UNSURE)
    expect(outbound()).not.toMatch(CLAIMS)
  })
})

describe('出件區的「重試」', () => {
  async function unsureOnPage() {
    const w = await page({ exports: [exp({ readers: two() })] })
    await revokeUnsure(w)
    w.on('GET', ONE, offline)
    await inDlg('取消')
    await noDialog()
    await waitFor(() => expect(hasButton('重試')).toBe(true))
    w.off()
    return w
  }
  const results: [string, (() => Response | Promise<Response>) | null, RegExp][] = [
    ['成功', null, /可以讀/],
    ['斷線', offline, /不確定/],
    ['401', e401, /登入已經過期/],
    ['403', e403, /角色/],
  ]
  it.each(results)('用鍵盤按，%s：留在原頁，焦點在出件區標題', async (name, make, says) => {
    const w = await unsureOnPage()
    if (make) w.on('GET', ONE, make)
    button('重試').focus()
    await user().keyboard('{Enter}')
    await waitFor(() => expect(outbound()).toMatch(says))
    await stayed()
    expect(document.activeElement).toBe(title())
    if (name !== '成功') expect(outbound()).not.toMatch(CLAIMS)
    if (name === '401') expect(hasButton('重新登入')).toBe(true)
    if (name === '401' || name === '403') expect(hasButton('重試')).toBe(false)
  })
})

it('找不到帳號後關閉，帳號清單又讀不到：那一列不再給「重新放」', async () => {
  const w = await page(missing())
  await press(/重新放給 agency_a/)
  await findDialog()
  await enabled('重新放')
  w.on('PUT', url('agency_a'), () => {
    w.readers = w.readers.filter((r) => r.name !== 'agency_a')
    w.on('GET', READERS, offline)
    return problem(404, 'OUTBOUND_READER_NOT_FOUND')
  })
  await inDlg('重新放')
  await waitFor(() => expect(hasButton(/^(取消|關閉)$/, dlg())).toBe(true))
  await press(/^(取消|關閉)$/, dlg())
  await noDialog()
  await advance(1000)
  expect(hasButton(/重新放給 agency_a/)).toBe(false)
  expect(outbound()).not.toContain('現在有同名的新帳號')
})

describe('送出中或重讀途中換頁、換頁再回來', () => {
  const goto = async (path: string) => {
    await act(async () => {
      window.history.pushState(null, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
  }
  const fresh = async () => {
    await goto(PAGE)
    await ready()
    await waitFor(() => expect(rowOf('agency_a')).toBeDefined())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(outbound()).not.toMatch(/不確定|正在確認/)
  }

  it.each([...DENIED, ['斷線', offline] as [string, () => Response | Promise<Response>]])('送出中換頁，之後回 %s', async (name, make) => {
    const w = await page({ exports: [exp({ readers: two() })] })
    await openUnshare()
    const write = held(w, 'DELETE', url('agency_a'))
    await inDlg('收回')
    await goto('/exports')
    await write.release(make)
    await advance(1000)
    if (name === '斷線') expect(window.location.pathname).toBe('/exports')
    if (window.location.pathname === '/exports') await fresh()
  })

  it('重讀途中換頁', async () => {
    const w = await page({ exports: [exp({ readers: two() })] })
    await revokeUnsure(w)
    const slow = held(w, 'GET', ONE, oneNow(w))
    await inDlg('取消')
    await noDialog()
    await goto('/exports')
    await slow.release(offline)
    await advance(1000)
    expect(window.location.pathname).toBe('/exports')
    await fresh()
  })
})
