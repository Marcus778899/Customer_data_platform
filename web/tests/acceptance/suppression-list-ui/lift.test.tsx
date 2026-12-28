// @vitest-environment jsdom
/** 驗收條件 4：解除一個人。必填原因；409、404、403、5xx、斷線、逾時各有說法，不重複送、不說錯。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  NOT_SENT, SUP, UNSURE, armTimeout, button, dlg, dlgText, expectNoIds, findDialog, flash, fromField, hang, hasButton, inDialog, manual, noDialog, off,
  open, press, problem, resetAll, screen, sup, three, unknownOne, userEvent, waitFor, within, type Call, type Opts, type World,
} from './fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const ONE = /^\/api\/v1\/suppressions\/[^/]+$/
const LIFT = /^\/api\/v1\/suppressions\/[^/]+\/lift$/
const TITLE = /解除「林志明」的封鎖/
const reason = () => within(dlg()).getByRole('textbox', { name: /解除原因/ }) as HTMLTextAreaElement
const go = (count: number) => new RegExp(`^解除全部 ${count} 筆$`)
const ANY_GO = /^解除(全部 [\d,]+ 筆)?$/
const lifts = (w: World) => w.calls('POST', LIFT)
type Body = { active_count: number; as_of: string; reason: string }
const bodyOf = (c: Call) => c.body as Body
const idOf = (c: Call) => c.path.split('/').at(-2)

async function openDialog(opts: Opts = {}, name = '解除「林志明」的封鎖') {
  const w = open({ items: three(), ...opts })
  const first = (await screen.findAllByRole('button', { name }))[0]
  await userEvent.click(first)
  await findDialog()
  return w
}
async function loaded(opts: Opts = {}, count = 3) {
  const w = await openDialog(opts)
  await within(dlg()).findByRole('button', { name: go(count) })
  return w
}
async function send(count = 3, why = '客戶來電要求恢復') {
  if (why) await userEvent.type(reason(), why)
  await press(go(count), dlg())
}

describe('打開', () => {
  it('列出他全部的封鎖與來源，焦點在原因', async () => {
    await loaded()
    expect(screen.getByRole('dialog', { name: TITLE })).toBeTruthy()
    expect(dlgText()).toMatch(/他有\s*3\s*筆封鎖，會一次全部解除/)
    const listed = within(dlg()).getByText(/退訂-12月\.csv/).closest<HTMLElement>('ul, ol, [role="list"]')!
    expect(within(listed).getAllByRole('listitem')).toHaveLength(3)
    // 說明條列也要讀得出是清單
    const notes = within(dlg()).getAllByRole('listitem').filter((li) => !listed.contains(li)).map((li) => li.textContent ?? '')
    expect(notes.some((t) => t.includes('來源再送同樣的退訂值不會重新封鎖'))).toBe(true)
    for (const want of ['上傳名單', '退訂-12月.csv', '退訂欄位', '行銷同意', '在客戶頁標記', '林佳穎']) expect(dlgText()).toContain(want)
    expect(dlgText()).toContain('來源再送同樣的退訂值不會重新封鎖')
    expect(document.activeElement).toBe(reason())
    expectNoIds()
  })

  it('沒有退訂欄位來源、筆數齊全：不寫退訂值那句', async () => {
    await loaded({ items: [sup(), manual()] }, 2)
    expect(dlgText()).not.toContain('退訂值')
  })

  it.each([
    [132, 100, 32],
    [4, 3, 1],
  ])('總數 %i、只拿到 %i 筆：說明其他 %i 筆也會解除，並寫退訂值那句', async (total, got, rest) => {
    const items = Array.from({ length: total }, () => sup())
    const w = await openDialog({
      items,
      before: (x) => x.on('GET', ONE, () => new Response(JSON.stringify({ suppression: items[0], same_person: items.slice(0, got), active_count: total, as_of: x.now }))),
    })
    await within(dlg()).findByRole('button', { name: go(total) })
    expect(dlgText()).toMatch(new RegExp(`${got}\\s*筆`))
    expect(dlgText()).toMatch(new RegExp(`其他\\s*${rest}\\s*筆也會一起解除`))
    expect(dlgText()).toContain('來源再送同樣的退訂值不會重新封鎖')
    expect(lifts(w)).toHaveLength(0)
  })

  it('還沒對到客戶、只有一筆', async () => {
    const w = await openDialog({ items: [unknownOne()] }, '解除「email k***@example.com」的封鎖')
    await within(dlg()).findByRole('button', { name: /^解除$/ })
    expect(screen.getByRole('dialog', { name: /解除 email k\*\*\*@example\.com 的封鎖/ })).toBeTruthy()
    expect(dlgText()).toContain('還沒對到客戶')
    await userEvent.type(reason(), '誤傳')
    await press(/^解除$/, dlg())
    await noDialog()
    expect(lifts(w)).toHaveLength(1)
  })

  it('讀取中：可以先寫原因，不能解除', async () => {
    const w = await openDialog({ before: (x) => x.on('GET', ONE, hang) })
    await userEvent.type(reason(), '先寫')
    const b = button(/^解除$/, dlg())
    expect(off(b)).toBe(true)
    await userEvent.click(b)
    expect(lifts(w)).toHaveLength(0)
  })

  it.each([['500', () => problem(500, 'INTERNAL_ERROR')], ['逾時', hang]] as const)('打開時讀不到（%s）：保留原因，重新讀取後繼續', async (_n, fail) => {
    armTimeout()
    const w = await openDialog({ before: (x) => x.on('GET', ONE, fail) })
    await userEvent.type(reason(), '客戶來電')
    await inDialog('還沒有解除')
    expect(hasButton(/^解除全部/, dlg())).toBe(false)
    w.off()
    await press('重新讀取', dlg())
    await within(dlg()).findByRole('button', { name: go(3) })
    expect(reason().value).toBe('客戶來電')
  })
})

describe('送出', () => {
  it.each(['', '   '])('原因是「%s」：標出錯誤、不送', async (why) => {
    const w = await loaded()
    await send(3, why)
    await inDialog('請填寫解除原因')
    expect(reason().getAttribute('aria-invalid')).toBe('true')
    expect(lifts(w)).toHaveLength(0)
  })

  it('帶看到的筆數與時間；成功後重讀確認才說會重新收到，提示拿到焦點', async () => {
    const w = await loaded()
    await send(3, '  客戶來電要求恢復  ')
    await noDialog()
    expect(bodyOf(lifts(w)[0])).toEqual({ active_count: 3, as_of: '2026-12-28T02:00:00Z', reason: '客戶來電要求恢復' })
    const note = await flash(/重新收到行銷訊息/)
    expect(note.textContent).toMatch(/3\s*筆/)
    await waitFor(() => expect(note.contains(document.activeElement)).toBe(true))
    const post = w.api.calls.indexOf(lifts(w)[0])
    expect(w.api.calls.slice(post + 1).some((c) => c.method === 'GET' && ONE.test(c.path))).toBe(true)
  })

  it('解除後重讀發現又被加入：寫還在名單上，不說他收得到', async () => {
    const w = await loaded()
    w.on('POST', LIFT, () => {
      w.lift(w.items.map((s) => s.suppression_id))
      w.add(manual())
      return new Response(JSON.stringify({ lifted_count: 3 }))
    })
    const note = () => flash(/還在封鎖名單上/)
    w.on('GET', ONE, () => {
      const left = w.items.filter((s) => s.status === 'ACTIVE')
      return new Response(JSON.stringify({ suppression: w.items[0], same_person: left, active_count: left.length, as_of: w.now }))
    })
    await send()
    expect((await note()).textContent).toMatch(/收不到行銷訊息/)
    expect(document.body.textContent).not.toContain('重新收到')
  })

  it('解除後重讀失敗：只寫解除幾筆', async () => {
    const w = await loaded()
    w.on('GET', ONE, () => problem(500, 'INTERNAL_ERROR'))
    await send()
    expect((await flash(/解除/)).textContent).toMatch(/3\s*筆/)
    expect(document.body.textContent).not.toContain('重新收到')
  })

  it('送出中：兩顆鎖住、Esc 不關、原因唯讀、只送一次', async () => {
    const w = await loaded()
    w.on('POST', LIFT, hang)
    await send()
    const busy = await within(dlg()).findByRole('button', { name: /解除中/ })
    await userEvent.click(busy)
    await userEvent.keyboard('{Escape}')
    expect(off(busy)).toBe(true)
    expect(off(button('取消', dlg()))).toBe(true)
    expect(reason().readOnly).toBe(true)
    expect(lifts(w)).toHaveLength(1)
  })
})

describe('409', () => {
  /** 打開之後、送出之前，資料變了 */
  async function changed(mutate: (w: World) => void, items = three()) {
    const seen = items.length // 對話框打開時的筆數；w.add 會直接改 items
    const w = await loaded({ items }, seen)
    mutate(w)
    await send(seen)
    return w
  }

  it('變多：寫又多了幾筆並標出新增；原因保留，要再按一次', async () => {
    const w = await changed((x) => x.add(sup({ source_name: '第四週.csv' })))
    await within(dlg()).findByRole('button', { name: go(4) })
    expect(dlgText()).toMatch(/又多了\s*1\s*筆/)
    const added = within(dlg()).getAllByRole('listitem').filter((li) => li.textContent!.includes('新增'))
    expect(added).toHaveLength(1)
    expect(added[0].textContent).toContain('第四週.csv')
    expect(dlg().querySelector('.nw')?.textContent).toContain('請看過再決定')
    expect(reason().value).toBe('客戶來電要求恢復')
    expect(lifts(w)).toHaveLength(1)
    await press(go(4), dlg())
    await noDialog()
    const again = lifts(w)[1]
    const newest = w.items.find((s) => s.source_name === '第四週.csv')!
    expect(bodyOf(again)).toMatchObject({ active_count: 4, as_of: w.now })
    expect(idOf(again)).toBe(newest.suppression_id)
  })

  it('變少（帶的那筆還在）：寫有幾筆剛被解除、還剩幾筆', async () => {
    const items = three()
    await changed((x) => x.lift([items[2].suppression_id]), items)
    await within(dlg()).findByRole('button', { name: go(2) })
    expect(dlgText()).toMatch(/有\s*1\s*筆剛被解除/)
    expect(dlgText()).toMatch(/還剩\s*2\s*筆/)
  })

  it.each([
    ['有增有減', (w: World) => { w.lift([w.items[2].suppression_id]); w.add(sup()) }],
    ['超過 100 筆比不出來', (w: World) => { w.add(sup()) }],
  ])('%s：只寫有變動、現在幾筆', async (name, mutate) => {
    const items = name === '有增有減' ? three() : Array.from({ length: 132 }, () => sup())
    const now = name === '有增有減' ? 3 : 133
    await changed(mutate, items)
    await within(dlg()).findByRole('button', { name: go(now) })
    expect(dlgText()).toMatch(new RegExp(`有變動，現在有\\s*${now}\\s*筆`))
    expect(dlgText()).not.toMatch(/又多了|剛被解除/)
  })

  it('帶的那筆已解除、他還有別的：重讀後改帶最新的那筆再解除', async () => {
    const items = three()
    const w = await changed((x) => x.lift([items[0].suppression_id]), items)
    await within(dlg()).findByRole('button', { name: go(2) })
    expect(dlgText()).not.toContain('已經解除了')
    await press(go(2), dlg())
    await noDialog()
    expect(idOf(lifts(w)[1])).toBe(items[1].suppression_id)
  })

  it.each(['SUPPRESSION_LIFTED', 'SUPPRESSION_CHANGED'])('%s 後重讀已經 0 筆：寫誰、原因，「關閉並更新」', async (code) => {
    const w = await changed((x) => {
      x.lift(x.items.map((s) => s.suppression_id))
      x.on('POST', LIFT, () => problem(409, code))
    })
    await inDialog('已經解除了')
    expect(dlgText()).toContain('王大明')
    expect(dlgText()).toContain('客戶到店要求恢復')
    expect(hasButton(ANY_GO, dlg())).toBe(false)
    await press('關閉並更新', dlg())
    await noDialog()
    expect(lifts(w)).toHaveLength(1)
  })

  it.each([
    ['SUPPRESSION_CHANGED', '還沒有解除'],
    ['SUPPRESSION_LIFTED', '這次沒有解除'],
  ])('%s 後重讀失敗：寫「%s」、不給解除鈕，重新讀取後才能繼續', async (code, lead) => {
    const w = await changed((x) => {
      x.on('POST', LIFT, () => problem(409, code))
      x.on('GET', ONE, () => problem(500, 'INTERNAL_ERROR'))
    })
    await within(dlg()).findByRole('button', { name: '重新讀取' })
    expect(dlgText()).toContain(lead)
    if (code === 'SUPPRESSION_LIFTED') expect(dlgText()).not.toContain('還沒有解除')
    expect(hasButton(ANY_GO, dlg())).toBe(false)
    expect(reason().value).toBe('客戶來電要求恢復')
    const before = w.calls('GET', ONE).length
    await press('重新讀取', dlg())
    await waitFor(() => expect(w.calls('GET', ONE).length).toBeGreaterThan(before))
    expect(hasButton(ANY_GO, dlg())).toBe(false)
    w.off()
    await press('重新讀取', dlg())
    await within(dlg()).findByRole('button', { name: go(3) })
    expect(lifts(w)).toHaveLength(1)
  })

  it('重讀回 404：找不到這筆紀錄', async () => {
    await changed((x) => {
      x.on('POST', LIFT, () => problem(409, 'SUPPRESSION_CHANGED'))
      x.on('GET', ONE, () => problem(404, 'SUPPRESSION_NOT_FOUND'))
    })
    await inDialog('找不到這筆紀錄')
    expect(hasButton(ANY_GO, dlg())).toBe(false)
  })
})

describe('404、403', () => {
  it('404：沒有解除、清單可能是舊的、關閉並更新', async () => {
    const w = await loaded()
    w.on('POST', LIFT, () => problem(404, 'SUPPRESSION_NOT_FOUND'))
    await send()
    await inDialog('找不到這筆紀錄')
    const before = w.calls('GET', SUP).length
    await press('關閉並更新', dlg())
    await noDialog()
    await waitFor(() => expect(w.calls('GET', SUP).length).toBeGreaterThan(before))
  })

  it('403 FORBIDDEN：寫角色已經不是管理員', async () => {
    const w = await loaded()
    w.on('POST', LIFT, () => problem(403, 'FORBIDDEN'))
    await send()
    await inDialog('你的角色已經不是管理員')
  })

  it('403 CSRF_INVALID：不可說角色變了', async () => {
    const w = await loaded()
    w.on('POST', LIFT, () => problem(403, 'CSRF_INVALID'))
    await send()
    await inDialog('重新整理')
    expect(dlgText()).not.toContain('角色')
  })
})

describe('結果不明', () => {
  it.each(UNSURE)('%s：寫不確定、先查結果；不自動重送', async (_n, fail) => {
    const w = await loaded()
    w.on('POST', LIFT, fail)
    armTimeout()
    await send()
    await inDialog('不確定有沒有解除')
    expect(dlgText()).not.toMatch(NOT_SENT)
    expect(hasButton(ANY_GO, dlg())).toBe(false)
    expect(reason().value).toBe('客戶來電要求恢復')
    w.off()
    await press('查結果', dlg())
    await within(dlg()).findByRole('button', { name: go(3) })
    expect(lifts(w)).toHaveLength(1)
  })

  it('查結果發現已經解除：照實說，不說沒有送出', async () => {
    const w = await loaded()
    w.on('POST', LIFT, () => {
      w.lift(w.items.map((s) => s.suppression_id))
      return problem(504, 'GATEWAY_TIMEOUT')
    })
    await send()
    await press('查結果', dlg())
    await inDialog('已經解除了')
    expect(dlgText()).not.toMatch(NOT_SENT)
  })

  it('不明之後再送得到 409（前一次其實成功了）：不說沒有解除', async () => {
    const w = await loaded()
    w.on('POST', LIFT, () => problem(500, 'INTERNAL_ERROR'))
    await send()
    await press('查結果', dlg())
    await within(dlg()).findByRole('button', { name: go(3) })
    w.off()
    w.lift(w.items.map((s) => s.suppression_id))
    await press(go(3), dlg())
    await inDialog('已經解除了')
    expect(dlgText()).not.toMatch(NOT_SENT)
  })

  it('不明之後關掉再開、再送得到 409：仍不說沒有解除', async () => {
    const w = await loaded()
    w.on('POST', LIFT, () => problem(500, 'INTERNAL_ERROR'))
    await send()
    await inDialog('不確定有沒有解除')
    await press('取消', dlg())
    await noDialog()
    w.off()
    await userEvent.click((await screen.findAllByRole('button', { name: '解除「林志明」的封鎖' }))[0])
    await findDialog()
    await within(dlg()).findByRole('button', { name: go(3) })
    w.lift(w.items.map((s) => s.suppression_id))
    await send()
    await inDialog('已經解除了')
    expect(dlgText()).not.toMatch(NOT_SENT)
  })

  it('只有退訂欄位一筆：寫退訂值那句', async () => {
    await openDialog({ items: [fromField()] })
    await within(dlg()).findByRole('button', { name: /^解除(全部 1 筆)?$/ })
    await inDialog('來源再送同樣的退訂值不會重新封鎖')
  })
})
