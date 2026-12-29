// @vitest-environment jsdom
/** entry-hold-ui 驗收條件 3、4、7（對話框鍵盤與焦點）：放行、略過、恢復入口，以及送出後的各種結果。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  HOLDS, NEWBIE, RELEASE_TITLE, SKIP_TITLE, cleanup, countBox, deferred, dlg, expectNoIds, findButton, findDialog, flashWith,
  hasControl, hold, holdsLink, json, main, noteBox, off, openHolds, openRelease, openSkip, posts, problem, releaseButton,
  releaseLabel, resetEnv, resolved, screen, second, skipLabel, submitRelease, teardown, text, userEvent, waitFor, within, zero,
} from './fixtures'
import type { Hold } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const ID = hold().hold_id
const RELEASE = `POST ${HOLDS}/${ID}/release`
const SKIP = `POST ${HOLDS}/${ID}/skip`
const ONE = `GET ${HOLDS}/${ID}`
const body = (api: ReturnType<typeof openHolds>['api'], i = 0) => posts(api)[i].body as { waiting_count: number; note?: string | null }
const dlgText = () => text(dlg())
const buttons = () => within(dlg()).getAllByRole('button').map((b) => b.textContent?.trim())
const reads = (api: ReturnType<typeof openHolds>['api']) => api.calls.filter((c) => c.method === 'GET' && c.path === `${HOLDS}/${ID}`)
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

describe('放行', () => {
  it('寫人數、旅程、受眾、後果；焦點在說明；沒打人數不能送', async () => {
    const { api } = openHolds()
    await openRelease()
    for (const s of ['12,480', '棄單挽回', '近期活躍客戶', '第 1 版', '放行後不能收回']) expect(dlgText()).toContain(s)
    expect(document.activeElement).toBe(noteBox())
    expect(noteBox().getAttribute('maxlength')).toBe('200')
    expect(countBox().getAttribute('inputmode')).toBe('numeric')
    expect(dlgText()).toContain('輸入人數 12,480 以確認')
    expect(off(releaseButton())).toBe(true)
    await userEvent.click(releaseButton())
    await userEvent.type(countBox(), '{Enter}')
    expect(posts(api)).toEqual([])
    expectNoIds()
  })

  it.each(['12480', '12,480', '12 480', ' 12480 ', '１２４８０', '１２，４８０'])('人數接受「%s」', async (typed) => {
    openHolds()
    await openRelease()
    await userEvent.type(countBox(), typed)
    expect(off(releaseButton())).toBe(false)
  })

  it('打錯：離開欄位才標「跟等待的人數不一樣」，按鈕不能按', async () => {
    const { api } = openHolds()
    await openRelease()
    await userEvent.type(countBox(), '1248')
    expect(dlgText()).not.toContain('跟等待的人數不一樣')
    expect(off(releaseButton())).toBe(true)
    await userEvent.tab()
    await waitFor(() => expect(dlgText()).toContain('跟等待的人數不一樣'))
    expect(countBox().getAttribute('aria-invalid')).toBe('true')
    await userEvent.click(releaseButton())
    expect(posts(api)).toEqual([])
  })

  it('成功：送 waiting_count 與說明、成功提示寫回應的人數且不自動消失、焦點到提示、卡片移除、待處理數重讀', async () => {
    const { api, world } = openHolds({ holds: [hold(), second()] })
    await waitFor(() => expect(holdsLink().textContent).toContain('2'))
    await openRelease()
    // 確認後又有人離開受眾：回應是實際人數
    world.patch(ID, { waiting_count: 12455 })
    await submitRelease('12480', '已跟行銷確認。')
    await closed()
    const flash = await flashWith('已放行 12,455 人')
    expect(text(flash)).toContain('正在陸續進入「棄單挽回」')
    expect(body(api)).toEqual({ waiting_count: 12480, note: '已跟行銷確認。' })
    expect(posts(api)).toHaveLength(1)
    expect(posts(api)[0].headers['x-xsrf-token']).toBeTruthy()
    expect(within(flash.closest('.flash, [role="status"]') as HTMLElement).getByRole('link', { name: '看旅程進度' })).toBeTruthy()
    await waitFor(() => expect(flash.contains(document.activeElement)).toBe(true))
    await waitFor(() => expect(hasControl(/放行「棄單挽回」/)).toBe(false))
    await waitFor(() => expect(within(holdsLink()).getByLabelText(/1 批/).textContent).toBe('1'))
    await new Promise((r) => setTimeout(r, 6500))
    expect(main()).toContain('已放行 12,455 人')
    await userEvent.click(screen.getByRole('button', { name: /關閉/ }))
    await waitFor(() => expect(main()).not.toContain('已放行 12,455 人'))
  })

  it('送出中：兩顆鈕鎖住、Esc 無效、不會送兩次', async () => {
    const gate = deferred<Response>()
    const { api } = openHolds({ routes: { [RELEASE]: () => gate.promise } })
    await openRelease()
    await submitRelease()
    const busy = await within(dlg()).findByRole('button', { name: /放行中/ })
    expect(off(busy)).toBe(true)
    expect(off(within(dlg()).getByRole('button', { name: '取消' }))).toBe(true)
    await userEvent.click(busy)
    await userEvent.click(within(dlg()).getByRole('button', { name: '取消' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeNull()
    expect(posts(api)).toHaveLength(1)
    gate.resolve(json(resolved('RELEASED')))
    await closed()
  })

  it('Esc 取消：不送出、焦點回到清單按鈕；Tab 不出框', async () => {
    const { api } = openHolds()
    await openRelease()
    for (let i = 0; i < 6; i++) {
      await userEvent.tab()
      expect(dlg().contains(document.activeElement)).toBe(true)
    }
    await userEvent.keyboard('{Escape}')
    await closed()
    expect(document.activeElement).toBe(await findButton(releaseLabel(hold())))
    expect(posts(api)).toEqual([])
  })
})

describe('略過', () => {
  it('一般確認：焦點在「取消」、不用打人數', async () => {
    const { api } = openHolds()
    await openSkip()
    expect(document.activeElement).toBe(within(dlg()).getByRole('button', { name: '取消' }))
    expect(within(dlg()).queryByRole('textbox', { name: /輸入人數/ })).toBeNull()
    expect(dlgText()).toContain('略過後不能改成放行')
    await userEvent.type(noteBox(), '舊系統匯入。')
    await userEvent.click(within(dlg()).getByRole('button', { name: '略過 12,480 人' }))
    await closed()
    const flash = await flashWith('已略過 12,480 人')
    expect(text(flash)).toContain('他們不會進入「棄單挽回」')
    expect(body(api)).toEqual({ waiting_count: 12480, note: '舊系統匯入。' })
    expect(posts(api)[0].path).toBe(`${HOLDS}/${ID}/skip`)
    await waitFor(() => expect(flash.contains(document.activeElement)).toBe(true))
    await waitFor(() => expect(hasControl(/略過「/)).toBe(false))
  })
})

describe('0 人：恢復入口', () => {
  const Z = zero()
  async function openRestore() {
    await userEvent.click(await findButton(`恢復「${NEWBIE}」的入口`))
    return findDialog(new RegExp(`恢復「${NEWBIE}」的入口`))
  }

  it('不用打人數，送 release、waiting_count 0', async () => {
    const { api } = openHolds({ holds: [Z] })
    await openRestore()
    expect(within(dlg()).queryByRole('textbox', { name: /輸入人數/ })).toBeNull()
    await userEvent.click(within(dlg()).getByRole('button', { name: '恢復入口' }))
    await closed()
    await flashWith(`「${NEWBIE}」的入口已恢復`)
    expect(posts(api)[0].path).toBe(`${HOLDS}/${Z.hold_id}/release`)
    expect(body(api).waiting_count).toBe(0)
  })

  it('送出時又有人在等（409）：換成放行對話框，要重打人數', async () => {
    const { api, world } = openHolds({ holds: [Z] })
    await openRestore()
    world.patch(Z.hold_id, { waiting_count: 37 })
    await userEvent.click(within(dlg()).getByRole('button', { name: '恢復入口' }))
    await findDialog(RELEASE_TITLE)
    await waitFor(() => expect(dlgText()).toContain('37'))
    expect(countBox().value).toBe('')
    expect(off(releaseButton())).toBe(true)
    expect(posts(api)).toHaveLength(1)
    await submitRelease('37')
    await closed()
    expect(body(api, 1).waiting_count).toBe(37)
    await flashWith('已放行 37 人')
  })
})

describe('409 人數變多', () => {
  it('放行：沒有送成、重讀、新舊人數、清空重打欄、說明保留，打新人數才能再送', async () => {
    const { api, world } = openHolds()
    await openRelease()
    world.patch(ID, { waiting_count: 13106 })
    await submitRelease('12480', '確認過了。')
    await waitFor(() => expect(dlgText()).toContain('還沒有放行'))
    await waitFor(() => expect(dlgText()).toContain('13,106'))
    expect(dlgText()).toContain('剛才是 12,480 人')
    expect(reads(api).length).toBeGreaterThan(0)
    expect(countBox().value).toBe('')
    expect(noteBox().value).toBe('確認過了。')
    expect(off(releaseButton())).toBe(true)
    await userEvent.type(countBox(), '12480')
    expect(off(releaseButton())).toBe(true)
    expect(posts(api)).toHaveLength(1)
    await userEvent.clear(countBox())
    await submitRelease('13,106')
    await closed()
    expect(body(api, 1)).toEqual({ waiting_count: 13106, note: '確認過了。' })
    await flashWith('已放行 13,106 人')
  })

  it('略過：按鈕換成新人數', async () => {
    const { api, world } = openHolds()
    await openSkip()
    world.patch(ID, { waiting_count: 13106 })
    await userEvent.click(within(dlg()).getByRole('button', { name: '略過 12,480 人' }))
    await waitFor(() => expect(dlgText()).toContain('還沒有略過'))
    const again = await within(dlg()).findByRole('button', { name: '略過 13,106 人' })
    expect(dlgText()).toContain('剛才是 12,480 人')
    await userEvent.click(again)
    await closed()
    expect(body(api, 1).waiting_count).toBe(13106)
  })

  it('新人數讀不到：只給「重新讀取人數」', async () => {
    let fail = true
    const { api } = openHolds({
      routes: {
        [RELEASE]: () => problem(409, 'ENTRY_HOLD_CHANGED'),
        [ONE]: () => (fail ? problem(500, 'INTERNAL_ERROR') : json(hold({ waiting_count: 13106 }))),
      },
    })
    await openRelease()
    await submitRelease()
    const again = await within(dlg()).findByRole('button', { name: '重新讀取人數' })
    expect(dlgText()).toContain('讀不到最新人數')
    expect(within(dlg()).queryByRole('button', { name: /放行 [\d,]+ 人|再放行/ })).toBeNull()
    fail = false
    await userEvent.click(again)
    await waitFor(() => expect(dlgText()).toContain('13,106'))
    expect(countBox().value).toBe('')
    expect(posts(api)).toHaveLength(1)
  })
})

describe('已被別人處理', () => {
  const cases: [string, Partial<Hold>, RegExp, string[]][] = [
    ['已放行', resolved('RELEASED'), /這批客戶已經放行了/, ['王小華', '放行了 12,480 人', '你這次的操作沒有送出']],
    ['已略過', resolved('SKIPPED', { note: '舊系統資料匯入。' }), /這批客戶已經略過了/, ['王小華', '略過了 12,480 人', '舊系統資料匯入。']],
    ['管理金鑰放行', resolved('RELEASED', { resolved_by: null }), /這批客戶已經放行了/, ['管理金鑰']],
    ['已取消', resolved('CANCELLED', { resolved_by: null, note: '新版本拿掉了這個入口，等待的客戶不會進入。' }), /這批客戶已經取消等待/, ['新版本拿掉了這個入口，等待的客戶不會進入。']],
  ]
  it.each(cases)('%s：依 status 說明，只能「關閉並更新清單」', async (_t, after, title, words) => {
    const { api, world } = openHolds()
    await openRelease()
    world.patch(ID, after)
    await submitRelease()
    await findDialog(title)
    for (const w of words) expect(dlgText()).toContain(w)
    expect(buttons()).toEqual(['關閉並更新清單'])
    expect(reads(api).length).toBeGreaterThan(0)
    await userEvent.click(within(dlg()).getByRole('button', { name: '關閉並更新清單' }))
    await closed()
    await waitFor(() => expect(main()).toContain('現在沒有客戶在等'))
    expect(posts(api)).toHaveLength(1)
    expectNoIds()
  })

  it('略過時已被放行：寫「已經放行了」', async () => {
    const { world } = openHolds()
    await openSkip()
    world.patch(ID, resolved('RELEASED'))
    await userEvent.click(within(dlg()).getByRole('button', { name: '略過 12,480 人' }))
    await findDialog(/這批客戶已經放行了/)
  })
})

describe('找不到、400、403', () => {
  it('404：找不到這批客戶，關閉並更新清單', async () => {
    const { world } = openHolds()
    await openRelease()
    world.holds = []
    await submitRelease()
    await findDialog(/找不到這批客戶/)
    expect(buttons()).toEqual(['關閉並更新清單'])
    await userEvent.click(within(dlg()).getByRole('button', { name: '關閉並更新清單' }))
    await waitFor(() => expect(main()).toContain('現在沒有客戶在等'))
  })

  it('400：沒有送出，附請求編號', async () => {
    openHolds({ routes: { [RELEASE]: () => problem(400, 'VALIDATION_FAILED') } })
    await openRelease()
    await submitRelease()
    await waitFor(() => expect(dlgText()).toContain('沒有送出，請重新整理再試一次'))
    expect(dlgText()).toContain('REQ-VALIDATION_FAILED')
  })

  it('403：角色剛被改掉', async () => {
    openHolds({ routes: { [RELEASE]: () => problem(403, 'FORBIDDEN') } })
    await openRelease()
    await submitRelease()
    await waitFor(() => expect(text(screen.getByRole('dialog'))).toContain('只有管理員能放行'))
    expect(dlgText()).toContain('重新整理頁面')
    expect(buttons()).toEqual(['關閉'])
  })
})

describe('5xx、逾時、斷線：先重讀再決定能不能重送', () => {
  const failures: [string, () => Response | Promise<Response>][] = [
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['504 逾時', () => problem(504, 'GATEWAY_TIMEOUT')],
    ['斷線', () => Promise.reject(new TypeError('Failed to fetch'))],
  ]

  it.each(failures)('%s，重讀還是 OPEN：填的內容保留，給「再放行一次」', async (_t, fail) => {
    let n = 0
    const { api } = openHolds({ routes: { [RELEASE]: () => (n++ === 0 ? fail() : json(resolved('RELEASED'))) } })
    await openRelease()
    await submitRelease('12480', '保留我。')
    const again = await within(dlg()).findByRole('button', { name: '再放行一次' }, { timeout: 8000 })
    expect(dlgText()).toContain('還沒看到放行的結果，這批客戶現在還在等')
    expect(noteBox().value).toBe('保留我。')
    expect(countBox().value).toBe('12480')
    expect(reads(api).length).toBeGreaterThan(0)
    expect(posts(api)).toHaveLength(1)
    await userEvent.click(again)
    await closed()
    expect(body(api, 1)).toEqual({ waiting_count: 12480, note: '保留我。' })
  })

  it.each(failures)('%s，重讀發現已放行：不可再送', async (_t, fail) => {
    const { api, world } = openHolds({
      routes: { [RELEASE]: () => { world.patch(ID, resolved('RELEASED')); return fail() } },
    })
    await openRelease()
    await submitRelease()
    await findDialog(/這批客戶已經放行了/)
    expect(buttons()).toEqual(['關閉並更新清單'])
    expect(posts(api)).toHaveLength(1)
    expect(main()).not.toContain('還沒看到放行的結果')
  })

  it('連重讀都失敗：「不確定有沒有放行」只給「查結果」；查到還在等才給再放行', async () => {
    let down = true
    const { api } = openHolds({
      routes: {
        [RELEASE]: () => Promise.reject(new TypeError('Failed to fetch')),
        [ONE]: () => (down ? Promise.reject(new TypeError('Failed to fetch')) : json(hold())),
      },
    })
    await openRelease()
    await submitRelease()
    await findDialog(/不確定有沒有放行/)
    const check = within(dlg()).getByRole('button', { name: '查結果' })
    expect(within(dlg()).queryByRole('button', { name: /放行 [\d,]+ 人|再放行/ })).toBeNull()
    down = false
    await userEvent.click(check)
    await within(dlg()).findByRole('button', { name: '再放行一次' })
    expect(posts(api)).toHaveLength(1)
  })

  it('略過斷線、重讀發現已略過：不可再送', async () => {
    const { api, world } = openHolds({
      routes: { [SKIP]: () => { world.patch(ID, resolved('SKIPPED')); return Promise.reject(new TypeError('Failed to fetch')) } },
    })
    await openSkip()
    await userEvent.click(within(dlg()).getByRole('button', { name: '略過 12,480 人' }))
    await findDialog(/這批客戶已經略過了/)
    expect(buttons()).toEqual(['關閉並更新清單'])
    expect(posts(api)).toHaveLength(1)
    expect(screen.queryByRole('dialog', { name: SKIP_TITLE })).toBeNull()
    expect(hasControl(skipLabel(hold()), dlg())).toBe(false)
  })
})
