// @vitest-environment jsdom
/** 回歸（qa 第 1 輪、architect 審查）：解除、整批解除、客戶頁、指定退訂欄位不可說錯對象或結果。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FIELD_OPT, FILE, PID, PID2, RULES, SUP, button, dlg, dlgText, field, findDialog, flash, hasButton, inDialog, main, noDialog, offline, open,
  press, problem, removed, resetAll, rule, screen, sees, sup, three, unknownOne, userEvent, waitFor, within, type World,
} from './fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const ONE = /^\/api\/v1\/suppressions\/[^/]+$/
const LIFT = /\/lift$/
const reason = () => within(dlg()).getByRole('textbox', { name: /解除原因/ }) as HTMLTextAreaElement
const sleep = () => new Promise((r) => setTimeout(r, 100))

describe('解除：打開時讀到的才算數', () => {
  async function listed() {
    const w = open({ items: three() })
    await screen.findAllByRole('button', { name: '解除「林志明」的封鎖' })
    return w
  }
  const click = async () => {
    await userEvent.click(screen.getAllByRole('button', { name: '解除「林志明」的封鎖' })[0])
    await findDialog()
  }

  it.each([
    ['打開就已經解除', '已經解除了', (w: World) => w.lift(w.items.map((s) => s.suppression_id))],
    ['打開就回 404', '找不到這筆紀錄', (w: World) => { w.items = []; w.on('GET', ONE, () => problem(404, 'SUPPRESSION_NOT_FOUND')) }],
  ])('%s：「關閉並更新」要重讀清單', async (_n, want, mutate) => {
    const w = await listed()
    mutate(w)
    await click()
    await inDialog(want)
    const before = w.calls('GET', SUP).length
    await press('關閉並更新', dlg())
    await noDialog()
    await waitFor(() => expect(w.calls('GET', SUP).length).toBeGreaterThan(before))
    await waitFor(() => expect(screen.queryByRole('button', { name: '解除「林志明」的封鎖' })).toBeNull())
  })

  it('名單上還不認得、打開時已經對到客戶：標題、說明、完成提示都指那位客戶', async () => {
    const w = open({ items: [unknownOne()] })
    const b = await screen.findByRole('button', { name: '解除「email k***@example.com」的封鎖' })
    w.items = w.items.map((s) => ({ ...s, profile_id: PID2, profile_name: '王小明' }))
    for (let i = 0; i < 2; i++) w.add(sup({ profile_id: PID2, profile_name: '王小明' }))
    await userEvent.click(b)
    await findDialog()
    await within(dlg()).findByRole('button', { name: '解除全部 3 筆' })
    expect(screen.getByRole('dialog', { name: /解除「王小明」的封鎖/ })).toBeTruthy()
    expect(dlgText()).not.toContain('還沒對到客戶')
    expect(dlgText()).not.toContain('不再記住')
    await userEvent.type(reason(), '客戶要求')
    await press('解除全部 3 筆', dlg())
    await noDialog()
    const note = await flash(/重新收到行銷訊息/)
    expect(note.textContent).toContain('王小明')
    expect(note.textContent).not.toContain('k***@example.com')
  })
})

describe('整批解除：自己那次結果不明、查完 0 筆', () => {
  it.each([
    ['一次上傳', '/suppressions?tab=imports', `整批解除「${FILE}」`, '3097', '解除 3,097 筆'],
    ['已移除的退訂欄位', '/fields?tab=opt-out', '整批解除「舊版行銷同意」封鎖的 54 人', '54', '解除 54 人'],
  ])('%s：不指向別的管理員', async (_n, path, opener, typed, go) => {
    const w = open({ path, items: [sup(), sup()], rules: [removed()] })
    await press(opener)
    await findDialog()
    w.on('POST', LIFT, () => {
      w.items = []
      w.imports = w.imports.map((i) => ({ ...i, active_count: 0 }))
      w.rules = w.rules.map((r) => ({ ...r, active_count: 0 }))
      return problem(504, 'GATEWAY_TIMEOUT')
    })
    await userEvent.type(reason(), '傳錯檔案')
    await userEvent.type(within(dlg()).getByRole('textbox', { name: /以確認/ }), typed)
    await press(go, dlg())
    await press('查結果', dlg())
    await inDialog(/解除了/)
    expect(dlgText()).not.toContain('其他管理員')
  })
})

describe('客戶頁：解除成功後重讀失敗', () => {
  it('完成提示還在，同時寫暫時不知道', async () => {
    const w = open({ path: `/customers/${PID}`, items: three() })
    await press(/解除封鎖/)
    await findDialog(/解除「林志明」的封鎖/)
    await within(dlg()).findByRole('button', { name: '解除全部 3 筆' })
    w.on('GET', `/api/v1/profiles/${PID}/suppression`, () => problem(500, 'INTERNAL_ERROR'))
    await userEvent.type(reason(), '客戶要求')
    await press('解除全部 3 筆', dlg())
    await noDialog()
    await screen.findByText(/暫時不知道他有沒有被封鎖/)
    await sleep()
    expect((await flash(/解除/)).textContent).toMatch(/3\s*筆/)
  })
})

const fields = () => [
  field(),
  field({ field_id: 'F-status', key: 'status', ref: 'status', display_name: '會員狀態', data_type: 'ENUM', allowed_values: ['退訂', '停用'] }),
]
async function openSet(before?: (w: World) => void) {
  // 清單空的時候有兩顆「指定退訂欄位」，先放一條別的規則
  const w = open({ path: '/fields?tab=opt-out', fields: fields(), rules: [rule({ rule_id: 'RX', field_id: 'F-used', display_name: '電子報同意' })], before })
  await sees('電子報同意')
  await press(/指定退訂欄位/)
  await findDialog('指定退訂欄位')
  return w
}
async function pick(fieldId: string) {
  const s = (await within(dlg()).findByRole('combobox', { name: /哪個欄位代表退訂/ })) as HTMLSelectElement
  await waitFor(() => expect([...s.options].some((o) => o.value === fieldId)).toBe(true))
  await userEvent.selectOptions(s, fieldId)
}
const radio = (name: string | RegExp) => within(dlg()).getByRole('radio', { name })

describe('指定退訂欄位：算人數失敗照原因說', () => {
  async function fail(status: number, code: string) {
    const w = await openSet((x) => x.on('POST', `${RULES}/preview`, () => problem(status, code)))
    await pick(FIELD_OPT)
    await userEvent.click(radio('否'))
    await waitFor(() => expect(w.calls('POST', `${RULES}/preview`).length).toBeGreaterThan(0))
    return w
  }

  it.each([
    ['SUPPRESSION_RULE_EXISTS', 409, '已經是退訂欄位'],
    ['FIELD_NOT_FOUND', 404, '找不到這個欄位'],
  ])('%s：寫原因、關閉並更新清單（要重讀）', async (code, status, want) => {
    const w = await fail(status, code)
    await inDialog(want)
    expect(dlgText()).not.toContain('算太久')
    expect(hasButton('再算一次', dlg())).toBe(false)
    const before = w.calls('GET', RULES).length
    await press('關閉並更新清單', dlg())
    await noDialog()
    await waitFor(() => expect(w.calls('GET', RULES).length).toBeGreaterThan(before))
    expect(w.calls('POST', RULES)).toHaveLength(0)
  })

  it('403 FORBIDDEN：寫角色已經不是管理員', async () => {
    await fail(403, 'FORBIDDEN')
    await inDialog('你的角色已經不是管理員')
    expect(dlgText()).not.toContain('算太久')
    expect(hasButton('再算一次', dlg())).toBe(false)
  })

  it.each([
    ['403 CSRF_INVALID', 403, 'CSRF_INVALID'],
    ['400', 400, 'VALIDATION_FAILED'],
  ])('%s：請重新整理，不寫算太久、不寫角色', async (_n, status, code) => {
    await fail(status, code)
    await inDialog('重新整理')
    expect(dlgText()).not.toContain('算太久')
    expect(dlgText()).not.toContain('角色')
  })
})

describe('指定退訂欄位：查結果要比對值', () => {
  async function unsure(choose: () => Promise<void>, theirs: string[] | null, fieldId: string, name: string) {
    const w = await openSet()
    await pick(fieldId)
    await choose()
    await waitFor(() => expect(button(/^指定並封鎖/, dlg()).getAttribute('aria-disabled')).not.toBe('true'))
    w.on('POST', RULES, offline)
    await press(/^指定並封鎖/, dlg())
    await inDialog('不確定有沒有指定')
    w.rules = [rule({ field_id: fieldId, display_name: name, values: theirs, active_count: 7000 })]
    await press('查結果', dlg())
    return w
  }
  const chooseValues = async () => {
    await userEvent.click(radio(/是這些值/))
    for (const v of ['退訂', '停用']) {
      await userEvent.type(within(dlg()).getByRole('textbox', { name: '加一個代表退訂的值' }), v)
      await press('加入', dlg())
    }
  }

  it.each([
    ['我選否、別人指定是', () => userEvent.click(radio('否')), ['true'], FIELD_OPT, '行銷同意'],
    ['我選兩個值、別人只指定一個', chooseValues, ['退訂'], 'F-status', '會員狀態'],
    ['我選兩個值、別人指定只要有填', chooseValues, null, 'F-status', '會員狀態'],
  ] as [string, () => Promise<void>, string[] | null, string, string][])('%s：寫已經是退訂欄位，不算成自己指定成功', async (_n, choose, theirs, id, name) => {
    await unsure(choose, theirs, id, name)
    await inDialog('已經是退訂欄位')
    expect(main()).not.toContain('已指定')
  })

  it('反向（目前就通過）：值相同只是順序不同，算指定成功', async () => {
    await unsure(chooseValues, ['停用', '退訂'], 'F-status', '會員狀態')
    await noDialog()
    expect((await flash(/已指定/)).textContent).toContain('會員狀態')
  })
})
