// @vitest-environment jsdom
/** audience-builder-ui：列表、受眾頁、舊版、刪除（驗收條件 3）。 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  JOURNEY, S, audiences, button, buttons, deferred, dialog, disabled, estimate, h1, has, hasNot, json, link, main,
  mockApi, navLink, noDialog, openView, problem, reset, settle, show, squash, start, user, visibility, waitText,
  type Call,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const rowOf = (name: string) => screen.getByRole('link', { name }).closest('tr') as HTMLElement
const listEstimates = (c: Call) => c.method === 'GET' && /\/audiences\/[^/]+\/estimate$/.test(c.path)

describe('受眾列表', () => {
  it('名稱、白話句（全文在 title）、人數、用在哪裡、最後修改', async () => {
    mockApi()
    start()
    await h1('受眾')
    await screen.findByRole('link', { name: '高價值沉睡客戶' })
    await waitFor(() => expect(squash(rowOf('高價值沉睡客戶').textContent)).toContain('1,248人'))
    const row = squash(rowOf('高價值沉睡客戶').textContent)
    for (const s of ['最近365天內「完成訂單」的訂單金額加總至少50,000', '最後一次「完成訂單」超過90天前', '客訴處理中', '1個旅程', '陳柏翰']) {
      expect(row).toContain(s)
    }
    const full = [...rowOf('高價值沉睡客戶').querySelectorAll('[title]')].map((e) => squash(e.getAttribute('title')))
    expect(full.some((t) => t.includes('超過90天前') && t.includes('客訴處理中'))).toBe(true)
    expect(squash(rowOf('客訴處理中').textContent)).toContain('1個受眾')
    expect(squash(rowOf('生日快到了').textContent)).toContain('還沒用到')
    expect(squash(rowOf('生日快到了').textContent)).toContain('「生日」在未來7天內')
    expect(squash(rowOf('近期活躍客戶').textContent)).toContain('「瀏覽商品」至少3次')
    // 代碼不出現在畫面上
    for (const code of ['order_completed', 'properties.amount', 'member_tier', 'product_viewed']) expect(main()).not.toContain(code)
  })

  it('沒有任何受眾：編輯者有「新增受眾」', async () => {
    mockApi({ audiences: [] })
    start()
    await waitText('還沒有受眾')
    expect(screen.getAllByRole('link', { name: /新增受眾/ }).length).toBeGreaterThan(0)
  })

  it('沒有任何受眾：檢視者沒有新增鈕', async () => {
    mockApi({ role: 'VIEWER', audiences: [] })
    start()
    await waitText('還沒有受眾')
    has('編輯者或管理員建立後，會出現在這裡。')
    expect(screen.queryByRole('link', { name: /新增受眾/ })).toBeNull()
    expect(buttons(/新增受眾/)).toHaveLength(0)
  })

  it('用名稱搜尋（q）；搜尋不到可清除', async () => {
    const api = mockApi()
    const u = user()
    start()
    await screen.findByRole('link', { name: 'VIP 名單' })
    await u.type(screen.getByLabelText('找受眾'), '母親節{Enter}')
    await waitText('沒有名稱包含「母親節」的受眾')
    expect(api.of('GET', '/api/v1/audiences').some((c) => c.query.get('q') === '母親節')).toBe(true)
    await u.click(button('清除搜尋'))
    expect(await screen.findByRole('link', { name: 'VIP 名單' })).toBeTruthy()
  })

  it('載入更多帶 cursor；失敗保留已載入的並可重試', async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ ...audiences()[3], segment_id: `S${i}`, name: `名單編號${i + 100}` }))
    const api = mockApi({ audiences: many })
    let fail = true
    api.override = (c) => (c.path === '/api/v1/audiences' && c.query.get('cursor') && fail ? problem(500, 'INTERNAL_ERROR') : null)
    const u = user()
    start()
    await screen.findByRole('link', { name: '名單編號100' })
    expect(screen.queryByRole('link', { name: '名單編號124' })).toBeNull()
    await u.click(button('載入更多'))
    await waitText('後面的受眾載入失敗')
    expect(screen.getByRole('link', { name: '名單編號100' })).toBeTruthy()
    fail = false
    await u.click(button('重試'))
    expect(await screen.findByRole('link', { name: '名單編號124' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '名單編號100' })).toBeTruthy()
    expect(buttons('載入更多')).toHaveLength(0)
  })

  it('整頁載入失敗：重試＋請求代碼', async () => {
    const api = mockApi()
    let fail = true
    api.override = (c) => (c.path === '/api/v1/audiences' && fail ? problem(500, 'INTERNAL_ERROR') : null)
    const u = user()
    start()
    await waitText('暫時無法載入受眾')
    has('REQ-INTERNAL_ERROR')
    fail = false
    await u.click(button('重試'))
    expect(await screen.findByRole('link', { name: 'VIP 名單' })).toBeTruthy()
  })

  it('人數進入可視範圍才算，同一次瀏覽不重算', async () => {
    const api = mockApi()
    visibility('manual')
    const u = user()
    start()
    await screen.findByRole('link', { name: 'VIP 名單' })
    await settle(300)
    expect(api.calls.filter(listEstimates)).toHaveLength(0)
    show('生日快到了')
    await waitFor(() => expect(squash(rowOf('生日快到了').textContent)).toContain('1,248人'))
    const paths = () => api.calls.filter(listEstimates).map((c) => c.path)
    expect(new Set(paths())).toEqual(new Set([`/api/v1/audiences/${S.birthday}/estimate`]))
    const count = paths().length
    show('生日快到了', false)
    show('生日快到了')
    await u.type(screen.getByLabelText('找受眾'), '生日{Enter}')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'VIP 名單' })).toBeNull())
    show('生日快到了')
    await settle(300)
    expect(paths()).toHaveLength(count)
    await waitFor(() => expect(squash(rowOf('生日快到了').textContent)).toContain('1,248人'))
  })

  it('人數同時最多算 2 個；排隊中寫「等候中」、計算中寫「計算中」', async () => {
    const api = mockApi()
    const waiting: ((r: Response) => void)[] = []
    let flying = 0
    let peak = 0
    api.override = (c) => {
      if (!listEstimates(c)) return null
      flying += 1
      peak = Math.max(peak, flying)
      const d = deferred()
      waiting.push((r) => {
        flying -= 1
        d.resolve(r)
      })
      return d.promise
    }
    start()
    await waitText('計算中')
    has('等候中')
    await settle(300)
    expect(peak).toBe(2)
    while (waiting.length) {
      waiting.shift()!(json(estimate(77)))
      await settle(50)
    }
    await waitFor(() => expect((main().match(/77人/g) ?? []).length).toBe(5))
    expect(peak).toBe(2)
  })

  it('某一列算太久：只影響該格，可再算一次', async () => {
    const api = mockApi()
    let slow = true
    api.override = (c) =>
      c.path === `/api/v1/audiences/${S.birthday}/estimate` && slow ? problem(503, 'AUDIENCE_QUERY_TIMEOUT', '計算太久。') : null
    const u = user()
    start()
    await waitText('算太久了')
    await waitFor(() => expect(squash(rowOf('VIP 名單').textContent)).toContain('1,248人'))
    slow = false
    await u.click(button('再算一次「生日快到了」的人數'))
    await waitFor(() => expect(squash(rowOf('生日快到了').textContent)).toContain('1,248人'))
  })
})

describe('受眾頁', () => {
  it('白話句、版本、說明、人數帳單、樣本、排除、用在哪裡；條件唯讀；管理員有「匯出名單」', async () => {
    const api = mockApi({ role: 'ADMIN' })
    await openView(user())
    await waitText('會圈到')
    await waitText('62,300')
    for (const s of [
      '第3版', '給沉睡客戶挽回旅程使用', '這個受眾是', '最近365天', '訂單金額加總至少50,000', '超過90天前', '客訴處理中',
      '要排除的人', '用在哪裡', JOURNEY.name, '固定用第3版', '全部客戶', '48,210', '符合條件', '1,302', '其中要排除', '54', '1,248',
      '占全部客戶2.6%', '張雅筑', 'y***@example.com', '128天前', '未具名客戶',
    ]) has(s)
    expect(link('匯出名單').getAttribute('href')).toBe(`/audience/${S.sleep}/export`)
    expect(within(document.querySelector('main') as HTMLElement).queryAllByRole('combobox')).toHaveLength(0)
    expect(within(document.querySelector('main') as HTMLElement).queryAllByRole('textbox')).toHaveLength(0)
    expect(api.of('GET', `/api/v1/audiences/${S.sleep}/estimate`).length).toBeGreaterThan(0)
    expect(api.of('GET', `/api/v1/audiences/${S.sleep}/sample`).length).toBeGreaterThan(0)
    const crumbs = screen.getByRole('navigation', { name: '麵包屑' })
    expect(within(crumbs).getByRole('link', { name: '受眾' })).toBeTruthy()
    expect(navLink('受眾').getAttribute('aria-current')).toBe('page')
  })

  it('白話句在 aria-live 區、可複製', async () => {
    mockApi()
    const u = user()
    await openView(u)
    const write = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
    const live = [...document.querySelectorAll('[aria-live="polite"]')].map((e) => squash(e.textContent))
    expect(live.some((t) => t.includes('超過90天前'))).toBe(true)
    await u.click(button(/複製這句話/))
    expect(write).toHaveBeenCalledTimes(1)
    expect(squash((write.mock.calls as unknown as string[][])[0][0])).toContain('超過90天前')
  })

  it('檢視者：編輯鈕停用並說明原因，仍看得到人數與樣本', async () => {
    const api = mockApi({ role: 'VIEWER' })
    const u = user()
    await openView(u)
    const edit = [...screen.queryAllByRole('button', { name: /編輯受眾/ }), ...screen.queryAllByRole('link', { name: /編輯受眾/ })][0]
    expect(edit).toBeTruthy()
    expect(disabled(edit)).toBe(true)
    has('你的角色是檢視者。編輯受眾請找編輯者或管理員，匯出名單請找管理員。')
    expect(disabled(button('匯出名單'))).toBe(true)
    await waitText('1,248')
    await waitText('張雅筑')
    await u.click(edit)
    expect(screen.queryByLabelText('受眾名稱')).toBeNull()
    for (const more of buttons('更多')) await u.click(more)
    const del = [...screen.queryAllByRole('button', { name: '刪除受眾' }), ...screen.queryAllByRole('menuitem', { name: '刪除受眾' })]
    expect(del.every(disabled)).toBe(true)
    expect(api.writes()).toHaveLength(0)
  })

  it('找不到（已刪除）：說明並可回列表', async () => {
    mockApi()
    await openView(user())
    const path = window.location.pathname
    cleanup()
    mockApi({ audiences: [] })
    start(path)
    await waitText('找不到這個受眾')
    expect(link('回受眾列表')).toBeTruthy()
  })

  it('載入失敗只有重試', async () => {
    const api = mockApi()
    let fail = true
    api.override = (c) => (c.method === 'GET' && c.path === `/api/v1/audiences/${S.sleep}` && fail ? problem(500, 'INTERNAL_ERROR') : null)
    const u = user()
    start()
    await u.click(await screen.findByRole('link', { name: '高價值沉睡客戶' }))
    await waitText('暫時無法載入這個受眾')
    fail = false
    await u.click(button('重試'))
    await h1('高價值沉睡客戶')
  })

  it('舊版：只顯示白話句與條件，不算人數，可看最新版', async () => {
    const data = audiences()
    data[0].version = 4
    const api = mockApi({ audiences: data })
    await openView(user())
    const path = window.location.pathname
    cleanup()
    api.calls.length = 0
    start(`${path}/versions/3`)
    await waitText('你在看第3版')
    has('超過90天前')
    expect(link(/看最新的第\s*4\s*版/)).toBeTruthy()
    await settle()
    expect(api.of('GET', `/api/v1/audiences/${S.sleep}/versions/3`).length).toBeGreaterThan(0)
    expect(api.calls.filter((c) => /\/(estimate|sample)$/.test(c.path))).toHaveLength(0)
    hasNot('會圈到')
  })
})

describe('刪除受眾', () => {
  async function askDelete(name: string) {
    const u = user()
    await openView(u, name)
    await u.click(button('更多'))
    const item = screen.queryByRole('menuitem', { name: /刪除受眾/ }) ?? button(/刪除受眾/)
    await u.click(item)
    return { u, d: await dialog() }
  }

  it('沒有地方在用：確認後 DELETE，回列表', async () => {
    const api = mockApi()
    const { u, d } = await askDelete('生日快到了')
    expect(squash(d.textContent)).toContain('刪除「生日快到了」？')
    await u.click(within(d).getByRole('button', { name: '刪除受眾' }))
    await h1('受眾')
    await screen.findByRole('link', { name: 'VIP 名單' })
    expect(screen.queryByRole('link', { name: '生日快到了' })).toBeNull()
    expect(api.of('DELETE', `/api/v1/audiences/${S.birthday}`)).toHaveLength(1)
  })

  it('取消不刪', async () => {
    const api = mockApi()
    const { u, d } = await askDelete('生日快到了')
    await u.click(within(d).getByRole('button', { name: '取消' }))
    await noDialog()
    expect(api.writes()).toHaveLength(0)
  })

  it('正在使用：列出用在哪裡，不能刪', async () => {
    const api = mockApi()
    const { d } = await askDelete('客訴處理中')
    await waitFor(() => expect(squash(d.textContent)).toContain('還不能刪除'))
    expect(within(d).getByRole('link', { name: '高價值沉睡客戶' })).toBeTruthy()
    expect(within(d).queryByRole('button', { name: '刪除受眾' })).toBeNull()
    expect(api.of('DELETE', /audiences/)).toHaveLength(0)
  })

  it('按下刪除時剛被拿去用（409 AUDIENCE_IN_USE）：改說明用在哪裡', async () => {
    const api = mockApi()
    const { u, d } = await askDelete('生日快到了')
    api.audiences.find((a) => a.segment_id === S.birthday)!.journeys = [{ ...JOURNEY, name: '週年慶回購提醒', version: 2, segment_version: 1 }]
    await u.click(within(d).getByRole('button', { name: '刪除受眾' }))
    await waitFor(() => expect(squash(screen.getByRole('dialog').textContent)).toContain('週年慶回購提醒'))
    expect(squash(screen.getByRole('dialog').textContent)).toContain('還不能刪除')
  })

  it('刪除失敗：留在對話框', async () => {
    const api = mockApi()
    api.override = (c) => (c.method === 'DELETE' ? problem(500, 'INTERNAL_ERROR') : null)
    const { u, d } = await askDelete('生日快到了')
    await u.click(within(d).getByRole('button', { name: '刪除受眾' }))
    await waitFor(() => expect(squash(screen.getByRole('dialog').textContent)).toContain('沒有刪除成功'))
    expect(window.location.pathname).not.toBe('/audience')
  })
})
