// @vitest-environment jsdom
/** 驗收條件 5：客戶頁的封鎖狀態、標記、解除，以及讀不到時不可當成沒被封鎖。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  PID, SUP, armTimeout, button, dlg, dlgText, expectNoIdsOutsideAdvanced, findDialog, fromField, hang, hasButton, inDialog, lifted, main, manual, noDialog,
  norm, off, offline, open, press, problem, resetAll, screen, sup, three, userEvent, waitFor, within, type Opts, type Role, type World,
} from './fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const STATE = `/api/v1/profiles/${PID}/suppression`
const openPage = (opts: Opts = {}) => open({ path: `/customers/${PID}`, items: three(), ...opts })
const block = () => screen.findByRole('region', { name: '行銷訊息' })
const heading = (name: string) => screen.findByRole('heading', { name })
const marks = (w: World) => w.calls('POST', SUP)

describe('狀態', () => {
  it('被封鎖：寫收不到行銷訊息、交易通知照發、每筆來源；解除過的收合', async () => {
    openPage({ items: [...three(), lifted({ source: 'MANUAL', import_id: null, source_name: null, lift_reason: '標記錯人' })] })
    await heading('收不到行銷訊息')
    const b = await block()
    expect(norm(b)).toMatch(/3\s*筆封鎖/)
    expect(norm(b)).toContain('交易通知')
    expect(main()).not.toContain('不會收到任何訊息')
    for (const want of ['上傳名單', '退訂-12月.csv', 'l***@gmail.com', '退訂欄位', '行銷同意', '系統自動', '在客戶頁標記', '林佳穎'])
      expect(norm(b)).toContain(want)
    const summary = within(b).getByText(/看解除過的\s*1\s*筆/)
    expect((summary.closest('details') as HTMLDetailsElement).open).toBe(false)
    await userEvent.click(summary)
    expect(norm(b)).toContain('標記錯人')
    expect(norm(b)).toContain('王大明')
    expectNoIdsOutsideAdvanced()
  })

  it.each([
    [19, /看解除過的\s*19\s*筆/, false],
    [20, /最近\s*20\s*筆/, true],
  ])('解除過 %i 筆', async (n, want, recent) => {
    openPage({ items: Array.from({ length: n }, () => lifted()) })
    await heading('沒有被封鎖')
    expect(norm(await block())).toMatch(want)
    expect(norm(await block()).includes('最近')).toBe(recent)
  })

  it('超過 100 筆：寫總數與只列最新 100 筆', async () => {
    openPage({ items: Array.from({ length: 132 }, () => sup()) })
    await heading('收不到行銷訊息')
    expect(norm(await block())).toMatch(/132\s*筆/)
    expect(norm(await block())).toMatch(/最新的\s*100\s*筆/)
  })

  it.each([
    ['ADMIN', false, false],
    ['EDITOR', true, false],
    ['VIEWER', true, true],
  ] as [Role, boolean, boolean][])('%s：解除與加入的權限', async (role, liftOff, markOff) => {
    openPage({ role })
    await heading('收不到行銷訊息')
    const b = await screen.findByRole('button', { name: /解除封鎖/ })
    expect(off(b)).toBe(liftOff)
    if (liftOff) expect(main()).toContain('只有管理員能解除封鎖')
    await userEvent.click(b)
    if (liftOff) expect(screen.queryByRole('dialog')).toBeNull()
    resetAll()
    openPage({ role, items: [] })
    await heading('沒有被封鎖')
    const add = await screen.findByRole('button', { name: /加入封鎖名單/ })
    expect(off(add)).toBe(markOff)
    if (markOff) expect(main()).toMatch(/要加入請找編輯者或管理員/)
    await userEvent.click(add)
    if (markOff) expect(screen.queryByRole('dialog')).toBeNull()
    else expect(await findDialog(/加入封鎖名單/)).toBeTruthy()
  })

  it('讀取中：不先說有沒有被封鎖', async () => {
    openPage({ before: (x) => x.on('GET', STATE, hang) })
    await screen.findByRole('heading', { level: 1, name: '林志明' })
    await waitFor(() => expect(screen.getAllByRole('status').some((s) => s.textContent!.includes('載入中'))).toBe(true))
    expect(screen.queryByRole('heading', { name: /沒有被封鎖|收不到行銷訊息/ })).toBeNull()
  })

  it.each([['500', () => problem(500, 'INTERNAL_ERROR')], ['403', () => problem(403, 'FORBIDDEN')], ['斷線', offline]] as const)(
    '這一塊讀不到（%s）：寫暫時不知道，其他部分照常，可重試', async (name, fail) => {
      const w = openPage({ before: (x) => x.on('GET', STATE, fail) })
      await screen.findByText(/暫時不知道他有沒有被封鎖/)
      expect(screen.queryByRole('heading', { name: '沒有被封鎖' })).toBeNull()
      expect(main()).not.toContain('行銷訊息會照常發給他')
      expect(screen.getByRole('heading', { name: '基本資料' })).toBeTruthy()
      expect(screen.getByRole('heading', { name: '參加過的旅程' })).toBeTruthy()
      if (name === '403') return
      w.off()
      await press('重試')
      await heading('收不到行銷訊息')
    })
})

describe('標記', () => {
  async function openMark(opts: Opts = {}) {
    const w = openPage({ role: 'EDITOR', items: [], ...opts })
    await press(/加入封鎖名單/)
    await findDialog(/把「林志明」加入封鎖名單/)
    expectNoIdsOutsideAdvanced()
    return w
  }
  const note = () => within(dlg()).getByRole('textbox', { name: /^說明/ }) as HTMLTextAreaElement
  const confirm = () => press('加入封鎖名單', dlg())

  it('說明後果；送出 profile_id 與說明，同一塊換成收不到、焦點到標題', async () => {
    const w = await openMark()
    expect(dlgText()).toContain('交易通知')
    expect(dlgText()).toContain('只有管理員能解除')
    await userEvent.type(note(), '來電要求')
    await confirm()
    await noDialog()
    const h = await heading('收不到行銷訊息')
    await waitFor(() => expect(document.activeElement).toBe(h))
    expect(marks(w)[0].body).toEqual({ profile_id: PID, note: '來電要求' })
  })

  it.each([['500', () => problem(500, 'INTERNAL_ERROR')], ['斷線', offline], ['逾時', hang]] as const)('%s：不確定有沒有加入，可直接再試', async (_n, fail) => {
    const w = await openMark()
    w.on('POST', SUP, fail)
    armTimeout()
    await userEvent.type(note(), '來電要求')
    await confirm()
    await inDialog('不確定有沒有加入')
    expect(note().value).toBe('來電要求')
    w.off()
    await press('再試一次', dlg())
    await noDialog()
    expect(marks(w)).toHaveLength(2)
  })

  it('送出中只送一次', async () => {
    const w = await openMark()
    w.on('POST', SUP, hang)
    await confirm()
    await userEvent.click(await within(dlg()).findByRole('button', { name: /中…$/ }))
    expect(marks(w)).toHaveLength(1)
  })

  it('404：找不到這位客戶', async () => {
    const w = await openMark()
    w.on('POST', SUP, () => problem(404, 'PROFILE_NOT_FOUND'))
    await confirm()
    await inDialog('找不到這位客戶')
    expect(dlgText()).toContain('沒有加入')
  })
})

describe('從客戶頁解除', () => {
  it('直接列出（不用另外讀）；帶最新那筆與 as_of；完成後這一塊更新', async () => {
    const items = [fromField(), manual()]
    const w = openPage({ items })
    await press(/解除封鎖/)
    await findDialog(/解除「林志明」的封鎖/)
    await within(dlg()).findByRole('button', { name: '解除全部 2 筆' })
    expectNoIdsOutsideAdvanced()
    expect(w.calls('GET', /^\/api\/v1\/suppressions\/[^/]+$/)).toHaveLength(0)
    await userEvent.type(within(dlg()).getByRole('textbox', { name: /解除原因/ }), '客戶要求')
    await press('解除全部 2 筆', dlg())
    await noDialog()
    const post = w.calls('POST', /\/lift$/)[0]
    expect(post.path).toBe(`${SUP}/${items[0].suppression_id}/lift`)
    expect(post.body).toEqual({ active_count: 2, as_of: w.now, reason: '客戶要求' })
    await heading('沒有被封鎖')
    expect(hasButton(/解除封鎖/)).toBe(false)
  })

  it('409 變多：重讀後再確認', async () => {
    const w = openPage({ items: [manual()] })
    await press(/解除封鎖/)
    await findDialog(/解除「林志明」的封鎖/)
    w.add(sup())
    await userEvent.type(within(dlg()).getByRole('textbox', { name: /解除原因/ }), '客戶要求')
    await userEvent.click(button(/^解除(全部 1 筆)?$/, dlg()))
    await within(dlg()).findByRole('button', { name: '解除全部 2 筆' })
    expect(dlgText()).toMatch(/又多了\s*1\s*筆/)
  })
})
