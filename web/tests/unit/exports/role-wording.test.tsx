// @vitest-environment jsdom
/** 只有 403 FORBIDDEN 才說是角色問題；上一次的「沒有開始」不留到下一次打開的對話框。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EXPORTS, FIELDS, ME, box, clickDialog, clickEl, debounce, dialog, fail, once, openDialog, pageText, problem,
  ready, resetAll, settle, until,
} from '../../acceptance/export-create-ui/fixtures'

afterEach(resetAll)

const notForbidden = () => problem(403, 'CSRF_INVALID')
const ROLE = '你的角色已經不能看這裡'

describe('不是角色問題的 403', () => {
  it('受眾換版重讀：寫讀不到新的條件', async () => {
    const w = await ready()
    w.on('GET', AUD, notForbidden)
    w.bump()
    await clickEl(box('手機'))
    await debounce()
    await debounce()
    await until('重讀失敗', () => pageText().includes('現在讀不到新的條件'))
    expect(pageText()).not.toContain(ROLE)
  })

  it('欄位區塊：寫暫時讀不到欄位', async () => {
    const w = await ready()
    // 欄位被調成高度敏感 → 送出被擋 400 → 重讀欄位
    w.restrict('姓名')
    w.on('GET', FIELDS, notForbidden)
    await openDialog()
    await clickDialog('開始製作')
    await settle()
    await debounce()
    expect(pageText()).toContain('暫時讀不到欄位')
    expect(pageText()).not.toContain(ROLE)
  })
})

describe('「這次沒有開始製作。可以再按一次。」', () => {
  it('取消後再打開就不在了', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, notForbidden)
    await openDialog()
    once(w, 'GET', ME, fail['401'])
    await clickDialog('開始製作')
    await settle(10)
    expect(dialog()!.textContent).toContain('這次沒有開始製作。可以再按一次。')
    await clickDialog('取消')
    await openDialog()
    expect(dialog()!.textContent).not.toContain('這次沒有開始製作')
  })
})
