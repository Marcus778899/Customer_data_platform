// @vitest-environment jsdom
/**
 * 建立矩陣之三：「沒開始」的狀態 × 取消／Esc／不離開 × 之後的回應（run = null）。
 * afterClose：沒開始 → 沒送過；下一次按照樣先讀已有的。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { EXPORTS, PICK, ready, resetAll, clickDialog, clickPage, dialog, once, fail, debounce, check, box, EXPORT_BUTTON } from './fixtures'
import {
  CLOSES, PRE_FAILS, SENDS, afterPre, afterSend, arrangeSend, close, mismatches, reach, settled, type Close, type Flow, type Kind,
  type Pre, type Send, type Want,
} from './model'

afterEach(resetAll)

type State = Extract<Kind, 'preOffline' | 'pre500' | 'pre401' | 'no403' | 'noInProgress' | 'noAuto409' | 'noAuto400'>
type How = Close | 'stay'
const STATES: State[] = ['preOffline', 'pre500', 'pre401', 'no403', 'noInProgress', 'noAuto409', 'noAuto400']
/** 對話框裡有「再試一次」的才算「不離開，直接按下一步」 */
const canStay = (s: State) => s === 'preOffline' || s === 'pre500'
const answers: [Pre, Send][] = [...PRE_FAILS.map((p) => [p, '201'] as [Pre, Send]), ...SENDS.map((s) => ['ok', s] as [Pre, Send])]

const CELLS = STATES.flatMap((s) =>
  ([...CLOSES, 'stay'] as How[]).filter((h) => h !== 'stay' || canStay(s)).filter((h) => !(s.startsWith('noAuto') && h !== 'stay' && h !== 'button'))
    .flatMap((h) => answers.map(([p, r]) => [s, h, p, r] as const)),
)

describe('沒開始 × 離開 × 之後的回應', () => {
  it.each(CELLS)('%s × %s × 先讀 %s × 送 %s', async (state, how, p, r) => {
    const w = await ready({}, PICK)
    const flow: Flow = await reach(w, state)
    if (how !== 'stay' && flow.open) {
      await close(how as Close)
      flow.open = false
    }
    // 400 取消掉姓名之後，其他勾選還在
    if (state === 'noAuto400') {
      expect(box('Email').checked && box('手機').checked).toBe(true)
      await check('生日')
    }
    await debounce()
    if (p !== 'ok') once(w, 'GET', EXPORTS, fail[p])
    else if (r === '400' && state === 'noAuto400') {
      once(w, 'POST', EXPORTS, () => {
        w.restrict('生日')
        return new Response(JSON.stringify({ code: 'VALIDATION_FAILED', request_id: 'REQ-VALIDATION_FAILED' }), { status: 400 })
      })
    } else arrangeSend(w, r)
    const lists = w.calls('GET', EXPORTS).length
    const posts = w.posts().length
    if (flow.open) await clickDialog('再試一次')
    else {
      await clickPage(EXPORT_BUTTON)
      expect(dialog()).not.toBeNull()
      expect(w.calls('GET', EXPORTS).length, '打開對話框不用讀').toBe(lists)
      await clickDialog('開始製作')
      flow.open = true
    }
    await settled()
    expect(w.calls('GET', EXPORTS).length, '沒有未確認的每次都重讀已有的').toBeGreaterThan(lists)
    expect(w.posts().length).toBe(posts + (p !== 'ok' ? 0 : r === 'csrf' ? 2 : 1))
    const want: Want = p === 'ok' ? afterSend(false, r) : afterPre(p, r)
    if (want.at === 'screen' && want.kind.startsWith('noAuto')) flow.open = false
    let bad = mismatches(flow, want)
    // 第二次 400／409 的欄名、版本不同：只比固定的部分
    if (want.at === 'screen' && want.kind === 'noAuto400' && state === 'noAuto400') bad = bad.filter((m) => !m.includes('姓名'))
    if (want.at === 'screen' && want.kind === 'noAuto409' && state === 'noAuto409') bad = bad.filter((m) => !m.includes('第 4 版'))
    expect(bad).toEqual([])
  })
})

describe('沒開始的受眾已刪除：關掉對話框就是整頁已刪除', () => {
  it.each(CLOSES)('%s', async (how) => {
    const w = await ready({}, PICK)
    const flow = await reach(w, 'noDeleted')
    if (how === 'esc') await close('esc')
    else await clickDialog('回受眾列表')
    flow.open = false
    if (how === 'esc') expect(mismatches(flow, { at: 'screen', kind: 'noDeleted' })).toEqual([])
    else expect(window.location.pathname).toBe('/audience')
  })
})
