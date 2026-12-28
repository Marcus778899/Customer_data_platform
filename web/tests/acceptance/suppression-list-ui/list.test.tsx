// @vitest-environment jsdom
/** 驗收條件 1、2、6：導覽與角色、名單查詢與篩選、已解除、上傳紀錄與「看這一批」。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FILE, IMP, IMP2, IMPORTS, PID, SUP, body, button, expectNoIds, fromField, hasButton, imp, lastSearch, lifted, main, manual, norm,
  off, open, press, problem, query, resetAll, rows, screen, sees, sup, three, unknownOne, userEvent, waitFor, within, type Role,
} from './fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const ready = () => screen.findByRole('heading', { level: 1, name: '封鎖名單' })
const listed = () => waitFor(() => expect(rows().length).toBeGreaterThan(0))
const search = () => screen.getByRole('searchbox', { name: /查一個人在不在名單上/ }) as HTMLInputElement

describe('導覽與三種角色', () => {
  it.each(['ADMIN', 'EDITOR', 'VIEWER'] as Role[])('%s：「資料設定」有封鎖名單（寬、窄兩份），欄位管理只有管理員', async (role) => {
    open({ role })
    await ready()
    for (const name of ['主要導覽', '主要導覽（窄螢幕）']) {
      const nav = screen.getByRole('navigation', { name })
      expect(norm(nav)).toContain('資料設定')
      expect(within(nav).getByRole('link', { name: '封鎖名單' }).getAttribute('aria-current')).toBe('page')
      expect(within(nav).queryByRole('link', { name: '欄位管理' }) !== null).toBe(role === 'ADMIN')
    }
  })

  it('圖示軌（畫布）的封鎖名單有圖示與名稱', async () => {
    open({ role: 'EDITOR', path: '/journeys/J1/edit' })
    const nav = await screen.findByRole('navigation', { name: '主要導覽' })
    expect(within(nav).getByRole('link', { name: '封鎖名單' }).querySelector('svg')).not.toBeNull()
  })

  it('管理員：兩個總數、每列來源與操作者、遮罩白話、客戶連結、可解除；不顯示 ID', async () => {
    const items = [
      ...three(),
      unknownOne(),
      unknownOne({ target: { type: 'PHONE', value: '***', masked: true }, source_name: null, note: null, created_by: null }),
    ]
    open({ items })
    await ready()
    await listed()
    await sees(/3,742\s*位客戶收不到行銷訊息/)
    expect(main()).toMatch(/420\s*個識別碼還不認得/)
    expect(main()).toContain('交易通知')
    expect(main()).not.toContain('不會收到任何訊息')
    for (const want of [FILE, '在客戶頁標記', '客人來電說不要再收簡訊', '退訂欄位', '行銷同意', '系統自動', '管理金鑰', '還不認得', '（沒有檔名）', '手機（已遮罩）', 'k***@example.com', '林佳穎'])
      expect(main()).toContain(want)
    expect(main()).not.toMatch(/（已遮罩）\s*\*\*\*|手機\s*\*\*\*/)
    expect(rows()).toHaveLength(5)
    expect(screen.getAllByRole('link', { name: '林志明' })[0].getAttribute('href')).toBe(`/customers/${PID}`)
    expect(screen.getAllByRole('button', { name: '解除「林志明」的封鎖' })).toHaveLength(3)
    expect(button('解除「email k***@example.com」的封鎖')).toBeTruthy()
    expect(screen.getByRole('link', { name: /上傳名單/ }).getAttribute('href')).toBe('/suppressions/import')
    expectNoIds()
  })

  it('編輯者：能上傳、沒有解除鈕，寫找管理員', async () => {
    open({ role: 'EDITOR' })
    await ready()
    await listed()
    expect(screen.getByRole('link', { name: /上傳名單/ }).getAttribute('href')).toBe('/suppressions/import')
    expect(hasButton(/^解除/)).toBe(false)
    expect(main()).toContain('要解除封鎖，請找管理員')
  })

  it('檢視者：上傳鈕停用並說明原因、沒有解除鈕', async () => {
    open({ role: 'VIEWER' })
    await ready()
    await listed()
    expect(off(button(/上傳名單/))).toBe(true)
    expect(screen.queryByRole('link', { name: /上傳名單/ })).toBeNull()
    expect(main()).toContain('你的角色是檢視者')
    expect(hasButton(/^解除/)).toBe(false)
  })
})

describe('查詢與篩選', () => {
  it('打字不查，按「查詢」或 Enter 才查；q 進網址，只有空白就不帶', async () => {
    const w = open({ before: (x) => { x.q['lin.zm@gmail.com'] = PID } })
    await ready()
    await listed()
    const before = w.calls('GET', SUP).length
    await userEvent.type(search(), '  lin.zm@gmail.com ')
    expect(w.calls('GET', SUP)).toHaveLength(before)
    await press('查詢')
    await waitFor(() => expect(lastSearch(w).get('q')).toBe('lin.zm@gmail.com'))
    expect(query().get('q')).toBe('lin.zm@gmail.com')
    await waitFor(() => expect(rows()).toHaveLength(3))
    await userEvent.clear(search())
    await userEvent.type(search(), '   {Enter}')
    await waitFor(() => expect(query().has('q')).toBe(false))
    await waitFor(() => expect(rows()).toHaveLength(4))
    expect(lastSearch(w).has('q')).toBe(false)
  })

  it('來源、是否對到客戶、已解除：參數跟 API 同名並寫進網址', async () => {
    const w = open({ items: [...three(), unknownOne(), lifted()] })
    await ready()
    await listed()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '怎麼來的' }), '上傳名單')
    await waitFor(() => expect(lastSearch(w).get('source')).toBe('IMPORT'))
    expect(query().get('source')).toBe('IMPORT')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '對到客戶了嗎' }), '還不認得')
    await waitFor(() => expect(lastSearch(w).get('matched')).toBe('false'))
    expect(query().get('matched')).toBe('false')
    await waitFor(() => expect(rows()).toHaveLength(1))
    await press('已解除')
    await waitFor(() => expect(lastSearch(w).get('status')).toBe('LIFTED'))
    expect(query().get('status')).toBe('LIFTED')
  })

  it('已解除：列出誰、何時、原因，沒有解除鈕', async () => {
    open({ items: [lifted()], path: '/suppressions?status=LIFTED' })
    await ready()
    await sees('客戶到店要求恢復')
    expect(main()).toContain('王大明')
    expect(main()).toContain('林佳穎')
    expect(hasButton(/^解除「/)).toBe(false)
  })

  it('由網址直接開：篩選照網址帶出', async () => {
    const w = open({ path: '/suppressions?source=FIELD&matched=true' })
    await ready()
    await waitFor(() => expect(lastSearch(w).get('source')).toBe('FIELD'))
    expect(lastSearch(w).get('matched')).toBe('true')
    expect((screen.getByRole('combobox', { name: '怎麼來的' }) as HTMLSelectElement).value).toBe('FIELD')
  })

  it('只有 q、查不到：寫沒被封鎖或沒有這個識別碼', async () => {
    open({ path: '/suppressions?q=amy%40example.com' })
    await ready()
    await sees('名單上查不到「amy@example.com」')
    expect(main()).toContain('這個人沒有被封鎖，或是平台沒有這個識別碼')
  })

  it.each(['&source=FIELD', '&matched=false', '&status=LIFTED'])('q 加上其他篩選（%s）查不到：不可說他沒被封鎖', async (extra) => {
    open({ path: `/suppressions?q=amy%40example.com${extra}` })
    await ready()
    await sees('沒有符合這些條件的紀錄')
    expect(main()).not.toContain('沒有被封鎖')
    expect(button('清除篩選')).toBeTruthy()
  })

  it('名單是空的、載入失敗可重試', async () => {
    open({ items: [] })
    await ready()
    await sees('還沒有人在名單上')
    resetAll()
    const w = open({ before: (x) => x.on('GET', SUP, () => problem(500, 'INTERNAL_ERROR')) })
    await sees('暫時無法載入封鎖名單')
    expect(main()).not.toContain('還沒有人在名單上')
    w.off()
    await press('重試')
    await listed()
  })

  it('載入更多失敗：前面的保留', async () => {
    const first = sup()
    open({
      before: (x) => x.on('GET', SUP, (c) =>
        new URLSearchParams(c.search).has('cursor')
          ? problem(500, 'INTERNAL_ERROR')
          : new Response(JSON.stringify({ items: [first], next_cursor: 'c2', suppressed_customers: 1, unmatched_identifiers: 0 }))),
    })
    await ready()
    await press('載入更多')
    await sees('載入更多失敗')
    expect(rows()).toHaveLength(1)
  })
})

describe('上傳紀錄與看這一批', () => {
  const imports = () => [
    imp(),
    imp({ import_id: IMP2, file_name: null, note: null, type: 'MEMBER_ID', total: 120, added: 120, duplicated: 0, invalid: 0, active_count: 0, created_by: null }),
  ]

  it('頁籤開上傳紀錄；管理員只有還在封鎖的批有整批解除', async () => {
    open({ imports: imports() })
    await ready()
    await userEvent.click(within(screen.getByRole('navigation', { name: '封鎖名單分頁' })).getByRole('link', { name: '上傳紀錄' }))
    await waitFor(() => expect(query().get('tab')).toBe('imports'))
    await sees('3,097')
    for (const want of [FILE, '3,200', '88', '格式不對', '已解除', '（沒有檔名）', '管理金鑰']) expect(main()).toContain(want)
    expect(button(`整批解除「${FILE}」`)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^整批解除/ })).toHaveLength(1)
    expectNoIds()
  })

  it.each(['EDITOR', 'VIEWER'] as Role[])('%s：看得到紀錄與看這一批，沒有整批解除', async (role) => {
    open({ role, imports: imports(), path: '/suppressions?tab=imports' })
    await sees('3,097')
    expect(screen.getByRole('button', { name: `看「${FILE}」這一批` })).toBeTruthy()
    expect(hasButton(/^整批解除/)).toBe(false)
  })

  it('看這一批：帶 import_id，寫只看哪一批，「看全部」回完整名單', async () => {
    const w = open({ imports: imports(), items: [sup(), manual()], path: '/suppressions?tab=imports' })
    await press(`看「${FILE}」這一批`)
    await waitFor(() => expect(lastSearch(w).get('import_id')).toBe(IMP))
    expect(query().get('import_id')).toBe(IMP)
    expect(lastSearch(w).get('status') ?? 'ACTIVE').toBe('ACTIVE')
    await sees(`只看「${FILE}」這一批`)
    await userEvent.click(screen.getByRole('link', { name: '看全部' }))
    await waitFor(() => expect(lastSearch(w).has('import_id')).toBe(false))
    await waitFor(() => expect(rows()).toHaveLength(2))
  })

  it('這一批已全部解除：帶 status=LIFTED 才看得到；沒檔名寫「這一次上傳」', async () => {
    const w = open({
      imports: imports(), items: [lifted({ import_id: IMP2, source_name: null })], path: '/suppressions?tab=imports',
    })
    await press('看「（沒有檔名）」這一批')
    await waitFor(() => expect(lastSearch(w).get('status')).toBe('LIFTED'))
    expect(lastSearch(w).get('import_id')).toBe(IMP2)
    await sees('客戶到店要求恢復')
    expect(main()).toContain('這一次上傳')
  })

  it('沒上傳過、載入失敗', async () => {
    open({ imports: [], path: '/suppressions?tab=imports' })
    await sees('還沒有上傳過名單')
    resetAll()
    open({ path: '/suppressions?tab=imports', before: (x) => x.on('GET', IMPORTS, () => problem(500, 'INTERNAL_ERROR')) })
    await sees('暫時無法載入上傳紀錄')
    expect(body()).not.toContain('還沒有上傳過名單')
  })

  it('退訂欄位來源列：操作者為 null 寫系統自動', async () => {
    open({ items: [fromField()] })
    await ready()
    await listed()
    expect(norm(rows()[0])).toContain('系統自動')
    expect(norm(rows()[0])).not.toContain('管理金鑰')
  })
})
