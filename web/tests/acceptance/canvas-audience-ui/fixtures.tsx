/**
 * canvas-audience-ui 共用（qa 撰寫，worker 不可改）。
 * 後端依 docs/contracts/journeys.md §4.2、audience.md §1、§2 mock；畫面依 docs/ui/audience.md 與設計稿 audience/index.html 的 jc-*、
 * docs/ui/enrollment-trace.md「從受眾進入、受眾條件」。
 *
 * 對 worker 的假設（規格沒寫死、測試必須定下來的，全部列在這裡）：
 *   - 進入方式是兩個原生 radio「做了某件事」「進入某個受眾」。
 *   - 受眾下拉是原生 <select>，option value = segment_id；label：進入條件與事件限定「哪個受眾」、條件列「受眾」；
 *     條件列另一個下拉 label「是否在受眾裡」（在這個受眾裡／不在這個受眾裡）；事件限定的下拉 label 含「限定受眾」。
 *   - 重新進入間隔：群組（fieldset legend「上次進入後多久內再回來…」）內 label「多久」的輸入框與「單位」下拉（天、小時）。
 *   - 試算的受眾樣本是原生 <select>，label 含受眾名稱，選項文字以「在」／「不在」開頭。
 *   - 畫面文字的受眾名稱引號「」或『』皆可。
 */
import { expect } from 'vitest'
import {
  DRAFT_PATH, JID, backendFor, choose, json, nodeButton, openNode, problem, screen, waitFor, within, user,
  type Def, type Routes,
} from '../canvas-dictionary-ui/fixtures'

export * from '../canvas-dictionary-ui/fixtures'

export const SEG = {
  value: '01JDSEGMENTVALUE000000000A',
  vip: '01JDSEGMENTVIP00000000000B',
  active: '01JDSEGMENTACTIVE00000000C',
  birthday: '01JDSEGMENTBIRTH000000000D',
  gone: '01JDSEGMENTGONE0000000000E',
} as const
export const NAME = {
  value: '高價值沉睡客戶',
  vip: 'VIP 名單',
  active: '近期活躍客戶',
  birthday: '生日快到了',
} as const
/** 任何畫面都不可出現受眾 ID（D-080） */
export const expectNoSegmentId = () => expect(document.body.textContent).not.toContain('01JDSEGMENT')

export const audience = (segment_id: string, name: string, version = 5) => ({
  segment_id, name, description: null, version, updated_by: null, updated_at: '2026-12-20T02:00:00Z',
  definition: { tree: { op: 'AND', children: [{ type: 'attribute', field: 'tier', operator: 'EQ', value: 'VIP' }] }, exclusions: [] },
  used_by_count: { audiences: 0, journeys: 0 }, references: [],
})
export const audiences = () => [
  audience(SEG.value, NAME.value), audience(SEG.vip, NAME.vip), audience(SEG.active, NAME.active), audience(SEG.birthday, NAME.birthday),
]

type Journeys = { journey_id: string; name: string; version: number | null; segment_version: number | null }[]
/** 清單、單筆（used_by.journeys 依 audience.md §1）。pinned：segment_id → 這個旅程固定的版本 */
export function audienceRoutes(list = audiences(), pinned: Record<string, number> = {}): Routes {
  const out: Routes = { 'GET /api/v1/audiences': () => json({ items: list, next_cursor: null }) }
  for (const a of list) {
    const journeys: Journeys = pinned[a.segment_id]
      ? [
          { journey_id: '01JDOTHERJOURNEY0000000001', name: '別的旅程', version: 1, segment_version: 9 },
          { journey_id: JID, name: '棄單挽回', version: null, segment_version: pinned[a.segment_id] },
        ]
      : []
    out[`GET /api/v1/audiences/${a.segment_id}`] = () =>
      json({ ...a, created_by: null, created_at: a.updated_at, used_by: { audiences: [], journeys } })
  }
  return out
}

export const COUNTS_PATH = `${DRAFT_PATH}/audience-counts`
export const countItem = (node_id: string, segment_id: string, name: string, count: number, version = 3) => ({ node_id, segment_id, name, version, count })
export const counts = (items: ReturnType<typeof countItem>[]) => json({ items, cancelled_holds: [], as_of: '2026-12-20T02:00:00Z' })
export const queryTimeout = () => problem(503, 'AUDIENCE_QUERY_TIMEOUT')

export type N = Def['nodes'][number]
export const audNode = (over: Record<string, unknown> = {}, name: string | null = '進入沉睡客戶', id = 'aud_1', next = 'wait_1'): N => ({
  id, type: 'AudienceSourceNode', name, config: { segment_id: SEG.value, mode: 'ON_ENTER', debounce: 'P1D', ...over }, outputs: { next },
})
export const eventNode = (config: Record<string, unknown> = {}, next = 'wait_1'): N => ({
  id: 'src_1', type: 'EventSourceNode', name: '進入點', config: { event_name: 'cart_item_added', ...config }, outputs: { next },
})
/** 開始 → 入口 → 等 1 小時 → 條件（是 → 訊息 → 結束；否 → 結束） */
export function journey(entry: N, condition: unknown = { op: 'AND', children: [] }, settings: Record<string, unknown> = {}): Def {
  return {
    name: '棄單挽回', description: null, settings, entry_node: 'start',
    nodes: [
      { id: 'start', type: 'StartNode', name: null, config: {}, outputs: { next: entry.id } },
      entry,
      { id: 'wait_1', type: 'WaitDelayNode', name: '等一下', config: { duration: 'PT1H' }, outputs: { next: 'cond_1' } },
      { id: 'cond_1', type: 'ConditionNode', name: '分流判斷', config: { condition }, outputs: { yes: 'send_1', no: 'end_1' } },
      { id: 'send_1', type: 'SendMessageNode', name: '提醒信', config: { template_id: 'tpl', channel_id: 'mock_default' }, outputs: { sent: 'end_1' } },
      { id: 'end_1', type: 'EndNode', name: '流程結束', config: {}, outputs: {} },
    ],
  }
}
export const startOnly = (): Def => ({
  name: '新旅程', description: null, settings: {}, entry_node: 'start',
  nodes: [{ id: 'start', type: 'StartNode', name: null, config: {}, outputs: {} }],
})
export const seg = (segment_id: string, is_member = true) => ({ type: 'segment' as const, segment_id, is_member })
export const all = (...children: unknown[]) => ({ op: 'AND', children })

export const open = (d: Def, extra: { routes?: Routes; me?: ReturnType<typeof user> } = {}) =>
  backendFor(d, { me: extra.me, routes: { ...audienceRoutes(), ...extra.routes } })

export const combo = (name: string | RegExp, scope: HTMLElement = document.body) => within(scope).getByRole('combobox', { name }) as HTMLSelectElement
/** 等受眾清單到位後選 */
export async function pickAudience(label: string | RegExp, name: string, scope: HTMLElement = document.body) {
  await waitFor(() => expect([...combo(label, scope).options].map((o) => o.textContent?.trim())).toContain(name))
  await choose(combo(label, scope), [name])
}
export const radio = (name: '做了某件事' | '進入某個受眾') => screen.getByRole('radio', { name }) as HTMLInputElement
export const panelOf = (name: string) => screen.getByRole('complementary', { name: new RegExp(name) })
export { openNode, nodeButton }
export const quoted = (before: string, name: string, after = '') => new RegExp(`${before}[「『]${name}[」』]${after}`)
