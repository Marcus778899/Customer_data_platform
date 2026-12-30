// @vitest-environment jsdom
/** 還沒啟用的編號與進階資訊（review-diff.md 3.5；A5-3） */
import { describe, expect, it } from 'vitest'
import { SAME, SEG, add, all, card, leaf, line, nd, patch, problem, rowOf, screen, setup, show, texts, table, type Def } from './fixtures'

setup()

const EV = (n?: number) => `（還沒啟用的事件${n ? ` ${n}` : ''}）`
const FD = (n?: number) => `（還沒啟用的欄位${n ? ` ${n}` : ''}）`
const waitEv = (id: string, event: string, name: string, field?: string) =>
  nd(id, 'WaitForEventNode', { event_name: event, timeout: 'P1D', ...(field ? { event_filter: all(leaf(`properties.${field}`, 'GT', 1)) } : {}) }, {}, name)
const cond = (id: string, field: string, name: string) => nd(id, 'ConditionNode', { condition: all(leaf(field, 'EQ', 'x')) }, {}, name)
const goal = (event: string) => ({ goal: { condition: { type: 'event', event } } })
const withAudience = (d: Def, event: string): Def =>
  add(patch(patch(d, 'start', { outputs: { next: ['src_1', 'aud_1'] } }), 'src_1', { config: { event_name: event } }),
    nd('aud_1', 'AudienceSourceNode', { segment_id: SEG.value }, {}, '受眾'))
const after = (name: string) => rowOf(/^節點/, name)[3].textContent
const advP = () => [...card().querySelectorAll('details.adv p')].map((p) => p.textContent)

describe('編號', () => {
  it('沒有：沒有進階資訊', async () => {
    await show({ base: line(), draft: add(line(), waitEv('w', 'order_completed', '甲')) })
    expect(card().querySelector('details')).toBeNull()
  })

  it('只有一個事件：不編號、沒有進階資訊；事件重複出現仍算一個', async () => {
    await show({ base: line(), draft: add(line({ settings: goal('u_a') }), waitEv('w', 'u_a', '甲')) })
    expect(rowOf('旅程設定', '達標事件')[2].textContent).toBe(EV())
    expect(after('甲')).toBe(`最多 1 天，事件${EV()}`)
    expect(card().querySelector('details')).toBeNull()
  })

  it('只有一個欄位：不編號', async () => {
    await show({ base: line(), draft: add(line(), cond('c', 'ghost', '甲')) })
    expect(after('甲')).toBe(`${FD()}等於 x`)
    expect(card().querySelector('details')).toBeNull()
  })

  it('旅程設定先出現的先編號，同一個代碼整頁同號', async () => {
    const draft = add(line({ settings: goal('u_b') }), waitEv('w1', 'u_a', '甲'), waitEv('w2', 'u_b', '乙'))
    await show({ base: line(), draft })
    expect(rowOf('旅程設定', '達標事件')[2].textContent).toBe(EV(1))
    expect(after('甲')).toBe(`最多 1 天，事件${EV(2)}`)
    expect(after('乙')).toBe(`最多 1 天，事件${EV(1)}`)
    expect(advP()).toEqual(['事件代碼：1 u_b、2 u_a'])
    expect([...card().querySelectorAll('.rv-keep')].map((e) => e.textContent)).toContain(EV(1))
  })

  it('誰會進入最先編號，再來旅程設定、節點', async () => {
    const draft = withAudience(add(line({ settings: goal('u_b') }), waitEv('w', 'u_c', '甲'), waitEv('w2', 'u_a', '乙')), 'u_a')
    await show({ base: line(), draft, pins: { [SEG.value]: 3 } })
    const who = screen.getByRole('heading', { name: '誰會進入' }).parentElement!
    expect(who.textContent).toContain(`做了${EV(1)}的客戶。`)
    expect(rowOf('旅程設定', '達標事件')[2].textContent).toBe(EV(2))
    expect(after('甲')).toBe(`最多 1 天，事件${EV(3)}`)
    expect(after('乙')).toBe(`最多 1 天，事件${EV(1)}`)
    expect(advP()).toEqual(['事件代碼：1 u_a、2 u_b、3 u_c'])
  })

  it('欄位跟事件分開編；一個事件兩個欄位時事件不編號', async () => {
    const draft = add(line(), cond('c1', 'ghost_b', '甲'), cond('c2', 'ghost_a', '乙'), waitEv('w', 'order_completed', '丙', 'ghost_b'), waitEv('w2', 'u_a', '丁'))
    await show({ base: line(), draft })
    expect(after('甲')).toBe(`${FD(1)}等於 x`)
    expect(after('乙')).toBe(`${FD(2)}等於 x`)
    expect(after('丙')).toContain(`${FD(1)}大於 1`)
    expect(after('丁')).toBe(`最多 1 天，事件${EV()}`)
    expect(advP()).toEqual(['事件代碼：u_a', '欄位代碼：1 ghost_b、2 ghost_a'])
  })

  it('兩格編號不同：不說「寫出來一樣」', async () => {
    await show({ base: add(line(), waitEv('w', 'u_a', '甲')), draft: add(line(), waitEv('w', 'u_b', '甲')) })
    expect(rowOf('節點', '甲').slice(2).map((c) => c.textContent)).toEqual([`甲・最多 1 天，事件${EV(1)}`, `甲・最多 1 天，事件${EV(2)}`])
    expect(card().textContent).not.toContain(SAME)
  })
})

describe('名稱清單讀不到（3.5）', () => {
  const down = { 'GET /api/v1/event-definitions': () => problem(500, 'INTERNAL_ERROR') }
  const box = () => [...document.querySelectorAll('.msg.warn.rv-note p')].map((p) => p.textContent).filter((t) => t !== '')

  it('旅程設定用到的名稱也算畫面上用到的：寫替代字、不編號，黃底提示出現；總覽不變', async () => {
    await show({ base: line({ settings: goal('u_a') }), draft: line({ settings: goal('u_b') }), routes: down })
    const UNREAD = '（名稱讀不到的事件）'
    expect(rowOf('旅程設定', '達標事件').slice(1).map((c) => c.textContent)).toEqual([UNREAD, `${UNREAD}${SAME}`])
    expect(box()).toContain('有些名稱現在讀不到。')
    expect([...card().querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['改了 1 項', '沒有改', '沒有改'])
  })

  it('沒有列出來的設定不算', async () => {
    const settings = goal('u_a')
    await show({ base: line({ settings }), draft: line({ settings, description: '新' }), routes: down })
    expect(rowOf('旅程設定', '描述')).toBeTruthy()
    expect(document.querySelector('.rv-note')).toBeNull()
  })
})

describe('進階資訊', () => {
  const dedup = (path: string, cooldown?: string) => ({
    reentry: cooldown ? { mode: 'DEDUP_KEY_WITH_COOLDOWN', dedup_key_path: path, cooldown } : { mode: 'DEDUP_KEY', dedup_key_path: path },
  })
  const AGAIN = '同一位客戶可以再次進入嗎？'
  const API_ONLY = '同一筆購物車只進入一次，用（只能用 API 設定的欄位）判斷'

  it('兩版不同的 API 欄位：寫「看不出來」那句，兩版都列', async () => {
    await show({ base: line({ settings: dedup('$.trigger.event_id') }), draft: line({ settings: dedup('$.trigger.occurred_at') }) })
    expect(rowOf('旅程設定', AGAIN).slice(1).map((c) => c.textContent)).toEqual([API_ONLY, `${API_ONLY}${SAME}`])
    expect(advP()).toEqual(['判斷用的欄位：v3 $.trigger.event_id、v4 $.trigger.occurred_at'])
  })

  it('兩版相同也各列', async () => {
    await show({ base: line({ settings: dedup('$.trigger.event_id', 'P1D') }), draft: line({ settings: dedup('$.trigger.event_id', 'P2D') }) })
    expect(advP()).toEqual(['判斷用的欄位：v3 $.trigger.event_id、v4 $.trigger.event_id'])
  })

  it('只有一版寫了就只列那一版', async () => {
    await show({ base: line(), draft: line({ settings: dedup('$.trigger.event_id') }) })
    expect(advP()).toEqual(['判斷用的欄位：v4 $.trigger.event_id'])
  })

  it('沒有寫出來（再次進入沒改）：不列', async () => {
    const settings = dedup('$.trigger.event_id')
    await show({ base: line({ settings }), draft: line({ settings, description: '新' }) })
    expect(table('旅程設定')).toBeTruthy()
    expect(card().querySelector('details')).toBeNull()
  })

  it('第一次送審不寫版本', async () => {
    await show({ base: null, draft: line({ settings: dedup('$.trigger.event_id') }) })
    expect(advP()).toEqual(['判斷用的欄位：$.trigger.event_id'])
  })

  it('不使用的設定：只列跟上一版不同的，照字母順序', async () => {
    await show({ base: line({ settings: { on_pause: 'x', budget: 1 } }), draft: line({ settings: { priority: 1, on_pause: 'x', budget: 2 } }) })
    expect(advP()).toEqual(['設定代碼：budget、priority'])
    expect(card().querySelector('details')!.open).toBe(false)
    expect(card().querySelector('summary')!.textContent).toBe('進階資訊')
  })

  it('四種一起：照順序，放在最後一張表下面', async () => {
    const base = line({ settings: { ...dedup('$.trigger.event_id'), budget: 1 } })
    const draft = patch(add(line({ settings: { ...dedup('$.trigger.occurred_at'), ...goal('u_a'), budget: 2 } }), cond('c', 'ghost', '甲')), 'wait_1', { outputs: { next: 'end_1' } })
    await show({ base, draft })
    expect(advP()).toEqual([
      '事件代碼：u_a', '欄位代碼：ghost', '判斷用的欄位：v3 $.trigger.event_id、v4 $.trigger.occurred_at', '設定代碼：budget',
    ])
    expect(card().querySelectorAll('details')).toHaveLength(1)
    const tables = card().querySelectorAll('table')
    expect(tables).toHaveLength(3)
    expect(tables[2].compareDocumentPosition(card().querySelector('details')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(texts('下一步')).toHaveLength(1)
  })
})
