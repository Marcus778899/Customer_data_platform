// @vitest-environment jsdom
/** audience-builder-ui：角色、敏感欄位、停用欄位、樣本遮罩（驗收條件 5）。 */
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addKind, attr, audiences, button, buttons, control, has, hasNot, link, main, mockApi, openEdit, openNew, openView,
  options, person, pick, reset, sent, start, squash, user, waitText, type,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const option = (label: string, text: string) => [...control(label).options].find((o) => squash(o.textContent).includes(squash(text)))

describe('角色', () => {
  it('檢視者：列表沒有新增；直接開編輯網址只有說明', async () => {
    mockApi()
    await openEdit(user())
    const path = window.location.pathname
    cleanup()
    const api = mockApi({ role: 'VIEWER' })
    start(path)
    await waitText('你不能編輯受眾')
    has('你的角色是檢視者')
    expect(link('看這個受眾')).toBeTruthy()
    expect(screen.queryByLabelText('受眾名稱')).toBeNull()
    expect(buttons('儲存受眾')).toHaveLength(0)
    expect(api.writes()).toHaveLength(0)

    cleanup()
    mockApi({ role: 'VIEWER' })
    start('/audience')
    await screen.findByRole('link', { name: 'VIP 名單' })
    expect(screen.queryByRole('link', { name: /新增受眾/ })).toBeNull()
    expect(buttons(/新增受眾/)).toHaveLength(0)
  })

  it('編輯者：高度敏感欄位列得出、不能選，標「只有管理員能用」', async () => {
    const api = mockApi({ role: 'EDITOR' })
    const u = user()
    await openNew(u)
    await addKind(u, '客戶資料')
    await waitFor(() => expect(option('欄位', '身分證字號')).toBeDefined())
    expect(option('欄位', '身分證字號')!.disabled).toBe(true)
    expect(option('欄位', '身分證字號')!.textContent).toContain('只有管理員能用')
    expect(option('欄位', '居住城市')!.disabled).toBe(false)
    // 編輯者不可查待確認（403）
    for (const c of api.of('GET', /\/(fields|event-definitions)$/)) expect(c.query.get('status') ?? '').not.toContain('PENDING')
    expect(main()).not.toContain('你沒有權限使用這個功能')
  })

  it('管理員：可以選高度敏感欄位', async () => {
    const api = mockApi({ role: 'ADMIN' })
    const u = user()
    await openNew(u)
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '身分證字號')
    await pick(u, '比較', '等於')
    await type(u, '值', 'A123456789')
    await sent(api, attr('id_card_no', 'EQ', 'A123456789'))
  })

  it('停用欄位：已在用的寫得出名稱並保留，新條件選不到', async () => {
    const data = audiences()
    data[1].definition = { tree: attr('store_code', 'EQ', 'TPE-07'), exclusions: [] }
    const api = mockApi({ audiences: data })
    const u = user()
    await openEdit(u, '客訴處理中')
    await waitFor(() => has('門市代碼'))
    expect(main()).not.toContain('store_code')
    expect(api.of('GET', '/api/v1/fields').some((c) => (c.query.get('status') ?? '').includes('DISABLED'))).toBe(true)
    await addKind(u, '客戶資料')
    await waitFor(() => expect(options(control('欄位'))).toContain('居住城市'))
    const off = option('欄位', '門市代碼')
    expect(off === undefined || off.disabled).toBe(true)
  })

  it('事件與欄位一律下拉、只寫顯示名稱', async () => {
    mockApi()
    const u = user()
    await openNew(u)
    await addKind(u, '客戶做過的事')
    await waitFor(() => expect(options(control('事件'))).toEqual(expect.arrayContaining(['完成訂單', '瀏覽商品'])))
    expect(control('事件').tagName).toBe('SELECT')
    expect(options(control('事件')).join()).not.toMatch(/order_completed|product_viewed/)
  })
})

describe('樣本照後端給的遮罩顯示', () => {
  const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

  it('masked 寫「已遮罩」、null 寫「沒有填」；只顯示後端給的欄', async () => {
    const api = mockApi()
    api.override = (c) =>
      /\/sample$/.test(c.path)
        ? answer({
            columns: [
              { key: 'c1', path: 'definition.tree.children[0]', kind: 'ATTRIBUTE', label: '會員等級', data_type: 'ENUM' },
              { key: 'c2', path: 'definition.tree.children[1]', kind: 'ATTRIBUTE', label: '生日', data_type: 'DATE' },
            ],
            items: [
              person(1, '張*筑', 'y***@example.com', { c1: { value: '金卡', masked: false }, c2: { value: '****-**-31', masked: true } }),
              person(2, '歐陽志明', '0912***678', { c1: { value: null, masked: false }, c2: { value: '****', masked: true } }),
            ],
            as_of: new Date().toISOString(),
          })
        : null
    const data = audiences()
    data[0].definition = { tree: { op: 'AND', children: [attr('member_tier', 'EQ', '金卡'), attr('birthday', 'IS_NOT_NULL')] }, exclusions: [] }
    api.audiences = data
    await openView(user())
    await waitText('張*筑')
    for (const s of ['y***@example.com', '0912***678', '會員等級金卡', '已遮罩', '沒有填', '只有2位']) has(s)
    hasNot('****-**-31')
  })

  it('沒有 columns 就只列客戶', async () => {
    const api = mockApi()
    api.override = (c) =>
      /\/sample$/.test(c.path)
        ? answer({ columns: [], items: [person(1, '張雅筑', 'y***@example.com')], as_of: new Date().toISOString() })
        : null
    await openView(user())
    await waitText('張雅筑')
    has('y***@example.com')
  })

  it('列表、受眾頁不顯示代碼與 ID', async () => {
    mockApi()
    await openView(user())
    await waitText('張雅筑')
    expect(main()).not.toMatch(/01JF0|01JCXYZ|order_completed|properties\./)
    expect(button(/更多/)).toBeTruthy()
  })
})
