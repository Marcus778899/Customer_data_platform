// @vitest-environment jsdom
/** 第 2 輪定案 §3「對話框打開之後」：放給一個帳號、重新放、移除、收回 × 每一種情況。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  ONE, PAGE, READERS, SEG, advance, body, button, dlg, dlgText, exp, expired, findDialog, hang, hasButton, held, json, noDialog, norm, off,
  offline, open, oneNow, press, problem, reader, readersNow, ready, resetAll, rowOf, screen, share, user, waitFor, within, type World,
} from './fixtures'

afterEach(resetAll)

const url = (name: string) => `${ONE}/readers/${name}`
const inDlg = (label: string) => press(label, dlg())
const enabled = (label: string) => waitFor(() => expect(off(button(label, dlg()))).toBe(false))
const writes = (w: World) => w.api.calls.filter((c) => c.method === 'PUT' || c.method === 'DELETE').length
const radios = () => within(dlg()).queryAllByRole('radio') as HTMLInputElement[]

type Kind = 'share' | 'reshare' | 'remove' | 'unshare'
const OPS: Record<Kind, { title: string; method: 'PUT' | 'DELETE'; send: string; account: string; open: RegExp }> = {
  share: { title: '放給一個帳號', method: 'PUT', send: '放給這個帳號', account: 'callcenter_b', open: /放給一個帳號/ },
  reshare: { title: '重新放', method: 'PUT', send: '重新放', account: 'gone_a', open: /重新放給 gone_a/ },
  remove: { title: '移除', method: 'DELETE', send: '移除', account: 'gone_a', open: /移除 gone_a/ },
  unshare: { title: '收回', method: 'DELETE', send: '收回', account: 'agency_a', open: /收回 agency_a/ },
}
const ALL = Object.keys(OPS) as Kind[]
const GUARDED: Kind[] = ['share', 'reshare', 'remove']

async function page() {
  const w = open({
    exports: [exp({ readers: [share('agency_a'), share('gone_a', 'MISSING')] })],
    readers: [reader('agency_a'), reader('callcenter_b'), reader('gone_a')],
  })
  await ready()
  await waitFor(() => expect(hasButton(/重新放給 gone_a/)).toBe(true))
  return w
}
async function openDialog(kind: Kind) {
  await press(OPS[kind].open)
  await findDialog()
  await advance(500)
}
/** 可以送的狀態（放給一個帳號要先選） */
async function choose(kind: Kind) {
  if (kind === 'share') await user().click(await within(dlg()).findByRole('radio', { name: /^callcenter_b/ }))
}
async function cannotSend(w: World, kind: Kind) {
  const free = radios().find((r) => !r.disabled)
  if (free) await user().click(free)
  const b = within(dlg()).queryByRole('button', { name: OPS[kind].send })
  if (b) {
    expect(off(b), `「${OPS[kind].send}」不該能按`).toBe(true)
    await user().click(b)
  }
  await advance(500)
  expect(writes(w)).toBe(0)
}
async function canSend(w: World, kind: Kind) {
  await choose(kind)
  await enabled(OPS[kind].send)
  await inDlg(OPS[kind].send)
  await waitFor(() => expect(w.count(OPS[kind].method, url(OPS[kind].account))).toBe(1))
}

describe('還沒讀完', () => {
  const sides: [string, boolean, boolean][] = [['兩邊都沒回', true, true], ['只有這一份沒回', true, false]]
  it.each(GUARDED.flatMap((k) => sides.map((s) => [OPS[k].title, s[0], k, s[1], s[2]] as const)))(
    '%s（%s）：不能送', async (_, __, kind, one, list) => {
      const w = await page()
      if (one) held(w, 'GET', ONE, oneNow(w))
      if (list) held(w, 'GET', READERS, readersNow(w))
      await openDialog(kind)
      await cannotSend(w, kind)
    })

  it.each(['share', 'reshare'] as Kind[])('%s：只有帳號清單沒回也不能送', async (kind) => {
    const w = await page()
    held(w, 'GET', READERS, readersNow(w))
    await openDialog(kind)
    await cannotSend(w, kind)
  })

  it('收回可以送（讓人停止讀取不該等）', async () => {
    const w = await page()
    held(w, 'GET', ONE, oneNow(w))
    held(w, 'GET', READERS, readersNow(w))
    await openDialog('unshare')
    await canSend(w, 'unshare')
    await noDialog()
  })

  it.each([
    ['還在讀', false],
    ['讀不到', true],
  ])('放給一個帳號%s時，人數用頁面上的「現在會給」', async (_, failed) => {
    const w = await page()
    if (failed) w.on('GET', READERS, offline)
    else held(w, 'GET', READERS, readersNow(w))
    held(w, 'GET', ONE, oneNow(w))
    await openDialog('share')
    expect(dlgText()).toContain('1,187')
    expect(dlgText()).not.toContain('1,190')
  })
})

describe('讀到的狀態跟打開時不同', () => {
  it('放給一個帳號：用新的清單', async () => {
    const w = await page()
    w.readers = [reader('agency_a'), reader('new_partner')]
    await openDialog('share')
    await waitFor(() => expect(within(dlg()).queryByRole('radio', { name: /^new_partner/ })).not.toBeNull())
    expect(within(dlg()).queryByRole('radio', { name: /^callcenter_b/ })).toBeNull()
  })

  const changed: [string, (w: World) => void][] = [
    ['別人已經重新放過', (w) => w.patch({ readers: [share('agency_a'), share('gone_a')] })],
    ['帳號已撤銷', (w) => { w.readers = [reader('agency_a'), reader('callcenter_b'), reader('gone_a', 'REVOKED')] }],
    ['帳號不在了', (w) => { w.readers = [reader('agency_a'), reader('callcenter_b')] }],
  ]
  it.each(changed)('重新放（%s）：不能送，說明＋「關閉並更新」', async (_, change) => {
    const w = await page()
    change(w)
    await openDialog('reshare')
    await waitFor(() => expect(hasButton('關閉並更新', dlg())).toBe(true))
    expect(dlgText()).toMatch(/已經放給它|撤銷|不在/)
    await cannotSend(w, 'reshare')
  })

  it('移除：變成「可以讀」就不能送，說明狀態剛剛變了；關閉並更新後看到新狀態', async () => {
    const w = await page()
    w.patch({ readers: [share('agency_a'), share('gone_a')] })
    await openDialog('remove')
    await waitFor(() => expect(hasButton('關閉並更新', dlg())).toBe(true))
    expect(dlgText()).toContain('變了')
    expect(dlgText()).not.toContain('沒有人能')
    await cannotSend(w, 'remove')
    await inDlg('關閉並更新')
    await noDialog()
    await waitFor(() => expect(norm(rowOf('gone_a'))).toContain('可以讀'))
  })

  it('收回：照常可以送', async () => {
    const w = await page()
    w.patch({ readers: [share('agency_a', 'MISSING'), share('gone_a', 'MISSING')] })
    await openDialog('unshare')
    await canSend(w, 'unshare')
  })
})

describe('讀不到', () => {
  const fails: [string, () => Response | Promise<Response>, number][] = [
    ['500', () => problem(500, 'INTERNAL_ERROR'), 500],
    ['504', () => problem(504, 'GATEWAY_TIMEOUT'), 500],
    ['斷線', offline, 500],
    ['逾時', hang, 90_000],
  ]
  it.each(GUARDED.flatMap((k) => fails.map((f) => [OPS[k].title, f[0], k, f[1], f[2]] as const)))(
    '%s（%s）：說明＋「重新讀取」，不能送；重讀成功就能送', async (_, __, kind, make, wait) => {
      const w = await page()
      w.on('GET', ONE, make)
      await openDialog(kind)
      await advance(wait)
      await waitFor(() => expect(hasButton('重新讀取', dlg())).toBe(true))
      expect(dlgText()).toMatch(/讀不到|連不上/)
      await cannotSend(w, kind)
      w.off()
      await inDlg('重新讀取')
      await canSend(w, kind)
    })

  it.each(fails)('收回（%s）：照常可以送', async (_, make) => {
    const w = await page()
    w.on('GET', ONE, make)
    w.on('GET', READERS, make)
    await openDialog('unshare')
    await canSend(w, 'unshare')
  })
})

describe('打開時角色已經被改（403 FORBIDDEN）', () => {
  const sides: [string, string][] = [['這一份', ONE], ['帳號清單', READERS]]
  const rows = ALL.flatMap((k) => sides.filter((s) => k === 'share' || k === 'reshare' || s[1] === ONE).map((s) => [OPS[k].title, s[0], k, s[1]] as const))
  it.each(rows)('%s（%s 403）：寫角色變了、該找誰；沒有「重新讀取」，不能送', async (_, __, kind, path) => {
    const w = await page()
    w.on('GET', path, () => problem(403, 'FORBIDDEN'))
    await openDialog(kind)
    await waitFor(() => expect(dlgText()).toContain('角色'))
    expect(dlgText()).toContain('管理員')
    expect(dlgText()).not.toContain('暫時')
    expect(hasButton(/重新讀取|重試/, dlg())).toBe(false)
    await cannotSend(w, kind)
    expect(screen.getByRole('heading', { level: 1, name: SEG })).toBeTruthy()
    expect(window.location.pathname).toBe(PAGE)
  })
})

describe('打開時名單不在了或到期', () => {
  const cases: [string, (w: World) => void, RegExp][] = [
    ['404', (w) => { w.exports = [] }, /現在不能用|找不到/],
    ['EXPIRED', (w) => w.patch({ status: 'EXPIRED', csv_available: false, readers: [] }), /到期/],
  ]
  it.each(ALL.flatMap((k) => cases.map((c) => [OPS[k].title, c[0], k, c[1], c[2]] as const)))(
    '%s（%s）：說明＋「關閉並更新」', async (_, __, kind, change, reason) => {
      const w = await page()
      change(w)
      await openDialog(kind)
      await waitFor(() => expect(hasButton('關閉並更新', dlg())).toBe(true))
      expect(dlgText()).toMatch(reason)
      expect(hasButton('重新讀取', dlg())).toBe(false)
      await cannotSend(w, kind)
      await inDlg('關閉並更新')
      await noDialog()
      await waitFor(() => expect(hasButton(/放給一個帳號|收回 |重新放給 /)).toBe(false))
    })
})

const e401 = () => problem(401, 'UNAUTHENTICATED')
async function atLogin() {
  await waitFor(() => expect(window.location.pathname).toBe('/login'))
  expect(new URLSearchParams(window.location.search).get('next')).toBe(PAGE)
}
/** 留在原頁，給「重新登入」，按了才走 */
async function offersLogin(w: World) {
  await advance(2000)
  expect(window.location.pathname).toBe(PAGE)
  const b = await screen.findByRole('button', { name: '重新登入' })
  // session 真的過期：之後的讀取也都是 401
  w.api.me = null
  w.on('GET', ONE, e401)
  w.on('GET', READERS, e401)
  await user().click(b)
  await atLogin()
}

describe('401：這個對話框還沒送過任何東西', () => {
  it.each(ALL)('%s：打開時 401 → 既有的登入處理', async (kind) => {
    const w = await page()
    w.api.me = null
    w.on('GET', ONE, e401)
    w.on('GET', READERS, e401)
    await press(OPS[kind].open)
    await atLogin()
  })

  it.each(ALL)('%s：第一次送出就 401 → 既有的登入處理', async (kind) => {
    const w = await page()
    await openDialog(kind)
    await choose(kind)
    await enabled(OPS[kind].send)
    w.api.me = null
    w.on(OPS[kind].method, url(OPS[kind].account), e401)
    await inDlg(OPS[kind].send)
    await atLogin()
  })
})

describe('401：已經送過', () => {
  it.each(ALL)('%s：不確定後再按遇到 401 → 留在原頁，給「重新登入」', async (kind) => {
    const w = await page()
    await openDialog(kind)
    await choose(kind)
    await enabled(OPS[kind].send)
    w.on(OPS[kind].method, url(OPS[kind].account), offline)
    await inDlg(OPS[kind].send)
    await waitFor(() => expect(dlgText()).toContain('不確定有沒有'))
    w.on(OPS[kind].method, url(OPS[kind].account), e401)
    await inDlg('再試一次')
    await offersLogin(w)
  })

  const after: [Kind, string, boolean][] = (['share', 'reshare'] as Kind[]).flatMap((k) =>
    [READERS, ONE].flatMap((p) => [[k, p, false], [k, p, true]] as [Kind, string, boolean][]))
  it.each(after)('%s：帳號找不到後重讀 %s 遇到 401（之前不確定過＝%s）→ 留在原頁', async (kind, path, unsure) => {
    const w = await page()
    await openDialog(kind)
    await choose(kind)
    await enabled(OPS[kind].send)
    const at = url(OPS[kind].account)
    if (unsure) {
      w.on('PUT', at, offline)
      await inDlg(OPS[kind].send)
      await waitFor(() => expect(dlgText()).toContain('不確定有沒有'))
    }
    w.on('PUT', at, () => {
      w.on('GET', path, e401)
      return problem(404, 'OUTBOUND_READER_NOT_FOUND')
    })
    await inDlg(unsure ? '再試一次' : OPS[kind].send)
    await offersLogin(w)
  })
})

describe('送出後帳號找不到或剛撤銷', () => {
  const codes: [string, number, (w: World, name: string) => void][] = [
    ['OUTBOUND_READER_NOT_FOUND', 404, (w, name) => { w.readers = w.readers.filter((r) => r.name !== name) }],
    ['OUTBOUND_READER_REVOKED', 409, (w, name) => { w.readers = w.readers.map((r) => (r.name === name ? reader(name, 'REVOKED') : r)) }],
  ]
  const rows = (['share', 'reshare'] as Kind[]).flatMap((k) => codes.map((c) => [OPS[k].title, c[0], k, c[1], c[2]] as const))

  async function blocked(kind: Kind, code: string, http: number, change: (w: World, name: string) => void) {
    const w = await page()
    await openDialog(kind)
    await choose(kind)
    await enabled(OPS[kind].send)
    const name = OPS[kind].account
    let one!: ReturnType<typeof held>
    let list!: ReturnType<typeof held>
    w.on('PUT', url(name), () => {
      change(w, name)
      one = held(w, 'GET', ONE, oneNow(w))
      list = held(w, 'GET', READERS, readersNow(w))
      return problem(http, code)
    })
    await inDlg(OPS[kind].send)
    await advance(1000)
    return { w, one, list, name }
  }

  it.each(rows)('%s（%s）：重讀兩邊；讀回來之前鎖住、不寫「清單已經更新」', async (_, code, kind, http, change) => {
    const { w, one, list, name } = await blocked(kind, code, http, change)
    expect(one.sent()).toBe(1)
    expect(list.sent()).toBe(1)
    expect(body()).not.toContain('清單已經更新')
    expect(radios().filter((r) => !r.disabled)).toHaveLength(0)
    const b = within(dlg()).queryByRole('button', { name: OPS[kind].send })
    if (b) expect(off(b)).toBe(true)
    await one.release()
    await list.release()
    await waitFor(() => expect(dlgText()).toContain('沒有放成'))
    expect(w.count('PUT', url(name))).toBe(1)
    if (kind === 'reshare') {
      const again = within(dlg()).queryByRole('button', { name: '重新放' })
      if (again) expect(off(again)).toBe(true)
    } else {
      expect(off(button('放給這個帳號', dlg()))).toBe(true)
    }
  })

  it.each(rows)('%s（%s）而且重讀失敗：說明＋「重新讀取」，不能送', async (_, code, kind, http, change) => {
    const { w, one, list } = await blocked(kind, code, http, change)
    await one.release(offline)
    await list.release(offline)
    await waitFor(() => expect(hasButton('重新讀取', dlg())).toBe(true))
    expect(body()).not.toContain('清單已經更新')
    expect(radios().filter((r) => !r.disabled)).toHaveLength(0)
    const b = within(dlg()).queryByRole('button', { name: OPS[kind].send })
    if (b) expect(off(b)).toBe(true)
    const reads = w.count('GET', ONE)
    w.on('GET', ONE, () => json({ export: w.get(), suppressed_since: 3 }))
    await inDlg('重新讀取')
    await waitFor(() => expect(w.count('GET', ONE)).toBeGreaterThan(reads))
  })
})

const e403 = () => problem(403, 'FORBIDDEN')

describe('收回送出之後，打開時送出的舊讀取才回 401／403（G1）：留在原頁', () => {
  const late: [string, () => Response][] = [['401', e401], ['403', e403]]
  it.each(late)('甲：DELETE 結果不明之後回 %s', async (code, make) => {
    const w = await page()
    const old = held(w, 'GET', ONE, oneNow(w))
    await openDialog('unshare')
    w.on('DELETE', url('agency_a'), offline)
    await inDlg('收回')
    await waitFor(() => expect(dlgText()).toContain('不確定有沒有收回'))
    await old.release(make)
    await advance(1000)
    expect(window.location.pathname).toBe(PAGE)
    expect(screen.getByRole('heading', { level: 1, name: SEG })).toBeTruthy()
    expect(screen.queryByRole('dialog'), `${code} 之後對話框還要在`).not.toBeNull()
    expect(dlgText()).toContain('不確定有沒有收回')
  })

  it.each(late)('乙：DELETE 還沒回就回 %s', async (_, make) => {
    const w = await page()
    const old = held(w, 'GET', ONE, oneNow(w))
    await openDialog('unshare')
    const write = held(w, 'DELETE', url('agency_a'))
    await inDlg('收回')
    await old.release(make)
    await advance(1000)
    expect(window.location.pathname).toBe(PAGE)
    expect(screen.getByRole('heading', { level: 1, name: SEG })).toBeTruthy()
    expect(screen.queryByRole('dialog')).not.toBeNull()
    await write.release(offline)
    await waitFor(() => expect(dlgText()).toContain('不確定有沒有收回'))
  })
})

describe('重新放被擋後，重讀讀到名單到期或 404（G3）', () => {
  const cases: [string, () => Response, RegExp][] = [
    ['到期', () => json({ export: expired({ readers: [] }), suppressed_since: null }), /到期/],
    ['404', () => problem(404, 'EXPORT_NOT_FOUND'), /現在不能用|找不到這份/],
  ]
  it.each(cases)('%s：寫明原因，給「關閉並更新」', async (_, make, reason) => {
    const w = await page()
    await openDialog('reshare')
    w.on('PUT', url('gone_a'), () => {
      w.on('GET', ONE, make)
      return problem(404, 'OUTBOUND_READER_NOT_FOUND')
    })
    await enabled('重新放')
    await inDlg('重新放')
    await waitFor(() => expect(hasButton('關閉並更新', dlg())).toBe(true))
    expect(dlgText()).toMatch(reason)
    expect(hasButton('重新放', dlg()) && !off(button('重新放', dlg()))).toBe(false)
  })
})

describe('讀不到的是哪一個，照實寫', () => {
  it.each(['share', 'reshare'] as Kind[])('%s：只有單筆失敗，不寫讀不到帳號清單', async (kind) => {
    const w = await page()
    w.on('GET', ONE, () => problem(500, 'INTERNAL_ERROR'))
    await openDialog(kind)
    await waitFor(() => expect(hasButton('重新讀取', dlg())).toBe(true))
    expect(dlgText()).toContain('讀不到這份名單')
    expect(dlgText()).not.toContain('讀不到帳號清單')
  })

  it.each(['share', 'reshare'] as Kind[])('%s：只有帳號清單失敗，寫讀不到帳號清單', async (kind) => {
    const w = await page()
    w.on('GET', READERS, () => problem(500, 'INTERNAL_ERROR'))
    await openDialog(kind)
    await waitFor(() => expect(hasButton('重新讀取', dlg())).toBe(true))
    expect(dlgText()).toContain('讀不到帳號清單')
  })
})

describe('對話框內容換掉，焦點不掉出去', () => {
  const inside = () => waitFor(() => {
    expect(document.activeElement).not.toBe(document.body)
    expect(dlg().contains(document.activeElement), `焦點在 ${document.activeElement?.tagName}`).toBe(true)
  })

  const rereads: [string, () => Response | Promise<Response>, RegExp][] = [
    ['斷線', offline, /重新讀取/],
    ['403', e403, /關閉/],
    ['401', e401, /重新登入/],
  ]
  it.each((['share', 'reshare'] as Kind[]).flatMap((k) => rereads.map((r) => [OPS[k].title, r[0], k, r[1], r[2]] as const)))(
    '%s：帳號找不到後重讀%s（讀取中先顯示，再換按鈕）', async (_, __, kind, make, next) => {
      const w = await page()
      await openDialog(kind)
      await choose(kind)
      await enabled(OPS[kind].send)
      let one!: ReturnType<typeof held>
      let list!: ReturnType<typeof held>
      w.on('PUT', url(OPS[kind].account), () => {
        one = held(w, 'GET', ONE, oneNow(w))
        list = held(w, 'GET', READERS, readersNow(w))
        return problem(404, 'OUTBOUND_READER_NOT_FOUND')
      })
      await inDlg(OPS[kind].send)
      await advance(500)
      await inside()
      await one.release(make)
      await list.release(make)
      await waitFor(() => expect(hasButton(next, dlg())).toBe(true))
      await inside()
    })

  it.each(['share', 'reshare'] as Kind[])('%s：重新讀取又失敗再成功', async (kind) => {
    const w = await page()
    w.on('GET', ONE, offline)
    await openDialog(kind)
    await inDlg('重新讀取')
    await waitFor(() => expect(hasButton('重新讀取', dlg())).toBe(true))
    await inside()
    w.off()
    await inDlg('重新讀取')
    await waitFor(() => expect(hasButton('重新讀取', dlg())).toBe(false))
    await inside()
  })

  it('找不到帳號後沒有帳號可選：焦點在「關閉」', async () => {
    const w = await page()
    await openDialog('share')
    await choose('share')
    await enabled('放給這個帳號')
    w.on('PUT', url('callcenter_b'), () => {
      w.readers = [reader('agency_a')]
      return problem(404, 'OUTBOUND_READER_NOT_FOUND')
    })
    await inDlg('放給這個帳號')
    await waitFor(() => expect(hasButton('關閉', dlg())).toBe(true))
    await waitFor(() => expect(document.activeElement).toBe(button('關閉', dlg())))
  })
})
