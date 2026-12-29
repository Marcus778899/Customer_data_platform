// @vitest-environment jsdom
/** 焦點（定案第 5 節）：除了「不動」的兩列，任何一步之後焦點不在 body，也不從使用者正在用的東西跳走。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EXPORTS, FIELDS, PREVIEW, RULES, box, check, clickDialog, clickEl, clickPage, debounce, dialog, dialogControl, esc, exportButton,
  fail, findBox, h1, hold, loaded, nameOf, once, openCreate, openDialog, pageControl, pageText, pick, problem, ready, resetAll, settle,
  startSend, until, type CWorld,
} from './fixtures'

afterEach(resetAll)

const active = () => document.activeElement as HTMLElement

describe('對話框', () => {
  it('打開時焦點在取消', async () => {
    await ready()
    await openDialog()
    expect(active()).toBe(dialogControl('取消'))
    expect(dialog()!.textContent).toContain('1,190')
    expect(dialog()!.textContent).toContain('收不回')
  })

  it.each(['取消', 'Esc'])('%s：回到打開它的按鈕', async (how) => {
    await ready()
    const opener = exportButton()!
    await openDialog()
    if (how === 'Esc') await esc()
    else await clickDialog('取消')
    expect(dialog()).toBeNull()
    expect(active()).toBe(opener)
  })

  it('「再送一次」的對話框焦點在取消；取消後回到那顆', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail.offline)
    await startSend()
    await clickDialog('查結果')
    await clickDialog('取消')
    const again = pageControl('再送一次')!
    again.focus()
    await clickEl(again)
    await settle()
    expect(active()).toBe(dialogControl('取消'))
    expect(dialog()!.textContent).toContain('還沒看到')
    await clickDialog('取消')
    expect(active()).toBe(pageControl('再送一次'))
  })

  it.each([
    ['409', 'AUDIENCE_CONFLICT'],
    ['400', 'VALIDATION_FAILED'],
  ])('%s 自動關掉：回到原來那顆匯出鈕（同一個節點換字）', async (status, code) => {
    const w = await ready()
    const opener = exportButton()!
    w.on('POST', EXPORTS, () => {
      if (status === '409') w.bump()
      else w.restrict('姓名')
      return problem(Number(status), code)
    })
    await startSend()
    await debounce()
    expect(dialog()).toBeNull()
    expect(exportButton()).toBe(opener)
    expect(active()).toBe(opener)
  })

  it('409 時人數還沒回來：按鈕換成「匯出…」仍是同一顆、焦點在它上面', async () => {
    const w = await ready()
    const opener = exportButton()!
    once(w, 'POST', EXPORTS, () => {
      w.bump()
      w.on('POST', PREVIEW, () => new Promise<Response>(() => {}))
      return problem(409, 'AUDIENCE_CONFLICT')
    })
    await startSend()
    await debounce()
    expect(nameOf(exportButton()!)).toBe('匯出…')
    expect(exportButton()).toBe(opener)
    expect(active()).toBe(opener)
  })
})

describe('按鈕不見或換掉 → 固定標題', () => {
  const unsureClosed = async (w: CWorld) => {
    once(w, 'POST', EXPORTS, fail.offline)
    await startSend()
    await clickDialog('取消')
  }
  it('頁面查結果沒看到：按鈕換成「再送一次」，焦點不掉到 body', async () => {
    const w = await ready()
    await unsureClosed(w)
    await clickPage('查結果')
    await settle()
    expect(pageControl('再送一次')).toBeTruthy()
    expect(active()).not.toBe(document.body)
    expect([h1(), pageControl('再送一次')]).toContain(active())
  })

  it('頁面上重新登入後按鈕不見', async () => {
    const w = await ready()
    await unsureClosed(w)
    once(w, 'GET', EXPORTS, fail['401'])
    await clickPage('查結果')
    await clickPage('重新登入')
    await settle()
    expect(active()).not.toBe(document.body)
  })

  it('重試欄位', async () => {
    const w = openCreate({ before: (world) => world.on('GET', FIELDS, (c) => (c.search.includes('PROFILE') ? fail['500']() : new Response('{"items":[]}'))) })
    await until('重試', () => pageControl('重試'))
    w.off('GET', FIELDS)
    await clickPage('重試')
    await until('欄位', () => findBox('會員等級'))
    expect(active()).toBe(h1())
  })
})

describe('不動：重算、換版、欄位回來，焦點在別的地方', () => {
  it('重算', async () => {
    await ready()
    await check('會員編號')
    box('會員編號').focus()
    await debounce()
    expect(active()).toBe(box('會員編號'))
  })

  it('換版', async () => {
    const w = await ready()
    const h = hold(w, 'GET', AUD)
    w.bump()
    await check('會員編號')
    await debounce()
    box('手機').focus()
    await h.release()
    await debounce()
    expect(pageText()).toContain('分店版本4')
    expect(active()).toBe(box('手機'))
  })

  it('欄位、退訂回來', async () => {
    let fields!: ReturnType<typeof hold>
    let rules!: ReturnType<typeof hold>
    openCreate({
      before: (w) => {
        fields = hold(w, 'GET', FIELDS, (c) => c.search.includes('PROFILE'))
        rules = hold(w, 'GET', RULES)
      },
    })
    await until('Email', () => findBox('Email'))
    await settle()
    box('手機').focus()
    await fields.release()
    await rules.release()
    expect(findBox('會員等級')).toBeTruthy()
    expect(active()).toBe(box('手機'))
  })

  it('人數回來時焦點仍在勾選框', async () => {
    openCreate()
    await loaded()
    await pick('Email')
    box('Email').focus()
    await debounce()
    expect(active()).toBe(box('Email'))
  })
})
