// @vitest-environment jsdom
/** entry-hold-ui 驗收條件 1、5：旅程頁的提示條、直接放行／略過、停止對話框、「用到的受眾」。 */
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AMY, HOLDS, J2, JID, RELEASE_TITLE, SEG_ACTIVE, SKIP_TITLE, VIEWER, WANG, cleanup, control, deferred, dlg, expectNoIds, findDialog,
  flashWith, hasControl, hold, holdCalls, holdWorld, journeyBackend, journeyVersion, json, main, mustAction, posts, problem,
  journeyDetail, resetEnv, screen, second, start, submitRelease, teardown, text, userEvent, waitFor, within,
} from './fixtures'
import type { Hold, Routes } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const API = `/api/v1/journeys/${JID}`
const AUDS = [
  { segment_id: SEG_ACTIVE, name: '近期活躍客戶', version: 3 },
  { segment_id: '01JDSEGMENTVIP00000000000B', name: 'VIP 名單', version: 1 },
]
/** 同一個旅程的第二個受眾入口 */
const other = (over: Partial<Hold> = {}) =>
  second({ journey_id: JID, journey_name: '棄單挽回', node_id: 'aud_2', node_name: '進入壽星', waiting_count: 1386, ...over })

async function openPage(holds: Hold[], opts: { me?: typeof WANG; detail?: Record<string, unknown>; routes?: Routes; path?: string } = {}) {
  let set: (o: Record<string, unknown>) => void = () => {}
  const w = holdWorld(holds, () => {
    if (!w.holds.some((h) => h.status === 'OPEN')) set({ has_entry_hold: false })
  })
  const b = journeyBackend({
    me: opts.me ?? WANG,
    detail: { has_entry_hold: holds.length > 0, ...opts.detail },
    routes: {
      ...w.routes,
      [`GET ${API}/versions/3`]: () => json(journeyVersion(3, '等 3 天', { audiences: AUDS })),
      [`GET ${API}/versions/2`]: () => json(journeyVersion(2, '等 1 天', { audiences: [{ ...AUDS[0], version: 2 }] })),
      ...opts.routes,
    },
  })
  set = b.setDetail
  start(opts.path ?? `/journeys/${JID}`)
  await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
  return { api: b.api, world: w }
}
const bar = (want: RegExp) =>
  waitFor(() => {
    const hit = screen.queryAllByRole('status').find((s) => want.test(text(s)))
    expect(hit, `沒有提示條 ${want}；頁面：${main()}`).toBeTruthy()
    return hit!
  })
const badge = () => text(screen.getByRole('heading', { level: 1, name: /棄單挽回/ }))

describe('管理員', () => {
  it('標頭徽章＋一條提示：人數、受眾、上限；以 journey_id 查明細', async () => {
    const { api } = await openPage([hold()])
    const b = await bar(/12,480 人等你決定要不要進入/)
    expect(text(b)).toContain('近期活躍客戶')
    expect(text(b)).toContain('超過一次 1,000 人的上限')
    expect(badge()).toContain('有客戶等待放行')
    expect(hasControl(/^放行/, b)).toBe(true)
    expect(hasControl(/^略過/, b)).toBe(true)
    expect(holdCalls(api).some((c) => new URLSearchParams(c.search).get('journey_id') === JID)).toBe(true)
    expectNoIds()
  })

  it('兩個受眾入口：一個入口一條', async () => {
    await openPage([hold(), other()])
    const a = await bar(/12,480 人等你決定/)
    const c = await bar(/1,386 人等你決定/)
    expect(a).not.toBe(c)
    expect(text(a)).not.toContain('1,386')
  })

  it('不超過上限：寫入口還停著；0 人：只有「恢復入口」', async () => {
    await openPage([hold({ waiting_count: 903 }), other({ waiting_count: 0 })])
    const a = await bar(/903 人等你決定/)
    expect(text(a)).toContain('現在不超過 1,000 人')
    expect(text(a)).toContain('入口還停著')
    const z = await bar(/「生日快到了」的入口還停著，現在沒有人在等/)
    expect(hasControl(/^恢復入口/, z)).toBe(true)
    expect(hasControl(/^(放行|略過)/, z)).toBe(false)
  })

  it('直接放行：成功提示、提示條與徽章消失', async () => {
    const { api } = await openPage([hold()])
    await userEvent.click(control(/^放行/, await bar(/12,480 人等你決定/)))
    await findDialog(RELEASE_TITLE)
    await submitRelease()
    const flash = await flashWith('已放行 12,480 人，正在陸續進入這個旅程')
    expect(within(flash).getByRole('link', { name: '看旅程進度' })).toBeTruthy()
    await waitFor(() => expect(badge()).not.toContain('有客戶等待放行'))
    expect(main()).not.toContain('等你決定要不要進入')
    expect(posts(api)).toHaveLength(1)
  })

  it('直接略過', async () => {
    const { api } = await openPage([hold()])
    await userEvent.click(control(/^略過/, await bar(/12,480 人等你決定/)))
    await findDialog(SKIP_TITLE)
    await userEvent.click(within(dlg()).getByRole('button', { name: '略過 12,480 人' }))
    await flashWith('已略過 12,480 人')
    await waitFor(() => expect(main()).not.toContain('等你決定要不要進入'))
    expect(posts(api)[0].path).toContain('/skip')
  })

  it('讀取人數中', async () => {
    const gate = deferred<Response>()
    await openPage([hold()], { routes: { [`GET ${HOLDS}`]: () => gate.promise.then((r) => r.clone()) } })
    await bar(/正在讀取人數/)
    expect(main()).toContain('有受眾入口暫停中，等你決定')
    expect(hasControl(/^(放行|略過)/)).toBe(false)
  })

  it('讀不到人數：說明並可重試', async () => {
    let fail = true
    await openPage([hold()], {
      routes: { [`GET ${HOLDS}`]: () => (fail ? problem(500, 'INTERNAL_ERROR') : json({ items: [hold()], next_cursor: null, open_count: 1 })) },
    })
    await waitFor(() => expect(main()).toContain('現在讀不到有多少人，所以還不能放行或略過'), { timeout: 8000 })
    expect(hasControl(/^(放行|略過)/)).toBe(false)
    fail = false
    await userEvent.click(screen.getByRole('button', { name: '重試' }))
    await bar(/12,480 人等你決定/)
  })

  it('has_entry_hold 為否：沒有提示條與徽章', async () => {
    await openPage([], {})
    expect(main()).not.toMatch(/暫停中|入口還停著|有客戶等待放行/)
  })
})

describe('換到別的旅程頁', () => {
  const OTHER = `/api/v1/journeys/${J2}`
  const otherRoutes: Routes = {
    [`GET ${OTHER}`]: () => json(journeyDetail({ journey_id: J2, name: '生日月專屬優惠' })),
    [`GET ${OTHER}/versions/3`]: () => json(journeyVersion(3, '等 3 天', { journey_id: J2 })),
  }
  /** 瀏覽器換到另一個旅程頁，再按上一頁回來 */
  async function leaveAndReturn() {
    act(() => {
      window.history.pushState(null, '', `/journeys/${J2}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await screen.findByRole('heading', { level: 1, name: /生日月專屬優惠/ })
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => window.history.back())
    await screen.findByRole('heading', { level: 1, name: /棄單挽回/ })
    await bar(/12,480 人等你決定/)
  }

  it('對話框開著時換頁：回來不再出現', async () => {
    const { api } = await openPage([hold()], { routes: otherRoutes })
    await userEvent.click(control(/^放行/, await bar(/12,480 人等你決定/)))
    await findDialog(RELEASE_TITLE)
    await leaveAndReturn()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(posts(api)).toEqual([])
  })

  it('送出中換頁：回來沒有可以再按一次的對話框', async () => {
    const gate = deferred<Response>()
    const { api } = await openPage([hold()], {
      routes: { ...otherRoutes, [`POST ${HOLDS}/${hold().hold_id}/release`]: () => gate.promise },
    })
    await userEvent.click(control(/^放行/, await bar(/12,480 人等你決定/)))
    await findDialog(RELEASE_TITLE)
    await submitRelease()
    await waitFor(() => expect(posts(api)).toHaveLength(1))
    await leaveAndReturn()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(posts(api)).toHaveLength(1)
  })
})

describe('編輯者、檢視者', () => {
  it.each([['編輯者', AMY], ['檢視者', VIEWER]])('%s：說明發生什麼事、該找誰；沒有人數與按鈕；不打 /entry-holds', async (_t, me) => {
    const { api } = await openPage([hold()], { me })
    const b = await bar(/有受眾入口暫停中，等管理員決定/)
    expect(text(b)).toContain('要處理請找管理員')
    expect(text(b)).not.toContain('大量')
    expect(main()).not.toContain('12,480')
    expect(badge()).toContain('有客戶等待放行')
    expect(hasControl(/^(放行|略過|恢復入口)/)).toBe(false)
    expect(holdCalls(api)).toEqual([])
  })
})

describe('停止旅程', () => {
  const UNKNOWN = '如果還有客戶在等待放行，他們不會進入'
  async function openStop() {
    await userEvent.click(await mustAction('停止旅程'))
    return findDialog(/停止「棄單挽回」/)
  }
  async function stop(api: Awaited<ReturnType<typeof openPage>>['api']) {
    const boxes = within(dlg()).getAllByRole('textbox')
    await userEvent.type(boxes[0], '活動結束')
    await userEvent.type(boxes[1], '棄單挽回')
    await userEvent.click(within(dlg()).getByRole('button', { name: '停止旅程' }))
    await waitFor(() => expect(api.calls.filter((c) => c.path === `${API}/stop`)).toHaveLength(1))
  }

  it('管理員讀得到：各批相加的人數', async () => {
    const { api } = await openPage([hold(), other()])
    await bar(/1,386 人等你決定/)
    await openStop()
    await waitFor(() => expect(text(dlg())).toContain('正在等待放行的 13,866 人不會進入'))
    expect(text(dlg())).not.toContain(UNKNOWN)
    await stop(api)
  })

  it('人數是 0：不寫這句', async () => {
    await openPage([hold({ waiting_count: 0 })])
    await bar(/現在沒有人在等/)
    await openStop()
    expect(text(dlg())).not.toMatch(/人不會進入|如果還有客戶在等待放行/)
  })

  it.each([
    ['讀取中', () => new Promise<Response>(() => {})],
    ['讀不到', () => problem(500, 'INTERNAL_ERROR')],
  ])('管理員%s：改用不寫人數的句子，不擋停止', async (_t, route) => {
    const { api } = await openPage([hold()], { routes: { [`GET ${HOLDS}`]: route } })
    await openStop()
    expect(text(dlg())).toContain(UNKNOWN)
    await stop(api)
  })

  it('編輯者：不寫人數、不打 /entry-holds、照樣能停止', async () => {
    const { api } = await openPage([hold()], { me: AMY })
    await openStop()
    expect(text(dlg())).toContain(UNKNOWN)
    expect(text(dlg())).not.toContain('12,480')
    await stop(api)
    expect(holdCalls(api)).toEqual([])
  })

  it('has_entry_hold 為否：不多這句', async () => {
    await openPage([], { me: AMY })
    await openStop()
    expect(text(dlg())).not.toMatch(/等待放行/)
  })
})

describe('用到的受眾', () => {
  const card = async () => (await screen.findByRole('heading', { name: '用到的受眾' })).parentElement as HTMLElement

  it.each([['管理員', WANG], ['檢視者', VIEWER]])('%s：名稱（連到受眾頁）與固定版本', async (_t, me) => {
    await openPage([], { me })
    const c = await card()
    const rows = within(c).getAllByRole('listitem').map((li) => text(li))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toContain('固定用第 3 版')
    expect(rows[1]).toContain('固定用第 1 版')
    expect(within(c).getByRole('link', { name: '近期活躍客戶' }).getAttribute('href')).toContain(`/audience/${SEG_ACTIVE}`)
    expect(within(c).getByRole('link', { name: 'VIP 名單' })).toBeTruthy()
    expect(text(c)).toContain('受眾之後再改，這個版本不變')
    expectNoIds()
  })

  it('看舊版本：列那一版用到的受眾', async () => {
    await openPage([], { path: `/journeys/${JID}?version=2` })
    const c = await card()
    await waitFor(() => expect(text(c)).toContain('固定用第 2 版'))
    expect(text(c)).not.toContain('VIP 名單')
  })

  it('回應沒有 audiences 欄位：當成空清單，頁面照常', async () => {
    await openPage([], {
      routes: { [`GET ${API}/versions/3`]: () => { const { audiences: _a, ...v } = journeyVersion(3, '等 3 天'); void _a; return json(v) } },
    })
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node').length).toBeGreaterThan(0))
    expect(main()).not.toContain('固定用第')
    expect(main()).not.toContain('這個頁面無法顯示')
  })
})
