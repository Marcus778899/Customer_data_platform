// @vitest-environment jsdom
/** 驗收條件 2：送審對話框列交易通知（讀取中、讀不到、undefined 與 []、存檔失敗、共用一次存檔）。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DRAFT_PATH, cleanup, deferred, draftBody, editorBackend, json, openEditor, problem, resetEnv, screen, teardown,
  selectNode, typeInto, userEvent, waitFor, within,
} from '../journey-canvas-ui/fixtures'
import { COUNTS_PATH, audienceRoutes, audNode, countItem, journey, NAME, SEG } from '../canvas-audience-ui/fixtures'
import { review } from '../journey-review-ui/fixtures'
import {
  CANNOT, CLAIMS_NONE, SEND, SUBMIT, THREE, VALIDATE, cancelDialog, confirmSubmit, dlg, dtext, item, marketing, openSubmit, report,
  sendPanel, sleep, text, transactional, txn, typedDef,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

type Routes = NonNullable<Parameters<typeof editorBackend>[0]>['routes']
const okSubmit = () => json({ ...review(), revision: 4 }, 201)
async function open(routes: Routes = {}, extra: Parameters<typeof editorBackend>[0] = {}) {
  const ed = editorBackend({ ...extra, routes: { [SUBMIT]: okSubmit, ...routes } })
  await openEditor()
  return ed
}
const count = (ed: ReturnType<typeof editorBackend>, path: string) => ed.api.calls.filter((c) => c.path === path).length
const validated = (ed: ReturnType<typeof editorBackend>) => count(ed, `${DRAFT_PATH}/validate`)
const submitted = (ed: ReturnType<typeof editorBackend>) => count(ed, `${DRAFT_PATH}/submit`)
/** 送審前改一個欄位，讓草稿有未儲存的變更 */
async function dirty() {
  await sendPanel()
  await typeInto('範本代碼', 'cart_vip_x')
}

describe('有交易通知', () => {
  it('逐一列出：數量、名稱、新標的／換過內容／沒有改、範本與管道', async () => {
    const ed = await open({ [VALIDATE]: () => report(THREE()) })
    await openSubmit()
    await waitFor(() => expect(dtext()).toContain('付款完成通知'))
    expect(dtext()).toMatch(/3 個節點.*交易通知/)
    expect(dtext()).toContain('封鎖名單上的人也會收到')
    expect(dtext()).toContain('改回行銷訊息')
    const paid = text(item('付款完成通知', dlg()))
    expect(paid).toContain('新標的')
    expect(paid).toContain('order_paid_v2')
    expect(paid).toContain('mock_email')
    const ship = text(item('出貨通知', dlg()))
    expect(ship).toContain('換過內容')
    expect(ship).toContain('shipping_v3')
    expect(text(item('驗證碼', dlg()))).toContain('沒有改')
    expect(text(item('驗證碼', dlg()))).not.toMatch(/新標的|換過內容/)
    expect(dtext()).not.toMatch(/NEW|CHANGED|send_/)
    expect(validated(ed)).toBeGreaterThan(0)
  })

  it('5 個：全部列出，不截掉', async () => {
    const five = [...THREE(), txn('send_r', '退款完成通知', 'NEW'), txn('send_d', '到貨通知', 'NEW')]
    await open({ [VALIDATE]: () => report(five) })
    await openSubmit()
    await waitFor(() => expect(dtext()).toMatch(/5 個節點/))
    for (const x of five) expect(item(x.node_name!, dlg())).toBeTruthy()
  })

  it('全部沒有改：仍列出，寫跟上線版本相同', async () => {
    await open({ [VALIDATE]: () => report([txn('send_otp', '驗證碼', 'UNCHANGED', 'otp_code')]) })
    await openSubmit()
    await waitFor(() => expect(item('驗證碼', dlg())).toBeTruthy())
    expect(dtext()).toMatch(/1 個節點.*交易通知/)
    expect(dtext()).toMatch(/跟(目前)?上線的( v3 )?相同/)
    expect(dtext()).not.toMatch(/新標的|換過內容/)
  })

  it('管道或範本還沒填（空字串）寫「還沒填」；沒有名稱不出現 null', async () => {
    await open({ [VALIDATE]: () => report([txn('send_1', null, 'NEW', '', '')], { valid: false, errors: [{ field: 'definition.nodes[4]', message: '請填範本代碼。', rule: null, node_id: 'send_vip' }] }) })
    await openSubmit()
    await waitFor(() => expect(dtext()).toContain('還沒填'))
    expect(dtext()).toMatch(/1 個節點.*交易通知/)
    expect(dtext()).not.toMatch(/null|undefined/)
  })
})

describe('沒有、讀取中、讀不到', () => {
  it('[]：整塊不顯示，也不說讀不到', async () => {
    const ed = await open({ [VALIDATE]: () => report([]) })
    await openSubmit()
    await waitFor(() => expect(validated(ed)).toBeGreaterThan(0))
    await waitFor(() => expect(dtext()).not.toContain('正在檢查'))
    await sleep(100)
    expect(dtext()).not.toContain('交易通知')
    expect(within(dlg()).queryByRole('button', { name: '再試一次' })).toBeNull()
  })

  it('回應沒有 transactional_nodes（沒拿到）：照實說列不出，不說沒有', async () => {
    const ed = await open({ [VALIDATE]: () => report(undefined) })
    await openSubmit()
    await waitFor(() => expect(dtext()).toMatch(CANNOT))
    expect(dtext()).not.toMatch(CLAIMS_NONE)
    expect(dtext()).toContain('還是可以送審')
    await confirmSubmit()
    await waitFor(() => expect(submitted(ed)).toBe(1))
  })

  it('讀取中：寫正在檢查、不說沒有、可以直接送審', async () => {
    const ed = await open({ [VALIDATE]: () => new Promise<Response>(() => {}) })
    await openSubmit()
    await waitFor(() => expect(dtext()).toMatch(/正在檢查交易通知/))
    expect(dtext()).not.toMatch(CLAIMS_NONE)
    expect(dtext()).not.toMatch(CANNOT)
    await confirmSubmit()
    await waitFor(() => expect(submitted(ed)).toBe(1))
  })

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['斷線', () => Promise.reject<Response>(new TypeError('Failed to fetch'))],
    ['403', () => problem(403, 'CSRF_INVALID')],
  ])('%s：列不出、還是可以送審、可再試一次', async (_t, route) => {
    let fail = true
    const ed = await open({ [VALIDATE]: () => (fail ? route() : report(THREE())) })
    await openSubmit()
    await waitFor(() => expect(dtext()).toMatch(CANNOT), { timeout: 8000 })
    expect(dtext()).toContain('還是可以送審')
    expect(dtext()).not.toMatch(CLAIMS_NONE)
    fail = false
    await userEvent.click(within(dlg()).getByRole('button', { name: '再試一次' }))
    await waitFor(() => expect(item('付款完成通知', dlg())).toBeTruthy())
    expect(dtext()).not.toMatch(CANNOT)
    await confirmSubmit()
    await waitFor(() => expect(submitted(ed)).toBe(1))
  })

  it('再開一次要重讀：改回行銷後不留舊清單', async () => {
    let list: unknown[] = [txn('send_vip', SEND, 'NEW')]
    const ed = await open({ [VALIDATE]: () => report(list) }, { def: typedDef('TRANSACTIONAL') })
    await openSubmit()
    await waitFor(() => expect(item(SEND, dlg())).toBeTruthy())
    await cancelDialog()
    await sendPanel()
    expect(transactional().checked).toBe(true)
    await userEvent.click(marketing())
    list = []
    const before = validated(ed)
    await openSubmit()
    await waitFor(() => expect(validated(ed)).toBeGreaterThan(before))
    await waitFor(() => expect(dtext()).not.toContain('正在檢查'))
    expect(dtext()).not.toContain('交易通知')
  })
})

describe('先存檔再檢查', () => {
  it('有未儲存的變更：PUT 成功後才打 validate', async () => {
    const gate = deferred<Response>()
    const ed = await open({ [`PUT ${DRAFT_PATH}`]: () => gate.promise, [VALIDATE]: () => report([]) })
    await dirty()
    await openSubmit()
    await waitFor(() => expect(ed.puts().length).toBe(1))
    await sleep(200)
    expect(validated(ed)).toBe(0)
    expect(dtext()).not.toMatch(CANNOT)
    gate.resolve(json(draftBody({ revision: 5 })))
    await waitFor(() => expect(validated(ed)).toBeGreaterThan(0))
    expect(ed.puts().length).toBe(1)
  })

  it('跟送審前人數共用同一次存檔：PUT 一次，之後才查人數與清單', async () => {
    const ed = await open(
      {
        ...audienceRoutes(),
        [`GET ${COUNTS_PATH}`]: () => json({ items: [countItem('aud_1', SEG.value, NAME.value, 77)], cancelled_holds: [], as_of: '2026-12-26T02:00:00Z' }),
        [VALIDATE]: () => report(THREE()),
      },
      { def: journey(audNode()) },
    )
    await selectNode('提醒信')
    await typeInto('範本代碼', 'tpl_x')
    await openSubmit()
    await waitFor(() => expect(dtext()).toContain('付款完成通知'))
    await waitFor(() => expect(dtext()).toContain('77 人'))
    expect(ed.puts().length).toBe(1)
    const seq = ed.api.calls.map((c) => `${c.method} ${c.path}`)
    const put = seq.indexOf(`PUT ${DRAFT_PATH}`)
    expect(seq.indexOf(VALIDATE)).toBeGreaterThan(put)
    expect(seq.lastIndexOf(`GET ${COUNTS_PATH}`)).toBeGreaterThan(put)
  })

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR'), /儲存失敗/],
    ['409 DRAFT_CONFLICT', () => problem(409, 'DRAFT_CONFLICT'), /草稿已被/],
    ['409 DRAFT_IN_REVIEW', () => problem(409, 'DRAFT_IN_REVIEW'), /送審|鎖定/],
  ])('存檔失敗（%s）：照既有流程，不說成讀不到清單、不打 validate、不送審', async (_t, route, banner) => {
    const ed = await open({ [`PUT ${DRAFT_PATH}`]: route, [VALIDATE]: () => report(THREE()) })
    await dirty()
    await openSubmit()
    await waitFor(() => expect(ed.puts().length).toBeGreaterThan(0))
    await waitFor(() => expect(text(document.querySelector('main'))).toMatch(banner))
    await sleep(300)
    if (screen.queryByRole('dialog')) {
      expect(dtext()).not.toContain('還是可以送審')
      expect(dtext()).not.toMatch(CANNOT)
      expect(dtext()).not.toMatch(CLAIMS_NONE)
    }
    expect(validated(ed)).toBe(0)
    expect(submitted(ed)).toBe(0)
  })
})
