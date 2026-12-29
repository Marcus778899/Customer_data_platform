// @vitest-environment jsdom
/**
 * 仲裁第 2 節的窮舉表：對話框關閉前的狀態 × 離開方式（按鈕、Esc）× 重讀單筆的 8 種結果。
 * 期望值由 expectAfter() 算。為了在時限內跑完，這個檔用 fireEvent 與 DOM 查詢，不用 userEvent／ByRole。
 */
import { fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  EVENTS, ONE, PAGE, READERS, act, exp, hang, norm, off, offline, open, problem, reader, resetAll, share, type World,
} from './fixtures'

afterEach(resetAll)

type Op = 'share' | 'reshare' | 'remove' | 'unshare'
const OPS: Record<Op, { opener: string; method: 'PUT' | 'DELETE'; send: string; account: string }> = {
  share: { opener: '放給一個帳號…', method: 'PUT', send: '放給這個帳號', account: 'callcenter_b' },
  reshare: { opener: '重新放給 gone_a', method: 'PUT', send: '重新放', account: 'gone_a' },
  remove: { opener: '移除 gone_a', method: 'DELETE', send: '移除', account: 'gone_a' },
  unshare: { opener: '收回 agency_a 的這份名單', method: 'DELETE', send: '收回', account: 'agency_a' },
}
const url = (op: Op) => `${ONE}/readers/${OPS[op].account}`

// ---------- 快速的查詢與等待 ----------

const nameOf = (b: Element) => b.getAttribute('aria-label') ?? norm(b)
const buttons = (scope: ParentNode) => [...scope.querySelectorAll('button')]
const find = (scope: ParentNode, name: string) => buttons(scope).find((b) => nameOf(b) === name)
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const outboundTitle = () => [...document.querySelectorAll('h2')].find((h) => norm(h) === '放到出件區' && !h.closest('[role="dialog"]'))
const h1 = () => document.querySelector('h1')

const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(5) })
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await tick() }
async function until(what: string, ok: () => unknown) {
  for (let i = 0; i < 200; i++) {
    if (ok()) return
    await tick()
  }
  throw new Error(`等不到：${what}`)
}
async function click(scope: ParentNode, name: string) {
  await until(`按得到「${name}」`, () => { const b = find(scope, name); return b && !off(b) })
  await act(async () => { fireEvent.click(find(scope, name)!) })
}

async function mount() {
  const w = open({
    exports: [exp({ readers: [share('agency_a'), share('gone_a', 'MISSING')] })],
    readers: [reader('agency_a'), reader('callcenter_b'), reader('gone_a')],
  })
  await until('單筆頁讀完', () => find(document, OPS.reshare.opener))
  await settle()
  return w
}
async function openDialog(op: Op) {
  const opener = find(document, OPS[op].opener)!
  opener.focus()
  await act(async () => { fireEvent.click(opener) })
  await settle()
  expect(dialog(), '對話框沒打開').not.toBeNull()
  return opener
}
async function send(w: World, op: Op, answer: () => Response | Promise<Response>, label = OPS[op].send) {
  w.on(OPS[op].method, url(op), answer)
  if (op === 'share' && label === OPS.share.send) {
    await until('帳號可選', () => dialog()!.querySelector('input[type="radio"]:not([disabled])'))
    const row = [...dialog()!.querySelectorAll('label')].find((l) => norm(l).startsWith('callcenter_b'))!
    await act(async () => { fireEvent.click(row.querySelector('input')!) })
  }
  const before = w.count(OPS[op].method, url(op))
  await click(dialog()!, label)
  await settle()
  expect(w.count(OPS[op].method, url(op)), '沒有送出').toBe(before + 1)
}

// ---------- 關閉前的狀態（送過東西、或讀到的跟畫面不一樣） ----------

const expiredView = (w: World) => w.patch({ status: 'EXPIRED', csv_available: false, readers: [] })
const notFound = () => problem(404, 'EXPORT_NOT_FOUND')

interface State {
  title: string
  op: Op
  /** 打開前已經知道到期（頁面跟著換成到期） */
  pageExpired?: boolean
  /** 沒送過任何帳號：說明寫「誰讀得到」 */
  nameless?: boolean
  reach: (w: World) => Promise<void>
}

const openWith = (op: Op, change: (w: World) => void) => async (w: World) => {
  change(w)
  await openDialog(op)
}
const sendGets = (op: Op, ...answers: (() => Response | Promise<Response>)[]) => async (w: World) => {
  await openDialog(op)
  await send(w, op, answers[0])
  if (answers[1]) await send(w, op, answers[1], '再試一次')
}
/** 送出後帳號找不到，接著的重讀是 reread 安排的結果 */
const noReader = (op: 'share' | 'reshare', reread: (w: World) => void) => async (w: World) => {
  await openDialog(op)
  await send(w, op, () => {
    reread(w)
    return problem(404, 'OUTBOUND_READER_NOT_FOUND')
  })
}
const both = (w: World, make: () => Response | Promise<Response>) => {
  w.on('GET', ONE, make)
  w.on('GET', READERS, make)
}

const STATES: State[] = [
  { title: '打開時讀到到期', op: 'unshare', pageExpired: true, reach: openWith('unshare', expiredView) },
  { title: '打開時讀到 404', op: 'remove', reach: openWith('remove', (w) => w.on('GET', ONE, notFound)) },
  {
    title: '狀態變了（已經放過）', op: 'reshare',
    reach: openWith('reshare', (w) => w.patch({ readers: [share('agency_a'), share('gone_a')] })),
  },
  { title: '放的對話框打開時讀到 404', op: 'share', nameless: true, reach: openWith('share', (w) => w.on('GET', ONE, notFound)) },
  { title: '結果不明', op: 'unshare', reach: sendGets('unshare', offline) },
  { title: '不明後再按被說找不到', op: 'remove', reach: sendGets('remove', offline, notFound) },
  { title: '不明後再按遇到 401', op: 'remove', reach: sendGets('remove', offline, () => problem(401, 'UNAUTHENTICATED')) },
  { title: '第一次送就被說到期', op: 'share', reach: sendGets('share', () => problem(409, 'EXPORT_EXPIRED')) },
  { title: '第一次送就被說找不到', op: 'reshare', reach: sendGets('reshare', notFound) },
  { title: '第一次送就被擋（403）', op: 'unshare', reach: sendGets('unshare', () => problem(403, 'FORBIDDEN')) },
  { title: '找不到帳號，重讀成功', op: 'share', reach: noReader('share', () => {}) },
  {
    title: '剛撤銷，重讀成功', op: 'reshare',
    reach: async (w) => {
      await openDialog('reshare')
      await send(w, 'reshare', () => {
        w.readers = [reader('agency_a'), reader('callcenter_b'), reader('gone_a', 'REVOKED')]
        return problem(409, 'OUTBOUND_READER_REVOKED')
      })
    },
  },
  { title: '找不到帳號，重讀 403', op: 'reshare', reach: noReader('reshare', (w) => both(w, () => problem(403, 'FORBIDDEN'))) },
  { title: '找不到帳號，重讀斷線', op: 'reshare', reach: noReader('reshare', (w) => both(w, offline)) },
  { title: '找不到帳號，重讀 401', op: 'share', reach: noReader('share', (w) => both(w, () => problem(401, 'UNAUTHENTICATED'))) },
  { title: '找不到帳號，重讀還沒回來', op: 'share', reach: noReader('share', (w) => both(w, hang)) },
  { title: '找不到帳號，重讀到期', op: 'reshare', pageExpired: true, reach: noReader('reshare', expiredView) },
  { title: '找不到帳號，重讀 404', op: 'share', reach: noReader('share', (w) => w.on('GET', ONE, notFound)) },
]

// ---------- 關掉之後重讀單筆的結果 ----------

type Result = 'pending' | 'ok' | 'expired' | '404' | 'offline' | '500' | '401' | '403'
const RESULTS: Result[] = ['pending', 'ok', 'expired', '404', 'offline', '500', '401', '403']

function arrange(w: World, state: State, result: Result) {
  w.off()
  const all = (make: () => Response | Promise<Response>) => [ONE, EVENTS, READERS].forEach((p) => w.on('GET', p, make))
  if (result === 'pending') w.on('GET', ONE, hang)
  // 已經知道到期的名單，伺服器不會又變回可用
  if (result === 'ok' && !state.pageExpired) w.patch({ status: 'READY', csv_available: true, readers: [share('agency_a'), share('gone_a', 'MISSING')] })
  if (result === 'expired') expiredView(w)
  if (result === '404') {
    w.on('GET', ONE, notFound)
    w.on('GET', EVENTS, notFound)
  }
  if (result === 'offline') all(offline)
  if (result === '500') all(() => problem(500, 'INTERNAL_ERROR'))
  if (result === '401') all(() => problem(401, 'UNAUTHENTICATED'))
  if (result === '403') all(() => problem(403, 'FORBIDDEN'))
}

type Screen =
  | { kind: 'notFound' }
  | { kind: 'expired' }
  | { kind: 'list' }
  | { kind: 'doubt'; says: RegExp[]; buttons: string[] }

function expectAfter(state: State, result: Result): Screen {
  if (result === '404') return { kind: 'notFound' }
  if (state.pageExpired || result === 'expired') return { kind: 'expired' }
  switch (result) {
    case 'ok': return { kind: 'list' }
    case 'pending': return { kind: 'doubt', says: [/正在(確認|重讀|讀)/], buttons: [] }
    case '401': return { kind: 'doubt', says: [/登入已經過期/, /不確定/], buttons: ['重新登入'] }
    case '403': return { kind: 'doubt', says: [/角色/, /不確定/, /管理員/], buttons: [] }
    default: return { kind: 'doubt', says: [/不確定/], buttons: ['放給一個帳號…', '重試'] }
  }
}

const CLAIMS = /可以讀|沒有人讀得到|沒有人能|沒有放給任何|還沒有放給/

/** 回傳每一項不符，一次看得到這一格錯在哪幾處 */
function mismatches(state: State, want: Screen) {
  const bad: string[] = []
  if (window.location.pathname !== PAGE) bad.push(`網址變成 ${window.location.pathname}`)
  if (dialog()) bad.push('對話框沒關')
  if (want.kind === 'notFound') {
    if (norm(h1()) !== '找不到這份名單') bad.push(`沒有換成「找不到這份名單」（h1＝${norm(h1())}）`)
    else if (document.activeElement !== h1()) bad.push(`焦點不在 404 標題（在 ${document.activeElement?.tagName}）`)
    return bad
  }
  const title = outboundTitle()
  if (!title) return [...bad, '找不到「放到出件區」標題']
  const section = title.closest('section')!
  const text = norm(section)
  const names = buttons(section).map(nameOf).sort()
  if (document.activeElement !== title) bad.push(`焦點不在出件區標題（在 ${document.activeElement?.tagName} ${norm(document.activeElement).slice(0, 20)}）`)
  if (want.kind === 'expired') {
    if (!text.includes('沒有帳號讀得到')) bad.push(`不是到期那一塊：${text}`)
    if (names.length) bad.push(`到期不該有按鈕：${names}`)
  }
  if (want.kind === 'list') {
    if (/正在(確認|重讀)|不確定/.test(text)) bad.push(`還在不確定：${text}`)
    if (!text.includes('可以讀')) bad.push(`沒有照新清單：${text}`)
    for (const n of ['放給一個帳號…', OPS.unshare.opener]) if (!names.includes(n)) bad.push(`少了按鈕 ${n}`)
  }
  if (want.kind === 'doubt') {
    for (const re of want.says) if (!re.test(text)) bad.push(`沒寫 ${re}：${text}`)
    if (CLAIMS.test(text)) bad.push(`列了舊狀態：${text}`)
    const who = state.nameless ? '誰讀得到' : OPS[state.op].account
    if (!text.includes(who)) bad.push(`沒寫 ${who}`)
    if (names.join() !== [...want.buttons].sort().join()) bad.push(`按鈕是 [${names}]，應該是 [${want.buttons}]`)
  }
  return bad
}

type Way = '按鈕' | 'Esc'
const WAYS: Way[] = ['按鈕', 'Esc']
async function leave(way: Way) {
  if (way === 'Esc') {
    await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }) })
    return
  }
  const d = dialog()!
  const b = ['關閉並更新', '關閉', '取消'].map((n) => find(d, n)).find(Boolean)
  expect(b, `對話框沒有關閉鈕：${norm(d)}`).toBeTruthy()
  await act(async () => { fireEvent.click(b!) })
}

const reads = (w: World) => ({ one: w.count('GET', ONE), events: w.count('GET', EVENTS), readers: w.count('GET', READERS) })

describe.each(STATES)('$title（$op）', (state) => {
  it.each(WAYS.flatMap((way) => RESULTS.map((r) => [way, r] as const)))('%s × 重讀 %s', async (way, result) => {
    const w = await mount()
    await state.reach(w)
    arrange(w, state, result)
    const before = reads(w)
    await leave(way)
    await settle()
    const after = reads(w)
    const bad = mismatches(state, expectAfter(state, result))
    if (after.one - before.one !== 1) bad.push(`單筆重讀 ${after.one - before.one} 次`)
    if (after.events - before.events !== 1) bad.push(`紀錄重讀 ${after.events - before.events} 次`)
    // 到期的名單本來就不讀帳號清單
    if (!state.pageExpired && after.readers - before.readers !== 1) bad.push(`帳號清單重讀 ${after.readers - before.readers} 次`)
    expect(bad).toEqual([])
  })
})

describe('沒送過、也沒讀到不一樣的東西：只關閉，不重讀，焦點回原按鈕', () => {
  const states: [string, (w: World) => void][] = [
    ['讀取中', (w) => both(w, hang)],
    ['可以送', () => {}],
    ['讀不到', (w) => both(w, () => problem(500, 'INTERNAL_ERROR'))],
    ['403', (w) => both(w, () => problem(403, 'FORBIDDEN'))],
  ]
  const ops = Object.keys(OPS) as Op[]
  it.each(states.flatMap(([title, change]) => ops.flatMap((op) => WAYS.map((way) => [title, op, way, change] as const))))(
    '%s × %s × %s', async (_, op, way, change) => {
      const w = await mount()
      change(w)
      const opener = await openDialog(op)
      const before = reads(w)
      await leave(way)
      await settle()
      expect(dialog()).toBeNull()
      expect(window.location.pathname).toBe(PAGE)
      expect(reads(w)).toEqual(before)
      expect(document.activeElement).toBe(opener)
    })

  it('收回開著時那一列剛好不見，沒送過就取消：焦點到出件區標題', async () => {
    const w = await mount()
    w.patch({ readers: [share('gone_a', 'MISSING')] })
    await openDialog('unshare')
    await until('那一列不見', () => !find(document, OPS.unshare.opener))
    await click(dialog()!, '取消')
    await settle()
    expect(document.activeElement).toBe(outboundTitle())
  })
})
