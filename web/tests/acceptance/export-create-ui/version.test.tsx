// @vitest-environment jsdom
/** 換版（定案 1.3）：重讀、停住、版本說明、409。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EVENTDEFS, ME_REF, PREVIEW, advance, box, check, clickDialog, clickPage, cond, countsFor, debounce, dialog,
  exportButton, fail, hold, json, nameOf, off, once, openCreate, openDialog, pageControl, pageText, pick, problem, ready,
  resetAll, startSend, until, loaded, type CWorld,
} from './fixtures'

afterEach(resetAll)

const rail = () => pageText()
const canGo = () => { const b = exportButton(); return !!b && !off(b) }
const NOTE = (n: number, who = '剛被林佳穎改過') => `「高價值沉睡客戶」${who}，現在是第 ${n} 版。條件已經換成新的，請先看過再匯出。勾選都還在。`
const gets = (w: CWorld) => w.count('GET', AUD)
const preview = (version: number) => () =>
  json({ segment_version: version, counts: countsFor(['EMAIL', 'PHONE']), as_of: new Date(Date.now()).toISOString() })
const recheck = async () => {
  await check('會員編號')
  await debounce()
}

describe('人數的版本跟畫面上的條件比', () => {
  it('人數比較新：重讀受眾，換好就直接用這次的人數，寫版本說明', async () => {
    const w = await ready()
    w.bump()
    const n = w.previews().length
    const reads = gets(w)
    await recheck()
    await until('第 4 版', () => rail().includes(cond(4)))
    await debounce()
    expect(w.previews().length, '不必重算').toBe(n + 1)
    expect(gets(w)).toBeGreaterThan(reads)
    expect(rail()).toContain(NOTE(4))
    expect(rail()).not.toContain(cond(3))
    expect(box('Email').checked && box('手機').checked && box('姓名').checked && box('會員編號').checked).toBe(true)
    expect(canGo()).toBe(true)
  })

  it('重讀中：舊的白話句留著、不能按', async () => {
    const w = await ready()
    const h = hold(w, 'GET', AUD)
    w.bump()
    await recheck()
    expect(rail()).toContain(cond(3))
    expect(rail()).not.toContain('現在是第 4 版')
    expect(canGo()).toBe(false)
    expect(rail()).toContain('算好就可以按。')
    await h.release()
    await until('第 4 版', () => rail().includes(cond(4)))
  })

  it('updated_by 是 null：寫「剛用管理金鑰改過」', async () => {
    const w = await ready()
    w.bump(4, null)
    await recheck()
    await until('說明', () => /「高價值沉睡客戶」[^。]*管理金鑰[^。]*改過，現在是第 4 版。/.test(rail()))
  })

  it('第一次顯示就是新版：不寫版本說明', async () => {
    await ready({ seg: { version: 4 } })
    expect(rail()).not.toContain('條件已經換成新的')
  })

  it('人數比較舊：重算人數直到相同', async () => {
    const w = openCreate({ seg: { version: 4 } })
    await loaded()
    await debounce()
    once(w, 'POST', PREVIEW, preview(3))
    const n = w.previews().length
    await pick('Email', '手機')
    await debounce()
    expect(w.previews().length).toBe(n + 2)
    await until('可以按', canGo)
  })

  it('重讀失敗：停住、舊的留著、不自己一直重試；按重試才再讀', async () => {
    const w = await ready()
    w.on('GET', AUD, fail['500'])
    w.bump()
    await recheck()
    await until('讀不到', () => /「高價值沉睡客戶」剛被改過.*讀不到新的條件/.test(rail()))
    expect(rail()).toContain(cond(3))
    expect(rail()).toMatch(/讀到新的條件.{0,4}匯出/)
    expect(canGo()).toBe(false)
    const reads = gets(w)
    const n = w.previews().length
    await advance(120_000)
    expect(gets(w)).toBe(reads)
    expect(w.previews().length).toBe(n)
    w.off('GET', AUD)
    await clickPage('重試')
    await until('第 4 版', () => rail().includes(cond(4)))
    await debounce()
    expect(rail()).toContain(NOTE(4))
    expect(canGo()).toBe(true)
  })

  it('重讀失敗之後，下一次人數回來仍比較新才再讀', async () => {
    const w = await ready()
    w.on('GET', AUD, fail['500'])
    w.bump()
    await recheck()
    await until('讀不到', () => /讀不到新的條件/.test(rail()))
    w.off('GET', AUD)
    const reads = gets(w)
    await check('裝置 ID')
    await debounce()
    await until('第 4 版', () => rail().includes(cond(4)))
    expect(gets(w)).toBeGreaterThan(reads)
  })

  it('連續換兩次（3 → 4 → 5）：中間那一版不可以放開按鈕', async () => {
    const w = await ready()
    const h = hold(w, 'GET', AUD)
    w.bump(4)
    await recheck()
    expect(canGo()).toBe(false)
    w.bump(5)
    await check('裝置 ID')
    await debounce()
    await h.release(() => json({
      segment_id: 'x', name: '高價值沉睡客戶', version: 4, description: null, updated_by: ME_REF, updated_at: '2026-12-28T06:32:00Z', references: [],
      definition: { tree: { op: 'AND', children: [{ type: 'attribute', field: 'city', operator: 'EQ', value: cond(4) }] }, exclusions: [] },
    }))
    if (!rail().includes(cond(5))) expect(canGo(), '第 4 版跟人數（第 5 版）不同，不可放開').toBe(false)
    await debounce()
    await until('第 5 版', () => rail().includes(cond(5)))
    await debounce()
    await until('可以按', canGo)
    await openDialog()
    await clickDialog('開始製作')
    expect(w.posts()[0].segment_version).toBe(5)
  })

  it('重讀還沒回來又改勾選：重讀照走、人數照新勾選', async () => {
    const w = await ready()
    const h = hold(w, 'GET', AUD)
    w.bump()
    await recheck()
    await check('裝置 ID')
    await debounce()
    expect(canGo()).toBe(false)
    await h.release()
    await debounce()
    await until('可以按', canGo)
    expect(rail()).toContain(cond(4))
    expect(w.previews().at(-1)!.identifiers).toContain('DEVICE_ID')
  })
})

describe('建立回 409 版本', () => {
  it('對話框關掉、寫說明、受眾名稱人數一起重來、勾選還在；要再按一次', async () => {
    const w = await ready()
    w.bump()
    const n = w.previews().length
    const dict = w.count('GET', EVENTDEFS)
    await startSend()
    await debounce()
    expect(dialog()).toBeNull()
    expect(rail()).toMatch(/還沒有開始製作。「高價值沉睡客戶」剛被林佳穎改過，現在是第 4 版。.*看過再按一次/)
    expect(rail()).toContain(cond(4))
    expect(w.previews().length).toBeGreaterThan(n)
    expect(w.count('GET', EVENTDEFS)).toBeGreaterThan(dict)
    expect(w.posts()).toHaveLength(1)
    expect(box('姓名').checked).toBe(true)
    await until('可以按', canGo)
    expect(document.activeElement).not.toBe(document.body)
    await openDialog()
    expect(rail(), '打開對話框時收掉上方的說明').not.toContain('還沒有開始製作。')
    await clickDialog('開始製作')
    expect(w.posts()[1].segment_version).toBe(4)
  })

  it('舊的人數作廢：重算回來之前不能按', async () => {
    const w = await ready()
    w.bump()
    const h = hold(w, 'POST', PREVIEW)
    await startSend()
    await debounce()
    expect(canGo()).toBe(false)
    await h.release()
    await debounce()
    await until('可以按', canGo)
  })

  it('算太久也一起作廢：409 之後重算', async () => {
    const w = openCreate({ before: (world) => world.on('POST', PREVIEW, () => problem(503, 'AUDIENCE_QUERY_TIMEOUT')) })
    await loaded()
    await pick('Email')
    w.off('POST', PREVIEW)
    w.bump()
    await clickPage('不等人數，直接做…')
    expect(dialog()!.textContent).toContain('人數做好才知道')
    expect(dialog()!.textContent).not.toMatch(/1,(102|190|248)/)
    await clickDialog('開始製作')
    await debounce()
    expect(w.posts()[0].segment_version).toBe(3)
    await until('可以按', () => nameOf(exportButton()!) === '匯出 1,102 人…' && canGo())
    expect(pageControl('不等人數，直接做…')).toBeUndefined()
  })

  it('還沒讀到：寫正在讀；讀不到：寫讀不到並給重試', async () => {
    const w = await ready()
    w.bump()
    const h = hold(w, 'GET', AUD)
    await startSend()
    await debounce()
    expect(rail()).toContain('還沒有開始製作。')
    expect(rail()).toMatch(/剛被改過.*正在讀/)
    await h.release(fail['500'])
    expect(rail()).toMatch(/讀不到新的條件/)
    expect(pageControl('重試')).toBeTruthy()
    expect(canGo()).toBe(false)
  })

  it('換版說明只留最新的一則', async () => {
    const w = await ready()
    w.bump()
    await recheck()
    await until('第 4 版', () => rail().includes(NOTE(4)))
    await debounce()
    w.bump(5)
    await check('裝置 ID')
    await debounce()
    await until('第 5 版', () => rail().includes(NOTE(5)))
    expect(rail()).not.toContain(NOTE(4))
  })
})
