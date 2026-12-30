// @vitest-environment jsdom
/**
 * 受眾頁與受眾編輯頁：F-4、F-5、F-6（畫面上看得到）、F-7。docs/ui/uat-fix-v0.5.0.md 2.2。
 * 假後端沿用 audience-builder-ui 的 fixtures（依 docs/contracts/audience.md）。
 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  S, addKind, and, attr, audiences, button, ex, mockApi, openNew, pick, problem, reset, sample, squash, start, type, user, waitText,
  type Definition, type Stored, type Tree,
} from '../audience-builder-ui/fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const hang = () => new Promise<Response>(() => {})
const subtitle = () => screen.getByRole('heading', { level: 1 }).nextElementSibling!.textContent
const subtitleIs = (want: string) => waitFor(() => expect(subtitle()).toBe(want))
const audience = (definition: Definition, over: Partial<Stored> = {}): Stored => ({
  ...audiences()[3], segment_id: S.vip, name: '測試受眾', definition, ...over,
})

describe('F-5 新增受眾的標頭', () => {
  const NONE = '加入至少一個條件才能儲存'
  const TODO = '條件都填好才能儲存'
  const NAME = '再填名稱就能儲存'
  const READY = '條件都填好了'

  async function filled(u: ReturnType<typeof user>) {
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '居住城市')
    await pick(u, '比較', '等於')
    await type(u, '值', '台北市')
  }

  it('沒有條件 → 有沒填完的 → 只差名稱 → 都好了', async () => {
    mockApi()
    const u = user()
    await openNew(u)
    await subtitleIs(NONE)
    await type(u, '受眾名稱', '老客戶')
    await subtitleIs(NONE)
    await addKind(u, '客戶資料')
    await subtitleIs(TODO)
    await pick(u, '欄位', '居住城市')
    await subtitleIs(TODO)
    await type(u, '受眾名稱', '')
    await subtitleIs(TODO)
    await pick(u, '比較', '等於')
    await type(u, '值', '台北市')
    await subtitleIs(NAME)
    await type(u, '受眾名稱', '   ')
    await subtitleIs(NAME)
    await type(u, '受眾名稱', '老客戶')
    await subtitleIs(READY)
  })

  it('條件填好但要排除的受眾沒選：算沒填完', async () => {
    mockApi()
    const u = user()
    await openNew(u)
    await filled(u)
    await type(u, '受眾名稱', '老客戶')
    await subtitleIs(READY)
    await u.click(screen.getByRole('button', { name: /排除/ }))
    await subtitleIs(TODO)
  })

  it('算人數中也寫「條件都填好了」，不寫計算中', async () => {
    const api = mockApi()
    api.override = (c) => (/\/(estimate|sample)$/.test(c.path) ? hang() : null)
    const u = user()
    await openNew(u)
    await filled(u)
    await type(u, '受眾名稱', '老客戶')
    await subtitleIs(READY)
  })

  it.each([
    ['儲存中', hang, '儲存中…'],
    ['儲存失敗', () => problem(500, 'INTERNAL_ERROR'), '儲存失敗'],
  ])('%s：仍寫「條件都填好了」，右邊的狀態字照舊', async (_name, reply, state) => {
    const api = mockApi()
    api.override = (c) => (c.method === 'POST' && c.path === '/api/v1/audiences' ? reply() : null)
    const u = user()
    await openNew(u)
    await filled(u)
    await type(u, '受眾名稱', '老客戶')
    await u.click(button('儲存受眾'))
    await waitText(state)
    expect(subtitle()).toBe(READY)
  })

  it('編輯照舊寫「第 N 版」', async () => {
    mockApi()
    start(`/audience/${S.sleep}/edit`)
    await screen.findByLabelText('受眾名稱')
    expect(subtitle()).toBe('第 3 版')
  })
})

describe('F-6 畫面上的白話句', () => {
  it('編輯中缺哪一格寫哪一格', async () => {
    mockApi()
    const u = user()
    await openNew(u)
    await addKind(u, '客戶資料')
    await waitText('【還沒選欄位】')
    await pick(u, '欄位', '居住城市')
    await waitText('「居住城市」是【還沒填值】')
    await u.click(screen.getByRole('button', { name: /排除/ }))
    await waitText('不包含在【還沒選受眾】裡的人。')
    expect(document.body.textContent).not.toContain('undefined')
  })

  it('受眾頁：兩個排除中間有頓號', async () => {
    mockApi({ audiences: [...audiences().filter((a) => a.segment_id !== S.vip), audience({ tree: attr('city', 'EQ', '台北市'), exclusions: ex(S.complaint, S.sleep) })] })
    start(`/audience/${S.vip}`)
    await waitText('不包含在「客訴處理中」、「高價值沉睡客戶」裡的人。')
  })
})

describe('F-4 「用在哪裡」上方留白', () => {
  // 樣式本身在旅程類那張（app.css），這裡只看 section 有沒有掛上規格指定的 class
  it.each([
    ['沒有排除', S.vip],
    ['有排除', S.sleep],
  ])('%s', async (_name, id) => {
    mockApi()
    start(`/audience/${id}`)
    const heading = await screen.findByRole('heading', { name: '用在哪裡' })
    expect(heading.closest('section')!.classList.contains('au-usedby')).toBe(true)
  })
})

describe('F-7 不用全部符合時的說明', () => {
  const NOTE = '這些條件不用全部符合，所以下面列的資料不一定每一項都對得上。'
  const PANEL = '隨機挑的，看看是不是你要找的人。'
  const a = attr('city', 'EQ', '台北市')
  const b = attr('member_tier', 'EQ', '金卡')
  const g = (op: string, ...children: Tree[]): Tree => ({ op, children })
  const not = (child: Tree, times: number): Tree => (times ? g('NOT', not(child, times - 1)) : child)
  const behavior: Tree = {
    type: 'behavior', event: 'order_completed', occurrence: 'ANY',
    event_filter: g('OR', attr('properties.category', 'EQ', '彩妝'), attr('properties.category', 'EQ', '保養')),
  }

  async function open(tree: Tree, columns = sample().columns) {
    const api = mockApi({ audiences: [...audiences().filter((x) => x.segment_id !== S.vip), audience({ tree, exclusions: [] })] })
    const body = { ...sample(), columns }
    api.override = (c) => (/\/sample$/.test(c.path) ? new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }) : null)
    start(`/audience/${S.vip}`)
    await screen.findByRole('link', { name: '張雅筑' })
    return screen.getByRole('heading', { name: '圈到的人像這樣' }).closest('section')!
  }

  async function expectNote(panel: HTMLElement, any: boolean, header = true) {
    const u = user()
    if (any) expect(squash(panel.textContent)).toContain(squash(PANEL + NOTE))
    else expect(squash(panel.textContent)).not.toContain('不用全部符合')
    await u.click(within(panel).getByRole('button', { name: '看 6 位樣本' }))
    const dialog = await screen.findByRole('dialog')
    if (any) expect(squash(dialog.textContent)).toContain(squash(`不能解除。${NOTE}`))
    else expect(squash(dialog.textContent)).not.toContain('不用全部符合')
    if (!header) return
    const want = any ? '條件用到的資料' : '為什麼符合'
    const headers = within(dialog).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['客戶', '識別資訊', want])
    const labels = [...dialog.querySelectorAll('tbody tr:first-child td')].map((td) => td.getAttribute('data-label'))
    expect(labels).toEqual(['客戶', '識別資訊', want])
  }

  it.each<[string, Tree, boolean]>([
    ['全部', g('AND', a, b), false],
    ['任一', g('OR', a, b), true],
    ['不可以是（全部）', not(g('AND', a, b), 1), true],
    ['不可以是（任一）', not(g('OR', a, b), 1), false],
    ['兩層不可以是（全部）', not(g('AND', a, b), 2), false],
    ['兩層不可以是（任一）', not(g('OR', a, b), 2), true],
    ['只有一個條件：單一節點', a, false],
    ['只有一個條件：任一', g('OR', a), false],
    ['只有一個條件：全部', g('AND', a), false],
    ['只有一個條件：一層不可以是（全部）', not(g('AND', a), 1), false],
    ['只有一個條件：兩層不可以是（任一）', not(g('OR', a), 2), false],
    ['裡面有一組任一', g('AND', a, g('OR', a, b)), true],
    ['裡面有不可以是（全部）', g('AND', a, not(g('AND', a, b), 1)), true],
    ['裡面有不可以是（任一）', g('AND', a, not(g('OR', a, b), 1)), false],
    ['任一只在「只算某些事件」裡面', g('AND', a, behavior), false],
  ])('%s', async (_name, tree, any) => {
    await expectNote(await open(tree), any)
  })

  // 表頭在沒有欄位時叫什麼規格沒寫，不比
  it('樣本一欄都沒有：不寫這句', async () => {
    await expectNote(await open(g('OR', a, b), []), false, false)
  })

  it('說明接在「只有 N 位」後面', async () => {
    const api = mockApi({ audiences: [...audiences().filter((x) => x.segment_id !== S.vip), audience({ tree: g('OR', a, b), exclusions: [] })] })
    const body = { ...sample(), items: sample().items.slice(0, 2) }
    api.override = (c) => (/\/sample$/.test(c.path) ? new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }) : null)
    start(`/audience/${S.vip}`)
    await screen.findByRole('link', { name: '張雅筑' })
    await waitText(`只有 2 位，全部列在這裡。${NOTE}`)
  })

  it('編輯頁改成「任一」後右欄也寫', async () => {
    mockApi({ audiences: [...audiences().filter((x) => x.segment_id !== S.vip), audience({ tree: and(a, b) as Tree, exclusions: [] })] })
    start(`/audience/${S.vip}/edit`)
    const u = user()
    await screen.findByRole('link', { name: '張雅筑' })
    expect(document.body.textContent).not.toContain('不用全部符合')
    await u.click(screen.getByRole('button', { name: /任一/ }))
    await waitText(PANEL + NOTE)
  })
})
