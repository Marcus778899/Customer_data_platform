// @vitest-environment jsdom
/** 到期時使用者正在做什麼（窮舉表在 read.test.tsx 開頭，代號 D）。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  CSV_SAY, LIST_SAY, MIN, ONE, PAGE, SEC, T, advance, asAnswerLands, click, csvAt, csvGone, download, exp, h1, held, iso, json,
  listAt, listGone, norm, offline, oneNow, outbound, preparing, problem, reader, reads, resetAll, said, screen, seesCsvExpired,
  seesListExpired, serve, share, start, until, visibility, within, type World,
} from './clock'

afterEach(resetAll)

const PUT = `${ONE}/readers/callcenter_b`
const dialogText = () => norm(screen.getByRole('dialog'))
const noDialog = () => expect(screen.queryByRole('dialog')).toBeNull()
const e401 = () => problem(401, 'UNAUTHENTICATED')
const e403 = () => problem(403, 'FORBIDDEN')
const stays = () => {
  expect(window.location.pathname).toBe(PAGE)
  expect(h1()).toBeTruthy()
  expect(document.body.textContent).not.toContain('你沒有權限使用這個功能')
}

const both = () => ({ readers: [reader('agency_a'), reader('callcenter_b')] })
async function openShare() {
  const opener = screen.getByRole('button', { name: /放給一個帳號/ })
  // 真的瀏覽器按按鈕會有焦點；fireEvent 不會，要自己放
  opener.focus()
  await click(opener)
  await advance(500)
  await click(within(screen.getByRole('dialog')).getByRole('radio', { name: /^callcenter_b/ }))
}
const send = () => click(within(screen.getByRole('dialog')).getByRole('button', { name: '放給這個帳號' }))
const inDlg = (name: string) => click(within(screen.getByRole('dialog')).getByRole('button', { name }))

describe('開著放／收回對話框', () => {
  it('放的對話框，CSV 到期：照讀、對話框不關、照樣放得出去', async () => {
    const w = await start({ exports: [csvAt(T)], ...both() })
    await openShare()
    const at = serve(w)
    csvGone(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    expect(dialogText()).toContain('把名單放到出件區？')
    seesCsvExpired()
    expect(said()).toContain(CSV_SAY)
    await send()
    await advance(500)
    noDialog()
    expect(document.body.textContent).toContain('callcenter_b 現在讀得到這份名單了。')
  })

  it('放的對話框，名單到期：照讀、對話框不關；按下去被擋，寫「剛剛到期」', async () => {
    const w = await start({ exports: [listAt(T)], ...both() })
    await openShare()
    const at = serve(w)
    listGone(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    seesListExpired()
    expect(said()).toContain(LIST_SAY)
    await send()
    await advance(500)
    expect(dialogText()).toContain('沒有放成，這份名單剛剛到期，內容不能再讀。需要的話再匯出一次。')
    await inDlg('關閉並更新')
    await advance(500)
    noDialog()
    expect(document.activeElement).toBe(outbound())
  })

  it('收回的對話框，名單到期：照讀、對話框不關；取消後焦點到出件區標題', async () => {
    const w = await start({ exports: [listAt(T, { readers: [share('agency_a')] })] })
    const opener = screen.getByRole('button', { name: '收回 agency_a 的這份名單' })
    opener.focus()
    await click(opener)
    await advance(500)
    const at = serve(w)
    listGone(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    expect(dialogText()).toContain('收回 agency_a 的這份名單？')
    seesListExpired()
    await inDlg('取消')
    await advance(500)
    noDialog()
    expect(document.activeElement).toBe(outbound())
  })
})

describe('正在送出', () => {
  async function sending(exports = [csvAt(T)]) {
    const w = await start({ exports, ...both() })
    await openShare()
    await until(T - 5 * SEC)
    const write = held(w, 'PUT', PUT)
    await send()
    expect(write.sent()).toBe(1)
    return { w, write }
  }

  it('CSV 到期：照讀，對話框不關、仍在送出；放成之後照常收尾', async () => {
    const { w, write } = await sending()
    const at = serve(w)
    csvGone(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    seesCsvExpired()
    expect(screen.getByRole('dialog')).toBeTruthy()
    await write.release(() => {
      w.patch({ readers: [share('callcenter_b')] })
      return json(w.get())
    })
    await advance(500)
    noDialog()
    expect(document.body.textContent).toContain('callcenter_b 現在讀得到這份名單了。')
  })

  it('名單到期：照讀；後端擋下後寫「剛剛到期」', async () => {
    const { w, write } = await sending([listAt(T)])
    listGone(w)
    await until(T + 2 * SEC)
    seesListExpired()
    await write.release(() => problem(409, 'EXPORT_EXPIRED'))
    await advance(500)
    expect(dialogText()).toContain('這份名單剛剛到期')
  })

  it.each([['401', e401], ['403', e403]])('自動重讀回 %s：照舊留在原頁', async (_, make) => {
    const { w, write } = await sending()
    const at = serve(w, make)
    await until(T + 3 * SEC)
    expect(at).toHaveLength(1)
    stays()
    expect(screen.getByRole('dialog')).toBeTruthy()
    await write.release(offline)
    await advance(500)
    expect(dialogText()).toContain('不確定有沒有放成')
  })
})

describe('沒送過東西時自動重讀回 401／403：照既有規則整頁換掉', () => {
  it.each([['沒開對話框', false], ['開著對話框', true]])('401（%s）：去登入頁', async (_, dialog) => {
    const w = await start({ exports: [csvAt(T)], ...both() })
    if (dialog) await openShare()
    w.api.me = null
    const at = serve(w, e401)
    await until(T + 3 * SEC)
    expect(at).toHaveLength(1)
    expect(window.location.pathname).toBe('/login')
    expect(new URLSearchParams(window.location.search).get('next')).toBe(PAGE)
  })

  it.each([['沒開對話框', false], ['開著對話框', true]])('403（%s）：整頁無權限', async (_, dialog) => {
    const w = await start({ exports: [csvAt(T)], ...both() })
    if (dialog) await openShare()
    const at = serve(w, e403)
    await until(T + 3 * SEC)
    expect(at).toHaveLength(1)
    expect(screen.getByRole('heading', { name: '你沒有權限使用這個功能' })).toBeTruthy()
  })
})

/** 送出斷線、取消後重讀也斷線：頁面上是「不確定」那張卡 */
async function doubtCard(w: World) {
  await openShare()
  w.on('PUT', PUT, offline)
  await send()
  await advance(500)
  w.on('GET', ONE, offline)
  await inDlg('取消')
  await advance(500)
  noDialog()
  expect(document.body.textContent).toContain('還不確定 callcenter_b 讀不讀得到這份名單。')
  w.off()
}
const retry = () => click(screen.getByRole('button', { name: '重試' }))

describe('不確定有沒有放進去：不自動讀', () => {
  it.each([['CSV', () => csvAt(T)], ['名單', () => listAt(T)]])('%s 到期（對話框還開著）：不讀', async (_, make) => {
    const w = await start({ exports: [make()], ...both() })
    await openShare()
    w.on('PUT', PUT, offline)
    await send()
    await advance(500)
    const n = reads(w)
    await until(T + 5 * MIN)
    expect(reads(w)).toBe(n)
    expect(dialogText()).toContain('不確定有沒有放成')
  })

  it.each([['CSV', () => csvAt(T), csvGone], ['名單', () => listAt(T), listGone]])(
    '%s 到期（頁面上的卡）：不讀，切分頁回來也不讀，那句話還在', async (_, make, gone) => {
      const w = await start({ exports: [make()], ...both() })
      await doubtCard(w)
      const n = reads(w)
      gone(w)
      await until(T + 2 * MIN)
      await visibility('hidden')
      await advance(MIN)
      await visibility('visible')
      await advance(MIN)
      expect(reads(w)).toBe(n)
      expect(document.body.textContent).toContain('還不確定 callcenter_b 讀不讀得到這份名單。')
    })

  it.each([
    ['CSV', () => csvAt(T), csvGone, seesCsvExpired, CSV_SAY],
    ['名單', () => listAt(T), listGone, seesListExpired, LIST_SAY],
  ])('%s：到期後按「重試」讀到已到期，換畫面、唸出來', async (_, make, gone, sees, say) => {
    const w = await start({ exports: [make()], ...both() })
    await doubtCard(w)
    gone(w)
    await until(T + 2 * MIN)
    await retry()
    await advance(500)
    sees()
    expect(said()).toContain(say)
  })

  it('到期前「重試」解除了：時間到照讀', async () => {
    const w = await start({ exports: [csvAt(T)], ...both() })
    await doubtCard(w)
    await retry()
    await advance(500)
    const at = serve(w)
    csvGone(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    seesCsvExpired()
  })

  it('到期後解除、後端還說可以用：接著自動讀', async () => {
    const w = await start({ exports: [csvAt(T)], ...both() })
    await doubtCard(w)
    await until(T + 2 * MIN)
    await retry()
    await advance(500)
    const at = serve(w)
    csvGone(w)
    await advance(28 * SEC)
    expect(at).toHaveLength(0)
    await advance(3 * SEC)
    expect(at).toHaveLength(1)
    seesCsvExpired()
  })

  it('到期後用「再試一次」放成、那句話收掉：接著自動讀', async () => {
    const w = await start({ exports: [csvAt(T)], ...both() })
    await openShare()
    w.on('PUT', PUT, offline)
    await send()
    await until(T + 2 * MIN)
    w.off()
    // 放成的回應還說 CSV 可以用（兩邊時鐘差一點），之後的讀取才說過期
    const at = serve(w, () => {
      csvGone(w)
      return json({ export: w.get(), suppressed_since: 3 })
    })
    await inDlg('再試一次')
    await advance(31 * SEC)
    noDialog()
    expect(at.length).toBeGreaterThanOrEqual(1)
    seesCsvExpired()
  })

  it('自動重讀還沒回來時變成不確定：晚到的結果不收掉那句話', async () => {
    const w = await start({ exports: [csvAt(T)], ...both() })
    await openShare()
    const auto = held(w, 'GET', ONE, oneNow(w))
    await until(T + 2 * SEC)
    expect(auto.sent()).toBe(1)
    w.on('PUT', PUT, offline)
    await send()
    await advance(500)
    await auto.release()
    expect(dialogText()).toContain('不確定有沒有放成')
    expect(document.body.textContent).toContain('還不確定 callcenter_b 讀不讀得到這份名單。')
  })
})

describe('按鈕正寫著「準備下載…」時到期', () => {
  async function pressAt(exports = [csvAt(T)]) {
    const w = await start({ exports })
    await until(T - 3 * SEC)
    download().focus()
    return w
  }
  const after = async () => advance(20 * SEC)

  it('CSV：下載照走，結束後才變灰；焦點不動', async () => {
    const w = await pressAt()
    const button = download()
    w.onDownload = () => { setTimeout(() => w.record(), 6 * SEC) }
    await click(button)
    expect(w.downloads).toHaveLength(1)
    csvGone(w)
    await until(T + 2 * SEC)
    expect(download().textContent).toBe('準備下載…')
    expect(document.body.textContent).toContain('CSV 已過期')
    expect(said()).toContain(CSV_SAY)
    await after()
    expect(document.body.textContent).toContain('已經開始下載。')
    expect(download()).toBe(button)
    expect(button.textContent).toBe('下載 CSV')
    seesCsvExpired()
    expect(document.activeElement).toBe(button)
    expect(w.downloads).toHaveLength(1)
  })

  it('CSV：按下時的確認還沒回來就到期，確認的結果是可以下載：照樣交給瀏覽器', async () => {
    const w = await pressAt()
    const probe = held(w, 'GET', ONE, oneNow(w))
    await click(download())
    csvGone(w)
    const at = serve(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    expect(download().textContent).toBe('準備下載…')
    await probe.release()
    expect(w.downloads).toHaveLength(1)
  })

  it('名單：焦點到出件區標題，下載結果的提示照樣出現', async () => {
    const soon = exp({ csv_expires_at: iso(T), expires_at: iso(T) })
    const w = await pressAt([soon])
    w.onDownload = () => { setTimeout(() => w.record(), 6 * SEC) }
    await click(download())
    expect(w.downloads).toHaveLength(1)
    listGone(w)
    await until(T + 2 * SEC)
    seesListExpired()
    expect(document.activeElement).toBe(outbound())
    await after()
    expect(document.body.textContent).toContain('已經開始下載。')
  })
})

describe('手動重讀還沒回來時到期', () => {
  async function manual() {
    const w = await start({ exports: [csvAt(T)], suppressedSince: null })
    await until(T - 5 * SEC)
    const read = held(w, 'GET', ONE, oneNow(w))
    await click(screen.getByRole('button', { name: '再算一次' }))
    expect(read.sent()).toBe(1)
    return { w, read }
  }

  it('不自動讀；手動那次回來仍可用，再接著排', async () => {
    const { w, read } = await manual()
    const n = reads(w)
    await until(T + 20 * SEC)
    expect(reads(w)).toBe(n)
    await read.release()
    const at = serve(w)
    csvGone(w)
    await advance(29 * SEC)
    expect(at).toHaveLength(0)
    await advance(2 * SEC)
    expect(at).toHaveLength(1)
    seesCsvExpired()
  })

  it('手動那次讀到已過期：換畫面，不再讀', async () => {
    const { w, read } = await manual()
    await until(T + 20 * SEC)
    csvGone(w)
    await read.release(oneNow(w))
    const n = reads(w)
    seesCsvExpired()
    expect(said()).toContain(CSV_SAY)
    await until(T + 5 * MIN)
    expect(reads(w)).toBe(n)
  })

  it('手動那次失敗：寫手動重讀失敗，之後仍接著自動讀', async () => {
    const { w, read } = await manual()
    await until(T + 20 * SEC)
    await read.release(offline)
    expect(document.body.textContent).toContain('沒有更新到，這裡是先前讀到的內容。')
    const at = serve(w)
    csvGone(w)
    await advance(29 * SEC)
    expect(at).toHaveLength(0)
    await advance(2 * SEC)
    expect(at).toHaveLength(1)
    seesCsvExpired()
  })

  it('自動那次還沒回來時按手動重讀，自動那次失敗：不寫成手動重讀失敗', async () => {
    const w = await start({ exports: [csvAt(T)], suppressedSince: null })
    const auto = held(w, 'GET', ONE)
    await until(T + 2 * SEC)
    expect(auto.sent()).toBe(1)
    const read = held(w, 'GET', ONE, oneNow(w))
    await click(screen.getByRole('button', { name: '再算一次' }))
    expect(read.sent()).toBe(1)
    await auto.release(offline)
    expect(document.body.textContent).not.toContain('沒有更新到')
    expect(screen.getByRole('button', { name: '重新計算中…' })).toBeTruthy()
    await read.release()
    expect(document.body.textContent).not.toContain('沒有更新到')
  })
})

describe('手動重讀不算次數', () => {
  const recount = () => click(screen.getByRole('button', { name: '再算一次' }))

  it('到期前手動讀過一次：到期後自動讀仍有 4 次', async () => {
    const w = await start({ exports: [csvAt(T)], suppressedSince: null })
    const at = serve(w)
    await until(T - 40 * SEC)
    await recount()
    expect(at).toHaveLength(1)
    await until(T + 10 * MIN)
    expect(at).toHaveLength(5)
  })

  it('重試中手動讀一次：自動讀仍有 4 次，下一次在手動那次結束 30 秒後', async () => {
    const w = await start({ exports: [csvAt(T)], suppressedSince: null })
    const at = serve(w)
    await until(T + 10 * SEC)
    expect(at).toHaveLength(1)
    await recount()
    expect(at).toHaveLength(2)
    await until(T + 10 * MIN)
    expect(at).toHaveLength(5)
    expect(at[2] - at[1]).toBeGreaterThanOrEqual(30 * SEC)
    expect(at[2] - at[1]).toBeLessThanOrEqual(31 * SEC)
  })
})

describe('自動重讀回 404：換成「找不到這份名單」', () => {
  const gone = () => problem(404, 'EXPORT_NOT_FOUND')
  const seesNotFound = () => {
    expect(h1().textContent).toBe('找不到這份名單')
    expect(document.body.textContent).toContain('網址可能打錯了。匯出紀錄不會刪除，從清單可以找到。')
    expect(screen.getByRole('link', { name: '看匯出紀錄' }).getAttribute('href')).toBe('/exports')
    expect(document.activeElement).toBe(h1())
    expect(screen.queryByRole('button', { name: /下載 CSV|放給一個帳號/ })).toBeNull()
  }

  it.each([
    ['到期後第一次', 1],
    ['重試中', 2],
  ])('%s', async (_, n) => {
    const w = await start({ exports: [csvAt(T)] })
    const at = serve(w, (i) => (i === n ? gone() : json({ export: w.get(), suppressed_since: 3 })))
    await until(T + 40 * SEC)
    expect(at).toHaveLength(n)
    seesNotFound()
    await until(T + 5 * MIN)
    expect(at).toHaveLength(n)
  })
})

describe('製作中做好之後', () => {
  it('照樣排到期重讀', async () => {
    const w = await start({ exports: [preparing()], events: [] })
    w.patch(csvAt(T))
    await advance(4 * SEC)
    const at = serve(w)
    csvGone(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    seesCsvExpired()
  })
})

describe('回應剛到、畫面還沒更新完', () => {
  async function pendingExpiry(openDialog: boolean) {
    const w = await start({ exports: [listAt(T)], ...both() })
    if (openDialog) await openShare()
    let answer!: (r: Response) => void
    let sent = 0
    w.on('GET', ONE, () => {
      sent += 1
      return sent === 1 ? new Promise<Response>((r) => { answer = r }) : json({ export: w.get(), suppressed_since: null })
    })
    await until(T + 2 * SEC)
    expect(sent, '到期要自動讀').toBe(1)
    listGone(w)
    return { w, release: () => answer(json({ export: w.get(), suppressed_since: null })) }
  }
  const esc = () =>
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  const flip = (v: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
    document.dispatchEvent(new Event('visibilitychange'))
  }

  it('按 Esc：對話框關掉、不另外確認，停在已到期、焦點到出件區標題', async () => {
    const { w, release } = await pendingExpiry(true)
    const n = reads(w)
    await asAnswerLands(release, esc, /已經沒有帳號讀得到/)
    await advance(SEC)
    noDialog()
    seesListExpired()
    expect(reads(w)).toBe(n)
    expect(document.activeElement).toBe(outbound())
  })

  it('切到別的分頁再回來：不多讀，照樣換、唸出來', async () => {
    const { w, release } = await pendingExpiry(false)
    const n = reads(w)
    await asAnswerLands(release, () => { flip('hidden'); flip('visible') })
    await advance(5 * SEC)
    expect(reads(w)).toBe(n)
    seesListExpired()
    expect(said()).toContain(LIST_SAY)
  })

  it('CSV：回應說還可以用時切分頁，不多讀，30 秒後才再讀', async () => {
    const w = await start({ exports: [csvAt(T)] })
    let answer!: (r: Response) => void
    const at = serve(w, (n) => (n === 1 ? new Promise<Response>((r) => { answer = r }) : json({ export: w.get(), suppressed_since: 3 })))
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    await asAnswerLands(() => answer(json({ export: w.get(), suppressed_since: 3 })), () => { flip('hidden'); flip('visible') })
    await advance(20 * SEC)
    expect(at).toHaveLength(1)
    await advance(20 * SEC)
    expect(at).toHaveLength(2)
  })
})
