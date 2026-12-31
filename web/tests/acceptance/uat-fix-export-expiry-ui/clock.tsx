// uat-fix-export-expiry-ui 驗收測試共用工具（qa 撰寫，worker 不可改）。假後端沿用 export-records-ui/fixtures.tsx。
// 依據：docs/ui/uat-fix-v0.5.0.md 1.3、2.3。
//
// 時間：畫面讀完後假時鐘改成手動（不跟著真實時間走），之後只由測試推進；
// 所以這裡不能用 waitFor／findBy／userEvent，一律推進時鐘後直接讀畫面。
import { fireEvent } from '@testing-library/react'
import { expect, vi } from 'vitest'
import {
  NOW, ONE, act, advance, csvExpired, exp, json, norm, open, ready, screen, within, type Exp, type Opts, type World,
} from '../export-records-ui/fixtures'

export * from '../export-records-ui/fixtures'

/** 假時鐘裝上之前先留住：React 的排程用的是原生 setImmediate */
const realImmediate = globalThis.setImmediate

export const SEC = 1000
export const MIN = 60 * SEC
export const HOUR = 60 * MIN
export const DAY = 24 * HOUR
/** 大多數測試的期限：打開後 1 分鐘 */
export const T = NOW + MIN
export const iso = (ms: number) => new Date(ms).toISOString()
/** CSV 在 t 過期（名單還很久） */
export const csvAt = (t: number, over: Partial<Exp> = {}) => exp({ csv_expires_at: iso(t), ...over })
/** CSV 早就過期，名單在 t 到期 */
export const listAt = (t: number, over: Partial<Exp> = {}) => csvExpired({ expires_at: iso(t), ...over })
/** 後端那邊到期了 */
export const csvGone = (w: World) => w.patch({ csv_available: false })
export const listGone = (w: World) => w.patch({ status: 'EXPIRED', csv_available: false, readers: [] })

export const CSV_SAY = 'CSV 剛剛過期，不能再下載。'
export const LIST_SAY = '這份名單剛剛到期，內容不能再讀。'
export const NOBODY = '已經沒有帳號讀得到。當時放給誰，看下面的紀錄。'

export async function start(opts: Opts = {}) {
  const w = open(opts)
  await ready()
  vi.setTimerTickMode('manual')
  return w
}

/** 推進到指定的時刻 */
export async function until(t: number) {
  const left = t - Date.now()
  expect(left, '測試本身的時間順序錯了').toBeGreaterThanOrEqual(0)
  await advance(left)
}
/** 很長的時間：大段推進，每段之後讓畫面更新 */
export async function jump(t: number, step = 6 * HOUR) {
  while (Date.now() < t) {
    const ms = Math.min(step, t - Date.now())
    await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  }
}

/** 之後每一次單筆讀取的時刻；respond 第 n 次（1 起）回什麼，預設照後端現在的資料 */
export function serve(w: World, respond?: (n: number) => Response | Promise<Response>) {
  const at: number[] = []
  w.on('GET', ONE, () => {
    at.push(Date.now())
    return respond ? respond(at.length) : json({ export: w.get(), suppressed_since: w.suppressedSince })
  })
  return at
}
export const reads = (w: World) => w.count('GET', ONE)

export async function visibility(v: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' })
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
  })
}

export async function click(el: Element) {
  await act(async () => {
    fireEvent.click(el)
    await vi.advanceTimersByTimeAsync(0)
  })
  await advance(100)
}

export const h1 = () => screen.getByRole('heading', { level: 1 })
export const outbound = () => screen.getByRole('heading', { level: 2, name: '放到出件區' })
export const download = () => screen.getByRole('button', { name: /下載 CSV|準備下載/ })
export const noDownload = () => expect(screen.queryByRole('button', { name: /下載 CSV|準備下載/ })).toBeNull()
export const lifeline = () => norm(screen.getByRole('list', { name: '這份名單的期限' }))
export const said = () => screen.queryAllByRole('status').map((s) => s.textContent ?? '')
export const inDlg = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name })

export function seesCsvExpired() {
  const b = download()
  expect(b.getAttribute('aria-disabled')).toBe('true')
  // 不用原生 disabled：焦點要能留在上面
  expect(b.hasAttribute('disabled')).toBe(false)
  expect(norm(document.querySelector('main'))).toContain('CSV 已過期')
  expect(lifeline()).toContain('已過期')
  expect(outbound()).toBeTruthy()
}
export function seesListExpired() {
  noDownload()
  expect(screen.queryByRole('button', { name: /放給一個帳號|收回 |重新放|移除 / })).toBeNull()
  expect(norm(document.querySelector('main'))).toContain(NOBODY)
  expect(lifeline()).toContain('已到期。已經讀不到，正在刪除')
}

/**
 * 在 act 外面讓回應回來，並在「回應剛到、畫面還沒更新完」時做事。
 * when 給了就等畫面第一次出現那段字的那一刻；沒給就在放行的同一刻。
 */
export async function asAnswerLands(release: () => void, then: () => void, when?: RegExp) {
  const env = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  const before = env.IS_REACT_ACT_ENVIRONMENT
  env.IS_REACT_ACT_ENVIRONMENT = false
  let done = false
  const seen = new MutationObserver(() => {
    if (done || !when!.test(document.body.textContent ?? '')) return
    done = true
    seen.disconnect()
    then()
  })
  if (when) seen.observe(document.body, { childList: true, subtree: true, characterData: true })
  try {
    release()
    if (!when) { done = true; then() }
    for (let i = 0; i < 50; i++) await new Promise((r) => realImmediate(r))
  } finally {
    seen.disconnect()
    env.IS_REACT_ACT_ENVIRONMENT = before
  }
  await advance(100)
  expect(done, '回應到了，但畫面沒有出現要等的字').toBe(true)
}
