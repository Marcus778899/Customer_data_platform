// @vitest-environment jsdom
/**
 * 結果不明：放行、略過、恢復入口（A8-1～7、U-1、U-3；MASTER.md「結果不明」）。
 * 後端照 docs/contracts/journeys.md §4.3（沿用 entry-hold-ui 的有狀態 mock）。
 *
 * 狀態表（列 = 送出的種類，三種都跑）：
 *   第一次：斷線、500（結果不明）、400（確定沒送成）
 *   自動重讀：還在等、已處理、變 0 人、人變多、斷線、500、400、403、404
 *   查結果：同上
 *   再送（已有一次不明）：成功、已處理、人變多、400、403 CSRF_INVALID、403 FORBIDDEN、404、斷線、500
 *   關掉再打開後再送：400、403 FORBIDDEN、404
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  HOLDS, cleanup, countBox, dlg, findButton, findDialog, hold, json, openHolds, openRelease, openSkip, posts, problem, resetEnv,
  resolved, screen, skipLabel, teardown, text, userEvent, waitFor, within, zero,
} from '../entry-hold-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

// ---------- 期望值 ----------
const tight = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '')
const lead = (status: number) => (status === 0 ? '連線中斷，' : status >= 500 ? '伺服器暫時無法回應，' : '現在查不到結果，')

type Kind = 'release' | 'skip' | 'restore'
const VERB = { release: '放行', skip: '略過', restore: '恢復' } as const
/** 查過了，還在等（A8-1、A8-3） */
const stillThere = (k: Kind) =>
  k === 'restore'
    ? '還沒看到恢復的結果，入口現在還停著。可以再按一次，不會重複恢復。'
    : `還沒看到${VERB[k]}的結果，這批客戶現在還在等。你填的內容都還在，可以再按一次，不會重複${VERB[k]}。`
/** 重讀後變 0 人（A8-2） */
const nowZero = (k: Kind) => `還沒看到剛才${VERB[k]}的結果，入口現在還停著。`
/** 連重讀都失敗（A8-5） */
const unread = (k: Kind, status: number) =>
  lead(status) +
  {
    release: '還不知道這批客戶有沒有進入旅程。先查結果，不要直接再放行。',
    skip: '還不知道這批客戶有沒有略過。先查結果，不要直接再略過。',
    restore: '還不知道入口有沒有恢復。先查結果，不要直接再恢復。',
  }[k]
const rejected = (k: Kind, code: string) => `這次沒有送出。先前那一次的結果還沒看到，可以再按一次，不會重複${VERB[k]}。請求編號：${code}`
const GONE_AFTER = (k: Kind) => `旅程可能已經被刪除。剛才那次有沒有${VERB[k]}，這裡查不到。`
const GONE_FIRST = '旅程可能已經被刪除，這批人不會進入。'
const ROLE_AFTER = '你的角色已經變更。剛才那次的結果，請管理員到「等待放行」的「已處理」看。'

// ---------- 假後端與操作 ----------
type Fail = 'offline' | '500' | '400' | 'csrf' | 'forbidden' | '404' | 'closed' | 'changed'
const reply: Record<Exclude<Fail, 'closed' | 'changed'>, () => Response | Promise<Response>> = {
  offline: () => Promise.reject(new TypeError('Failed to fetch')),
  '500': () => problem(500, 'INTERNAL_ERROR'),
  '400': () => problem(400, 'VALIDATION_FAILED'),
  csrf: () => problem(403, 'CSRF_INVALID'),
  forbidden: () => problem(403, 'FORBIDDEN'),
  '404': () => problem(404, 'ENTRY_HOLD_NOT_FOUND'),
}
const STATUS = { offline: 0, '500': 500, '400': 400 } as const

const ID = hold().hold_id
const ZERO_ID = zero().hold_id

/** 送出與讀取各有一個可換的行為；null = 照有狀態的 mock */
function setup(kind: Kind) {
  const target = kind === 'restore' ? zero() : hold()
  const id = target.hold_id
  const state: { post: (() => Response | Promise<Response>) | null; get: (() => Response | Promise<Response>) | null } = { post: null, get: null }
  const out = openHolds({
    holds: [target],
    routes: {
      [`POST ${HOLDS}/${id}/release`]: (c) => (state.post ? state.post() : real(c)),
      [`POST ${HOLDS}/${id}/skip`]: (c) => (state.post ? state.post() : real(c)),
      [`GET ${HOLDS}/${id}`]: () => (state.get ? state.get() : json(out.world.holds[0])),
    },
  })
  function real(c: { body?: unknown; path: string }) {
    const h = out.world.holds[0]
    if (h.status !== 'OPEN') return problem(409, 'ENTRY_HOLD_CLOSED')
    if (h.waiting_count > (c.body as { waiting_count: number }).waiting_count) return problem(409, 'ENTRY_HOLD_CHANGED')
    out.world.patch(id, resolved(c.path.endsWith('skip') ? 'SKIPPED' : 'RELEASED', { hold_id: id }))
    return json(out.world.holds[0])
  }
  const open = async () => {
    if (kind === 'release') await openRelease()
    else if (kind === 'skip') await openSkip()
    else {
      await userEvent.click(await findButton(/^恢復「.*」的入口$/))
      await findDialog(/恢復「.*」的入口/)
    }
  }
  /** 按目前畫面上的送出鈕；要重打人數就先打 */
  const send = async () => {
    const box = within(dlg()).queryByRole('textbox', { name: /輸入人數/ }) as HTMLInputElement | null
    if (box && !box.value) await userEvent.type(box, String(out.world.holds[0].waiting_count))
    await userEvent.click(within(dlg()).getByRole('button', { name: /^(放行 [\d,]+ 人|略過 [\d,]+ 人|恢復入口|再放行一次|再略過一次|再恢復一次)$/ }))
  }
  return { ...out, id, state, open, send }
}

/** 對話框裡、含某個字的提示框（role = alert 或 status） */
const box = (want: RegExp) =>
  [...dlg().querySelectorAll<HTMLElement>('[role="alert"], [role="status"]')].find((e) => want.test(tight(e.textContent)))
async function said(want: RegExp) {
  await waitFor(() => expect(box(want), `沒有「${want.source}」；對話框：${text(dlg())}`).toBeTruthy(), { timeout: 2000 })
  return box(want)!
}
const NOT_DONE = /沒有(放行|略過|恢復)成功|沒有(放行|略過|恢復)，/

async function checkResult() {
  await findDialog(/不確定有沒有/)
  return within(dlg()).getByRole('button', { name: '查結果' })
}

/** 第一次不明、重讀還在等 */
async function unsureThenStill(kind: Kind, first: 'offline' | '500') {
  const s = setup(kind)
  s.state.post = reply[first]
  await s.open()
  await s.send()
  await said(/還沒看到/)
  s.state.post = null
  return s
}

describe.each(['release', 'skip', 'restore'] as const)('%s：第一次結果不明', (kind) => {
  it.each(['offline', '500'] as const)('%s → 自動重讀還在等：藍底、寫查到的狀態、不說沒做成；可再按、只多送一次', async (first) => {
    const s = await unsureThenStill(kind, first)
    const e = await said(/還沒看到/)
    expect(tight(e.textContent)).toBe(stillThere(kind) + (first === '500' ? '請求編號：REQ-INTERNAL_ERROR' : ''))
    expect(e.getAttribute('role')).toBe('status')
    expect(e.classList.contains('info')).toBe(true)
    expect(text(dlg())).not.toMatch(NOT_DONE)
    expect(posts(s.api)).toHaveLength(1)
    await s.send()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(posts(s.api)).toHaveLength(2)
  })

  it.each([
    ['offline', 'offline'], ['offline', '500'], ['offline', '400'], ['500', 'offline'], ['500', '500'], ['500', '400'],
  ] as const)('送出 %s、重讀 %s：開頭看最後一次失敗；查結果後還在等才能再送', async (first, read) => {
    const s = setup(kind)
    s.state.post = reply[first]
    s.state.get = reply[read]
    await s.open()
    await s.send()
    const check = await checkResult()
    const e = await said(/不要直接再/)
    expect(tight(e.textContent)).toBe(unread(kind, STATUS[read]))
    expect(e.getAttribute('role')).toBe('alert')
    s.state.get = null
    await userEvent.click(check)
    const after = await said(/還沒看到/)
    expect(tight(after.textContent)).toContain(stillThere(kind))
    expect(after.getAttribute('role')).toBe('status')
    expect(posts(s.api)).toHaveLength(1)
  })

  it.each([
    ['offline', '500'], ['500', 'offline'], ['offline', '400'], ['400', 'offline'],
  ] as const)('查結果又失敗（重讀 %s、再查 %s）：開頭換成最後這一次', async (read, again) => {
    const s = setup(kind)
    s.state.post = reply.offline
    s.state.get = reply[read]
    await s.open()
    await s.send()
    const check = await checkResult()
    s.state.get = reply[again]
    await userEvent.click(check)
    await waitFor(() => expect(tight(box(/不要直接再/)?.textContent)).toBe(unread(kind, STATUS[again])))
    expect(screen.getByRole('dialog', { name: `不確定有沒有${VERB[kind]}` })).toBeTruthy()
    expect(posts(s.api)).toHaveLength(1)
  })

  it('查結果查到已處理：說已經處理，不多送', async () => {
    const s = setup(kind)
    s.state.post = reply.offline
    s.state.get = reply.offline
    await s.open()
    await s.send()
    const check = await checkResult()
    s.world.patch(s.id, resolved(kind === 'skip' ? 'SKIPPED' : 'RELEASED', { hold_id: s.id }))
    s.state.get = null
    await userEvent.click(check)
    await findDialog(/這批客戶已經(放行|略過)了/)
    expect(text(dlg())).not.toMatch(/沒有(送出|放行|略過|恢復)/)
    expect(posts(s.api)).toHaveLength(1)
  })

  it.each([
    ['400', 'REQ-VALIDATION_FAILED'], ['csrf', 'REQ-CSRF_INVALID'],
  ] as const)('不明之後再送被 %s 拒絕（U-3）：黃底，不說整件事沒送出', async (second, requestId) => {
    const s = await unsureThenStill(kind, 'offline')
    s.state.post = reply[second]
    await s.send()
    const e = await said(/這次沒有送出/)
    expect(tight(e.textContent)).toBe(rejected(kind, requestId))
    expect(e.getAttribute('role')).toBe('alert')
    expect(e.classList.contains('warn')).toBe(true)
    expect(text(dlg())).not.toContain('重新整理')
    // CSRF_INVALID 時 client 會換 token 自動重送一次
    expect(posts(s.api)).toHaveLength(second === 'csrf' ? 3 : 2)
  })

  it('不明之後角色被改（A8-7）：黃底、指到已處理', async () => {
    const s = await unsureThenStill(kind, '500')
    s.state.post = reply.forbidden
    await s.send()
    const e = await said(/角色已經變更/)
    expect(tight(e.textContent)).toBe(ROLE_AFTER)
    expect(e.getAttribute('role')).toBe('alert')
    expect(e.classList.contains('warn')).toBe(true)
    expect(screen.getByRole('dialog', { name: kind === 'restore' ? '只有管理員能恢復入口' : `只有管理員能${VERB[kind]}` })).toBeTruthy()
  })

  it('查結果時角色被改（A8-7）', async () => {
    const s = setup(kind)
    s.state.post = reply.offline
    s.state.get = reply.offline
    await s.open()
    await s.send()
    const check = await checkResult()
    s.state.get = reply.forbidden
    await userEvent.click(check)
    const e = await said(/角色已經變更/)
    expect(tight(e.textContent)).toBe(ROLE_AFTER)
    expect(e.classList.contains('warn')).toBe(true)
  })

  it('不明之後再送遇到 404（A8-4）', async () => {
    const s = await unsureThenStill(kind, 'offline')
    s.state.post = reply['404']
    await s.send()
    await findDialog(/找不到這批客戶/)
    expect(tight(dlg().textContent)).toContain(GONE_AFTER(kind))
    expect(tight(dlg().textContent)).not.toContain('這批人不會進入')
  })

  it('自動重讀遇到 404（A8-4）', async () => {
    const s = setup(kind)
    s.state.post = reply.offline
    s.state.get = reply['404']
    await s.open()
    await s.send()
    await findDialog(/找不到這批客戶/)
    expect(tight(dlg().textContent)).toContain(GONE_AFTER(kind))
  })

  it.each(['offline', '500'] as const)('不明之後再送又是 %s：還是「還沒看到」，不說沒做成', async (second) => {
    const s = await unsureThenStill(kind, 'offline')
    s.state.post = reply[second]
    await s.send()
    await waitFor(() => expect(posts(s.api)).toHaveLength(2))
    const e = await said(/還沒看到/)
    expect(tight(e.textContent)).toContain(stillThere(kind))
    expect(text(dlg())).not.toMatch(NOT_DONE)
  })

  it('不明之後再送得到「已處理」：不說這次沒有送出以外的結論', async () => {
    const s = await unsureThenStill(kind, 'offline')
    s.world.patch(s.id, resolved(kind === 'skip' ? 'SKIPPED' : 'RELEASED', { hold_id: s.id }))
    await s.send()
    await findDialog(/這批客戶已經(放行|略過)了/)
    expect(text(dlg())).not.toMatch(/沒有(送出|放行|略過|恢復)/)
  })

  it.each([
    ['400', (k: Kind) => rejected(k, 'REQ-VALIDATION_FAILED'), /這次沒有送出/],
    ['forbidden', () => ROLE_AFTER, /角色已經變更/],
    ['404', GONE_AFTER, /旅程可能已經被刪除/],
  ] as const)('關掉再打開，再送得到 %s：仍記得先前那一次', async (second, want, find) => {
    const s = await unsureThenStill(kind, 'offline')
    await userEvent.click(within(dlg()).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    s.state.post = reply[second]
    await s.open()
    await s.send()
    await waitFor(() => expect(tight(dlg().textContent)).toContain(want(kind)))
    expect(tight(dlg().textContent)).toMatch(find)
    expect(tight(dlg().textContent)).not.toContain('這批人不會進入')
    expect(tight(dlg().textContent)).not.toContain('重新整理再試')
    expect(posts(s.api)).toHaveLength(2)
  })

  // 沒有先前那一次：原句、紅底不變
  it('第一次就 400：原句、紅底', async () => {
    const s = setup(kind)
    s.state.post = reply['400']
    await s.open()
    await s.send()
    const e = await said(/沒有送出/)
    expect(tight(e.textContent)).toBe('沒有送出，請重新整理再試一次。請求編號：REQ-VALIDATION_FAILED')
    expect(e.classList.contains('error')).toBe(true)
  })

  it('第一次就角色不對：原句', async () => {
    const s = setup(kind)
    s.state.post = reply.forbidden
    await s.open()
    await s.send()
    await said(/角色已經變更/)
    expect(tight(dlg().textContent)).toContain('你的角色已經變更，請重新整理頁面。')
    expect(tight(dlg().textContent)).not.toContain('剛才那次')
  })

  it('第一次就 404：原句', async () => {
    const s = setup(kind)
    s.state.post = reply['404']
    await s.open()
    await s.send()
    await findDialog(/找不到這批客戶/)
    expect(tight(dlg().textContent)).toContain(GONE_FIRST)
    expect(tight(dlg().textContent)).not.toContain('剛才那次')
  })
})

describe.each(['release', 'skip'] as const)('%s：重讀後變 0 人（A8-2）', (kind) => {
  it.each(['offline', '500'] as const)('%s：藍底「還沒看到剛才…的結果」，換成恢復入口', async (first) => {
    const s = setup(kind)
    s.state.post = () => {
      s.world.patch(ID, { waiting_count: 0 })
      return reply[first]()
    }
    await s.open()
    await s.send()
    const e = await said(/還沒看到/)
    expect(tight(e.textContent)).toBe(nowZero(kind) + (first === '500' ? '請求編號：REQ-INTERNAL_ERROR' : ''))
    expect(e.getAttribute('role')).toBe('status')
    expect(within(dlg()).getByRole('button', { name: '恢復入口' })).toBeTruthy()
  })
})

describe('A8-6 恢復入口時又有人在等', () => {
  /** 送出不明 → 0 人 → 恢復入口 → 送出時又有人在等 */
  async function toRelease(kind: 'release' | 'skip') {
    const s = setup(kind)
    s.state.post = () => {
      s.world.patch(ID, { waiting_count: 0 })
      return reply.offline()
    }
    await s.open()
    await s.send()
    const restore = await within(dlg()).findByRole('button', { name: '恢復入口' })
    s.state.post = null
    s.world.patch(ID, { waiting_count: 5 })
    await userEvent.click(restore)
    await waitFor(() => expect(countBox()).toBeTruthy())
    return s
  }

  it('一開始按「略過…」：原句後面接怎麼略過', async () => {
    const s = await toRelease('skip')
    const e = await said(/你確認的時候/)
    expect(tight(e.textContent)).toBe('還沒有放行。你確認的時候，等待的人變多了。要略過，請先按「取消」，再按一次「略過…」。')
    await userEvent.click(within(dlg()).getByRole('button', { name: '取消' }))
    expect(await screen.findByRole('button', { name: skipLabel(s.world.holds[0]) })).toBeTruthy()
  })

  it('一開始按「放行…」：不接那一句', async () => {
    await toRelease('release')
    const e = await said(/你確認的時候/)
    expect(tight(e.textContent)).toBe('還沒有放行。你確認的時候，等待的人變多了。')
  })

  it('一開始就是恢復入口：不接那一句', async () => {
    const s = setup('restore')
    await s.open()
    s.world.patch(ZERO_ID, { waiting_count: 5 })
    await s.send()
    const e = await said(/你確認的時候/)
    expect(tight(e.textContent)).not.toContain('要略過')
  })

  it('一開始按「略過…」、第一次就人變多（沒換成放行）：不接那一句', async () => {
    const s = setup('skip')
    await s.open()
    s.world.patch(ID, { waiting_count: 13000 })
    await s.send()
    const e = await said(/你確認的時候/)
    expect(tight(e.textContent)).not.toContain('要略過')
  })
})

describe('提示放在內容上面', () => {
  it.each(['release', 'skip'] as const)('%s：「還沒看到」在人數區之前', async (kind) => {
    await unsureThenStill(kind, 'offline')
    const e = await said(/還沒看到/)
    const summary = within(dlg()).getByText(/來自受眾/)
    expect(e.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('請求編號整段不拆行', async () => {
    await unsureThenStill('release', '500')
    const id = within(dlg()).getByText(/請求編號/)
    expect(id.classList.contains('nw')).toBe(true)
    expect(id.classList.contains('mono')).toBe(true)
  })
})
