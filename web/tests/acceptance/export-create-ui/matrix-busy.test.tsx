// @vitest-environment jsdom
/**
 * 建立矩陣之一（定案 2.4）：忙碌中的七種 × 離開方式 × 之後的回應。期望值在 model.tsx。
 *   忙碌中 × 取消／Esc：對話框還在，回應到了照規則走。
 *   忙碌中 × 換頁／換受眾：回應沒有任何作用，也不再送 POST。
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  EXPORTS, ME, PICK, atLogin, clickEl, goto, loaded, pick, startSend, clickDialog, dialog, fail, hold, once, openDialog, problem, ready, resetAll, off, dialogControl,
  dialogNames, forbiddenPage, type CWorld,
} from './fixtures'
import {
  CHECKS, CLOSES, LOGINS, SENDS, afterCheck, afterPre, afterSend, arrangeCheck, close, counted, leavePage, mismatches,
  nowBody, reach, settled, stayedAway, PRE_FAILS, type Check, type Close, type Flow, type Login, type Pre, type Send, type Want,
} from './model'

afterEach(resetAll)

type Find = 'found' | 'none' | 'offline' | '500' | '401' | '403'
type Case =
  | { busy: 'pre'; r: Pre }
  | { busy: 'send'; r: Send }
  | { busy: 'check' | 'resendCheck'; r: Check }
  | { busy: 'resend'; r: Send }
  | { busy: 'login'; r: Login }
  | { busy: 'find'; r: Find }

const CASES: Case[] = [
  ...(['ok', ...PRE_FAILS] as Pre[]).map((r) => ({ busy: 'pre' as const, r })),
  ...SENDS.map((r) => ({ busy: 'send' as const, r })),
  ...CHECKS.map((r) => ({ busy: 'check' as const, r })),
  ...CHECKS.map((r) => ({ busy: 'resendCheck' as const, r })),
  ...SENDS.map((r) => ({ busy: 'resend' as const, r })),
  ...LOGINS.map((r) => ({ busy: 'login' as const, r })),
  ...(['found', 'none', 'offline', '500', '401', '403'] as Find[]).map((r) => ({ busy: 'find' as const, r })),
]

/** 走到「請求在路上」；finish() 放行並回傳期望值（沒離開的情況） */
async function start(w: CWorld, c: Case): Promise<{ flow: Flow; finish: () => Promise<Want> }> {
  const isList = () => true
  if (c.busy === 'pre') {
    const flow: Flow = { w, kind: 'idle', open: true, sent: [] }
    await openDialog()
    const h = hold(w, 'GET', EXPORTS, isList)
    await clickDialog('開始製作')
    h.stop()
    return { flow, finish: async () => { await h.release(c.r === 'ok' ? undefined : fail[c.r]); return afterPre(c.r, '201') } }
  }
  if (c.busy === 'send') {
    const flow: Flow = { w, kind: 'idle', open: true, sent: [] }
    await openDialog()
    const h = hold(w, 'POST', EXPORTS)
    await clickDialog('開始製作')
    return {
      flow,
      finish: async () => {
        flow.sent.push(w.posts()[0])
        await h.release(sendAnswer(w, c.r))
        return afterSend(false, c.r)
      },
    }
  }
  if (c.busy === 'check') {
    const flow = await reach(w, 'sentOffline')
    const h = hold(w, 'GET', EXPORTS, isList)
    await clickDialog('查結果')
    h.stop()
    return {
      flow,
      finish: async () => {
        arrangeFound(flow, c.r)
        const now = nowBody(w)
        await h.release(listAnswer(c.r))
        return afterCheck(c.r, flow.sent, now, 'stop')
      },
    }
  }
  if (c.busy === 'resendCheck') {
    const flow = await reach(w, 'notSeen')
    const h = hold(w, 'GET', EXPORTS, isList)
    await clickDialog('再送一次')
    h.stop()
    return {
      flow,
      finish: async () => {
        const before = w.posts().length
        arrangeFound(flow, c.r)
        const now = nowBody(w)
        await h.release(listAnswer(c.r))
        await settled()
        if (w.posts().length > before) flow.sent.push(w.posts()[before])
        return afterCheck(c.r, flow.sent, now, '201')
      },
    }
  }
  if (c.busy === 'resend') {
    const flow = await reach(w, 'notSeen')
    const h = hold(w, 'POST', EXPORTS)
    await clickDialog('再送一次')
    await settled()
    return {
      flow,
      finish: async () => {
        flow.sent.push(w.posts()[w.posts().length - 1])
        await h.release(sendAnswer(w, c.r))
        return afterSend(true, c.r)
      },
    }
  }
  if (c.busy === 'login') {
    const flow = await reach(w, 'check401')
    const h = hold(w, 'GET', ME)
    await clickDialog('重新登入')
    return {
      flow,
      finish: async () => {
        const now = c.r === 'in' && dialog() ? nowBody(w) : null
        await h.release(c.r === 'in' ? undefined : fail[c.r])
        if (c.r === 'in') return afterCheck('none', flow.sent, now ?? flow.sent[0], 'stop')
        if (c.r === '401') return { at: 'login' }
        return { at: 'screen', kind: 'check401' }
      },
    }
  }
  // 找正在製作的那一份
  const flow = await reach(w, 'noInProgress')
  const h = hold(w, 'GET', EXPORTS, isList)
  await clickDialog('看正在製作的那一份')
  h.stop()
  return {
    flow,
    finish: async () => {
      if (c.r === 'found') w.make(w.posts()[0])
      await h.release(c.r === 'found' || c.r === 'none' ? undefined : fail[c.r])
      return { at: 'screen', kind: 'idle' }
    },
  }
}

function sendAnswer(w: CWorld, r: Send) {
  if (r === '201') return undefined
  return () => {
    if (r === 'csrf') return problem(403, 'CSRF_INVALID')
    if (r === '400') {
      w.restrict('姓名')
      return problem(400, 'VALIDATION_FAILED')
    }
    if (r === '409v') {
      w.bump()
      return problem(409, 'AUDIENCE_CONFLICT')
    }
    if (r === '409p') return problem(409, 'EXPORT_IN_PROGRESS')
    if (r === '404') return problem(404, 'AUDIENCE_NOT_FOUND')
    return fail[r]()
  }
}
function arrangeFound(flow: Flow, c: Check) {
  if (c === 'found') arrangeCheck(flow, c)
}
const listAnswer = (c: Check) => (c === 'found' || c === 'none' ? undefined : fail[c])

/** 找正在製作的那一份：有 = 到那一份；沒有、查失敗 = 到匯出紀錄 */
function findMismatch(w: CWorld, r: Find) {
  const want = r === 'found' ? `/exports/${w.exports[0].export_id}` : '/exports'
  const got = window.location.pathname
  const bad: string[] = []
  if (got !== want) bad.push(`網址是 ${got}，應該是 ${want}`)
  if (r !== 'found' && !window.location.search.includes('segment_id=')) bad.push('匯出紀錄沒有只看這個受眾')
  if (forbiddenPage() || atLogin()) bad.push('換成無權限或登入頁')
  return bad
}

async function check(w: CWorld, c: Case, want: Want, flow: Flow) {
  if (c.busy === 'find') return findMismatch(w, c.r)
  if (c.busy === 'login' && (c.r === 'offline' || c.r === '500')) {
    const bad = mismatches(flow, { at: 'screen', kind: 'check401' })
    if (!/確認不了登入狀態/.test(dialog()?.textContent ?? '')) bad.push('沒寫確認不了登入狀態')
    return bad
  }
  if (want.at === 'screen' && want.kind.startsWith('noAuto')) flow.open = false
  if (want.at === 'screen' && (want.kind === 'blocked409' || want.kind === 'blocked400')) flow.open = false
  return mismatches(flow, want)
}

const label = (c: Case) => `${c.busy} → ${c.r}`

describe('忙碌中 × 取消、Esc：關不掉，回應到了照規則走', () => {
  it.each(CASES.flatMap((c) => CLOSES.map((how) => [label(c), how, c] as const)))('%s × %s', async (_, how: Close, c) => {
    const w = await ready({}, PICK)
    const { flow, finish } = await start(w, c)
    // 忙碌中：取消／關閉鈕不能按，按了、按 Esc 都不動
    const closer = dialogNames().find((n) => n === '取消' || n === '關閉')
    expect(closer, '忙碌中對話框裡應該有取消或關閉').toBeTruthy()
    expect(off(dialogControl(closer!)!), '忙碌中取消／關閉要停用').toBe(true)
    if (how === 'button') {
      await clickEl(dialogControl(closer!)!)
      await settled()
    } else await close('esc')
    expect(dialog(), '忙碌中對話框被關掉').not.toBeNull()
    const want = await finish()
    await settled()
    flow.open = true
    expect(await check(w, c, want, flow)).toEqual([])
  })
})

describe('忙碌中 × 換頁、換受眾：之後回來的回應沒有作用，不再送 POST', () => {
  it.each(CASES.flatMap((c) => (['path', 'segment'] as const).map((how) => [label(c), how, c] as const)))('%s × %s', async (_, how, c) => {
    const w = await ready({}, PICK)
    const { finish } = await start(w, c)
    await leavePage(how)
    const before = counted(w)
    const listsFor = () => w.calls('GET', EXPORTS).filter((x) => x.search.includes('segment_id=01JF0SEGMENT000000000000A1')).length
    const lists = listsFor()
    await finish()
    await settled()
    const bad = stayedAway(how)
    if (counted(w).posts !== before.posts) bad.push('離開之後又送了 POST')
    if (listsFor() !== lists) bad.push('離開之後又查了舊受眾的匯出')
    expect(bad).toEqual([])
  })
})

describe('換頁後再回來：等於沒送過', () => {
  it.each(['pre', 'send', 'check', 'resendCheck', 'resend'] as const)('%s 途中離開再回來：重新讀已有的', async (busy) => {
    const w = await ready({}, PICK)
    const c = (busy === 'pre' ? { busy, r: 'ok' } : busy === 'send' || busy === 'resend' ? { busy, r: 'offline' } : { busy, r: 'none' }) as Case
    const { finish } = await start(w, c)
    await leavePage('path')
    await finish()
    await goto(`/audience/01JF0SEGMENT000000000000A1/export`)
    await loaded()
    await pick(...PICK)
    expect(document.querySelector('main')!.textContent).not.toMatch(/不確定有沒有|還沒看到|這次沒有/)
    const lists = w.calls('GET', EXPORTS).length
    const posts = w.posts().length
    once(w, 'POST', EXPORTS, () => fail['500']())
    await startSend()
    await settled()
    expect(w.calls('GET', EXPORTS).length, '要重新讀已有的').toBeGreaterThan(lists)
    expect(w.posts().length).toBe(posts + 1)
      })
})
