// @vitest-environment jsdom
/**
 * entry-hold-ui 驗收條件 3、4 的回歸測試（qa 第 1 輪 F1～F3 與建議 2）：送出失敗之後，畫面只能說確定知道的事。
 *
 * 對 worker 的假設：逾時用 `AbortSignal.timeout`（這裡換成幾十毫秒就到期，不等 30 秒）；文案不寫死，只斷言
 * 不可出現的錯誤說法與必要資訊。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  HOLDS, cleanup, dlg, findDialog, hold, json, openHolds, openRelease, openSkip, posts, problem, resetEnv, resolved, screen,
  submitRelease, teardown, text, userEvent, waitFor, within,
} from './fixtures'
import type { Routes } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown(); vi.restoreAllMocks() })

const ID = hold().hold_id
const ONE = `GET ${HOLDS}/${ID}`

/** 送出沒有得到明確結果的幾種情形 */
const FAILURES: [string, () => Response | Promise<Response>][] = [
  ['500', () => problem(500, 'INTERNAL_ERROR')],
  ['504', () => problem(504, 'GATEWAY_TIMEOUT')],
  ['斷線', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['逾時', () => new Promise<Response>(() => {})],
]

const ACTIONS = [
  {
    verb: '放行', path: `POST ${HOLDS}/${ID}/release`, status: 'RELEASED' as const,
    open: () => openRelease(), send: () => submitRelease(), title: /這批客戶已經放行了/,
  },
  {
    verb: '略過', path: `POST ${HOLDS}/${ID}/skip`, status: 'SKIPPED' as const,
    open: () => openSkip(),
    send: () => userEvent.click(within(dlg()).getByRole('button', { name: '略過 12,480 人' })),
    title: /這批客戶已經略過了/,
  },
]
type Action = (typeof ACTIONS)[number]

/** 讓送出的請求照 AbortSignal 中止（mock 的 fetch 本身不理 signal），並把逾時縮短 */
function armTimeout() {
  const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
    const c = new AbortController()
    setTimeout(() => c.abort(new DOMException('timeout', 'TimeoutError')), 80)
    return c.signal
  })
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const res = inner(input, init)
    const signal = init?.signal
    if (!signal || init?.method !== 'POST') return res
    return Promise.race([
      res,
      new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    ])
  })
  return spy
}

/** 開等待放行頁；第一次送出照 fail，之後照 next（沒給就走有狀態的 mock 後端） */
function setup(a: Action, fail: () => Response | Promise<Response>, opts: { next?: () => Response; one?: () => Response | Promise<Response> } = {}) {
  let sent = 0
  /** 有狀態的送出（openHolds 的覆寫蓋掉了原本的送出路由） */
  const stateful = () => {
    const now = out.world.holds[0]
    if (now.status !== 'OPEN') return problem(409, 'ENTRY_HOLD_CLOSED')
    out.world.patch(ID, { status: a.status })
    return json(out.world.holds[0])
  }
  const routes: Routes = { [a.path]: () => (sent++ === 0 ? fail() : opts.next ? opts.next() : stateful()) }
  if (opts.one) routes[ONE] = opts.one
  const out = openHolds({ routes })
  armTimeout()
  return out
}

const allText = () => text(dlg())
const RETRY = /^再(放行|略過)一次$/
const againButton = () => within(dlg()).findByRole('button', { name: RETRY }, { timeout: 8000 })
const NOT_SENT = /你這次的操作沒有送出/

/** 之前有過結果不明的嘗試：照實說已經處理了，不說「沒有送出」 */
async function expectDoneWithoutNotSent(a: Action) {
  await findDialog(a.title)
  expect(allText()).toContain(`${a.verb}了 12,480 人`)
  expect(allText()).not.toMatch(NOT_SENT)
  expect(allText()).not.toMatch(/沒有(放行|略過|送出)/)
  expect(within(dlg()).getByRole('button', { name: '關閉並更新清單' })).toBeTruthy()
  expect(within(dlg()).queryByRole('button', { name: RETRY })).toBeNull()
}

/** 查結果那條路：送出斷線、第一次重讀也斷線 */
function setupUnknown(a: Action) {
  const state = { one: 'down' as 'down' | 'live' | 'forbidden' }
  let read: () => Response = () => json(hold())
  const out = setup(a, () => Promise.reject(new TypeError('Failed to fetch')), {
    one: () => {
      if (state.one === 'down') return Promise.reject(new TypeError('Failed to fetch'))
      if (state.one === 'forbidden') return problem(403, 'FORBIDDEN')
      return read()
    },
  })
  read = () => json(out.world.holds[0])
  return { ...out, state }
}
async function checkResult() {
  await findDialog(/不確定有沒有/)
  return within(dlg()).getByRole('button', { name: '查結果' })
}

describe.each(ACTIONS)('F3 結果不明之後再看到已$verb', (a) => {
  it.each(FAILURES)('%s → 重讀還在等 → 原請求其實成功 → 再送一次得到 409', async (_t, fail) => {
    const { api, world } = setup(a, fail)
    await a.open()
    await a.send()
    const again = await againButton()
    world.patch(ID, resolved(a.status))
    await userEvent.click(again)
    await expectDoneWithoutNotSent(a)
    expect(posts(api)).toHaveLength(2)
  })

  it('查結果 → 還在等 → 再送一次得到 409', async () => {
    const { world, state } = setupUnknown(a)
    await a.open()
    await a.send()
    const check = await checkResult()
    state.one = 'live'
    await userEvent.click(check)
    const again = await againButton()
    world.patch(ID, resolved(a.status))
    await userEvent.click(again)
    await expectDoneWithoutNotSent(a)
  })

  it('查結果直接查到已處理', async () => {
    const { api, world, state } = setupUnknown(a)
    await a.open()
    await a.send()
    const check = await checkResult()
    world.patch(ID, resolved(a.status))
    state.one = 'live'
    await userEvent.click(check)
    await expectDoneWithoutNotSent(a)
    expect(posts(api)).toHaveLength(1)
  })

  it('500 → 再送一次回「人數變多」，重讀卻已處理', async () => {
    const { world } = setup(a, () => problem(500, 'INTERNAL_ERROR'), { next: () => problem(409, 'ENTRY_HOLD_CHANGED') })
    await a.open()
    await a.send()
    const again = await againButton()
    world.patch(ID, resolved(a.status))
    await userEvent.click(again)
    await expectDoneWithoutNotSent(a)
  })

  it('500 → 再送一次得到 409、這次連重讀都失敗：不可說沒有送出', async () => {
    let down = false
    setup(a, () => problem(500, 'INTERNAL_ERROR'), {
      next: () => problem(409, 'ENTRY_HOLD_CLOSED'),
      one: () => (down ? problem(500, 'INTERNAL_ERROR') : json(hold())),
    })
    await a.open()
    await a.send()
    const again = await againButton()
    down = true
    await userEvent.click(again)
    await waitFor(() => expect(allText()).toMatch(/處理/))
    expect(allText()).not.toMatch(NOT_SENT)
    expect(allText()).not.toMatch(/沒有(放行|略過|送出)/)
  })

  // 反向案例（目前實作本來就通過）：第一次就 409，確定是別人先處理
  it('第一次就 409：照舊寫「你這次的操作沒有送出」', async () => {
    const { world } = openHolds()
    await a.open()
    world.patch(ID, resolved(a.status))
    await a.send()
    await findDialog(a.title)
    expect(allText()).toMatch(NOT_SENT)
  })
})

/** 重讀變 0 人：只剩「恢復入口」，講的是剛才的放行／略過沒成功 */
async function expectRestoreAfterFailed(a: Action) {
  await within(dlg()).findByRole('button', { name: '恢復入口' }, { timeout: 8000 })
  expect(screen.getByRole('dialog', { name: /恢復「棄單挽回」的入口/ })).toBeTruthy()
  expect(within(dlg()).queryByRole('button', { name: /放行|略過/ })).toBeNull()
  expect(within(dlg()).queryByRole('textbox', { name: /輸入人數/ })).toBeNull()
  expect(allText()).not.toContain('沒有恢復成功')
  expect(allText()).not.toContain('這批客戶還在等')
  expect(allText()).not.toMatch(/(^|[^\d,])0 人/)
  const alert = within(dlg()).getByRole('alert')
  expect(text(alert)).toMatch(new RegExp(`${a.verb}[^。]*沒|沒[^。]*${a.verb}`))
}

describe.each(ACTIONS)('F1、F2 $verb 失敗、重讀變 0 人', (a) => {
  it.each(FAILURES)('%s：換成恢復入口', async (_t, fail) => {
    let zeroNow = () => {}
    const { api, world } = setup(a, () => { zeroNow(); return fail() })
    zeroNow = () => world.patch(ID, { waiting_count: 0 })
    await a.open()
    await a.send()
    await expectRestoreAfterFailed(a)
    expect(posts(api)).toHaveLength(1)
  })

  it('查結果查到 0 人：換成恢復入口，按下去送 release、0 人', async () => {
    const { api, world, state } = setupUnknown(a)
    await a.open()
    await a.send()
    const check = await checkResult()
    world.patch(ID, { waiting_count: 0 })
    state.one = 'live'
    await userEvent.click(check)
    await expectRestoreAfterFailed(a)
    await userEvent.click(within(dlg()).getByRole('button', { name: '恢復入口' }))
    await waitFor(() => expect(posts(api)).toHaveLength(2))
    expect(posts(api)[1].path).toBe(`${HOLDS}/${ID}/release`)
    expect((posts(api)[1].body as { waiting_count: number }).waiting_count).toBe(0)
  })

  it('換成恢復入口後按下去得到 409、原請求其實成功：不說沒有送出', async () => {
    let zeroNow = () => {}
    const { world } = setup(a, () => { zeroNow(); return problem(500, 'INTERNAL_ERROR') })
    zeroNow = () => world.patch(ID, { waiting_count: 0 })
    await a.open()
    await a.send()
    const restore = await within(dlg()).findByRole('button', { name: '恢復入口' })
    world.patch(ID, resolved(a.status))
    await userEvent.click(restore)
    await findDialog(a.title)
    expect(allText()).not.toMatch(NOT_SENT)
  })
})

/** 重讀回 403：說明只有管理員能處理，沒有可以一直按的按鈕，也不斷言結果 */
async function expectForbidden() {
  await waitFor(() => expect(text(document.body)).toMatch(/只有管理員能/), { timeout: 8000 })
  expect(screen.queryByRole('button', { name: /查結果|重新讀取人數|^再(放行|略過)一次$/ })).toBeNull()
  expect(text(document.body)).not.toMatch(/沒有(放行|略過|送出)|還在等/)
}

describe.each(ACTIONS)('建議 2 $verb 失敗後重讀回 403', (a) => {
  it.each(FAILURES)('%s：顯示只有管理員能處理', async (_t, fail) => {
    setup(a, fail, { one: () => problem(403, 'FORBIDDEN') })
    await a.open()
    await a.send()
    await expectForbidden()
  })

  it('按「查結果」得到 403', async () => {
    const { state } = setupUnknown(a)
    await a.open()
    await a.send()
    const check = await checkResult()
    state.one = 'forbidden'
    await userEvent.click(check)
    await expectForbidden()
  })

  it('409 人數變多、重讀回 403', async () => {
    setup(a, () => problem(409, 'ENTRY_HOLD_CHANGED'), { one: () => problem(403, 'FORBIDDEN') })
    await a.open()
    await a.send()
    await waitFor(() => expect(text(document.body)).toMatch(/只有管理員能/))
    expect(screen.queryByRole('button', { name: /重新讀取人數/ })).toBeNull()
  })
})
