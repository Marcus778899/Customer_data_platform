// @vitest-environment jsdom
/** 受眾頁標頭（定案第 4 節）與直接開勾選頁的網址。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, CREATE, EXPORTS, FIELDS, LIST, ME, PREVIEW, RULES, SEG, SID, VIEW, WANG, act, advance, atLogin, clickEl, fail, forbiddenPage,
  h1Text, hang, mainEl, norm, off, openCreate, pageControl, pageText, preparing, problem, resetAll, settle, until,
  controls, nameOf, type COpts, type CWorld,
} from './fixtures'

afterEach(resetAll)

const link = (name: string) => controls().find((c) => c.tagName === 'A' && nameOf(c) === name)
const btn = (name: string) => controls().find((c) => c.tagName === 'BUTTON' && nameOf(c) === name)
const lists = (w: CWorld) => w.calls('GET', EXPORTS)
async function openView(opts: COpts = {}) {
  const w = openCreate({ ...opts, path: VIEW })
  await until('受眾頁', () => h1Text() === SEG)
  await settle()
  return w
}
const making = (id: string, at: string, by?: typeof WANG) =>
  preparing({ export_id: id, created_at: at, ...(by ? { created_by: by } : {}) })
const MINE_OLD = '01JG1EXPMAKE00000000000001'
const MINE_NEW = '01JG1EXPMAKE00000000000002'
const THEIRS = '01JG1EXPMAKE00000000000003'
const plain = () => {
  expect(link('匯出名單')?.getAttribute('href')).toBe(CREATE)
  expect(link('名單製作中')).toBeUndefined()
  expect(forbiddenPage()).toBe(false)
  expect(atLogin()).toBe(false)
}

describe('管理員', () => {
  it('沒有製作中：「匯出名單」在「編輯受眾」左邊，連到勾選頁；只查一次 PREPARING', async () => {
    const w = await openView()
    plain()
    const names = controls().map(nameOf)
    expect(names.indexOf('匯出名單')).toBeLessThan(names.indexOf('編輯受眾'))
    const q = lists(w).map((c) => new URLSearchParams(c.search))
    expect(q.length).toBeGreaterThan(0)
    for (const p of q) {
      expect(p.get('segment_id')).toBe(SID)
      expect(p.get('status')).toBe('PREPARING')
      expect(p.get('limit')).toBe('100')
    }
  })

  it('自己有製作中（多份取最新）：「名單製作中」連到那一份', async () => {
    await openView({
      exports: [
        making(MINE_OLD, '2026-12-28T07:00:00Z'), making(MINE_NEW, '2026-12-28T07:10:00Z'),
        making(THEIRS, '2026-12-28T07:19:00Z', WANG),
      ],
    })
    await until('名單製作中', () => link('名單製作中'))
    expect(link('名單製作中')!.getAttribute('href')).toBe(`/exports/${MINE_NEW}`)
    expect(link('匯出名單')).toBeUndefined()
    await clickEl(link('名單製作中')!)
    await settle()
    expect(window.location.pathname).toBe(`/exports/${MINE_NEW}`)
  })

  it('只有別人的：照常「匯出名單」', async () => {
    await openView({ exports: [making(THEIRS, '2026-12-28T07:19:00Z', WANG)] })
    plain()
  })

  it.each([
    ['讀取中', () => hang()],
    ['斷線', fail.offline],
    ['500', fail['500']],
    ['403', fail['403']],
    ['404', () => problem(404, 'AUDIENCE_NOT_FOUND')],
  ] as const)('查製作中 %s：照常「匯出名單」，不寫錯誤、不換整頁', async (_, make) => {
    await openView({ before: (w) => w.on('GET', EXPORTS, make) })
    plain()
    expect(mainEl().querySelector('[role="alert"]')).toBeNull()
    expect(pageText()).not.toMatch(/讀不到|無法|請求編號|請求代碼/)
  })

  it('查製作中一直沒回應（超過時限）：照常「匯出名單」', async () => {
    await openView({ before: (w) => w.on('GET', EXPORTS, () => hang()) })
    await advance(70_000)
    plain()
  })

  it('查製作中 401：到登入頁', async () => {
    openCreate({ path: VIEW, before: (w) => w.on('GET', EXPORTS, fail['401']) })
    await until('登入頁', atLogin)
  })

  it('停在這一頁時做好了：仍是「名單製作中」、不自動重查', async () => {
    const w = await openView({ exports: [making(MINE_NEW, '2026-12-28T07:10:00Z')] })
    await until('名單製作中', () => link('名單製作中'))
    const n = lists(w).length
    w.patch({ status: 'READY' }, MINE_NEW)
    await advance(60_000)
    expect(lists(w).length).toBe(n)
    expect(link('名單製作中')).toBeTruthy()
  })

  it('沒做成的不在這裡提；再進這一頁就是「匯出名單」', async () => {
    await openView({ exports: [making(MINE_NEW, '2026-12-28T07:10:00Z')].map((e) => ({ ...e, status: 'FAILED' as const, failure: 'QUERY_TIMEOUT' as const })) })
    plain()
    expect(pageText()).not.toContain('沒有做成')
  })

  it('換成「名單製作中」用同一個連結節點，焦點不掉', async () => {
    const waiting: ((r: Response) => void)[] = []
    const w = await openView({
      exports: [making(MINE_NEW, '2026-12-28T07:10:00Z')],
      before: (world) => world.on('GET', EXPORTS, () => new Promise<Response>((r) => waiting.push(r))),
    })
    const node = link('匯出名單')!
    node.focus()
    expect(document.activeElement).toBe(node)
    await act(async () => {
      for (const r of waiting) r(new Response(JSON.stringify({ items: w.exports, next_cursor: null }), { status: 200 }))
    })
    await settle()
    expect(link('名單製作中')).toBe(node)
    expect(document.activeElement).toBe(node)
  })

  it('「⋯」多「匯出過的名單」，只看這個受眾', async () => {
    await openView()
    await clickEl(btn('更多')!)
    const item = controls().find((c) => nameOf(c) === '匯出過的名單')!
    expect(item, '「⋯」裡沒有「匯出過的名單」').toBeTruthy()
    await clickEl(item)
    await settle()
    expect(window.location.pathname + window.location.search).toBe(LIST)
  })
})

describe('編輯者、檢視者', () => {
  it('編輯者：「匯出名單」不能按並說明；編輯不變、「⋯」沒有匯出過的名單；不打 /exports', async () => {
    const w = await openView({ role: 'EDITOR' })
    expect(off(btn('匯出名單')!)).toBe(true)
    expect(pageText()).toContain('匯出名單只有管理員可以操作。')
    expect(link('編輯受眾')).toBeTruthy()
    await clickEl(btn('匯出名單')!)
    await clickEl(btn('更多')!)
    expect(controls().map(nameOf)).toContain('刪除受眾')
    expect(controls().map(nameOf)).not.toContain('匯出過的名單')
    await advance(1000)
    expect(window.location.pathname).toBe(VIEW)
    expect(lists(w)).toHaveLength(0)
  })

  it('檢視者：兩顆都不能按、共用一行；沒有「⋯」；不打 /exports', async () => {
    const w = await openView({ role: 'VIEWER' })
    const [out, edit] = [btn('匯出名單')!, btn('編輯受眾')!]
    expect(off(out) && off(edit)).toBe(true)
    expect(pageText()).toContain('你的角色是檢視者。編輯受眾請找編輯者或管理員，匯出名單請找管理員。')
    expect(out.getAttribute('aria-describedby')).toBeTruthy()
    expect(edit.getAttribute('aria-describedby')).toBe(out.getAttribute('aria-describedby'))
    expect(btn('更多')).toBeUndefined()
    await advance(1000)
    expect(lists(w)).toHaveLength(0)
  })
})

describe('受眾讀取中、失敗、404：沒有標頭按鈕，也不查', () => {
  it.each([
    ['讀取中', () => hang()],
    ['500', fail['500']],
    ['404', () => problem(404, 'AUDIENCE_NOT_FOUND')],
  ] as const)('%s', async (_, make) => {
    const w = openCreate({ path: VIEW, before: (world) => world.on('GET', AUD, make) })
    await advance(2000)
    for (const n of ['匯出名單', '名單製作中', '編輯受眾']) expect(controls().map(nameOf)).not.toContain(n)
    expect(lists(w)).toHaveLength(0)
  })
})

describe('編輯者、檢視者直接開勾選頁', () => {
  it.each(['EDITOR', 'VIEWER'] as const)('%s：整頁說明，沒有打 API', async (role) => {
    const w = openCreate({ role })
    await until('說明', () => h1Text() === '只有管理員能匯出名單')
    await advance(2000)
    expect(norm(mainEl())).toContain('需要名單時，請把受眾名稱告訴管理員。')
    expect(pageControl('回受眾')).toBeTruthy()
    for (const path of [AUD, EXPORTS, PREVIEW, FIELDS, RULES]) expect(w.api.calls.filter((c) => c.path === path), path).toHaveLength(0)
    expect(w.api.calls.filter((c) => c.path !== ME)).toHaveLength(0)
  })
})
