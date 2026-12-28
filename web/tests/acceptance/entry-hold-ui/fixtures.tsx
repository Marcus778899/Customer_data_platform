/**
 * entry-hold-ui 驗收測試共用 fixture（qa 撰寫，worker 不可改）。
 * 後端依 docs/contracts/journeys.md §1、§4.2「送審前人數」、§4.3 mock；畫面與文案依 docs/ui/audience-surge.md 與設計稿。
 *
 * 對 worker 的假設（規格沒寫死、測試定下來的）：
 *   - 網址：等待放行頁 `/entry-holds`，`?tab=done`、`?journey_id=`（規格有寫）。
 *   - 對話框用既有 `Dialog`（role="dialog"，名稱＝標題）；重打人數欄的 label 含「輸入人數 N 以確認」，說明欄 label 以「說明」開頭。
 *   - 一批客戶是一個 `li`；清單按鈕的 aria-label 依設計稿（放行「旅程名」的 N 人／略過…／恢復「旅程名」的入口）。
 */
import { expect } from 'vitest'
import {
  AMY, JID, backend, bodyText, cleanup, deferred, journeyDetail, json, problem, resetEnv, screen, start, teardown, user, userEvent,
  waitFor, within,
} from '../journey-canvas-ui/fixtures'
import type { Call } from '../journey-canvas-ui/fixtures'
import { journeySummary, journeyVersion, page } from '../journey-customer-ui/fixtures'
import { REF_WANG, VIEWER, WANG, journeyBackend, mustAction } from '../journey-review-ui/fixtures'

export {
  AMY, JID, REF_WANG, VIEWER, WANG, backend, bodyText, cleanup, deferred, journeyBackend, journeyDetail, journeySummary, journeyVersion,
  json, mustAction, page, problem, resetEnv, screen, start, teardown, user, userEvent, waitFor, within,
}
export type { Call }

export type Handler = (c: Call) => Response | Promise<Response>
export type Routes = Record<string, Handler>

export const HOLDS = '/api/v1/entry-holds'
export const J2 = '01JDHOLDJOURNEY00000000002'
export const J3 = '01JDHOLDJOURNEY00000000003'
export const NEWBIE = '新會員歡迎'
export const SEG_ACTIVE = '01JDSEGMENTACTIVE00000000C'

export interface Hold {
  hold_id: string; journey_id: string; journey_name: string; node_id: string; node_name: string | null
  segment_id: string; segment_name: string; segment_version: number
  status: 'OPEN' | 'RELEASED' | 'SKIPPED' | 'CANCELLED'
  waiting_count: number; threshold: number; held_at: string; updated_at: string
  resolved_by: { user_id: string; display_name: string } | null; resolved_at: string | null; note: string | null
}
export const hold = (over: Partial<Hold> = {}): Hold => ({
  hold_id: '01JDHOLD000000000000000001', journey_id: JID, journey_name: '棄單挽回', node_id: 'aud_1', node_name: '進入沉睡客戶',
  segment_id: SEG_ACTIVE, segment_name: '近期活躍客戶', segment_version: 1, status: 'OPEN', waiting_count: 12480, threshold: 1000,
  held_at: '2026-12-26T01:35:00Z', updated_at: '2026-12-26T02:05:00Z', resolved_by: null, resolved_at: null, note: null, ...over,
})
export const second = (over: Partial<Hold> = {}) =>
  hold({
    hold_id: '01JDHOLD000000000000000002', journey_id: J2, journey_name: '生日月專屬優惠', segment_name: '生日快到了', segment_version: 4,
    waiting_count: 903, held_at: '2026-12-25T08:20:00Z', ...over,
  })
export const zero = (over: Partial<Hold> = {}) =>
  hold({
    hold_id: '01JDHOLD000000000000000003', journey_id: J3, journey_name: NEWBIE, segment_name: '上週註冊的新會員', segment_version: 2,
    waiting_count: 0, held_at: '2026-12-25T06:05:00Z', ...over,
  })
export const resolved = (status: Hold['status'], over: Partial<Hold> = {}) =>
  hold({ status, resolved_by: REF_WANG, resolved_at: '2026-12-26T02:07:00Z', ...over })

export interface HoldWorld {
  holds: Hold[]
  routes: Routes
  /** 改某一批的內容（模擬重算、別人處理） */
  patch: (id: string, over: Partial<Hold>) => void
}

/** 有狀態的等待放行後端（journeys.md §4.3）：放行、略過照「目前人數 ≤ waiting_count 才成功」 */
export function holdWorld(initial: Hold[] = [hold()], onResolve: (h: Hold) => void = () => {}): HoldWorld {
  const w: HoldWorld = {
    holds: initial.map((h) => ({ ...h })),
    routes: {},
    patch: (id, over) => { w.holds = w.holds.map((h) => (h.hold_id === id ? { ...h, ...over } : h)) },
  }
  const find = (id: string) => w.holds.find((h) => h.hold_id === id)
  w.routes[`GET ${HOLDS}`] = (c) => {
    const q = new URLSearchParams(c.search)
    const statuses = (q.get('status') ?? 'OPEN').split(',')
    const jid = q.get('journey_id')
    const items = w.holds.filter((h) => statuses.includes(h.status) && (!jid || h.journey_id === jid))
    return json({ items, next_cursor: null, open_count: w.holds.filter((h) => h.status === 'OPEN').length })
  }
  for (const { hold_id } of initial) {
    w.routes[`GET ${HOLDS}/${hold_id}`] = () => (find(hold_id) ? json(find(hold_id)) : problem(404, 'ENTRY_HOLD_NOT_FOUND'))
    for (const [verb, status] of [['release', 'RELEASED'], ['skip', 'SKIPPED']] as const) {
      w.routes[`POST ${HOLDS}/${hold_id}/${verb}`] = (c) => {
        const h = find(hold_id)
        if (!h) return problem(404, 'ENTRY_HOLD_NOT_FOUND')
        if (h.status !== 'OPEN') return problem(409, 'ENTRY_HOLD_CLOSED')
        const b = c.body as { waiting_count: number; note?: string | null }
        if (h.waiting_count > b.waiting_count) return problem(409, 'ENTRY_HOLD_CHANGED')
        w.patch(hold_id, { status, resolved_by: REF_WANG, resolved_at: '2026-12-26T02:10:00Z', note: b.note || null })
        onResolve(find(hold_id)!)
        return json(find(hold_id))
      }
    }
  }
  return w
}

type Api = ReturnType<typeof backend>
export const holdCalls = (api: Api) => api.calls.filter((c) => c.path.startsWith(HOLDS))
export const posts = (api: Api) => api.calls.filter((c) => c.method === 'POST' && c.path.startsWith(HOLDS))

/** 以管理員（預設）開等待放行頁 */
export function openHolds(opts: { holds?: Hold[]; path?: string; routes?: Routes; me?: typeof WANG } = {}) {
  const world = holdWorld(opts.holds ?? [hold()])
  const api = backend({ ...world.routes, ...opts.routes }, opts.me ?? WANG)
  start(opts.path ?? '/entry-holds')
  return { api, world }
}

export const text = (el: Element | null = document.body) => (el?.textContent ?? '').replace(/\s+/g, ' ')
export const main = () => text(document.querySelector('main'))
export const expectNoIds = () => expect(document.body.textContent).not.toMatch(/01J[A-Z0-9]{10}/)

export const off = (el: Element) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true
/** 按鈕或連結（規格沒定用哪一個） */
export function control(name: string | RegExp, scope: HTMLElement = document.body): HTMLElement {
  const hit = within(scope).queryAllByRole('button', { name })[0] ?? within(scope).queryAllByRole('link', { name })[0]
  if (!hit) throw new Error(`找不到按鈕或連結 ${name}`)
  return hit
}
export const hasControl = (name: string | RegExp, scope: HTMLElement = document.body) =>
  within(scope).queryAllByRole('button', { name }).length + within(scope).queryAllByRole('link', { name }).length > 0

export const n = (count: number) => count.toLocaleString('en-US')
export const releaseLabel = (h: Hold) => `放行「${h.journey_name}」的 ${n(h.waiting_count)} 人`
export const skipLabel = (h: Hold) => `略過「${h.journey_name}」的 ${n(h.waiting_count)} 人`
export const findButton = (name: string | RegExp) => screen.findByRole('button', { name })
export const cardOf = (button: HTMLElement) => button.closest('li') as HTMLElement

export const dlg = () => screen.getByRole('dialog')
export const findDialog = (name?: string | RegExp) => screen.findByRole('dialog', name ? { name } : {})
export const RELEASE_TITLE = /^讓這批客戶進入旅程/
export const SKIP_TITLE = /不讓這批客戶進入旅程/
export async function openRelease(h: Hold = hold()) {
  await userEvent.click(await findButton(releaseLabel(h)))
  return findDialog(RELEASE_TITLE)
}
export async function openSkip(h: Hold = hold()) {
  await userEvent.click(await findButton(skipLabel(h)))
  return findDialog(SKIP_TITLE)
}
export const countBox = (d: HTMLElement = dlg()) => within(d).getByRole('textbox', { name: /輸入人數/ }) as HTMLInputElement
export const noteBox = (d: HTMLElement = dlg()) => within(d).getByRole('textbox', { name: /^說明/ }) as HTMLTextAreaElement
export const releaseButton = (d: HTMLElement = dlg()) => within(d).getByRole('button', { name: /^放行 [\d,]+ 人$/ })
/** 打好人數（與說明）後按放行 */
export async function submitRelease(typed = '12480', note?: string) {
  if (note) await userEvent.type(noteBox(), note)
  await userEvent.type(countBox(), typed)
  await userEvent.click(releaseButton())
}
/** 成功提示（role=status 裡含指定文字） */
export const flashWith = (want: string | RegExp) =>
  waitFor(() => {
    const hit = screen.queryAllByRole('status').find((s) => (typeof want === 'string' ? text(s).includes(want) : want.test(text(s))))
    expect(hit, `沒有提示「${want}」`).toBeTruthy()
    return hit!
  })

export const nav = (name = '主要導覽') => screen.getByRole('navigation', { name })
export const holdsLink = (name = '主要導覽') => within(nav(name)).getByRole('link', { name: /^等待放行/ })
