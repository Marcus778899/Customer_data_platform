// @vitest-environment jsdom
// 「剛被改過」整頁只寫一次：上方先說、重讀才失敗，或上方已經收掉、重讀失敗那一塊自己說
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EXPORTS, box, clickDialog, clickEl, clickPage, debounce, fail, hold, mainEl, norm, once, problem, ready, resetAll,
  settle, startSend, type CWorld,
} from '../../acceptance/export-create-ui/fixtures'

afterEach(resetAll)

const count = () => (norm(mainEl()).replace(/\s+/g, '').match(/剛被[^「」]{0,20}改過/g) ?? []).length
async function settled() {
  await settle()
  await debounce()
  await debounce()
}
/** 受眾改版，改勾選讓人數發現 */
async function bump(w: CWorld) {
  w.bump()
  await clickEl(box('手機'))
  await settled()
}
/** 送出不明 → 查結果還沒看到 → 再送被 409 擋 */
async function blockedByConflict() {
  const w = await ready()
  once(w, 'POST', EXPORTS, fail.offline)
  await startSend()
  await clickDialog('查結果')
  await settle()
  await clickDialog('取消')
  once(w, 'POST', EXPORTS, () => {
    w.bump()
    return problem(409, 'AUDIENCE_CONFLICT')
  })
  await clickPage('再送一次')
  await clickDialog('再送一次')
  await settled()
  return w
}
async function failNextReread(w: CWorld) {
  const audience = hold(w, 'GET', AUD)
  await bump(w)
  await audience.release(fail['500'])
  await settled()
}

describe('同一句寫兩次的兩種先後', () => {
  it('上方先說了換版，之後重讀失敗：下面只寫「讀不到新的條件」', async () => {
    const w = await blockedByConflict()
    await failNextReread(w)
    expect(count()).toBe(1)
    expect(norm(mainEl())).toContain('讀不到新的條件。')
  })

  it('打開對話框收掉上方，之後重讀失敗：只有下面那一塊說', async () => {
    const w = await blockedByConflict()
    await clickPage('再送一次')
    await clickDialog('取消')
    await failNextReread(w)
    expect(count()).toBe(1)
    expect(mainEl().querySelector('.ex-notice')).toBeNull()
  })

  it('再換一版又讀到了：上方寫新的版號，一次', async () => {
    const w = await blockedByConflict()
    await clickPage('再送一次')
    await clickDialog('取消')
    await bump(w)
    expect(count()).toBe(1)
    expect(norm(mainEl().querySelector('.ex-notice'))).toContain('現在是第 5 版')
  })
})
