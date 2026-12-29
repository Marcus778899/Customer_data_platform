// @vitest-environment jsdom
/** 放到出件區、收回、重新放（export-ui-cases.md §3 的兩張表）。 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  EVENTS, ONE, PAGE, READERS, SEG, advance, body, button, csvExpired, dlg, dlgText, exp, expectNoIdsOutsideAdvanced, hang,
  hasButton, inDialog, later, main, noDialog, norm, off, offline, open, press, problem, reader, ready, resetAll, rowOf, screen, sees,
  share, status, user, waitFor, within, findDialog, type Opts, type World,
} from './fixtures'

afterEach(resetAll)

const put = (name: string) => `${ONE}/readers/${name}`
const radio = (name: string) => within(dlg()).getByRole('radio', { name: new RegExp(`^${name}`) }) as HTMLInputElement
const radioLabel = (name: string) => norm(radio(name).closest('label') ?? radio(name).closest('li'))
const NOT_SHARED = /(?<!有)沒有放成/
const NOT_UNSHARED = /(?<!有)沒有收回/

async function page(opts: Opts = {}) {
  const w = open(opts)
  await ready()
  return w
}
async function openShare() {
  await press(/放給一個帳號/)
  await findDialog()
  await waitFor(() => expect(within(dlg()).queryAllByRole('radio').length).toBeGreaterThan(0))
}
async function choose(name: string) {
  await openShare()
  await user().click(radio(name))
}
const shared = (name = 'agency_a') => ({ exports: [exp({ readers: [share(name)] })] })
async function openUnshare(name = 'agency_a') {
  await press(new RegExp(`收回 ${name}`))
  await findDialog()
}
const inDlg = (label: string) => press(label, dlg())
/** 重新放、移除：打開時重讀還沒回來前不能送 */
const loaded = (label: string) => waitFor(() => expect(off(button(label, dlg()))).toBe(false))
/** 「原因＋關閉並更新」：有這顆鈕就按，沒有就是已經自己關了 */
async function closeAndUpdate(reason: RegExp) {
  await waitFor(() => expect(body()).toMatch(reason))
  const d = screen.queryByRole('dialog')
  if (d) await user().click(within(d).getByRole('button', { name: /關閉並更新/ }))
  await noDialog()
}

describe('打開對話框', () => {
  it('同時重讀這一份與帳號；不預選；焦點在第一個可選的帳號；有個資提醒', async () => {
    const w = await page(shared())
    const before = [w.count('GET', ONE), w.count('GET', READERS)]
    await openShare()
    expect(screen.getByRole('dialog', { name: '把名單放到出件區？' })).toBeTruthy()
    expect(w.count('GET', ONE)).toBeGreaterThan(before[0])
    expect(w.count('GET', READERS)).toBeGreaterThan(before[1])
    expect(within(dlg()).queryAllByRole('radio').filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0)
    await waitFor(() => expect(document.activeElement).toBe(radio('callcenter_b')))
    expect(off(button('放給這個帳號', dlg()))).toBe(true)
    expect(dlgText()).toContain('1,187 人')
    expect(dlgText()).toContain('對方讀到的是沒有遮罩的個資')
    await user().click(radio('callcenter_b'))
    await inDialog('放好後，callcenter_b 馬上讀得到，到 2027-06-26 為止。')
    expect(off(button('放給這個帳號', dlg()))).toBe(false)
  })

  it('用剛讀到的判斷「已經放給它了」，不是開頁時的', async () => {
    const w = await page()
    w.patch({ readers: [share('agency_a')] })
    await openShare()
    expect(radio('agency_a').disabled).toBe(true)
    expect(radioLabel('agency_a')).toContain('這份已經放給它了')
  })

  it.each([
    ['這一份 500', ONE, () => problem(500, 'INTERNAL_ERROR'), true],
    ['帳號 500', READERS, () => problem(500, 'INTERNAL_ERROR'), true],
    ['這一份斷線', ONE, offline, false],
    ['帳號斷線', READERS, offline, false],
  ] as const)('%s：說明原因＋重試，不列舊的帳號狀態', async (_, path, make, hasId) => {
    const w = await page()
    w.on('GET', path, make)
    await press(/放給一個帳號/)
    await findDialog()
    await waitFor(() => expect(hasButton(/重新讀取|重試/, dlg())).toBe(true))
    expect(within(dlg()).queryAllByRole('radio')).toHaveLength(0)
    expect(dlgText()).toMatch(/讀不到|連不上/)
    if (hasId) expect(dlgText()).toContain('REQ-INTERNAL_ERROR')
    else expect(dlgText()).not.toMatch(/請求(代碼|編號)/)
    w.off()
    await inDlg(hasButton('重新讀取', dlg()) ? '重新讀取' : '重試')
    await waitFor(() => expect(within(dlg()).queryAllByRole('radio').length).toBe(2))
  })
})

describe('帳號狀態', () => {
  const opts: Opts = {
    exports: [exp({ readers: [share('agency_a'), share('gone_partner', 'MISSING'), share('old partner#1', 'MISSING'), share('edm_vendor', 'REVOKED')] })],
    readers: [reader('agency_a'), reader('callcenter_b'), reader('edm_vendor', 'REVOKED'), reader('gone_partner')],
  }

  it('清單：可以讀可收回；不能登入只能移除；沒有人讀得到，有同名新帳號才給重新放', async () => {
    await page(opts)
    await waitFor(() => expect(hasButton(/重新放給 gone_partner/)).toBe(true))
    expect(norm(rowOf('agency_a'))).toContain('可以讀')
    expect(norm(rowOf('agency_a'))).toContain('2027-06-26')
    expect(hasButton(/收回 agency_a/)).toBe(true)
    expect(norm(rowOf('edm_vendor'))).toContain('不能登入')
    expect(hasButton(/移除 edm_vendor/)).toBe(true)
    expect(hasButton(/(收回|重新放給) edm_vendor/)).toBe(false)
    expect(norm(rowOf('gone_partner'))).toContain('沒有人讀得到')
    expect(hasButton(/移除 gone_partner/)).toBe(true)
    expect(norm(rowOf('old partner#1'))).toContain('沒有人讀得到')
    expect(hasButton(/移除 old partner#1/)).toBe(true)
    expect(hasButton(/重新放給 old partner#1/)).toBe(false)
    expectNoIdsOutsideAdvanced()
  })

  it('不在的帳號、同名的那個已撤銷：只能移除', async () => {
    await page({ exports: [exp({ readers: [share('retired', 'MISSING')] })], readers: [reader('retired', 'REVOKED')] })
    await sees('沒有人讀得到')
    expect(hasButton(/移除 retired/)).toBe(true)
    expect(hasButton(/重新放給 retired/)).toBe(false)
  })

  it('對話框：已放的停用、撤銷的停用、同名新帳號可選、不在而且沒有同名的不列', async () => {
    await page(opts)
    await openShare()
    expect(radio('agency_a').disabled).toBe(true)
    expect(radio('callcenter_b').disabled).toBe(false)
    expect(radio('edm_vendor').disabled).toBe(true)
    expect(radioLabel('edm_vendor')).toContain('帳號已撤銷，不能登入')
    expect(radio('gone_partner').disabled).toBe(false)
    expect(radioLabel('gone_partner')).toContain('當時放的帳號已經不在，這是同名的新帳號；要重新放才讀得到')
    expect(radioLabel('gone_partner')).not.toContain('已經放給它')
    expect(dlgText()).not.toContain('old partner#1')
    await user().click(radio('gone_partner'))
    await inDialog('先確認是同一個對象')
  })

  it('選同名新帳號送出 = 重新放', async () => {
    const w = await page(opts)
    await choose('gone_partner')
    await inDlg('放給這個帳號')
    await noDialog()
    expect(w.count('PUT', put('gone_partner'))).toBe(1)
    await waitFor(() => expect(norm(rowOf('gone_partner'))).toContain('可以讀'))
  })

  it('清單的「重新放…」：確認後 PUT、成功提示', async () => {
    const w = await page(opts)
    await press(/重新放給 gone_partner/)
    await findDialog()
    expect(screen.getByRole('dialog', { name: '重新放給 gone_partner？' })).toBeTruthy()
    expect(dlgText()).toContain('先確認是同一個對象')
    await loaded('重新放')
    await inDlg('重新放')
    await noDialog()
    expect(w.count('PUT', put('gone_partner'))).toBe(1)
    await status('gone_partner 現在讀得到這份名單了')
  })

  it('移除：名稱放進網址要編碼，移除後不再列出', async () => {
    const w = await page(opts)
    await press(/移除 old partner#1/)
    await findDialog()
    await loaded('移除')
    await inDlg('移除')
    await noDialog()
    expect(w.count('DELETE', `${ONE}/readers/${encodeURIComponent('old partner#1')}`)).toBe(1)
    await waitFor(() => expect(rowOf('old partner#1')).toBeUndefined())
  })

  it('移除已撤銷的帳號', async () => {
    const w = await page(opts)
    await press(/移除 edm_vendor/)
    await findDialog()
    expect(dlgText()).toContain('帳號已撤銷，本來就讀不到')
    await loaded('移除')
    await inDlg('移除')
    await noDialog()
    expect(w.count('DELETE', put('edm_vendor'))).toBe(1)
    await waitFor(() => expect(rowOf('edm_vendor')).toBeUndefined())
  })

  it.each([
    ['可用的都放過了', { exports: [exp({ readers: [share('agency_a'), share('callcenter_b')] })] }, '可以用的帳號都已經放過這一份。'],
    ['全部撤銷', { readers: [reader('agency_a', 'REVOKED'), reader('callcenter_b', 'REVOKED')] }, '沒有可以用的帳號。'],
  ] as [string, Opts, string][])('%s：只有關閉', async (_, o, text) => {
    await page(o)
    await openShare()
    await inDialog(text)
    expect(hasButton('關閉', dlg())).toBe(true)
    expect(hasButton('放給這個帳號', dlg())).toBe(false)
  })

  it('一個帳號都沒有：請維運建立，不顯示按鈕', async () => {
    await page({ readers: [] })
    await sees('還沒有任何對方的帳號')
    expect(main()).toContain('帳號由維運人員建立')
    expect(hasButton(/放給一個帳號/)).toBe(false)
  })

  it('還沒放給任何人', async () => {
    await page()
    await sees('還沒有放給任何帳號，所以現在沒有人能從出件區讀到這份名單。')
  })

  it('CSV 過期仍可放到出件區', async () => {
    const w = await page({ exports: [csvExpired()] })
    await choose('agency_a')
    await inDlg('放給這個帳號')
    await noDialog()
    expect(w.count('PUT', put('agency_a'))).toBe(1)
  })
})

interface Act {
  title: string
  opts: Opts
  method: 'PUT' | 'DELETE'
  name: string
  /** 打開對話框並備好可以送出 */
  prepare: () => Promise<void>
  send: string
  success: string
  trigger: RegExp
  done: (w: World) => Promise<void>
  unsureWord: string
  not: RegExp
  notNow: string
}
const gone: Opts = { exports: [exp({ readers: [share('agency_a', 'MISSING')] })] }
const ACTS: Act[] = [
  {
    title: '放', opts: {}, method: 'PUT', name: 'callcenter_b', prepare: () => choose('callcenter_b'), send: '放給這個帳號',
    success: 'callcenter_b 現在讀得到這份名單了', trigger: /放給一個帳號/, unsureWord: '放成', not: NOT_SHARED, notNow: '這次沒有放成',
    done: async () => { await waitFor(() => expect(norm(rowOf('callcenter_b'))).toContain('可以讀')) },
  },
  {
    title: '重新放', opts: gone, method: 'PUT', name: 'agency_a',
    prepare: async () => { await press(/重新放給 agency_a/); await findDialog(); await loaded('重新放') }, send: '重新放',
    success: 'agency_a 現在讀得到這份名單了', trigger: /重新放給 agency_a/, unsureWord: '放成', not: NOT_SHARED, notNow: '這次沒有放成',
    done: async () => { await waitFor(() => expect(norm(rowOf('agency_a'))).toContain('可以讀')) },
  },
  {
    title: '收回', opts: shared(), method: 'DELETE', name: 'agency_a', prepare: () => openUnshare(), send: '收回',
    success: '已經收回。agency_a 再來讀就讀不到這份名單。', trigger: /收回 agency_a/, unsureWord: '收回', not: NOT_UNSHARED, notNow: '這次沒有收回',
    done: async () => { await waitFor(() => expect(rowOf('agency_a')).toBeUndefined()) },
  },
]

describe.each(ACTS)('$title', (a) => {
  async function prepared() {
    const w = await page(a.opts)
    await a.prepare()
    return w
  }
  const url = put(a.name)

  it('成功：關閉、更新這一份與紀錄、提示留到關閉', async () => {
    const w = await prepared()
    const events = w.count('GET', EVENTS)
    await inDlg(a.send)
    await noDialog()
    await status(a.success)
    await a.done(w)
    await waitFor(() => expect(w.count('GET', EVENTS)).toBeGreaterThan(events))
    expect(w.count(a.method, url)).toBe(1)
    await advance(30_000)
    await status(a.success)
    await press('關閉')
    expect(body()).not.toContain(a.success)
  })

  it('連按只送一次；送出中兩顆按鈕鎖住、Esc 不關', async () => {
    const w = await prepared()
    w.on(a.method, url, later(5000, () => new Response(JSON.stringify(w.get()))))
    await user().dblClick(button(a.send, dlg()))
    await advance(1000)
    for (const b of within(dlg()).getAllByRole('button')) expect(off(b)).toBe(true)
    await user().keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeNull()
    await advance(6000)
    await noDialog()
    expect(w.count(a.method, url)).toBe(1)
  })

  it('403 FORBIDDEN：沒有做成、該找誰，不換成整頁說明', async () => {
    const w = await prepared()
    w.on(a.method, url, () => problem(403, 'FORBIDDEN'))
    await inDlg(a.send)
    await waitFor(() => expect(body()).toMatch(a.not))
    expect(body()).toContain('管理員')
    expect(body()).not.toContain(a.notNow)
    expect(screen.getByRole('heading', { level: 1, name: SEG })).toBeTruthy()
    expect(window.location.pathname).toBe(PAGE)
  })

  it('403 CSRF_INVALID 照既有處理（換新再送一次），不說角色變了', async () => {
    const w = await prepared()
    w.on(a.method, url, () => { w.off(); return problem(403, 'CSRF_INVALID') })
    await inDlg(a.send)
    await noDialog()
    await status(a.success)
    expect(w.count(a.method, url)).toBe(2)
  })

  const UNSURE: [string, () => Response | Promise<Response>, number, 'server' | 'offline' | 'timeout'][] = [
    ['500', () => problem(500, 'INTERNAL_ERROR'), 1000, 'server'],
    ['504', () => problem(504, 'GATEWAY_TIMEOUT'), 1000, 'server'],
    ['斷線', offline, 1000, 'offline'],
    ['逾時', hang, 90_000, 'timeout'],
  ]
  async function unsure(make: () => Response | Promise<Response> = offline, wait = 1000) {
    const w = await prepared()
    w.on(a.method, url, make)
    await inDlg(a.send)
    await advance(wait)
    await inDialog(`不確定有沒有${a.unsureWord}`)
    return w
  }

  it.each(UNSURE)('%s：寫不確定、只留這一個帳號、可再按', async (_, make, wait, kind) => {
    await unsure(make, wait)
    if (kind === 'server') {
      expect(dlgText()).toContain('伺服器暫時無法回應')
      expect(dlgText()).toContain('REQ-')
    } else {
      expect(dlgText()).not.toMatch(/請求(代碼|編號)/)
      if (kind === 'offline') expect(dlgText()).toContain('連線中斷')
    }
    expect(dlgText()).not.toMatch(a.not)
    expect(dlgText()).toContain(a.name)
    expect(dlgText()).not.toContain(a.name === 'callcenter_b' ? 'agency_a' : 'callcenter_b')
    expect(within(dlg()).queryAllByRole('radio')).toHaveLength(0)
    expect(off(button('再試一次', dlg()))).toBe(false)
    expect(hasButton('取消', dlg())).toBe(true)
  })

  it('不確定後再按成功：照成功', async () => {
    const w = await unsure()
    w.off()
    await inDlg('再試一次')
    await noDialog()
    await status(a.success)
    await a.done(w)
  })

  it.each(UNSURE)('不確定後再按又 %s：仍寫不確定', async (_, make, wait) => {
    const w = await unsure()
    w.on(a.method, url, make)
    await inDlg('再試一次')
    await advance(wait)
    expect(w.count(a.method, url)).toBe(2)
    await inDialog(`不確定有沒有${a.unsureWord}`)
    expect(dlgText()).not.toMatch(a.not)
    expect(hasButton('再試一次', dlg())).toBe(true)
  })

  const blocked: [string, () => Response][] = a.method === 'PUT'
    ? [
        ['帳號找不到', () => problem(404, 'OUTBOUND_READER_NOT_FOUND')],
        ['帳號已撤銷', () => problem(409, 'OUTBOUND_READER_REVOKED')],
        ['名單到期', () => problem(409, 'EXPORT_EXPIRED')],
        ['名單沒做好', () => problem(409, 'EXPORT_NOT_READY')],
        ['名單找不到', () => problem(404, 'EXPORT_NOT_FOUND')],
        ['403', () => problem(403, 'FORBIDDEN')],
      ]
    : [['名單找不到', () => problem(404, 'EXPORT_NOT_FOUND')], ['403', () => problem(403, 'FORBIDDEN')]]
  it.each(blocked)('不確定後再按被擋（%s）：寫「這次沒有…」', async (_, make) => {
    const w = await unsure()
    w.on(a.method, url, make)
    await inDlg('再試一次')
    await waitFor(() => expect(body()).toContain(a.notNow))
    expect(body()).not.toContain(a.success)
  })

  it('不確定後再按遇到 401：留在原頁，不說成功', async () => {
    const w = await unsure()
    w.on(a.method, url, () => problem(401, 'UNAUTHENTICATED'))
    await inDlg('再試一次')
    await advance(2000)
    expect(window.location.pathname).toBe(PAGE)
    expect(body()).not.toContain(a.success)
  })

  it.each([[true], [false]])('不確定後按取消：重讀這一份，以讀到的為準（後端其實做了＝%s）', async (did) => {
    const w = await unsure()
    if (did) w.patch({ readers: a.method === 'PUT' ? [share(a.name)] : [] })
    const reads = w.count('GET', ONE)
    await inDlg('取消')
    await noDialog()
    await waitFor(() => expect(w.count('GET', ONE)).toBeGreaterThan(reads))
    const can = () => rowOf(a.name) !== undefined && norm(rowOf(a.name)).includes('可以讀')
    const expected = a.method === 'PUT' ? did : !did
    await waitFor(() => expect(can()).toBe(expected))
    expect(body()).not.toMatch(a.not)
  })
})

describe('被擋（第一次送）', () => {
  it.each([
    ['OUTBOUND_READER_NOT_FOUND', '沒有放成，找不到 callcenter_b。可能剛被刪除或改名，清單已經更新。'],
    ['OUTBOUND_READER_REVOKED', '沒有放成，callcenter_b 剛被撤銷，已經不能登入。'],
  ] as const)('放：%s → 留在對話框、更新清單、清掉選擇', async (code, text) => {
    const w = await page()
    await choose('callcenter_b')
    w.readers = code === 'OUTBOUND_READER_REVOKED' ? [reader('agency_a'), reader('callcenter_b', 'REVOKED')] : [reader('agency_a')]
    const reads = w.count('GET', READERS)
    const scroll = vi.mocked(Element.prototype.scrollIntoView)
    scroll.mockClear()
    await inDlg('放給這個帳號')
    await inDialog(text)
    expect(dlgText()).not.toContain('這次')
    await waitFor(() => expect(w.count('GET', READERS)).toBeGreaterThan(reads))
    if (code === 'OUTBOUND_READER_REVOKED') {
      await waitFor(() => expect(radio('callcenter_b').disabled).toBe(true))
      expect(radio('callcenter_b').checked).toBe(false)
      await waitFor(() => expect(scroll.mock.contexts.some((el) => norm((el as Element)).includes('callcenter_b'))).toBe(true))
    } else {
      await waitFor(() => expect(within(dlg()).queryByRole('radio', { name: /^callcenter_b/ })).toBeNull())
      expect(within(dlg()).queryAllByRole('radio').filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0)
    }
    expect(off(button('放給這個帳號', dlg()))).toBe(true)
  })

  it.each([
    ['EXPORT_EXPIRED', /到期/, { status: 'EXPIRED' as const, csv_available: false }],
    ['EXPORT_NOT_READY', /現在不能用/, { status: 'PREPARING' as const, csv_available: false, counts: null }],
    ['EXPORT_NOT_FOUND', /現在不能用|找不到/, null],
  ])('放：%s → 說明原因、關閉並更新這一份', async (_, reason, next) => {
    const w = await page()
    await choose('callcenter_b')
    if (next) w.patch(next)
    else w.exports = []
    await inDlg('放給這個帳號')
    await closeAndUpdate(reason)
    if (!next) await sees('找不到這份名單')
    else if (next.status === 'EXPIRED') await waitFor(() => expect(hasButton(/放給一個帳號/)).toBe(false))
    else await sees('正在製作名單')
    expect(body()).not.toContain('現在讀得到這份名單了')
  })

  it('收回：名單找不到 → 說明原因、更新', async () => {
    const w = await page(shared())
    await openUnshare()
    w.exports = []
    await inDlg('收回')
    await closeAndUpdate(/現在不能用|找不到/)
    await sees('找不到這份名單')
    expect(body()).not.toContain('已經收回')
  })

  it('收回：別人已經收回（200、沒有改變）不是錯誤', async () => {
    const w = await page(shared())
    await openUnshare()
    w.patch({ readers: [] })
    await inDlg('收回')
    await noDialog()
    await waitFor(() => expect(rowOf('agency_a')).toBeUndefined())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('收回對話框：焦點在取消，關閉後回到原按鈕', async () => {
    await page(shared())
    await openUnshare()
    expect(screen.getByRole('dialog', { name: '收回 agency_a 的這份名單？' })).toBeTruthy()
    expect(dlgText()).toContain('如果正好在讀，那一次會讀完')
    expect(dlgText()).toContain('已經讀走的收不回來')
    await waitFor(() => expect(document.activeElement).toBe(button('取消', dlg())))
    await user().keyboard('{Escape}')
    await noDialog()
    await waitFor(() => expect(document.activeElement).toBe(button(/收回 agency_a/)))
  })
})
