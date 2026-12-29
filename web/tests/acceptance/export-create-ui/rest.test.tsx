// @vitest-environment jsdom
/** 其他：確認對話框寫什麼、每個建立相關請求的時間上限、有未確認時的整頁已刪除與 4xx。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EXPORTS, FIELDS, LIST, ME, PREVIEW, advance, atLogin, check, clickDialog, clickPage, debounce, dialog, expectNoIds, fail, h1, h1Text,
  hang, once, openCreate, openDialog, pageControl, pageText, problem, ready, resetAll, settle, startSend, until, type CWorld,
} from './fixtures'

afterEach(resetAll)

async function notSeen(w: CWorld) {
  once(w, 'POST', EXPORTS, fail.offline)
  await startSend()
  await clickDialog('查結果')
  await settle()
  await clickDialog('取消')
}

it('確認對話框寫清楚交出去的是什麼', async () => {
  await ready()
  await openDialog()
  const t = dialog()!.textContent!
  for (const s of [
    '匯出「高價值沉睡客戶」的名單？', '1,190', 'Email', '手機', '姓名', '412 人不知道有沒有', '沒有遮罩的個資', '7 天', '180 天', '收不回', '匯出紀錄',
  ]) expect(t).toContain(s)
  expectNoIds()
})

it('主要畫面不出現欄位代碼與敏感等級代碼', async () => {
  await ready()
  expect(document.body.textContent).not.toMatch(/member_tier|registered_on|id_card_no|RESTRICTED|INTERNAL|PUBLIC|PII/)
})

describe('沒有回應等於斷線：每個請求都有時間上限', () => {
  it('讀已有的', async () => {
    const w = await ready()
    await openDialog()
    once(w, 'GET', EXPORTS, () => hang())
    await clickDialog('開始製作')
    await advance(90_000)
    expect(dialog()!.textContent).toContain('沒有開始製作，現在連不上伺服器。')
    expect(w.posts()).toHaveLength(0)
  })
  it('送出', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, () => hang())
    await startSend()
    await advance(90_000)
    expect(dialog()!.textContent).toContain('連線中斷，不確定有沒有開始製作。')
  })
  it('查結果', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail.offline)
    await startSend()
    once(w, 'GET', EXPORTS, () => hang())
    await clickDialog('查結果')
    await advance(90_000)
    expect(dialog()!.textContent).toContain('還是查不到')
  })
  it('找正在製作的那一份', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, () => problem(409, 'EXPORT_IN_PROGRESS'))
    await startSend()
    once(w, 'GET', EXPORTS, () => hang())
    await clickDialog('看正在製作的那一份')
    await advance(90_000)
    expect(window.location.pathname).toBe('/exports')
  })
  it('確認登入', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail.offline)
    await startSend()
    once(w, 'GET', EXPORTS, fail['401'])
    await clickDialog('查結果')
    once(w, 'GET', ME, () => hang())
    await clickDialog('重新登入')
    await advance(90_000)
    expect(dialog()!.textContent).toContain('確認不了登入狀態')
    expect(atLogin()).toBe(false)
  })
})

describe('有未確認的時候整頁已刪除', () => {
  it.each([['人數 404', 'preview'], ['重讀受眾 404', 'audience']] as const)('%s：多一句先前那一次可能已經做成', async (_, how) => {
    const w = await ready()
    await notSeen(w)
    if (how === 'preview') once(w, 'POST', PREVIEW, () => problem(404, 'AUDIENCE_NOT_FOUND'))
    else {
      w.bump()
      w.on('GET', AUD, () => problem(404, 'AUDIENCE_NOT_FOUND'))
    }
    await check('會員編號')
    await debounce()
    await until('整頁已刪除', () => h1Text() === '這個受眾已經被刪除')
    expect(document.activeElement).toBe(h1())
    expect(pageText()).toMatch(/先前送出的.{0,8}可能已經做成.*匯出紀錄/)
    expect(pageControl('看匯出紀錄')!.getAttribute('href')).toBe(LIST)
  })
})

it('有未確認的時候被其他 4xx 擋：只寫請求編號，不叫人重新整理', async () => {
  const w = await ready()
  await notSeen(w)
  once(w, 'POST', EXPORTS, () => problem(422, 'SOMETHING'))
  await clickPage('再送一次')
  await clickDialog('再送一次')
  await settle()
  expect(dialog()).toBeNull()
  expect(pageText()).toContain('REQ-SOMETHING')
  expect(pageText()).not.toContain('重新整理')
  expect(pageControl('再送一次')).toBeTruthy()
})

it('欄位 404 照 5xx', async () => {
  openCreate({ before: (w) => w.on('GET', FIELDS, () => problem(404, 'NOT_FOUND')) })
  await until('欄位讀不到', () => pageText().includes('暫時讀不到欄位'))
})

it('「還沒看到」的對話框列出這次會送出的內容，改過選項後是改過的（定案 G9）', async () => {
  const w = await ready()
  once(w, 'POST', EXPORTS, fail.offline)
  await startSend()
  await clickDialog('查結果')
  await settle()
  for (const s of ['Email', '手機', '姓名']) expect(dialog()!.textContent).toContain(s)
  await clickDialog('取消')
  await check('會員等級')
  await debounce()
  await clickPage('再送一次')
  await settle()
  expect(dialog()!.textContent).toContain('會員等級')
})
