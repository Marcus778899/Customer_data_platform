// @vitest-environment jsdom
/**
 * 建立矩陣之二（定案 2.4）：停下來的未確認狀態 × 取消／Esc／不離開 × 之後按頁面（或對話框）上那顆的回應；
 * 以及每一種停下來的狀態本身、關掉之後的畫面、換頁換受眾。期望值在 model.tsx。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { EXPORTS, PICK, ready, resetAll, check, problem, clickDialog, clickPage, dialog, loaded, pick, goto, startSend, once, fail } from './fixtures'
import {
  CHECKS, LOGINS, ROWS, SENDS, afterCheck, afterSend, arrangeCheck, arrangeLogin, arrangeSend, close, leavePage, mismatches,
  nowBody, reach, settled, stayedAway, type Check, type Close, type Flow, type Kind, type Login, type Send, type Want,
} from './model'

afterEach(resetAll)

type State = Exclude<Kind, 'idle'>
type How = Close | 'stay'
const HOWS: How[] = ['button', 'esc', 'stay']
const AUTO = ['blocked409', 'blocked400']

const BY_CHECK: State[] = ['sentOffline', 'sent500', 'checkOffline', 'check500', 'check403']
const BY_LOGIN: State[] = ['check401', 'blocked401']
const BY_RESEND: State[] = ['notSeen', 'notSeenChanged', 'blockedInProgress', 'blocked403', 'blocked409', 'blocked400']

/** 走到 state，照 how 關掉（自己關掉的那幾種本來就沒有對話框） */
async function arrive(state: State, how: How): Promise<Flow> {
  const w = await ready({}, PICK)
  const flow = await reach(w, state)
  if (how !== 'stay' && flow.open) {
    await close(how)
    flow.open = false
  }
  return flow
}
const where = (flow: Flow, name: string) => (flow.open ? clickDialog(name) : clickPage(name))

function finalOpen(flow: Flow, want: Want) {
  if (want.at === 'screen' && AUTO.includes(want.kind)) flow.open = false
  if (want.at === 'screen' && want.kind.startsWith('noAuto')) flow.open = false
}

describe('每一種停下來的狀態，對話框開著、關掉之後各是什麼畫面', () => {
  it.each(Object.keys(ROWS) as State[])('%s', async (state) => {
    const flow = await arrive(state, 'stay')
    expect(mismatches(flow, { at: 'screen', kind: state }), '對話框開著').toEqual([])
    if (!flow.open) return
    await close(state === 'blockedDeleted' || state === 'noDeleted' ? 'esc' : 'button')
    flow.open = false
    expect(mismatches(flow, { at: 'screen', kind: state }), '關掉之後').toEqual([])
  })
})

describe('查結果：狀態 × 離開 × 查的回應', () => {
  it.each(BY_CHECK.flatMap((s) => HOWS.filter((h) => !(s === 'check403' && h === 'stay')).flatMap((h) => CHECKS.map((c) => [s, h, c] as const))))(
    '%s × %s × %s',
    async (state, how, c: Check) => {
      const flow = await arrive(state, how)
      arrangeCheck(flow, c)
      const want = afterCheck(c, flow.sent, nowBody(flow.w), 'stop')
      const posts = flow.w.posts().length
      await where(flow, '查結果')
      await settled()
      expect(mismatches(flow, want)).toEqual([])
      expect(flow.w.posts().length, '查結果不可以送').toBe(posts)
    },
  )
})

describe('重新登入：狀態 × 離開 × 確認登入的回應 × 查的回應', () => {
  type Answer = [Login, Check]
  const answers: Answer[] = [...CHECKS.map((c) => ['in', c] as Answer), ...LOGINS.filter((l) => l !== 'in').map((l) => [l, 'none'] as Answer)]
  it.each(BY_LOGIN.flatMap((s) => HOWS.flatMap((h) => answers.map(([l, c]) => [s, h, l, c] as const))))(
    '%s × %s × 登入 %s × 查 %s',
    async (state, how, l, c) => {
      const flow = await arrive(state, how)
      arrangeLogin(flow.w, l)
      if (l === 'in') arrangeCheck(flow, c)
      const want: Want = l === 'in'
        ? afterCheck(c, flow.sent, nowBody(flow.w), 'stop')
        : l === '401' ? { at: 'login' } : { at: 'screen', kind: state }
      const posts = flow.w.posts().length
      await where(flow, '重新登入')
      await settled()
      expect(mismatches(flow, want)).toEqual([])
      expect(flow.w.posts().length, '重新登入不可以送').toBe(posts)
      if (l === 'offline' || l === '500') expect((dialog() ?? document.querySelector('main'))!.textContent).toMatch(/確認不了登入狀態/)
    },
  )
})

describe('再送一次：狀態 × 離開 × 查的回應 × 送的回應', () => {
  type Answer = [Check, Send]
  const answers: Answer[] = [
    ...CHECKS.filter((c) => c !== 'none').map((c) => [c, '201'] as Answer),
    ...SENDS.map((s) => ['none', s] as Answer),
  ]
  /** 只有「還沒看到」的對話框裡有下一步 */
  const staysFor = (s: State) => HOWS.filter((h) => h !== 'stay' || s.startsWith('notSeen'))
  it.each(BY_RESEND.flatMap((s) => staysFor(s).flatMap((h) => answers.map(([c, r]) => [s, h, c, r] as const))))(
    '%s × %s × 查 %s × 送 %s',
    async (state, how, c, r) => {
      const flow = await arrive(state, how)
      const { w } = flow
      // 400 取消了姓名：再勾一個，第二次 400 才有東西可取消
      if (state === 'blocked400') {
        await check('生日')
        await settled()
      }
      if (!flow.open) {
        await clickPage('再送一次')
        flow.open = true
      }
      expect(dialog(), '再送一次要先打開確認對話框').not.toBeNull()
      // 送出去的內容要先在對話框裡看過
      for (const h of ['Email', '手機']) expect(dialog()!.textContent).toContain(h)
      arrangeCheck(flow, c)
      if (c === 'none') {
        if (r === '400' && state === 'blocked400') {
          once(w, 'POST', EXPORTS, () => {
            w.restrict('生日')
            return problem(400, 'VALIDATION_FAILED')
          })
        } else arrangeSend(w, r)
      }
      const now = nowBody(w)
      const before = w.posts().length
      await clickDialog('再送一次')
      await settled()
      if (c === 'none') {
        expect(w.posts().length, '查不到才送，而且只送一次').toBe(before + (r === 'csrf' ? 2 : 1))
        const body = w.posts()[before]
        expect(body).toEqual(now)
        flow.sent.push(body)
      } else expect(w.posts().length, '查到或查不成就不可以送').toBe(before)
      const want = c === 'none' ? afterSend(true, r) : afterCheck(c, flow.sent, now, r)
      finalOpen(flow, want)
      let bad = mismatches(flow, want)
      // 第二次取消的是生日，不是姓名
      if (state === 'blocked400' && r === '400') bad = bad.filter((m) => !m.includes('姓名'))
      expect(bad).toEqual([])
    },
  )
})

describe('停下來 × 換頁、換受眾：回來等於沒送過', () => {
  it.each((Object.keys(ROWS) as State[]).flatMap((s) => (['path', 'segment'] as const).map((h) => [s, h] as const)))(
    '%s × %s',
    async (state, how) => {
      const flow = await arrive(state, 'stay')
      const { w } = flow
      const posts = w.posts().length
      await leavePage(how)
      expect(stayedAway(how)).toEqual([])
      expect(w.posts().length).toBe(posts)
      if (how === 'segment') return
      w.seg['01JF0SEGMENT000000000000A1'] = { ...w.seg['01JF0SEGMENT000000000000A1'], deleted: false }
      await goto('/audience/01JF0SEGMENT000000000000A1/export')
      await loaded()
      await pick(...PICK.filter((n) => n !== '姓名' || !/blocked400|noAuto400/.test(state)))
      expect(document.querySelector('main')!.textContent).not.toMatch(/不確定有沒有|還沒看到|這次沒有|還沒有開始製作/)
      const lists = w.calls('GET', EXPORTS).length
      once(w, 'POST', EXPORTS, () => fail['500']())
      await startSend()
      await settled()
      expect(w.calls('GET', EXPORTS).length, '要重新讀已有的').toBeGreaterThan(lists)
      expect(w.posts().length).toBe(posts + 1)
    },
  )
})
