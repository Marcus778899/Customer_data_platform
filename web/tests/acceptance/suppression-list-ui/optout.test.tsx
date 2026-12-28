// @vitest-environment jsdom
/** 驗收條件 1、5：退訂欄位的清單、指定、移除、選反提醒、停用欄位的提醒。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FIELD_OPT, RULE, RULES, armTimeout, button, dlg, dlgText, expectNoIds, field, findDialog, flash, hang, hasButton, inDialog, main, noDialog,
  norm, off, offline, open, press, problem, removed, resetAll, rule, screen, sees, userEvent, waitFor, within, json,
  type Opts, type Role, type World,
} from './fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const PATH = '/fields?tab=opt-out'
const PREVIEW = `${RULES}/preview`
const openTab = (opts: Opts = {}) => open({ path: PATH, ...opts })
const extra = () => [
  field(),
  field({ field_id: 'F-status', key: 'status', ref: 'status', display_name: '會員狀態', data_type: 'ENUM', allowed_values: ['退訂'] }),
  field({ field_id: 'F-date', key: 'out_at', ref: 'out_at', display_name: '退訂日期', data_type: 'DATE' }),
  field({ field_id: 'F-tags', key: 'tags', ref: 'tags', display_name: '興趣標籤', data_type: 'ARRAY' }),
  field({ field_id: 'F-used', key: 'used', ref: 'used', display_name: '電子報同意' }),
]

describe('清單', () => {
  it('第三個頁籤；一條規則一句話、人數、誰指定；移除過且仍有人的列在下方', async () => {
    openTab({
      rules: [
        rule(),
        rule({ rule_id: 'R2', field_id: 'F-status', key: 'status', display_name: '會員狀態', values: ['退訂', '停用', '黑名單'], active_count: 86 }),
        rule({ rule_id: 'R3', field_id: 'F-date', key: 'out_at', display_name: '退訂日期', values: null, active_count: 0 }),
        removed(),
        removed({ rule_id: 'R4', display_name: '沒人的舊規則', active_count: 0 }),
      ],
      fields: [field(), field({ field_id: 'F-status', key: 'status', ref: 'status', display_name: '會員狀態', data_type: 'ENUM', status: 'DISABLED' })],
    })
    await sees(/「行銷同意」是「否」/)
    await sees('欄位已停用，這裡照常作用')
    expect(main()).toContain('「會員狀態」是「退訂」、「停用」或「黑名單」')
    expect(main()).toContain('「退訂日期」有填')
    expect(main()).toContain('1,208')
    expect(main()).toContain('陳柏翰')
    expect(main()).toContain('舊版行銷同意')
    expect(main()).not.toContain('沒人的舊規則')
    expect(screen.getByRole('link', { name: /退訂欄位/ }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: '移除退訂欄位「行銷同意」' })).toBeTruthy()
    expectNoIds()
  })

  it.each(['EDITOR', 'VIEWER'] as Role[])('%s：整頁說明，不打退訂欄位 API', async (role) => {
    const w = openTab({ role, rules: [rule()] })
    await screen.findByRole('heading', { name: '只有管理員能管理欄位' })
    expect(w.api.calls.filter((c) => c.path.startsWith(RULES))).toEqual([])
  })

  it('空、載入失敗', async () => {
    openTab()
    await sees('還沒有指定退訂欄位')
    resetAll()
    openTab({ before: (x) => x.on('GET', RULES, () => problem(500, 'INTERNAL_ERROR')) })
    await sees('暫時無法載入退訂欄位')
    expect(main()).not.toContain('還沒有指定退訂欄位')
  })

  it('滿 10 個：停用指定鈕並說明', async () => {
    openTab({ rules: Array.from({ length: 10 }, (_, i) => rule({ rule_id: `R${i}`, field_id: `F${i}`, display_name: `欄位${i}` })) })
    await sees('最多 10 個退訂欄位')
    const b = button(/指定退訂欄位/)
    expect(off(b)).toBe(true)
    await userEvent.click(b)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

async function openSet(opts: Opts = {}) {
  const w = openTab({ fields: extra(), rules: [rule({ rule_id: 'RX', field_id: 'F-used', display_name: '電子報同意' })], ...opts })
  await sees('電子報同意')
  await press(/指定退訂欄位/)
  await findDialog('指定退訂欄位')
  return w
}
const select = () => within(dlg()).findByRole('combobox', { name: /哪個欄位代表退訂/ }) as Promise<HTMLSelectElement>
async function pick(fieldId: string) {
  const s = await select()
  await waitFor(() => expect([...s.options].some((o) => o.value === fieldId)).toBe(true))
  await userEvent.selectOptions(s, fieldId)
}
const radio = (name: string | RegExp) => within(dlg()).getByRole('radio', { name }) as HTMLInputElement
const previews = (w: World) => w.calls('POST', PREVIEW)
const creates = (w: World) => w.calls('POST', RULES)
const submit = () => within(dlg()).getByRole('button', { name: /^指定(退訂欄位|並封鎖)/ })
async function pickNo(opts: Opts = {}) {
  const w = await openSet(opts)
  await pick(FIELD_OPT)
  await userEvent.click(radio('否'))
  await within(dlg()).findByRole('button', { name: '指定並封鎖 1,208 人' })
  return w
}

describe('指定', () => {
  it('多選清單與已指定的不能選；值不預選、沒有人數不能按', async () => {
    const w = await openSet()
    const s = await select()
    await waitFor(() => expect(s.options.length).toBeGreaterThan(3))
    const opt = (text: string) => [...s.options].find((o) => o.textContent!.includes(text))
    for (const name of ['興趣標籤', '電子報同意']) expect(opt(name)?.disabled ?? true).toBe(true)
    await pick(FIELD_OPT)
    expect(radio('是').checked).toBe(false)
    expect(radio('否').checked).toBe(false)
    expect(dlgText()).toContain('選好欄位和值，這裡會先算給你看')
    expect(off(submit())).toBe(true)
    await userEvent.click(submit())
    expect(previews(w)).toHaveLength(0)
    expect(creates(w)).toHaveLength(0)
    expect(dlg().querySelector(':scope > .sup-set')).not.toBeNull()
  })

  it('選了值就算：人數、比例、本來就在封鎖中、解除過的也會再封鎖', async () => {
    const w = await pickNo()
    expect(previews(w).at(-1)!.body).toEqual({ field_id: FIELD_OPT, values: ['false'] })
    expect(dlgText()).toContain('「行銷同意」是「否」')
    expect(dlgText()).toMatch(/8,420\s*人裡，\s*14\.3%/)
    expect(dlgText()).toMatch(/240\s*人本來就在封鎖中/)
    expect(dlgText()).toContain('也會再被封鎖')
    expect(dlgText()).not.toContain('是不是選反了')
  })

  it('超過一半：提醒是不是選反了', async () => {
    const w = await openSet()
    w.rulePreview = () => ({ matched: 7212, already_suppressed: 31, with_value: 8420 })
    await pick(FIELD_OPT)
    await userEvent.click(radio('是'))
    await inDialog('是不是選反了')
    expect(dlgText()).toContain('85.7%')
  })

  it('換值重算：計算中不留舊人數、不能按', async () => {
    const w = await pickNo()
    w.on('POST', PREVIEW, hang)
    await userEvent.click(radio('是'))
    await inDialog('計算中')
    expect(dlgText()).not.toContain('1,208')
    expect(off(submit())).toBe(true)
  })

  it('文字／選項：可填多個值，也可「只要有填就算」', async () => {
    const w = await openSet()
    await pick('F-status')
    await userEvent.click(radio(/是這些值/))
    const input = within(dlg()).getByRole('textbox', { name: '加一個代表退訂的值' })
    for (const v of ['退訂', '停用']) {
      await userEvent.type(input, v)
      await press('加入', dlg())
    }
    await waitFor(() => expect(previews(w).at(-1)!.body).toEqual({ field_id: 'F-status', values: ['退訂', '停用'] }))
    await press('移除「停用」', dlg())
    await waitFor(() => expect(previews(w).at(-1)!.body).toEqual({ field_id: 'F-status', values: ['退訂'] }))
    await userEvent.click(radio(/只要有填就算/))
    await waitFor(() => expect(previews(w).at(-1)!.body).toEqual({ field_id: 'F-status', values: null }))
    await within(dlg()).findByRole('button', { name: '指定並封鎖 1,208 人' })
    expect(dlgText()).not.toMatch(/%|選反/)
  })

  it('日期：只看有沒有填，不算比例、不問選反', async () => {
    const w = await openSet()
    w.rulePreview = () => ({ matched: 412, already_suppressed: 18, with_value: 412 })
    await pick('F-date')
    await within(dlg()).findByRole('button', { name: '指定並封鎖 412 人' })
    expect(previews(w).at(-1)!.body).toEqual({ field_id: 'F-date', values: null })
    expect(within(dlg()).queryAllByRole('radio')).toHaveLength(0)
    expect(dlgText()).not.toMatch(/%|選反/)
  })

  it('現在沒有人填：仍可指定', async () => {
    const w = await openSet()
    w.rulePreview = () => ({ matched: 0, already_suppressed: 0, with_value: 0 })
    await pick('F-date')
    await inDialog('現在沒有客戶填了這個欄位')
    expect(off(within(dlg()).getByRole('button', { name: '指定退訂欄位' }))).toBe(false)
  })

  it('沒有可指定的欄位', async () => {
    await openSet({ fields: [extra()[3], extra()[4]] })
    await inDialog('現在沒有可以指定的客戶欄位')
    expect(within(dlg()).queryByRole('button', { name: '到客戶欄位' }) ?? within(dlg()).queryByRole('link', { name: '到客戶欄位' })).not.toBeNull()
  })

  it('算太久（503）：沒有人數就不能指定；再算一次', async () => {
    const w = await openSet({ before: (x) => x.on('POST', PREVIEW, () => problem(503, 'SERVICE_UNAVAILABLE')) })
    await pick(FIELD_OPT)
    await userEvent.click(radio('否'))
    await inDialog('算太久')
    expect(off(submit())).toBe(true)
    w.off()
    await press('再算一次', dlg())
    await within(dlg()).findByRole('button', { name: '指定並封鎖 1,208 人' })
    expect(radio('否').checked).toBe(true)
  })

  it('成功：送 field_id 與值；提示寫實際人數，跟預覽不同要說明', async () => {
    const w = await pickNo()
    w.rulePreview = () => ({ matched: 1211, already_suppressed: 240, with_value: 8420 })
    await userEvent.click(submit())
    await noDialog()
    expect(creates(w)[0].body).toEqual({ field_id: FIELD_OPT, values: ['false'] })
    const note = await flash(/1,211\s*人/)
    expect(note.textContent).toContain('1,208')
    await sees('「行銷同意」是「否」')
  })

  it.each([
    ['SUPPRESSION_RULE_EXISTS', 409, /已經是退訂欄位/],
    ['FIELD_NOT_FOUND', 404, /找不到這個欄位/],
  ] as const)('%s：留在對話框說沒有指定', async (code, status, want) => {
    const w = await pickNo()
    w.on('POST', RULES, () => problem(status, code))
    await userEvent.click(submit())
    await inDialog(want)
    expect(dlgText()).toContain('沒有指定')
    await press('關閉並更新清單', dlg())
    await noDialog()
  })

  it('400 對不到欄位：寫沒有送出與請求編號', async () => {
    const w = await pickNo()
    w.on('POST', RULES, () => json({ code: 'VALIDATION_FAILED', request_id: 'REQ-400', errors: [{ field: 'zzz', message: 'x' }] }, 400))
    await userEvent.click(submit())
    await inDialog('沒有送出，請重新整理再試一次')
    expect(dlgText()).toContain('REQ-400')
  })

  it.each([['500', () => problem(500, 'INTERNAL_ERROR')], ['斷線', offline], ['逾時', hang]] as const)('%s：不確定有沒有指定，先查結果', async (_n, fail) => {
    const w = await pickNo()
    w.on('POST', RULES, fail)
    armTimeout()
    await userEvent.click(submit())
    await inDialog('不確定有沒有指定')
    expect(hasButton(/^指定/, dlg())).toBe(false)
    w.off()
    const before = w.calls('GET', RULES).length
    await press('查結果', dlg())
    await waitFor(() => expect(w.calls('GET', RULES).length).toBeGreaterThan(before))
    expect(creates(w)).toHaveLength(1)
  })
})

describe('移除與停用', () => {
  async function openRemove() {
    const w = openTab({ rules: [rule()] })
    await press('移除退訂欄位「行銷同意」')
    await findDialog(/移除退訂欄位「行銷同意」/)
    return w
  }

  it('寫明已封鎖的不會解除；移除後列在下方可整批解除', async () => {
    const w = await openRemove()
    expect(dlgText()).toContain('不會再自動封鎖')
    expect(dlgText()).toMatch(/1,208\s*人不會解除/)
    expect(dlgText()).toContain('全部再封鎖')
    await press('移除指定', dlg())
    await noDialog()
    expect(w.calls('POST', `${RULES}/${RULE}/remove`)).toHaveLength(1)
    expect((await flash(/已移除「行銷同意」/)).textContent).toMatch(/1,208\s*人仍在封鎖中/)
    await screen.findByRole('button', { name: /整批解除「行銷同意」封鎖的 1,208 人/ })
  })

  it.each([
    ['SUPPRESSION_RULE_REMOVED', 409, '已經移除了'],
    ['SUPPRESSION_RULE_NOT_FOUND', 404, '找不到這個退訂欄位'],
  ])('%s', async (code, status, want) => {
    const w = await openRemove()
    w.on('POST', /\/remove$/, () => problem(status, code))
    await press('移除指定', dlg())
    await inDialog(want)
    expect(button('關閉並更新清單', dlg())).toBeTruthy()
  })

  it('斷線：不確定有沒有移除', async () => {
    const w = await openRemove()
    w.on('POST', /\/remove$/, offline)
    await press('移除指定', dlg())
    await inDialog('不確定有沒有移除')
    expect(button('查結果', dlg())).toBeTruthy()
  })

  async function openDisable(before?: (w: World) => void) {
    const w = open({ path: '/fields', rules: [rule()], before })
    await waitFor(() => expect(screen.getAllByRole('row').some((r) => norm(r).includes('行銷同意'))).toBe(true))
    const row = screen.getAllByRole('row').find((r) => norm(r).includes('行銷同意'))!
    await userEvent.click(within(row).getByRole('button', { name: /停用/ }))
    await findDialog(/停用「行銷同意」/)
    return w
  }

  it('停用退訂欄位：多寫一句照樣會自動封鎖', async () => {
    await openDisable()
    await inDialog('它也是退訂欄位')
    expect(dlgText()).toContain('照樣會自動封鎖')
  })

  it('規則讀不到：照常可停用', async () => {
    const w = await openDisable((x) => x.on('GET', RULES, () => problem(500, 'INTERNAL_ERROR')))
    w.on('PATCH', /^\/api\/v1\/fields\//, () => json(field({ status: 'DISABLED' })))
    await press('停用欄位', dlg())
    await noDialog()
    expect(w.calls('PATCH', /^\/api\/v1\/fields\//)).toHaveLength(1)
  })
})
