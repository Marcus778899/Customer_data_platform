// @vitest-environment jsdom
/** 畫面：焦點、讀屏、「還有多久」、到期後的樣子（窮舉表在 read.test.tsx 開頭，代號 V）。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  CSV_SAY, HOUR, LIST_SAY, MIN, NOW, SEC, T, advance, click, csvAt, csvGone, download, expired, h1, iso, lifeline, listAt, listGone,
  norm, outbound, preparing, resetAll, said, screen, seesCsvExpired, seesListExpired, share, start, until, visibility,
} from './clock'

afterEach(resetAll)

const both = () => csvAt(T, { expires_at: iso(T + 30 * SEC), readers: [share('agency_a')] })
const blur = () => (document.activeElement as HTMLElement | null)?.blur()

describe('到期後的樣子', () => {
  it('CSV：下載鈕變灰、寫原因，按了沒反應；仍可放到出件區', async () => {
    const w = await start({ exports: [csvAt(T)] })
    csvGone(w)
    await until(T + 2 * SEC)
    seesCsvExpired()
    expect(norm(document.getElementById(download().getAttribute('aria-describedby') ?? ''))).toBe(
      'CSV 在 12-28 過期，平台不再產生。名單還在，仍然可以放到出件區；需要新的 CSV 就再匯出一次。',
    )
    expect(screen.getByRole('button', { name: /放給一個帳號/ })).toBeTruthy()
    await click(download())
    await advance(5 * SEC)
    expect(w.downloads).toHaveLength(0)
  })
})

describe('焦點', () => {
  it('只有 CSV 過期：停在下載鈕上的焦點不動', async () => {
    const w = await start({ exports: [csvAt(T)] })
    download().focus()
    const button = download()
    csvGone(w)
    await until(T + 2 * SEC)
    seesCsvExpired()
    expect(document.activeElement).toBe(button)
  })

  it('只有 CSV 過期：焦點不在任何地方時也不搶', async () => {
    const w = await start({ exports: [csvAt(T)] })
    blur()
    csvGone(w)
    await until(T + 2 * SEC)
    seesCsvExpired()
    expect(document.activeElement).toBe(document.body)
  })

  it.each([
    ['下載鈕', () => both(), () => download()],
    ['收回鈕', () => both(), () => screen.getByRole('button', { name: '收回 agency_a 的這份名單' })],
    ['放給帳號鈕', () => listAt(T), () => screen.getByRole('button', { name: /放給一個帳號/ })],
  ])('名單到期，焦點原本在%s：放到出件區標題', async (_, make, at) => {
    const w = await start({ exports: [make()] })
    at().focus()
    listGone(w)
    await until(T + 40 * SEC)
    seesListExpired()
    expect(document.activeElement).toBe(outbound())
  })

  it('名單到期，焦點不在任何地方：放到出件區標題', async () => {
    const w = await start({ exports: [listAt(T)] })
    blur()
    listGone(w)
    await until(T + 2 * SEC)
    expect(document.activeElement).toBe(outbound())
  })

  it.each([
    ['h1', () => h1()],
    ['「再匯出一次」', () => screen.getByRole('link', { name: '再匯出一次' })],
  ])('名單到期，焦點在還在畫面上的 %s：不動', async (_, pick) => {
    const w = await start({ exports: [listAt(T)] })
    const target = pick()
    target.focus()
    expect(document.activeElement).toBe(target)
    listGone(w)
    await until(T + 2 * SEC)
    seesListExpired()
    expect(document.activeElement).toBe(target)
  })

  it('製作中變成做好了：不搶焦點', async () => {
    const w = await start({ exports: [preparing()], events: [] })
    blur()
    w.patch(csvAt(T))
    await advance(5 * SEC)
    expect(download()).toBeTruthy()
    expect(document.activeElement).toBe(document.body)
  })

  it('打開時就已到期：焦點照舊在 h1', async () => {
    await start({ exports: [expired()] })
    expect(document.activeElement).toBe(h1())
  })
})

/** 畫面上一直都在、看不見的讀屏區：現在是空的那幾個 */
const emptyRegions = () => screen.queryAllByRole('status').filter((s) => s.textContent === '')

describe('讀屏', () => {
  it.each([
    ['CSV', () => csvAt(T), csvGone, CSV_SAY],
    ['名單', () => listAt(T), listGone, LIST_SAY],
  ])('%s 開著時到期：寫進早就在頁面上的 role="status"', async (_, make, gone, say) => {
    const w = await start({ exports: [make()] })
    const before = emptyRegions()
    expect(said()).not.toContain(say)
    gone(w)
    await until(T + 2 * SEC)
    const hit = screen.getAllByRole('status').find((s) => s.textContent === say)
    expect(hit, `沒有整句「${say}」的 status`).toBeTruthy()
    expect(before).toContain(hit)
    expect(hit!.tagName).toBe('P')
    expect(hit!.classList.contains('sr')).toBe(true)
  })

  it('先 CSV 後名單：兩次各唸那一句', async () => {
    const w = await start({ exports: [both()] })
    csvGone(w)
    await until(T + 2 * SEC)
    expect(said()).toContain(CSV_SAY)
    listGone(w)
    await until(T + 33 * SEC)
    expect(said()).toContain(LIST_SAY)
  })

  it('打開時 CSV 已過期：不唸；之後名單到期才唸名單那句', async () => {
    const w = await start({ exports: [listAt(T)] })
    expect(said()).not.toContain(CSV_SAY)
    listGone(w)
    await until(T + 2 * SEC)
    expect(said()).toContain(LIST_SAY)
    expect(said()).not.toContain(CSV_SAY)
  })

  it('在背景時兩個都過了，回來：只唸名單那句', async () => {
    const w = await start({ exports: [both()] })
    await visibility('hidden')
    listGone(w)
    await until(T + 5 * MIN)
    await visibility('visible')
    await advance(500)
    expect(said()).toContain(LIST_SAY)
    expect(said().join('')).not.toContain(CSV_SAY)
  })

  it('打開時就已到期：不唸', async () => {
    await start({ exports: [expired()] })
    await advance(5 * SEC)
    expect(said().join('')).not.toContain(CSV_SAY)
    expect(said().join('')).not.toContain(LIST_SAY)
  })

  it('手動重讀才發現名單到期（開著時到期）：也唸', async () => {
    const w = await start({ exports: [listAt(NOW + HOUR)], suppressedSince: null })
    listGone(w)
    await click(screen.getByRole('button', { name: '再算一次' }))
    await advance(500)
    seesListExpired()
    expect(said()).toContain(LIST_SAY)
  })
})

describe('「還有多久」每分鐘更新', () => {
  it('CSV 與名單的剩餘時間都會變', async () => {
    await start({ exports: [csvAt(NOW + 3 * HOUR + 30 * SEC, { expires_at: iso(NOW + 5 * HOUR + 30 * SEC) })] })
    expect(lifeline()).toContain('還有 3 小時')
    expect(lifeline()).toContain('還有 5 小時')
    await until(NOW + 61 * SEC)
    expect(lifeline()).toContain('還有 2 小時 59 分鐘')
    expect(lifeline()).toContain('還有 4 小時 59 分鐘')
    await until(NOW + 121 * SEC)
    expect(lifeline()).toContain('還有 2 小時 58 分鐘')
    expect(lifeline()).toContain('還有 4 小時 58 分鐘')
  })

  it('剩下不到 1 分鐘照實寫，後端還說可以用時不寫負數', async () => {
    await start({ exports: [csvAt(NOW + 100 * SEC)] })
    await until(NOW + 70 * SEC)
    expect(lifeline()).toContain('還有不到 1 分鐘')
    await until(NOW + 4 * MIN)
    expect(lifeline()).toContain('還有不到 1 分鐘')
  })
})
