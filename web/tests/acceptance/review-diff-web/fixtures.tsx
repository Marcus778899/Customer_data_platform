/**
 * review-diff-web 共用（qa 撰寫，worker 不可改）。句子一字不差取自 docs/ui/review-diff.md；
 * 跟 .agent/reports/review-diff-ui.review.md 6.3 的定案不同時以定案為準。
 * 後端沿用 journey-review-ui 的假後端（journeys.md §1、§3）。
 *
 * 對 worker 的假設（只靠畫面與規格寫明的元素、class）：
 *   - 這一塊是 h2「跟 vN 比，這次改了什麼／這次送審的內容」所在的 .card；總覽是裡面的 dl（三個 div，各一組 dt、dd）。
 *   - 三張表用 caption 找；儲存格裡的多行用 li；新增節點的「下一步」另外包在自己的區塊元素。
 *   - ⓪①②③ 各是一個 p（不在表格、總覽、進階資訊裡）；進階資訊是 details.adv，一行一個 p。
 *   - 加粗 = <b> 或 <strong>；不換行的包法是 .nw、.rv-keep（規格第 6 節）。
 */
import { afterEach, beforeEach, expect } from 'vitest'
import {
  COUNTS_PATH, NAME, SEG, audienceRoutes, cleanup, counts, dictionaryRoutes, eventDef, fieldDef, json, resetEnv, richDictionary,
  screen, teardown, waitFor, type Dictionary, type Routes,
} from '../canvas-audience-ui/fixtures'
import { API, REVIEW_PATH, WANG, journeyBackend, review } from '../journey-review-ui/fixtures'
import { journeyVersion } from '../journey-customer-ui/fixtures'
import { JID, start as startAt } from '../journey-canvas-ui/fixtures'

export { COUNTS_PATH, NAME, SEG, audienceRoutes, json, screen, waitFor }
export { audience, problem, userEvent, within, leaf, seg, all } from '../canvas-audience-ui/fixtures'
export type { Routes }
export { API }

export function setup() {
  beforeEach(resetEnv)
  afterEach(() => { cleanup(); teardown() })
}

export const dict = (): Dictionary => {
  const d = richDictionary()
  const at = { event: 'cart_item_added' }
  d.events.push(eventDef('paid_a', '付款'), eventDef('paid_b', '付款'))
  d.fields.push(fieldDef('cart_id', '購物車編號', 'STRING', at), fieldDef('cart_no', '購物車編號', 'STRING', at))
  return d
}

/* ---------- 旅程定義 ---------- */
export interface N { id: string; type: string; name: string | null; config: Record<string, unknown>; outputs: Record<string, unknown> }
export interface Def { name: string; description: unknown; settings: unknown; entry_node: string; nodes: N[] }
export const nd = (id: string, type: string, config: Record<string, unknown> = {}, outputs: Record<string, unknown> = {}, name: string | null = null): N =>
  ({ id, type, name, config, outputs })
export const def = (nodes: N[], over: Partial<Def> = {}): Def => ({ name: '棄單挽回', description: null, settings: {}, entry_node: 'start', nodes, ...over })
export const msg = (over: Record<string, unknown> = {}) => ({ template_id: 'tpl', channel_id: 'a', ...over })

/** 開始 → 加入購物車 → 等待 1（2 天）→ 提醒信 → 結束 */
export const line = (over: Partial<Def> = {}): Def =>
  def([
    nd('start', 'StartNode', {}, { next: 'src_1' }),
    nd('src_1', 'EventSourceNode', { event_name: 'cart_item_added' }, { next: 'wait_1' }, '加入購物車'),
    nd('wait_1', 'WaitDelayNode', { duration: 'P2D' }, { next: 'send_1' }, '等待 1'),
    nd('send_1', 'SendMessageNode', msg(), { sent: 'end_1' }, '提醒信'),
    nd('end_1', 'EndNode'),
  ], over)
export const patch = (d: Def, id: string, over: Partial<N>): Def => ({ ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, ...over } : n)) })
export const add = (d: Def, ...nodes: N[]): Def => ({ ...d, nodes: [...d.nodes, ...nodes] })
export const drop = (d: Def, id: string): Def => ({ ...d, nodes: d.nodes.filter((n) => n.id !== id) })

/* ---------- 開頁面 ---------- */
export interface Open {
  draft: unknown
  /** null = 第一次送審 */
  base: unknown
  /** 這次送審固定的版本、上一版固定的版本（segment_id → 版本） */
  pins?: Record<string, number>
  basePins?: Record<string, number>
  /** 線上最新版本；省略：有上一版 3、沒有上一版 null */
  latest?: number | null
  detail?: Record<string, unknown>
  routes?: Routes
  audiences?: Parameters<typeof audienceRoutes>[0]
}
const SEG_NAMES: Record<string, string> = { [SEG.value]: NAME.value, [SEG.vip]: NAME.vip, [SEG.active]: NAME.active }

export function open(o: Open) {
  const first = o.base === null
  const latest = o.latest === undefined ? (first ? null : 3) : o.latest
  const names = Object.fromEntries((o.audiences ?? []).map((a) => [a.segment_id, a.name]))
  const b = journeyBackend({
    me: WANG, kind: 'pending',
    detail: { latest_version: latest, ...(latest === null ? { status: 'DRAFT', published_at: null, versions: [] } : {}), ...o.detail },
    draft: {
      journey_id: JID, revision: 4, definition: o.draft, layout: null, updated_at: '2026-11-07T02:00:00Z', updated_by: null,
      latest_review: review(first ? { base_version: null } : {}),
    },
    routes: {
      ...dictionaryRoutes(dict()),
      ...audienceRoutes(o.audiences, o.pins ?? {}),
      [`GET ${API}/versions/3`]: () => {
        const base = o.base as Def
        return json(journeyVersion(3, '等 3 天', {
          ...base,
          audiences: Object.entries(o.basePins ?? {}).map(([segment_id, version]) => ({ segment_id, name: names[segment_id] ?? SEG_NAMES[segment_id], version })),
        }))
      },
      [`GET ${COUNTS_PATH}`]: () => counts([]),
      ...o.routes,
    },
  })
  startAt(REVIEW_PATH)
  return b
}

const HEADING = /這次改了什麼|這次送審的內容/
export async function settled() {
  await screen.findByRole('heading', { name: HEADING }, { timeout: 10000 })
  await waitFor(
    () => {
      expect(screen.queryByText('正在讀取變更')).toBeNull()
      expect(screen.queryByText('正在讀取誰會進入')).toBeNull()
    },
    { timeout: 10000 },
  )
}
export async function show(o: Open) {
  const b = open(o)
  await settled()
  return b
}

/* ---------- 讀畫面 ---------- */
export const heading = () => screen.getByRole('heading', { name: HEADING })
export const card = () => heading().closest('.card') as HTMLElement
export const captions = () => [...card().querySelectorAll('caption')].map((c) => c.textContent)
export const table = (caption: string | RegExp) =>
  [...card().querySelectorAll('table')].find((t) => {
    const c = t.querySelector('caption')?.textContent ?? ''
    return typeof caption === 'string' ? c === caption : caption.test(c)
  })
const need = (caption: string | RegExp) => {
  const t = table(caption)
  expect(t, `沒有「${caption}」表；現在有：${captions().join('、')}`).toBeTruthy()
  return t!
}
export const heads = (caption: string | RegExp) => [...need(caption).querySelectorAll('thead th')].map((h) => h.textContent)
export const cells = (caption: string | RegExp) => [...need(caption).querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')])
/** 沒有這張表 = [] */
export const texts = (caption: string | RegExp) => (table(caption) ? cells(caption).map((r) => r.map((c) => c.textContent ?? '')) : [])
export const rowOf = (caption: string | RegExp, first: string) => {
  const hit = cells(caption).find((r) => r[0].textContent === first)
  expect(hit, `「${caption}」表沒有「${first}」：${JSON.stringify(texts(caption))}`).toBeTruthy()
  return hit!
}
export const lines = (cell: Element) => {
  const li = [...cell.querySelectorAll('li')]
  return li.length ? li.map((l) => l.textContent ?? '') : [cell.textContent ?? '']
}
/** 連續的粗體字（只看 el 裡面） */
export function bold(el: Element): string[] {
  const out: string[] = []
  let run = ''
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const b = t.parentElement!.closest('b, strong')
    if (b && el.contains(b)) run += t.textContent
    else if (t.textContent) {
      if (run) out.push(run)
      run = ''
    }
  }
  if (run) out.push(run)
  return out
}
/** 整張表的粗體字 */
export const boldIn = (caption: string | RegExp) => cells(caption).flatMap((r) => r.flatMap(bold))

/** 總覽三格；沒有總覽 = null */
export function overview(): string[] | null {
  const dl = card().querySelector('dl')
  if (!dl) return null
  expect([...dl.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['旅程設定', '節點', '下一步'])
  return [...dl.querySelectorAll('dd')].map((d) => d.textContent ?? '')
}
/** 總覽、三張表以外的句子，照畫面順序 */
export const says = () =>
  [...card().querySelectorAll('p')].filter((p) => !p.closest('table, details, dl, [role="status"]')).map((p) => p.textContent ?? '')
export const adv = () => [...card().querySelectorAll('details.adv p')].map((p) => p.textContent)

/* ---------- 句子 ---------- */
export const NOTHING = '旅程設定、節點、下一步都跟 v3 一樣。'
export const PART = '上面還沒算進讀不到的受眾，重試之後才完整。'
export const UNUSED = '還有系統現在不會用到的設定跟 v3 不一樣，不影響這個旅程怎麼走。'
export const UNUSED_FIRST = '還有系統現在不會用到的設定，不影響這個旅程怎麼走。'
export const SAME = '；設定有改，但寫出來跟上一版一樣'
export const HIDDEN = '；設定還有別的改動，寫出來看不出差別'
export const ORDER = '順序有影響：同時符合時，照前面那一條算。'
export const live = (n: number) =>
  `送審之後又上線了 v${n}。這裡是跟 v3 比，沒有跟現在線上的 v${n} 比過；核准之後，線上的 v${n} 會換成這次送審的內容。`
export const firstLive = (n: number) => `送審之後已經上線 v${n}。這裡沒有跟 v${n} 比過；核准之後，線上的 v${n} 會換成這次送審的內容。`
export const moved = (name: string, from: number, to: number, indirect = true) =>
  `${indirect ? '間接用到的' : ''}受眾「${name}」從第 ${from} 版換成第 ${to} 版，會影響誰符合條件。`

/** 三格都沒改、上下沒有任何句子 */
export function expectNothing() {
  expect(says()).toEqual([NOTHING])
  expect(overview()).toBeNull()
  expect(captions()).toEqual([])
}
