// @vitest-environment jsdom
/**
 * 第 2 輪（PR #476 的驗證與審查）的回歸測試，項目編號照派工單「第 2 輪要改的」：
 * 1 回應剛到、畫面還沒更新完就按 Esc；2 不寫 0、不把舊人數當現在的；3 人數失敗時聯絡方式各列；
 * 4 不是角色問題的 403；5 算太久而且沒勾；6 有未確認又被擋之後的新變動。
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EXPORTS, FIELDS, PREVIEW, IDENT, box, boxes, findBox, check, clickDialog, clickEl, clickPage, debounce, dialog, enabledExport, fail, hold,
  mainEl, norm, off, once, openCreate, openDialog, pageControl, pageControls, pageText, problem, ready, resetAll, settle, startSend, tick,
  until, loaded, EXPORT_BUTTON, type CWorld,
} from './fixtures'

afterEach(resetAll)

/** 假時鐘裝上之前先留住：React 的排程用的是原生 setImmediate */
const realImmediate = globalThis.setImmediate
const env = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }

const timeout = () => problem(503, 'AUDIENCE_QUERY_TIMEOUT')
const dock = () => norm(document.querySelector('.au-dock p'))
/** 頁面上方：第一個勾選框之前的文字 */
function topText() {
  const range = document.createRange()
  range.setStart(mainEl(), 0)
  range.setEndBefore(boxes()[0])
  return (range.cloneContents().textContent ?? '').replace(/\s+/g, ' ')
}

/**
 * 按下送出那顆之後，讓 POST 斷線，並在對話框剛寫出「不確定」的那一刻按 Esc。
 * 一定要在 act 外面：包在 act 裡畫面一定先更新完，抓不到。
 */
async function escAsAnswerLands(w: CWorld, button: string) {
  let reject!: (e: unknown) => void
  once(w, 'POST', EXPORTS, () => new Promise<Response>((_, r) => { reject = r }))
  await clickDialog(button)
  await until('POST 送出', () => reject)
  let pressed = false
  const before = env.IS_REACT_ACT_ENVIRONMENT
  env.IS_REACT_ACT_ENVIRONMENT = false
  const seen = new MutationObserver(() => {
    if (!/不確定有沒有/.test(dialog()?.textContent ?? '')) return
    seen.disconnect()
    pressed = true
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  seen.observe(document.body, { childList: true, subtree: true, characterData: true })
  try {
    reject(new TypeError('Failed to fetch'))
    for (let i = 0; i < 50; i++) await new Promise((r) => realImmediate(r))
  } finally {
    seen.disconnect()
    env.IS_REACT_ACT_ENVIRONMENT = before
  }
  await settle()
  expect(pressed, '沒有在「不確定」出現時按到 Esc').toBe(true)
}

/** Esc 之後：頁面仍記得剛送過 */
function stillUnsure() {
  expect(pageText()).toMatch(/不確定有沒有開始製作/)
  expect(pageControl('查結果'), '頁面上要有「查結果」').toBeTruthy()
  for (const b of pageControls(EXPORT_BUTTON)) expect(off(b), '匯出不能按').toBe(true)
}

describe('1 回應剛到、畫面還沒更新完時按 Esc', () => {
  it('第一次送出不明：Esc 之後仍是「不確定」', async () => {
    const w = await ready()
    await openDialog()
    await escAsAnswerLands(w, '開始製作')
    stillUnsure()
    expect(w.posts()).toHaveLength(1)
  })

  it('A 還沒看到 → 改勾選再送 B 不明時按 Esc → 伺服器只做成 B：查結果認得出 B，自己的名單只有 1 份', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail.offline)
    await startSend()
    await clickDialog('查結果')
    await settle()
    await clickDialog('取消')
    await check('會員等級')
    await debounce()
    await clickPage('再送一次')
    await escAsAnswerLands(w, '再送一次')
    expect(w.posts()).toHaveLength(2)
    w.make(w.posts()[1])
    stillUnsure()
    await clickPage('查結果')
    await settle()
    expect(window.location.pathname).toBe(`/exports/${w.exports[0].export_id}`)
    expect(w.posts()).toHaveLength(2)
    expect(w.exports).toHaveLength(1)
  })
})

describe('2 人數還沒回來：不寫 0、不把舊人數當現在的', () => {
  /** 換版（409）後受眾讀不到、人數扣住 */
  async function rereadFails() {
    const w = await ready()
    await openDialog()
    w.bump()
    w.on('GET', AUD, fail['500'])
    const preview = hold(w, 'POST', PREVIEW)
    await clickDialog('開始製作')
    await settle()
    return { w, preview }
  }
  const noZero = /(?<![\d,])0 ?人(?!有)/

  it('409 後受眾讀不到、人數還沒回來：底部寫「計算中」', async () => {
    await rereadFails()
    expect(dock()).not.toMatch(noZero)
    expect(dock()).toContain('計算中')
  })

  it('重讀失敗後再改勾選、人數還沒回來：舊數字標「重新計算中」，底部寫「計算中」', async () => {
    const { w, preview } = await rereadFails()
    await preview.release()
    await debounce()
    w.on('POST', PREVIEW, () => new Promise<Response>(() => {}))
    await clickEl(box('手機'))
    await tick(50)
    expect(dock()).not.toMatch(noZero)
    expect(dock()).toContain('計算中')
    expect(pageText()).toContain('重新計算中')
  })
})

describe('3 人數失敗或算太久：聯絡方式每一列都寫「沒有算出來」，仍可勾', () => {
  it.each([['500', fail['500']], ['算太久', timeout]] as const)('先成功一次、改勾選後 %s', async (_, make) => {
    const w = await ready()
    w.on('POST', PREVIEW, make)
    await clickEl(box('手機'))
    await debounce()
    for (const [, name] of IDENT) {
      const row = norm(box(name).labels![0])
      expect(row, name).toContain('沒有算出來')
      expect(row, name).not.toMatch(/[\d,]+ 人|沒有人有/)
      expect(off(box(name)), name).toBe(false)
    }
    await clickEl(box('會員編號'))
    expect(box('會員編號').checked).toBe(true)
  })
})

describe('4 403 但不是 FORBIDDEN：不是角色問題', () => {
  const ROLE = /角色已經不能/
  it.each(['CSRF_INVALID', 'SOMETHING'])('人數 403 %s：不說角色不能匯出，有「再算一次」且按了會重算', async (code) => {
    const w = await ready()
    w.on('POST', PREVIEW, () => problem(403, code))
    await clickEl(box('手機'))
    await debounce()
    expect(document.body.textContent).not.toMatch(ROLE)
    expect(pageControl('再算一次'), '人數那一塊要有「再算一次」').toBeTruthy()
    w.off('POST', PREVIEW)
    await clickPage('再算一次')
    await debounce()
    await until('重算好', enabledExport)
  })

  // 建立與再送現在就是對的：防止改壞
  it.each(['CSRF_INVALID', 'SOMETHING'])('建立 403 %s：不說角色不能匯出', async (code) => {
    const w = await ready()
    w.on('POST', EXPORTS, () => problem(403, code))
    await startSend()
    await settle(10)
    expect(document.body.textContent).not.toMatch(ROLE)
    expect(pageText()).toContain(`REQ-${code}`)
  })
  it.each(['CSRF_INVALID', 'SOMETHING'])('再送 403 %s：不說角色不能匯出', async (code) => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail.offline)
    await startSend()
    await clickDialog('查結果')
    await settle()
    w.on('POST', EXPORTS, () => problem(403, code))
    await clickDialog('再送一次')
    await settle(10)
    expect(document.body.textContent).not.toMatch(ROLE)
    expect(pageText()).toContain(`REQ-${code}`)
  })
})

it('5 算太久而且沒勾時按匯出：聯絡方式標錯，焦點到第一個勾選框，勾了就收掉', async () => {
  openCreate({ before: (w) => w.on('POST', PREVIEW, timeout) })
  await loaded()
  await debounce()
  await until('算太久', () => pageControl('不等人數，直接做…'))
  const button = pageControl('不等人數，直接做…')!
  expect(off(button)).toBe(true)
  button.focus()
  await clickEl(button)
  await settle()
  expect(dialog()).toBeNull()
  expect(pageText()).toContain('至少勾一種，對方才知道要聯絡誰。')
  expect(document.activeElement).toBe(boxes()[0])
  await check('Email')
  expect(pageText()).not.toContain('至少勾一種，對方才知道要聯絡誰。')
})

describe('6 有未確認又被 400、422、409 擋之後，新的變動照樣要說', () => {
  type Blocked = '400' | '422' | '409'
  const KINDS: Blocked[] = ['400', '422', '409']
  const OLD = /這次沒有開始製作/

  const NOT_STARTED = /沒有開始製作/
  /** 右欄那一塊：說明＋「再送一次」 */
  const rightText = () => (pageControl('再送一次')?.parentElement?.textContent ?? '').replace(/\s+/g, '')
  /** 不明 → 還沒看到 → 再送被擋（欄位都還能匯出） */
  async function blocked(kind: Blocked) {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail.offline)
    await startSend()
    await clickDialog('查結果')
    await settle()
    once(w, 'POST', EXPORTS, () => {
      if (kind === '409') {
        w.bump()
        return problem(409, 'AUDIENCE_CONFLICT')
      }
      return problem(Number(kind), 'VALIDATION_FAILED')
    })
    await clickDialog('再送一次')
    await settle()
    await debounce()
    expect(dialog()).toBeNull()
    expect(topText(), '有未確認的：「送了沒有」寫在右欄').not.toMatch(NOT_STARTED)
    expect(rightText()).toMatch(OLD)
    return w
  }
  /** 改勾選讓人數重算 */
  async function recount() {
    await clickEl(box('手機'))
    await debounce()
    await debounce()
  }

  // 409 那一句本來就跟著寫最新的版本，現在就是對的：防止改壞
  it.each(KINDS)('%s → 受眾又換版：上方寫誰改的、第幾版', async (kind) => {
    const w = await blocked(kind)
    w.bump()
    await recount()
    const version = w.seg['01JF0SEGMENT000000000000A1'].version
    expect(topText()).toMatch(new RegExp(`剛被林佳穎改過，現在是第 ${version} 版`))
    expect(topText()).not.toMatch(NOT_STARTED)
    expect(rightText()).toMatch(OLD)
    expect(pageControl('再送一次')).toBeTruthy()
  })

  // 可附的欄位只有在 400 之後或按「重試」時重讀
  it.each(['409', '422'] as const)('400（欄位重讀失敗）→ 再送被 %s 擋 → 按重試，「姓名」被取消：點名', async (kind) => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail.offline)
    await startSend()
    await clickDialog('查結果')
    await settle()
    once(w, 'POST', EXPORTS, () => {
      w.on('GET', FIELDS, fail['500'])
      return problem(400, 'VALIDATION_FAILED')
    })
    await clickDialog('再送一次')
    await settle()
    await debounce()
    once(w, 'POST', EXPORTS, () => {
      if (kind === '422') return problem(422, 'SOMETHING')
      w.bump()
      return problem(409, 'AUDIENCE_CONFLICT')
    })
    await clickPage('再送一次')
    await clickDialog('再送一次')
    await settle()
    await debounce()
    expect(topText()).not.toMatch(NOT_STARTED)
    expect(rightText()).toMatch(OLD)
    w.restrict('姓名')
    w.off('GET', FIELDS)
    // 名稱與欄位兩塊可能各有一顆「重試」
    for (let i = 0; i < 3 && pageControl('重試'); i++) await clickPage('重試')
    await debounce()
    await until('取消勾選', () => !findBox('姓名'))
    expect(topText()).toMatch(/「姓名」剛被改成高度敏感/)
    expect(topText()).not.toMatch(NOT_STARTED)
    expect(rightText()).toMatch(OLD)
  })

  it.each(KINDS)('%s → 打開確認對話框再取消：上方那一句收掉', async (kind) => {
    await blocked(kind)
    await clickPage('再送一次')
    await clickDialog('取消')
    await settle()
    expect(mainEl().querySelector('.ex-notice'), '上方整塊收掉').toBeNull()
    expect(pageControl('再送一次')).toBeTruthy()
  })
})
