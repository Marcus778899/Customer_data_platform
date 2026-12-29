// @vitest-environment jsdom
/** 下載 CSV：export-ui.ruling.md §2 的組合表逐格（① 還沒交給瀏覽器、③ 看紀錄、④ 重做一次、「再看一次」）。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  CSV, EID, EID2, EVENTS, NOT_DOWNLOADED, ONE, PAGE, WANG, act, advance, body, button, ev, exp, hang, hasButton, later, off, offline,
  open, press, problem, ready, resetAll, screen, status, statuses, user, waitFor, within, type World,
} from './fixtures'

afterEach(resetAll)

type Setup = (w: World) => void
const err = (path: string, make: () => Response | Promise<Response>): Setup => (w) => w.on('GET', path, make)
const e500 = () => problem(500, 'INTERNAL_ERROR')
const e401 = () => problem(401, 'UNAUTHENTICATED')
const e403 = () => problem(403, 'FORBIDDEN')
const e404 = () => problem(404, 'EXPORT_NOT_FOUND')
const toExpired: Setup = (w) => w.patch({ status: 'EXPIRED', csv_available: false })
const toCsvExpired: Setup = (w) => w.patch({ csv_available: false })
const toPreparing: Setup = (w) => w.patch({ status: 'PREPARING', csv_available: false, counts: null })
const toFailed: Setup = (w) => w.patch({ status: 'FAILED', failure: 'PROCESSING_FAILED', csv_available: false, counts: null })

async function page(before?: Setup) {
  const w = open()
  await ready()
  before?.(w)
  return w
}
const csvButton = () => button(/下載 CSV|準備下載/)
const stays = () => expect(window.location.pathname).toBe(PAGE)
/** 按下載並交給瀏覽器；after = 交出去那一刻後端發生的事 */
async function handed(after?: Setup) {
  const w = await page()
  if (after) w.onDownload = () => after(w)
  await press('下載 CSV')
  await waitFor(() => expect(w.downloads).toHaveLength(1))
  return w
}
function neverSaysNot() {
  expect(body()).not.toMatch(NOT_DOWNLOADED)
  stays()
}

const A = {
  started: ['已經開始下載。', '這次已經留下一筆紀錄。'],
  waiting: ['還沒看到下載開始。', '沒有檔案的話，再按一次「下載 CSV」。'],
  A1: ['還沒看到下載開始，現在讀不到下載紀錄。', '檔案可能已經在下載，請先看瀏覽器的下載清單。', '真的沒有檔案，再按一次「下載 CSV」。'],
  A2: ['還沒看到下載開始，登入已經過期。', '檔案可能已經在下載，請先看瀏覽器的下載清單。', '重新登入後，「誰做過什麼」會列出這次有沒有下載。'],
  A3: ['還沒看到下載開始，你的角色已經不能看匯出紀錄。', '檔案可能已經在下載，請先看瀏覽器的下載清單。', '要查紀錄或重新下載，請找管理員。'],
  A4csv: ['還沒看到下載開始，CSV 剛剛過期了。', '檔案可能已經在下載，請先看瀏覽器的下載清單。', '真的沒有檔案，就再匯出一次；名單還在，仍然可以放到出件區。'],
  A4gone: ['還沒看到下載開始，這份名單已經到期。', '檔案可能已經在下載，請先看瀏覽器的下載清單。', '真的沒有檔案，就再匯出一次。'],
}
const BUTTON: Record<keyof typeof A, string> = {
  started: '關閉', waiting: '關閉', A1: '再看一次', A2: '重新登入', A3: '關閉', A4csv: '關閉', A4gone: '關閉',
}
async function notice(kind: keyof typeof A) {
  const box = await status(A[kind][0])
  for (const line of A[kind]) expect(box.textContent?.replace(/\s+/g, ' ')).toContain(line)
  expect(within(box).getByRole('button', { name: BUTTON[kind] })).toBeTruthy()
  if (kind === 'A4gone') expect(box.textContent).not.toContain('出件區')
  return box
}

describe('正常流程', () => {
  it('① 重讀這一份與紀錄才交出去；看到自己新的下載紀錄才說已經開始，提示留到關閉', async () => {
    const w = await page()
    const before = { one: w.count('GET', ONE), ev: w.count('GET', EVENTS) }
    w.onDownload = () => {
      expect(w.count('GET', ONE)).toBeGreaterThan(before.one)
      expect(w.count('GET', EVENTS)).toBeGreaterThan(before.ev)
      setTimeout(() => w.record(), 4000)
    }
    await press('下載 CSV')
    await waitFor(() => expect(w.downloads).toHaveLength(1))
    expect(w.downloads[0].href).toBe(CSV)
    // 進行中：按鈕鎖住、寫「準備下載…」，還沒有結果
    await advance(2000)
    expect(off(button('準備下載…'))).toBe(true)
    expect(body()).not.toContain('已經開始下載')
    await advance(10_000)
    await notice('started')
    expect(off(button('下載 CSV'))).toBe(false)
    await advance(40_000)
    await notice('started')
    expect(w.count('GET', CSV)).toBe(0)
    stays()
    await press('關閉')
    expect(body()).not.toContain('已經開始下載')
  })

  it('一直沒有新紀錄：約 10 秒內重讀幾次、再看一次，寫「還沒看到下載開始」；已有的紀錄不算', async () => {
    const w = await page()
    let afterEv = 0
    let afterOne = 0
    w.onDownload = () => { afterEv = w.count('GET', EVENTS); afterOne = w.count('GET', ONE) }
    await press('下載 CSV')
    await waitFor(() => expect(w.downloads).toHaveLength(1))
    await advance(4000)
    expect(off(csvButton())).toBe(true)
    expect(body()).not.toContain('還沒看到下載開始')
    await advance(20_000)
    await notice('waiting')
    expect(w.count('GET', EVENTS) - afterEv).toBeGreaterThanOrEqual(2)
    expect(w.count('GET', ONE) - afterOne).toBeGreaterThanOrEqual(1)
    expect(w.downloads).toHaveLength(1)
    expect(off(button('下載 CSV'))).toBe(false)
    neverSaysNot()
    const reads = w.count('GET', EVENTS)
    await advance(30_000)
    expect(w.count('GET', EVENTS)).toBe(reads)
  })

  it.each([
    ['別人剛好同時下載', (w: World) => { w.record(WANG) }],
    ['自己的新紀錄但不是下載', (w: World) => { w.events[EID] = [ev('SHARED', { reader: 'agency_a' }), ...w.events[EID]] }],
  ])('%s：不算', async (_, after) => {
    await handed(after)
    await advance(25_000)
    await notice('waiting')
    expect(body()).not.toContain('已經開始下載')
  })

  it('連按兩下只交給瀏覽器一次', async () => {
    const w = await page()
    await user().dblClick(button('下載 CSV'))
    await advance(3000)
    expect(w.downloads).toHaveLength(1)
  })

  it('重讀這一份後端最多排隊與計算各等 10 秒：慢 21 秒回來仍照常下載', async () => {
    const w = await page((x) => x.on('GET', ONE, later(21_000, () => new Response(JSON.stringify({ export: x.get(), suppressed_since: 3 })))))
    await press('下載 CSV')
    await advance(24_000)
    expect(w.downloads).toHaveLength(1)
    expect(body()).not.toContain('這次沒有下載')
  })

  it('再按一次：上一次晚到的紀錄不算成這一次的', async () => {
    const w = await handed()
    await advance(25_000)
    await notice('waiting')
    w.record()
    await press('下載 CSV')
    await waitFor(() => expect(w.downloads).toHaveLength(2))
    // 下一次按下載，上一則提示就收掉
    expect(body()).not.toContain('還沒看到下載開始')
    await advance(25_000)
    await notice('waiting')
    expect(body()).not.toContain('已經開始下載')
  })
})

describe('① 還沒交給瀏覽器', () => {
  const rows: [string, Setup, string, string | null][] = [
    ['401（這一份）', err(ONE, e401), '這次沒有下載，登入已經過期', '重新登入'],
    ['401（紀錄）', err(EVENTS, e401), '這次沒有下載，登入已經過期', '重新登入'],
    ['403（這一份）', err(ONE, e403), '這次沒有下載，你的角色已經不能下載名單', null],
    ['403（紀錄）', err(EVENTS, e403), '這次沒有下載，你的角色已經不能下載名單', null],
    ['EXPIRED', toExpired, '這次沒有下載，這份名單已經到期', null],
    ['CSV 過期', toCsvExpired, '這次沒有下載，CSV 剛剛過期了', null],
    ['404', err(ONE, e404), '這次沒有下載，這份名單現在不能用', '更新畫面'],
    ['PREPARING', toPreparing, '這次沒有下載，這份名單現在不能用', '更新畫面'],
    ['FAILED', toFailed, '這次沒有下載，這份名單現在不能用', '更新畫面'],
  ]
  it.each(rows)('%s：這次沒有下載，不交給瀏覽器、留在原頁', async (_, setup, text, btn) => {
    const w = await page(setup)
    await press('下載 CSV')
    await advance(2000)
    await waitFor(() => expect(body()).toContain(text))
    if (btn) expect(hasButton(btn)).toBe(true)
    await advance(20_000)
    expect(w.downloads).toHaveLength(0)
    expect(body()).not.toContain('還沒看到下載開始')
    expect(body()).toContain(text)
    stays()
  })

  const retry: [string, string, () => Response | Promise<Response>, string, string | null][] = [
    ['500（這一份）', ONE, e500, '伺服器暫時無法回應，請稍後再試。', 'REQ-INTERNAL_ERROR'],
    ['500（紀錄）', EVENTS, e500, '伺服器暫時無法回應，請稍後再試。', 'REQ-INTERNAL_ERROR'],
    ['斷線（這一份）', ONE, offline, '連不上伺服器，請稍後再試。', null],
    ['斷線（紀錄）', EVENTS, offline, '連不上伺服器，請稍後再試。', null],
    ['逾時（這一份）', ONE, hang, '連不上伺服器，請稍後再試。', null],
    ['逾時（紀錄）', EVENTS, hang, '連不上伺服器，請稍後再試。', null],
  ]
  it.each(retry)('%s：這次沒有下載＋再試一次，從 ① 重來', async (_, path, make, text, requestId) => {
    const w = await page(err(path, make))
    await press('下載 CSV')
    await advance(make === hang ? 70_000 : 2000)
    await waitFor(() => expect(body()).toContain('這次沒有下載'))
    expect(body()).toContain(text)
    if (requestId) expect(body()).toContain(requestId)
    else expect(body()).not.toMatch(/請求(代碼|編號)/)
    expect(w.downloads).toHaveLength(0)
    w.off()
    await press('再試一次')
    await waitFor(() => expect(w.downloads).toHaveLength(1))
    expect(body()).not.toContain('這次沒有下載')
  })

  it('上一次結果不明又按一次而 ① 失敗：只說「這次」沒有下載，上一則不留著', async () => {
    const w = await handed()
    await advance(25_000)
    await notice('waiting')
    w.on('GET', ONE, e500)
    await press('下載 CSV')
    await waitFor(() => expect(body()).toContain('這次沒有下載'))
    expect(body()).not.toContain('還沒看到下載開始')
    expect(body()).not.toMatch(/(?<!這次)(?<!有)沒有下載/)
    expect(w.downloads).toHaveLength(1)
  })

  it('401 的「重新登入」帶回這一頁', async () => {
    const w = await page(err(ONE, e401))
    await press('下載 CSV')
    await screen.findByRole('button', { name: '重新登入' })
    w.api.me = null // session 真的過期了：之後的請求都是 401
    await press('重新登入')
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(new URLSearchParams(window.location.search).get('next')).toBe(PAGE)
  })
})

describe('③ 看下載紀錄', () => {
  it.each([
    ['401', e401, 'A2'],
    ['403', e403, 'A3'],
  ] as const)('%s：立刻停，直接寫原因', async (_, make, kind) => {
    let ev0 = 0
    let one0 = 0
    const w = await handed((x) => { ev0 = x.count('GET', EVENTS); one0 = x.count('GET', ONE); x.on('GET', EVENTS, make) })
    await advance(5000)
    await notice(kind)
    await advance(25_000)
    expect(w.count('GET', EVENTS) - ev0).toBe(1)
    expect(w.count('GET', ONE) - one0).toBe(0)
    await notice(kind)
    neverSaysNot()
  })

  const passing: [string, () => Response | Promise<Response>][] = [
    ['500', e500], ['504', () => problem(504, 'GATEWAY_TIMEOUT')], ['斷線', offline], ['逾時', hang], ['404', e404],
  ]
  it.each(passing)('%s 一次：不顯示，下一次讀到就說已經開始', async (_, make) => {
    await handed((w) => {
      let n = 0
      w.on('GET', EVENTS, () => {
        n += 1
        if (n === 1) return make()
        return new Response(JSON.stringify({ items: [ev('DOWNLOADED'), ...w.events[EID]], next_cursor: null }))
      })
    })
    await advance(1000)
    expect(body()).not.toContain('還沒看到下載開始')
    await advance(30_000)
    await notice('started')
    neverSaysNot()
  })

  it.each(passing)('%s 一直讀不到紀錄：④ 之後寫 A1', async (name, make) => {
    const w = await handed((x) => x.on('GET', EVENTS, make))
    await advance(90_000)
    const box = await notice('A1')
    if (name === '斷線' || name === '逾時') expect(box.textContent).not.toMatch(/請求(代碼|編號)/)
    else expect(box.textContent).toContain('REQ-')
    expect(w.downloads).toHaveLength(1)
    neverSaysNot()
  })
})

describe('④ 時間到了重做一次（紀錄沒有新的）', () => {
  const rows: [string, Setup, keyof typeof A][] = [
    ['401', err(ONE, e401), 'A2'],
    ['403', err(ONE, e403), 'A3'],
    ['500', err(ONE, e500), 'A1'],
    ['斷線', err(ONE, offline), 'A1'],
    ['逾時', err(ONE, hang), 'A1'],
    ['404', err(ONE, e404), 'A1'],
    ['PREPARING', toPreparing, 'A1'],
    ['FAILED', toFailed, 'A1'],
    ['EXPIRED', toExpired, 'A4gone'],
    ['CSV 過期', toCsvExpired, 'A4csv'],
  ]
  it.each(rows)('%s', async (name, after, kind) => {
    const w = await handed(after)
    await advance(90_000)
    const box = await notice(kind)
    if (kind === 'A1' && ['斷線', '逾時'].includes(name)) expect(box.textContent).not.toMatch(/請求(代碼|編號)/)
    if (name === '500') expect(box.textContent).toContain('REQ-INTERNAL_ERROR')
    expect(w.downloads).toHaveLength(1)
    neverSaysNot()
  })

  it('A2 的「重新登入」帶回這一頁（按之前不離開）', async () => {
    const w = await handed(err(ONE, e401))
    await advance(25_000)
    await notice('A2')
    stays()
    w.api.me = null
    await press('重新登入')
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(new URLSearchParams(window.location.search).get('next')).toBe(PAGE)
  })

  it('④ 之後提示不會自己消失', async () => {
    await handed(toCsvExpired)
    await advance(25_000)
    await notice('A4csv')
    await advance(60_000)
    await notice('A4csv')
  })
})

describe('再看一次（只重做 ④）', () => {
  async function atA1() {
    const w = await handed(err(ONE, e500))
    await advance(25_000)
    await notice('A1')
    w.off()
    return w
  }
  const rec: Setup = (w) => { w.record() }
  const both = (...s: Setup[]): Setup => (w) => s.forEach((f) => f(w))
  const rows: [string, Setup, keyof typeof A][] = [
    ['看到新紀錄', rec, 'started'],
    ['新紀錄優先於這一份讀不到', both(rec, err(ONE, e500)), 'started'],
    ['新紀錄優先於 401', both(rec, err(ONE, e401)), 'started'],
    ['新紀錄優先於到期', both(rec, toExpired), 'started'],
    ['401', err(ONE, e401), 'A2'],
    ['401 優先於 403', both(err(ONE, e403), err(EVENTS, e401)), 'A2'],
    ['401（這一份）優先於 403（紀錄）', both(err(ONE, e401), err(EVENTS, e403)), 'A2'],
    ['401（紀錄）優先於讀不到', both(err(ONE, e500), err(EVENTS, e401)), 'A2'],
    ['403', err(ONE, e403), 'A3'],
    ['403 優先於到期', both(toExpired, err(EVENTS, e403)), 'A3'],
    ['到期', toExpired, 'A4gone'],
    ['到期優先於紀錄讀不到', both(toExpired, err(EVENTS, e500)), 'A4gone'],
    ['CSV 過期', toCsvExpired, 'A4csv'],
    ['CSV 過期優先於紀錄讀不到', both(toCsvExpired, err(EVENTS, e500)), 'A4csv'],
    ['還是讀不到', err(ONE, e500), 'A1'],
    ['404', err(ONE, e404), 'A1'],
    ['讀得到、還能下載', () => {}, 'waiting'],
  ]
  it.each(rows)('%s', async (_, setup, kind) => {
    const w = await atA1()
    setup(w)
    await press('再看一次')
    await advance(3000)
    await notice(kind)
    expect(w.downloads).toHaveLength(1)
    expect(w.count('GET', CSV)).toBe(0)
    neverSaysNot()
  })

  it('有結果前「下載 CSV」與「再看一次」都鎖住；連按只重讀一次', async () => {
    const w = await atA1()
    w.on('GET', ONE, later(5000, () => new Response(JSON.stringify({ export: w.get(), suppressed_since: 3 }))))
    const before = w.count('GET', ONE)
    await user().dblClick(button('再看一次'))
    await advance(1000)
    expect(off(csvButton())).toBe(true)
    const again = screen.queryByRole('button', { name: '再看一次' })
    if (again) expect(off(again)).toBe(true)
    await advance(8000)
    await notice('waiting')
    expect(w.count('GET', ONE) - before).toBe(1)
    expect(off(button('下載 CSV'))).toBe(false)
    expect(w.downloads).toHaveLength(1)
  })
})

describe('途中離開或換一份名單', () => {
  const goto = async (path: string) => {
    await act(async () => {
      window.history.pushState(null, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
  }
  async function twoExports() {
    const w = open({ exports: [exp(), exp({ export_id: EID2, segment_name: '另一份受眾' })] })
    await ready()
    await press('下載 CSV')
    await waitFor(() => expect(w.downloads).toHaveLength(1))
    await advance(2000)
    return w
  }

  it('離開這一頁：不再重讀', async () => {
    const w = await twoExports()
    await goto('/exports')
    await advance(1000)
    const reads = [w.count('GET', ONE), w.count('GET', EVENTS)]
    await advance(30_000)
    expect([w.count('GET', ONE), w.count('GET', EVENTS)]).toEqual(reads)
    expect(statuses().join(' ')).not.toMatch(/下載開始|開始下載/)
  })

  it('換另一份名單：舊的結果不出現在新的那一份，按鈕不鎖住', async () => {
    const w = await twoExports()
    await goto(`/exports/${EID2}`)
    await screen.findByRole('heading', { level: 1, name: '另一份受眾' })
    w.record()
    await advance(30_000)
    expect(body()).not.toMatch(/下載開始|開始下載|準備下載/)
    expect(off(button('下載 CSV'))).toBe(false)
  })
})
