// @vitest-environment jsdom
/**
 * 有未確認的建立時，任何請求的 401、403 都不離開頁面，而且那一塊要說明（定案 1.1、第 5 節、C5～C8）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EVENTDEFS, EXPORTS, FIELDS, ME, PREVIEW, RULES, SETTINGS, atLogin, check, enabledExport, findBox, clickDialog, clickPage, cond, debounce,
  dialog, fail, forbiddenPage, goto, hold, once, openCreate, openDialog, pageControl, pageText, pick, problem, ready, resetAll,
  settle, startSend, until, advance, type CWorld, type Make,
} from './fixtures'

afterEach(resetAll)

const rail = () => pageText()
const stayed = () => {
  expect(atLogin(), '到了登入頁').toBe(false)
  expect(forbiddenPage(), '變成整頁無權限').toBe(false)
  expect(window.location.pathname).toMatch(/\/export$/)
}

/** 走到「還沒看到」（可以改選項），對話框關著 */
async function notSeen(w: CWorld) {
  once(w, 'POST', EXPORTS, fail.offline)
  await startSend()
  await clickDialog('查結果')
  await settle()
  await clickDialog('取消')
}
const REMIND = /登入後.{0,8}匯出紀錄/

describe('改選項後預覽 401／403', () => {
  it('401：人數那一塊寫登入過期、提醒、「重新登入」；成功後只重讀那一塊', async () => {
    const w = await ready()
    await notSeen(w)
    once(w, 'POST', PREVIEW, fail['401'])
    await check('手機')
    await debounce()
    stayed()
    expect(rail()).toMatch(/登入已經過期/)
    expect(rail()).toMatch(REMIND)
    const [p, a, e] = [w.previews().length, w.count('GET', AUD), w.count('GET', EVENTDEFS)]
    await clickPage('重新登入')
    await debounce()
    expect(w.count('GET', ME)).toBeGreaterThan(1)
    expect(w.previews().length).toBeGreaterThan(p)
    expect(w.count('GET', AUD)).toBe(a)
    expect(w.count('GET', EVENTDEFS)).toBe(e)
  })

  it('401 而且真的過期：按重新登入到登入頁', async () => {
    const w = await ready()
    await notSeen(w)
    once(w, 'POST', PREVIEW, fail['401'])
    await check('手機')
    await debounce()
    once(w, 'GET', ME, fail['401'])
    await clickPage('重新登入')
    await until('登入頁', atLogin)
  })

  it('403：角色已經不能匯出', async () => {
    const w = await ready()
    await notSeen(w)
    once(w, 'POST', PREVIEW, fail['403'])
    await check('手機')
    await debounce()
    stayed()
    expect(rail()).toMatch(/角色已經不能匯出名單/)
  })
})

describe('換版重讀受眾、名稱的 401／403', () => {
  const cases: [string, string, Make, RegExp][] = [
    ['受眾 401', AUD, fail['401'], /登入已經過期/],
    ['受眾 403', AUD, fail['403'], /角色已經不能/],
    ['名稱 401', EVENTDEFS, fail['401'], /登入已經過期/],
    ['名稱 403', EVENTDEFS, fail['403'], /角色已經不能/],
  ]
  it.each(cases)('%s：留在原頁並說明', async (name, path, make, want) => {
    const w = await ready()
    await notSeen(w)
    once(w, 'POST', EXPORTS, () => {
      w.on('GET', path, make)
      w.bump()
      return problem(409, 'AUDIENCE_CONFLICT')
    })
    await clickPage('再送一次')
    await clickDialog('再送一次')
    await debounce()
    stayed()
    expect(rail()).toMatch(want)
    if (name.endsWith('403')) expect(pageControl('重試')).toBeTruthy()
    else {
      expect(pageControl('重新登入')).toBeTruthy()
      w.off('GET', path)
      await clickPage('重新登入')
      await until('讀到新條件', () => rail().includes(cond(w.seg['01JF0SEGMENT000000000000A1'].version)))
    }
  })

  it.each([['401', fail['401'], /登入已經過期/], ['403', fail['403'], /角色已經不能/]] as const)(
    '400 之後重讀欄位 %s：留在原頁並說明', async (_, make, want) => {
      const w = await ready()
      await notSeen(w)
      once(w, 'POST', EXPORTS, () => {
        w.restrict('姓名')
        w.on('GET', FIELDS, make)
        return problem(400, 'VALIDATION_FAILED')
      })
      await clickPage('再送一次')
      await clickDialog('再送一次')
      await settle()
      stayed()
      expect(rail()).toMatch(want)
    })
})

describe('送出那一刻起就算未確認（X9）：還在路上的讀取', () => {
  // 名稱（事件）讀取中會擋匯出，走不到送出；它的 401／403 由上一段換版重讀涵蓋
  const inflight: [string, string, string, ((c: { search: string }) => boolean)?, boolean?][] = [
    ['次數', 'GET', EXPORTS, undefined, false],
    ['退訂', 'GET', RULES, undefined, false],
    ['名稱（時區）', 'GET', SETTINGS, undefined, false],
    ['欄位', 'GET', FIELDS, (c) => c.search.includes('scope=PROFILE'), true],
  ]
  it.each(inflight.flatMap((b) => (['401', '403'] as const).map((code) => [b[0], code, b] as const)))(
    '%s %s 在送出中回來', async (_, code, [, method, path, when, explains]) => {
      let h!: ReturnType<typeof hold>
      const w = openCreate({ before: (world) => { h = hold(world, method, path, when) } })
      await until('Email', () => findBox('Email'))
      await pick('Email')
      await until('可以按', enabledExport)
      await openDialog()
      h.stop()
      const post = hold(w, 'POST', EXPORTS)
      await clickDialog('開始製作')
      await h.release(fail[code])
      stayed()
      expect(dialog()).not.toBeNull()
      await post.release(fail.offline)
      await settle()
      stayed()
      expect(dialog()!.textContent).toContain('不確定有沒有開始製作')
      // 次數、退訂不另外寫
      if (explains) expect(rail()).toMatch(code === '401' ? /登入已經過期/ : /角色已經不能/)
    })
})

describe('沒有未確認時：讀已有的與找正在製作的一律留在原頁（第 5 節）', () => {
  it.each(['401', '403'] as const)('讀已有的 %s', async (code) => {
    const w = await ready()
    await openDialog()
    once(w, 'GET', EXPORTS, fail[code])
    await clickDialog('開始製作')
    await settle()
    stayed()
  })

  it('讀已有的 401 → 重新登入（還登入著）：回到確認內容，之後可以送', async () => {
    const w = await ready()
    await openDialog()
    once(w, 'GET', EXPORTS, fail['401'])
    await clickDialog('開始製作')
    await clickDialog('重新登入')
    await settle()
    expect(dialog()!.textContent).toContain('1,190')
    await clickDialog('開始製作')
    await until('到那一份', () => window.location.pathname.startsWith('/exports/'))
    expect(w.posts()).toHaveLength(1)
  })

  it('讀已有的 401 → 重新登入（真的過期）：到登入頁', async () => {
    const w = await ready()
    await openDialog()
    once(w, 'GET', EXPORTS, fail['401'])
    await clickDialog('開始製作')
    once(w, 'GET', ME, fail['401'])
    await clickDialog('重新登入')
    await until('登入頁', atLogin)
  })

  it.each(['401', '403', '500'] as const)('找正在製作的 %s：到匯出紀錄，不變無權限、不到登入頁', async (code) => {
    const w = await ready()
    once(w, 'POST', EXPORTS, () => problem(409, 'EXPORT_IN_PROGRESS'))
    await startSend()
    once(w, 'GET', EXPORTS, fail[code])
    await clickDialog('看正在製作的那一份')
    await until('紀錄', () => window.location.pathname === '/exports')
    expect(atLogin() || forbiddenPage()).toBe(false)
  })

  it('第一次送出 401：到登入頁；登入回來不寫任何先前的狀態', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail['401'])
    await startSend()
    await until('登入頁', atLogin)
    await goto('/audience/01JF0SEGMENT000000000000A1/export')
    expect(pageText()).not.toContain('不確定')
  })

  it('第一次送出遇到換 CSRF 途中的 401：對話框不可以停在「送出中」', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, () => {
      once(w, 'GET', ME, fail['401'])
      return problem(403, 'CSRF_INVALID')
    })
    await startSend()
    await advance(2000)
    if (!atLogin()) expect(dialog()?.textContent ?? '').not.toContain('送出中')
    expect(w.posts()).toHaveLength(1)
  })

  it('離開頁面後才回來的 401／403，不可以讓別頁變成無權限或登入頁', async () => {
    let rules!: ReturnType<typeof hold>
    let h!: ReturnType<typeof hold>
    openCreate({
      before: (w) => {
        rules = hold(w, 'GET', RULES)
        h = hold(w, 'GET', FIELDS)
      },
    })
    await settle()
    await goto('/account/password')
    await rules.release(fail['401'])
    await h.release(fail['403'])
    await advance(2000)
    expect(atLogin() || forbiddenPage()).toBe(false)
    expect(window.location.pathname).toBe('/account/password')
  })
})
