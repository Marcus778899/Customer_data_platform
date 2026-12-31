// @vitest-environment jsdom
/**
 * F-15 欄位清單「用在」、B-1 事件分頁的待確認屬性。docs/ui/uat-fix-v0.5.0.md 2.2。
 * 退訂欄位用 GET /suppression-rules?status=ACTIVE（docs/contracts/suppression.md）。
 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  chip, field, json, mockApi, openEvents, openFields, openProps, problem, reset, row, rows, seedEvents, seedFields, tab, user,
  type Api, type Call, type Field,
} from '../field-registry-ui/fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const RULES = '/api/v1/suppression-rules'
const hang = () => new Promise<Response>(() => {})
const rule = (f: Field, status: 'ACTIVE' | 'REMOVED' = 'ACTIVE') => ({
  rule_id: `R-${f.key}`, field_id: f.field_id, key: f.key, display_name: f.display_name, values: null, status,
  active_count: 3, created_by: null, created_at: '2026-12-20T06:00:00Z', removed_by: null,
  removed_at: status === 'REMOVED' ? '2026-12-21T06:00:00Z' : null,
})
const used = () => field('tier_hit', { display_name: '有人用', used_by_count: { audiences: 4, journeys: 2 } })
const unused = () => field('plain_flag', { display_name: '沒人用' })
const world = () => mockApi({ fields: [used(), unused()], events: [] })
const rules = (api: Api, reply: (c: Call) => Response | Promise<Response>) => {
  api.override = (c) => (c.method === 'GET' && c.path === RULES ? reply(c) : null)
}
const active = (items: unknown[]) => (c: Call) => json({ items: (c.query.get('status') ?? 'ACTIVE') === 'ACTIVE' ? items : [] })

const cellIn = (r: HTMLElement) => r.querySelector<HTMLElement>('td[data-label="用在"]')!
const cell = async (code: string) => cellIn(await row(code))
const reads = (code: string, want: string) =>
  waitFor(() => {
    expect(rows(code)).toHaveLength(1)
    expect(cellIn(rows(code)[0]).textContent).toBe(want)
  })
const link = async (code: string) => within(await cell(code)).queryByRole('link')

describe('F-15 用在', () => {
  it('是退訂欄位：接在後面或單獨寫「退訂欄位」，連到退訂欄位分頁', async () => {
    const api = world()
    rules(api, active([rule(used()), rule(unused())]))
    await openFields(user())
    await reads('tier_hit', '4 個受眾、2 個旅程、退訂欄位')
    await reads('plain_flag', '退訂欄位')
    for (const code of ['tier_hit', 'plain_flag']) {
      const a = (await link(code))!
      expect(a.textContent).toBe('退訂欄位')
      expect(a.getAttribute('href')).toBe('/fields?tab=opt-out')
    }
  })

  it('不是退訂欄位：照原本', async () => {
    const api = world()
    rules(api, active([]))
    await openFields(user())
    await reads('tier_hit', '4 個受眾、2 個旅程')
    await reads('plain_flag', '還沒用到')
    expect(await link('plain_flag')).toBeNull()
  })

  it('移除過的退訂欄位不算', async () => {
    const api = world()
    rules(api, (c) => json({ items: c.query.get('status') === 'REMOVED' ? [rule(used(), 'REMOVED'), rule(unused(), 'REMOVED')] : [] }))
    await openFields(user())
    await reads('tier_hit', '4 個受眾、2 個旅程')
    await reads('plain_flag', '還沒用到')
  })

  it('讀取中：清單先畫，只有「用在」那一格放骨架，不先寫「還沒用到」', async () => {
    const api = world()
    rules(api, hang)
    await openFields(user())
    for (const code of ['tier_hit', 'plain_flag']) {
      await waitFor(() => expect(cellIn(rows(code)[0]).textContent).toContain('載入中'))
      const c = await cell(code)
      expect(c.textContent).toBe('載入中')
      expect(c.querySelector('.sr')!.textContent).toBe('載入中')
      const whole = (await row(code)).textContent!
      expect(whole).toContain('使用中')
      expect(whole).not.toContain('還沒用到')
    }
  })

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['斷線', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['403', () => problem(403, 'FORBIDDEN')],
  ])('讀不到（%s）：有人用照寫，沒有人用寫「沒有受眾和旅程用到」', async (_name, reply) => {
    const api = world()
    rules(api, reply)
    await openFields(user())
    await reads('plain_flag', '沒有受眾和旅程用到')
    await reads('tier_hit', '4 個受眾、2 個旅程')
  })

  it('切回這個分頁會重讀', async () => {
    const api = world()
    let items: unknown[] = []
    rules(api, (c) => active(items)(c))
    const u = user()
    await openFields(u)
    await reads('plain_flag', '還沒用到')
    await u.click(tab('事件'))
    items = [rule(unused())]
    await u.click(tab('客戶欄位'))
    await reads('plain_flag', '退訂欄位')
  })

  it('事件屬性的「用在」沒有這件事，不等退訂欄位', async () => {
    const api = mockApi()
    rules(api, hang)
    await openProps(user())
    await reads('amount', '還沒用到')
  })
})

describe('B-1 事件分頁：有新屬性等確認', () => {
  const TAIL = '新屬性等你確認，在「屬性」欄標著「待確認」的事件裡。'
  const pendingProps = (n: number) =>
    Array.from({ length: n }, (_, i) => field(`extra_${i}`, { scope: 'EVENT', event_name: 'order_completed', status: 'PENDING' }))
  const base = (n: number) => [...seedFields().filter((f) => !(f.scope === 'EVENT' && f.event_name === 'order_completed' && f.status === 'PENDING')), ...pendingProps(n)]

  async function open(n: number, newEvents: boolean) {
    mockApi({ fields: base(n), events: seedEvents().filter((e) => newEvents || e.status !== 'PENDING') })
    await openEvents(user())
  }
  const line = (text: string) => screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === text)
  const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  it.each([
    [17, true, `另外有 17 個${TAIL}`, '18 待確認'],
    [1, true, `另外有 1 個${TAIL}`, '2 待確認'],
    [17, false, `有 17 個${TAIL}`, '17 待確認'],
    [1, false, `有 1 個${TAIL}`, '1 待確認'],
  ])('%i 個新屬性、有新事件=%s：狀態篩選上方一行', async (n, newEvents, want, badge) => {
    await open(n, newEvents)
    expect(tab('事件').textContent).toContain(badge)
    const p = line(want)
    expect(before(p, chip('全部'))).toBe(true)
  })

  it.each([true, false])('沒有新屬性（有新事件=%s）：不寫', async (newEvents) => {
    await open(0, newEvents)
    expect(document.body.textContent).not.toContain('新屬性等你確認')
  })

  it('只在事件分頁寫', async () => {
    mockApi({ fields: base(17) })
    await openFields(user())
    await row('member_tier')
    expect(document.body.textContent).not.toContain('新屬性等你確認，在')
  })
})
