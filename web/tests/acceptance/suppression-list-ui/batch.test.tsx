// @vitest-environment jsdom
/** 驗收條件 4：整批解除（一次上傳、已移除的退訂欄位）。原因＋重打筆數；409、404、403、斷線後查結果。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FIELD_OPT, FILE, IMP, IMPORTS, NOT_SENT, RULE_OLD, RULES, SUP, UNSURE, armTimeout, button, dlg, dlgText, findDialog, flash, hasButton, imp, inDialog,
  noDialog, off, open, press, problem, removed, resetAll, rule, screen, sup, userEvent, waitFor, within, type World,
} from './fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const LIFT = /^\/api\/v1\/suppression-(imports|rules)\/[^/]+\/lift$/
const lifts = (w: World) => w.calls('POST', LIFT)
const reason = () => within(dlg()).getByRole('textbox', { name: /解除原因/ }) as HTMLTextAreaElement
const count = () => within(dlg()).getByRole('textbox', { name: /輸入(筆|人)數 [\d,]+ 以確認/ }) as HTMLInputElement
const go = (n: string, unit = '筆') => button(`解除 ${n} ${unit}`, dlg())
async function fill(typed = '3097') {
  await userEvent.type(reason(), '傳錯檔案')
  await userEvent.type(count(), typed)
}

async function openImport() {
  const w = open({ path: '/suppressions?tab=imports', items: [sup(), sup()] })
  await press(`整批解除「${FILE}」`)
  await findDialog(/整批解除這次上傳/)
  return w
}

describe('整批解除一次上傳', () => {
  it('焦點在原因；原因與筆數都對才能按', async () => {
    const w = await openImport()
    expect(document.activeElement).toBe(reason())
    expect(dlgText()).toMatch(/3,097\s*筆/)
    expect(dlgText()).toContain(FILE)
    expect(dlgText()).toContain('仍然收不到行銷訊息')
    expect(within(dlg()).getByRole('textbox', { name: /輸入筆數 3,097 以確認/ })).toBe(count())
    expect(off(go('3,097'))).toBe(true)
    await userEvent.type(count(), '3097')
    expect(off(go('3,097'))).toBe(true)
    await userEvent.click(go('3,097'))
    await userEvent.type(reason(), '傳錯檔案')
    await userEvent.clear(count())
    await userEvent.type(count(), '3096')
    expect(off(go('3,097'))).toBe(true)
    await userEvent.click(go('3,097'))
    expect(lifts(w)).toHaveLength(0)
  })

  it.each(['3097', '3,097', ' 3 097 ', '３，０９７'])('筆數接受「%s」；送出原因，提示寫回應的筆數', async (typed) => {
    const w = await openImport()
    await fill(typed)
    await userEvent.click(go('3,097'))
    await noDialog()
    expect(lifts(w)[0].path).toBe(`${IMPORTS}/${IMP}/lift`)
    expect(lifts(w)[0].body).toEqual({ reason: '傳錯檔案' })
    const note = await flash(/已解除\s*3,097\s*筆/)
    expect(note.textContent).toContain('仍收不到行銷訊息')
    await waitFor(() => expect(hasButton(/^整批解除/)).toBe(false))
  })

  it.each([
    ['SUPPRESSION_LIFTED', 409, '已經全部解除'],
    ['SUPPRESSION_IMPORT_NOT_FOUND', 404, '找不到這次上傳'],
  ])('%s：留在對話框說明，關閉並更新清單', async (code, status, want) => {
    const w = await openImport()
    w.on('POST', LIFT, () => problem(status, code))
    await fill()
    await userEvent.click(go('3,097'))
    await inDialog(want)
    const before = w.calls('GET', IMPORTS).length
    await press('關閉並更新清單', dlg())
    await noDialog()
    await waitFor(() => expect(w.calls('GET', IMPORTS).length).toBeGreaterThan(before))
  })

  it('403 FORBIDDEN 寫角色；CSRF_INVALID 不寫角色', async () => {
    const w = await openImport()
    w.on('POST', LIFT, () => problem(403, 'FORBIDDEN'))
    await fill()
    await userEvent.click(go('3,097'))
    await inDialog(/沒有解除.*角色|角色.*沒有解除/)
    resetAll()
    const x = await openImport()
    x.on('POST', LIFT, () => problem(403, 'CSRF_INVALID'))
    await fill()
    await userEvent.click(go('3,097'))
    await inDialog('重新整理')
    expect(dlgText()).not.toContain('角色')
  })

  it.each(UNSURE)('%s：不確定；查結果用 import_id＋limit=1，還在就能再送', async (_n, fail) => {
    const w = await openImport()
    w.on('POST', LIFT, fail)
    armTimeout()
    await fill()
    await userEvent.click(go('3,097'))
    await inDialog('不確定有沒有解除')
    expect(dlgText()).not.toMatch(NOT_SENT)
    expect(reason().value).toBe('傳錯檔案')
    expect(hasButton(/^解除 [\d,]+ 筆$/, dlg())).toBe(false)
    w.off()
    await press('查結果', dlg())
    await waitFor(() => {
      const q = new URLSearchParams(w.calls('GET', SUP).at(-1)?.search ?? '')
      expect([q.get('import_id'), q.get('limit')]).toEqual([IMP, '1'])
    })
    await waitFor(() => expect(within(dlg()).queryByRole('button', { name: '查結果' })).toBeNull())
    expect(dlgText()).toContain('3,097')
    expect(reason().value).toBe('傳錯檔案')
    expect(lifts(w)).toHaveLength(1)
  })

  it('查結果發現清單空了：其實解除了，不說沒有解除', async () => {
    const w = await openImport()
    w.on('POST', LIFT, () => {
      w.imports = [imp({ active_count: 0 })]
      w.lift(w.items.map((s) => s.suppression_id))
      return problem(504, 'GATEWAY_TIMEOUT')
    })
    await fill()
    await userEvent.click(go('3,097'))
    await press('查結果', dlg())
    await waitFor(() => expect(document.body.textContent).toMatch(/已(經)?(全部)?解除|都解除了/))
    expect(document.body.textContent).not.toMatch(NOT_SENT)
    expect(hasButton(/^解除 [\d,]+ 筆$/)).toBe(false)
  })
})

const OFF_LINES = ['這個欄位已經不是退訂欄位，之後來源再送退訂也不會自動封鎖。', '要恢復自動封鎖，請重新指定']
const STILL = '來源再送同樣的退訂值不會重新封鎖'

async function openRuleBatch(active: ReturnType<typeof rule>[]) {
  const w = open({ path: '/fields?tab=opt-out', rules: [...active, removed()] })
  await press('整批解除「舊版行銷同意」封鎖的 54 人')
  await findDialog(/整批解除這個退訂欄位封鎖的人/)
  return w
}

describe('整批解除已移除的退訂欄位', () => {
  it.each([
    ['沒有使用中的規則', [] as ReturnType<typeof rule>[]],
    ['只有別的欄位（同名）在用', [rule({ display_name: '舊版行銷同意' })]],
  ])('%s：寫不再是退訂欄位，拆成兩點', async (_n, active) => {
    await openRuleBatch(active)
    await inDialog(OFF_LINES[0])
    const items = within(dlg()).getAllByRole('listitem').map((li) => li.textContent ?? '')
    const first = items.find((t) => t.includes(OFF_LINES[0]))
    const second = items.find((t) => t.includes(OFF_LINES[1]))
    expect(first).toBeTruthy()
    expect(second).toBeTruthy()
    expect(first).not.toBe(second)
    expect(second).toContain('全部再封鎖')
    expect(dlgText()).not.toContain(STILL)
  })

  it('同一欄位（改過名）又被指定：改寫「來源再送…」那句', async () => {
    await openRuleBatch([rule({ field_id: '01JG0F1E1D0000000000000009', display_name: '新名字' })])
    await inDialog(STILL)
    expect(dlgText()).not.toContain('已經不是退訂欄位')
    expect(dlgText()).toContain('只解除這次指定加入的')
    expect(dlgText()).toContain('解除後不能一次復原')
    await fill('54')
    await userEvent.click(go('54', '人'))
    await noDialog()
    const note = await flash(/已解除\s*54\s*筆/)
    expect(note.textContent).not.toContain('造成的封鎖都解除了')
    expect(note.textContent).toContain('仍收不到行銷訊息')
    expect(FIELD_OPT).not.toBe('01JG0F1E1D0000000000000009')
  })

  it('重打的是人數；送出原因', async () => {
    const w = await openRuleBatch([])
    expect(within(dlg()).getByRole('textbox', { name: /輸入人數 54 以確認/ })).toBe(count())
    expect(off(go('54', '人'))).toBe(true)
    await fill('54')
    await userEvent.click(go('54', '人'))
    await noDialog()
    expect(lifts(w)[0].path).toBe(`${RULES}/${RULE_OLD}/lift`)
    expect(lifts(w)[0].body).toEqual({ reason: '傳錯檔案' })
    await waitFor(() => expect(hasButton(/^整批解除/)).toBe(false))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('409 SUPPRESSION_RULE_ACTIVE：沒有解除、還是退訂欄位', async () => {
    const w = await openRuleBatch([])
    w.on('POST', LIFT, () => problem(409, 'SUPPRESSION_RULE_ACTIVE'))
    await fill('54')
    await userEvent.click(go('54', '人'))
    await inDialog('沒有解除')
    expect(dlgText()).toContain('還是退訂欄位')
    expect(button('關閉並更新清單', dlg())).toBeTruthy()
  })

  it('斷線後查結果用 rule_id', async () => {
    const w = await openRuleBatch([])
    w.on('POST', LIFT, () => problem(500, 'INTERNAL_ERROR'))
    await fill('54')
    await userEvent.click(go('54', '人'))
    await press('查結果', dlg())
    await waitFor(() => expect(new URLSearchParams(w.calls('GET', SUP).at(-1)?.search ?? '').get('rule_id')).toBe(RULE_OLD))
  })
})
