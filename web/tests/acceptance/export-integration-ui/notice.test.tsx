// @vitest-environment jsdom
/**
 * 勾選頁的說明（派工單驗收條件 8；export-create-ui 第 2 次審查建議 1、2）：條件換版與欄位被取消同時發生時兩件事都說，
 * 同一件事不會在上方與右欄各寫一次。比對整頁文字，不限定位置。假後端的檢查順序是 400 → 409，所以要先出 409 的那一次
 * 把欄位暫時調回可匯出。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { API, SID, problem, resetAll } from '../export-records-ui/fixtures'
import {
  box, clickDialog, clickEl, clickPage, debounce, dialog, enabledExport, findBox, hold, loaded, once, pageControl,
  pageText, pick, settle, startSend, until, type CWorld,
} from '../export-create-ui/fixtures'
import { CREATE, openWorld, type IWorld } from './fixtures'

afterEach(resetAll)

const LONG = 60_000
const FIELDS = `${API}/fields`
const NAMED = /「姓名」剛被改成高度敏感/g
const CHANGED = /剛被林佳穎改過/g
const times = (re: RegExp) => pageText().match(re)?.length ?? 0

async function ready() {
  const w = openWorld({ path: CREATE })
  await loaded()
  await pick('Email', '手機', '姓名')
  await until('可以匯出', enabledExport)
  return w
}
/** 只讓「可以附上的欄位」那個讀取壞掉（名稱字典用的是另一組參數） */
const attributesQuery = (search: string) => search.includes('scope=PROFILE')
function breakAttributes(w: IWorld) {
  const real = globalThis.fetch
  w.on('GET', FIELDS, (c) => {
    if (attributesQuery(c.search)) return problem(500, 'INTERNAL_ERROR')
    w.off('GET', FIELDS)
    const out = real(c.path + c.search)
    w.api.calls.pop()
    breakAttributes(w)
    return out
  })
}
async function retry(w: IWorld) {
  w.off('GET', FIELDS)
  await until('有重試', () => pageControl('重試'))
  await clickPage('重試')
  await debounce()
  await until('取消勾選', () => !findBox('姓名'))
}
/** 改勾選讓人數重算，頁面才發現受眾又換版 */
async function recount(w: IWorld) {
  await clickEl(box('手機'))
  await debounce()
  await debounce()
  await until('條件換成新版', () => pageText().includes(`分店版本${w.segment.version}`))
  await settle(8)
}
async function send() {
  await startSend()
  await settle()
  await debounce()
  expect(dialog()).toBeNull()
}
function expectBothOnce(version: number) {
  expect(times(NAMED), `「姓名」被取消要說、而且只說一次：${pageText()}`).toBe(1)
  expect(times(CHANGED), `受眾換版要說、而且只說一次：${pageText()}`).toBe(1)
  expect(pageText()).toContain(`剛被林佳穎改過，現在是第 ${version} 版`)
}

describe('沒有未確認的：被 409 擋之後欄位又被取消，換版也要說', () => {
  it('400 且欄位重讀失敗 → 再送遇到 409 → 按重試「姓名」被取消 → 條件又被改', async () => {
    const w = await ready()
    w.setSensitivity('姓名', 'RESTRICTED')
    breakAttributes(w)
    await send() // 400
    expect(pageText()).toContain('現在讀不到是哪一個')

    w.setSensitivity('姓名', 'PII')
    w.bump()
    await send() // 409
    await until('第 4 版', () => pageText().includes('分店版本4'))

    w.setSensitivity('姓名', 'RESTRICTED')
    await retry(w)
    w.bump()
    await recount(w)

    expectBothOnce(5)
    expect(w.posts().map((b) => b.segment_version)).toEqual([3, 3])
    expect(w.rejected).toEqual([])
    expect(w.exports).toEqual([])
  }, LONG)

  it('400 且欄位讀很慢 → 再送遇到 409 → 欄位先回來，新條件後回來', async () => {
    const w = await ready()
    const fields = hold(w as unknown as CWorld, 'GET', FIELDS, (c) => attributesQuery(c.search))
    w.setSensitivity('姓名', 'RESTRICTED')
    await send() // 400

    w.setSensitivity('姓名', 'PII')
    w.bump()
    const audience = hold(w as unknown as CWorld, 'GET', `${API}/audiences/${SID}`)
    await send() // 409

    w.setSensitivity('姓名', 'RESTRICTED')
    await fields.release()
    await until('取消勾選', () => !findBox('姓名'))
    await audience.release()
    await debounce()
    await until('第 4 版', () => pageText().includes('分店版本4'))
    await settle(8)

    expectBothOnce(4)
    expect(w.posts().map((b) => b.segment_version)).toEqual([3, 3])
    expect(w.exports).toEqual([])
  }, LONG)
})

describe('有未確認又被擋之後：同一件事不在上方與右欄各寫一次', () => {
  /** 送出斷線（後端沒做成）→ 查結果還沒看到 */
  async function unseen() {
    const w = await ready()
    once(w, 'POST', `${API}/exports`, () => Promise.reject(new TypeError('Failed to fetch')))
    await startSend()
    await clickDialog('查結果')
    await settle()
    return w
  }
  async function resend() {
    await clickDialog('再送一次')
    await settle()
    await debounce()
    expect(dialog()).toBeNull()
  }
  async function openAndCancel() {
    // 有未確認時匯出鈕不能按，從右欄的「再送一次」打開
    await clickPage('再送一次')
    await clickDialog('取消')
    await settle()
  }

  it('被 409 擋 → 打開對話框再取消 → 條件又被改', async () => {
    const w = await unseen()
    w.bump()
    await resend() // 409
    await until('第 4 版', () => pageText().includes('分店版本4'))
    await openAndCancel()
    w.bump()
    await recount(w)

    expect(times(CHANGED), `受眾換版只說一次：${pageText()}`).toBe(1)
    expect(pageText()).toContain('剛被林佳穎改過，現在是第 5 版')
    expect(pageControl('再送一次')).toBeTruthy()
    expect(w.posts().map((b) => b.segment_version)).toEqual([3, 3])
    expect(w.exports).toEqual([])
  }, LONG)

  it('被 400 擋且欄位讀不到 → 打開對話框再取消 → 按重試', async () => {
    const w = await unseen()
    w.setSensitivity('姓名', 'RESTRICTED')
    breakAttributes(w)
    await resend() // 400
    expect(pageText()).toContain('現在讀不到是哪一個')
    await openAndCancel()
    await retry(w)
    await settle(8)

    expect(times(NAMED), `「姓名」只點名一次：${pageText()}`).toBe(1)
    expect(pageControl('再送一次')).toBeTruthy()
    expect(w.posts()).toHaveLength(2)
    expect(w.exports).toEqual([])
  }, LONG)
})
