// @vitest-environment jsdom
/**
 * 第 2 輪第 7 項：建立遇到 CSRF_INVALID 時的自動換新與重送。
 * 離開了就不重送；換新的檢查有時間上限；換新途中登入過期要說沒有開始製作。
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  EXPORTS, ME, PREVIEW, advance, atLogin, box, clickDialog, clickEl, clickPage, debounce, dialog, dialogControl, fail, goto, hang, hold,
  off, once, openDialog, pageControl, pageText, problem, ready, resetAll, settle, startSend, until, enabledExport,
} from './fixtures'

afterEach(resetAll)

const csrf = () => problem(403, 'CSRF_INVALID')

describe('7 離開之後不自動重送', () => {
  it('扣住第一次的回應 → 離開 → 放行回 CSRF_INVALID：POST 只有 1 次', async () => {
    const w = await ready()
    const post = hold(w, 'POST', EXPORTS)
    await startSend()
    await goto('/audience')
    await post.release(csrf)
    await settle(10)
    expect(w.posts()).toHaveLength(1)
    expect(w.exports).toHaveLength(0)
    expect(window.location.pathname).toBe('/audience')
  })

  it('換到新值的途中（/auth/me 還沒回）離開：POST 也只有 1 次', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, csrf)
    await openDialog()
    const me = hold(w, 'GET', ME)
    await clickDialog('開始製作')
    expect(me.count(), '要卡在換新值').toBeGreaterThan(0)
    await goto('/audience')
    await me.release()
    await settle(10)
    expect(w.posts()).toHaveLength(1)
    expect(w.exports).toHaveLength(0)
    expect(window.location.pathname).toBe('/audience')
  })

  // 現在就是對的：防止改壞
  it('留在原頁：自動重送一次、只做出 1 份', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, csrf)
    await startSend()
    await settle(10)
    expect(w.posts()).toHaveLength(2)
    expect(w.posts()[1]).toEqual(w.posts()[0])
    expect(w.exports).toHaveLength(1)
    expect(window.location.pathname).toBe(`/exports/${w.exports[0].export_id}`)
  })
})

describe('7 換新值的檢查', () => {
  it('/auth/me 一直不回：時間到了是「不確定」，對話框可以關', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, csrf)
    await openDialog()
    w.on('GET', ME, () => hang())
    await clickDialog('開始製作')
    await advance(90_000)
    expect(dialog()!.textContent).toMatch(/不確定有沒有開始製作/)
    expect(off(dialogControl('取消')!)).toBe(false)
    await clickDialog('取消')
    expect(dialog()).toBeNull()
    expect(pageControl('查結果')).toBeTruthy()
    expect(w.posts()).toHaveLength(1)
  })

  it('人數重算時 /auth/me 一直不回：時間到了不會一直「計算中」', async () => {
    const w = await ready()
    once(w, 'POST', PREVIEW, csrf)
    w.on('GET', ME, () => hang())
    await clickEl(box('手機'))
    await debounce()
    await advance(90_000)
    expect(pageControl('再算一次')).toBeTruthy()
  })

  // 連不上、伺服器錯誤現在就當「不確定」：防止改壞
  it.each([['連不上', fail.offline], ['500', fail['500']]] as const)('/auth/me %s：當「不確定」，可以查結果', async (_, make) => {
    const w = await ready()
    once(w, 'POST', EXPORTS, csrf)
    await openDialog()
    once(w, 'GET', ME, make)
    await clickDialog('開始製作')
    await settle(10)
    expect(dialog()!.textContent).toMatch(/不確定有沒有開始製作/)
    expect(dialogControl('查結果')).toBeTruthy()
    expect(w.posts()).toHaveLength(1)
  })

  it.each([['還登入著', null], ['連不上', fail.offline]] as const)('/auth/me 401、再問卻%s：回到確認內容，寫「這次沒有開始製作」', async (_, again) => {
    const w = await ready()
    once(w, 'POST', EXPORTS, csrf)
    await openDialog()
    once(w, 'GET', ME, () => {
      if (again) once(w, 'GET', ME, again)
      return fail['401']()
    })
    await clickDialog('開始製作')
    await settle(10)
    expect(atLogin()).toBe(false)
    expect(dialogControl('開始製作'), '回到確認內容').toBeTruthy()
    expect(dialog()!.textContent).toContain('這次沒有開始製作')
    expect(w.posts()).toHaveLength(1)
    // 再按一次照常做成
    await clickDialog('開始製作')
    await settle(10)
    expect(w.exports).toHaveLength(1)
  })

  // 現在就是對的：防止改壞
  it('人數的 CSRF_INVALID 照樣自動重送', async () => {
    const w = await ready()
    const n = w.previews().length
    once(w, 'POST', PREVIEW, csrf)
    await clickEl(box('手機'))
    await debounce()
    await until('重算好', enabledExport)
    expect(w.previews().length).toBe(n + 2)
    expect(pageText()).not.toContain('沒有算出來')
    await clickPage(/^匯出 [\d,]+ 人…$/)
  })
})
