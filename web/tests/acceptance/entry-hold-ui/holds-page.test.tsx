// @vitest-environment jsdom
/** entry-hold-ui 驗收條件 2：「等你決定」「已處理」兩個清單、只看一個旅程、各種狀態、不露 ID。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  HOLDS, JID, NEWBIE, SEG_ACTIVE, cardOf, cleanup, deferred, expectNoIds, findButton, hasControl, hold, holdCalls, json, main,
  openHolds, problem, releaseLabel, resetEnv, resolved, screen, second, skipLabel, teardown, text, userEvent, waitFor, within, zero,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const chip = (name: RegExp) => screen.getByRole('button', { name })
const DONE = [
  resolved('RELEASED', { hold_id: '01JDHOLD000000000000000011', journey_name: '新會員歡迎', waiting_count: 2204, note: '匯入 12 月新會員。' }),
  resolved('SKIPPED', { hold_id: '01JDHOLD000000000000000012', journey_name: '週年慶回購提醒', waiting_count: 8916 }),
  resolved('RELEASED', { hold_id: '01JDHOLD000000000000000013', journey_name: '生日月專屬優惠', waiting_count: 1050, resolved_by: null }),
  resolved('CANCELLED', { hold_id: '01JDHOLD000000000000000014', journey_name: '購物車挽回', waiting_count: 3377, resolved_by: null, note: '旅程已停止，等待的客戶不會進入。' }),
]

describe('等你決定', () => {
  it('一批一張卡：人數、門檻、旅程與受眾連結、版本、放行與略過', async () => {
    openHolds({ holds: [hold(), second()] })
    await screen.findByRole('heading', { level: 1, name: '等待放行' })
    const card = cardOf(await findButton(releaseLabel(hold())))
    const t = text(card)
    expect(t).toContain('12,480')
    expect(t).toContain('人在等')
    expect(t).toContain('超過 1,000 人就先暫停')
    expect(t).toContain('第 1 版')
    expect(t).toContain('開始暫停')
    expect(t).not.toContain('現在不超過')
    expect(within(card).getByRole('link', { name: '棄單挽回' }).getAttribute('href')).toBe(`/journeys/${JID}`)
    expect(within(card).getByRole('link', { name: '近期活躍客戶' }).getAttribute('href')).toContain(`/audience/${SEG_ACTIVE}`)
    expect(within(card).getByRole('button', { name: skipLabel(hold()) })).toBeTruthy()
    expect(chip(/^等你決定/).getAttribute('aria-pressed')).toBe('true')
    expect(chip(/^等你決定/).textContent).toContain('2')
    expectNoIds()
  })

  it('人數已不超過上限：寫入口還停著，照樣能放行、略過', async () => {
    openHolds({ holds: [second()] })
    const card = cardOf(await findButton(releaseLabel(second())))
    expect(text(card)).toContain('現在不超過 1,000 人')
    expect(text(card)).toContain('入口還停著')
    expect(within(card).getByRole('button', { name: skipLabel(second()) })).toBeTruthy()
  })

  it('0 人：只有「恢復入口」', async () => {
    openHolds({ holds: [zero()] })
    const card = cardOf(await findButton(`恢復「${NEWBIE}」的入口`))
    expect(text(card)).toContain('入口還停著')
    expect(within(card).getAllByRole('button')).toHaveLength(1)
    expect(hasControl(/放行「|略過「/)).toBe(false)
  })

  it('重新整理：重讀清單，不自動輪詢', async () => {
    const { api, world } = openHolds()
    await findButton(releaseLabel(hold()))
    expect(main()).toMatch(/\d{1,2}:\d{2} 載入/)
    world.patch(hold().hold_id, { waiting_count: 13000 })
    const before = holdCalls(api).length
    await new Promise((r) => setTimeout(r, 200))
    expect(holdCalls(api).length).toBe(before)
    await userEvent.click(screen.getByRole('button', { name: '重新整理' }))
    await findButton(releaseLabel(hold({ waiting_count: 13000 })))
  })
})

describe('已處理', () => {
  it('切換寫進網址；結果、人數、旅程與受眾、誰、說明', async () => {
    const { api } = openHolds({ holds: [hold(), ...DONE] })
    await findButton(releaseLabel(hold()))
    await userEvent.click(chip(/^已處理/))
    const table = await screen.findByRole('table')
    await waitFor(() => expect(window.location.search).toContain('tab=done'))
    const asked = new URLSearchParams(holdCalls(api).filter((c) => c.search.includes('RELEASED')).at(-1)!.search).get('status')!.split(',')
    expect(asked.sort()).toEqual(['CANCELLED', 'RELEASED', 'SKIPPED'])
    const row = (name: string) => text(within(table).getByRole('link', { name }).closest('tr'))
    for (const s of ['已放行', '2,204 人', '王小華', '匯入 12 月新會員。', '近期活躍客戶']) expect(row('新會員歡迎')).toContain(s)
    expect(row('週年慶回購提醒')).toContain('已略過')
    expect(row('生日月專屬優惠')).toContain('管理金鑰')
    for (const s of ['已取消', '系統', '旅程已停止，等待的客戶不會進入。']) expect(row('購物車挽回')).toContain(s)
    // 窄螢幕轉卡片（table.stack 靠 data-label）
    expect(table.className).toContain('stack')
    for (const cell of within(table).getAllByRole('cell')) expect(cell.getAttribute('data-label')).toBeTruthy()
    expect(hasControl(/放行「|略過「/)).toBe(false)
    expectNoIds()
  })

  it('直接開 ?tab=done', async () => {
    openHolds({ holds: DONE, path: '/entry-holds?tab=done' })
    await screen.findByRole('table')
    expect(chip(/^已處理/).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('只看一個旅程', () => {
  it('只列這個旅程、「等你決定」不寫數字、可看全部', async () => {
    const { api } = openHolds({ holds: [hold(), second()], path: `/entry-holds?journey_id=${JID}` })
    await findButton(releaseLabel(hold()))
    expect(hasControl(releaseLabel(second()))).toBe(false)
    expect(main()).toContain('只看「棄單挽回」')
    expect(chip(/^等你決定/).textContent?.trim()).toBe('等你決定')
    expect(holdCalls(api).some((c) => new URLSearchParams(c.search).get('journey_id') === JID)).toBe(true)
    await userEvent.click(screen.getByRole('link', { name: /看全部 2 批/ }))
    await findButton(releaseLabel(second()))
    expect(window.location.search).not.toContain('journey_id')
  })
})

describe('載入中、空、失敗、載入更多', () => {
  it('載入中：骨架（role=status、aria-busy）', async () => {
    const gate = deferred<Response>()
    openHolds({ routes: { [`GET ${HOLDS}`]: () => gate.promise.then((r) => r.clone()) } })
    await screen.findByRole('heading', { level: 1, name: '等待放行' })
    await waitFor(() => expect(screen.getAllByRole('status').some((s) => s.getAttribute('aria-busy') === 'true')).toBe(true))
    expect(main()).not.toContain('現在沒有客戶在等')
    gate.resolve(json({ items: [], next_cursor: null, open_count: 0 }))
    await waitFor(() => expect(main()).toContain('現在沒有客戶在等'))
  })

  it('沒有人在等：可以看已處理的', async () => {
    openHolds({ holds: [] })
    await waitFor(() => expect(main()).toContain('現在沒有客戶在等'))
    await userEvent.click(screen.getByRole('button', { name: '看已處理的' }))
    await waitFor(() => expect(main()).toContain('還沒有處理過的紀錄'))
    expect(window.location.search).toContain('tab=done')
  })

  it('載入失敗：請求編號＋重試', async () => {
    let fail = true
    openHolds({
      routes: { [`GET ${HOLDS}`]: () => (fail ? problem(500, 'INTERNAL_ERROR') : json({ items: [hold()], next_cursor: null, open_count: 1 })) },
    })
    await waitFor(() => expect(main()).toContain('無法載入等待放行的客戶'), { timeout: 8000 })
    expect(main()).toContain('REQ-INTERNAL_ERROR')
    fail = false
    await userEvent.click(screen.getByRole('button', { name: '重試' }))
    await findButton(releaseLabel(hold()))
  })

  it('載入更多：帶 cursor；失敗時保留前面的，重試後接上', async () => {
    let fail = true
    openHolds({
      routes: {
        [`GET ${HOLDS}`]: (c) => {
          if (!new URLSearchParams(c.search).get('cursor')) return json({ items: [hold()], next_cursor: 'c2', open_count: 2 })
          return fail ? problem(500, 'INTERNAL_ERROR') : json({ items: [second()], next_cursor: null, open_count: 2 })
        },
      },
    })
    await userEvent.click(await findButton('載入更多'))
    await waitFor(() => expect(main()).toContain('載入更多失敗'))
    expect(hasControl(releaseLabel(hold()))).toBe(true)
    fail = false
    await userEvent.click(screen.getByRole('button', { name: '重試' }))
    await findButton(releaseLabel(second()))
    expect(hasControl(releaseLabel(hold()))).toBe(true)
    expect(hasControl('載入更多')).toBe(false)
  })
})
