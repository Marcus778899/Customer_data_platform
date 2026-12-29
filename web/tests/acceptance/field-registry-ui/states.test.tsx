// @vitest-environment jsdom
/** field-registry-ui：空、載入中、載入失敗、非管理員、導覽（驗收條件 4）。 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  chip, event, field, gotoFields, main, mockApi, norm, openEvents, openFields, openProps, problem, reset, row, rows, sideNav,
  start, tab, user, type Role,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

describe('導覽', () => {
  it('管理員：「資料設定」組有「欄位管理」（寬、窄兩份導覽），進入後 aria-current，不顯示預留項目', async () => {
    mockApi()
    const u = user()
    await openFields(u)
    for (const name of ['主要導覽', '主要導覽（窄螢幕）']) {
      const nav = screen.getByRole('navigation', { name })
      expect(nav.textContent).toContain('資料設定')
      expect(within(nav).getByRole('link', { name: '欄位管理' }).getAttribute('aria-current')).toBe('page')
      expect(within(nav).getByRole('link', { name: '封鎖名單' }).getAttribute('aria-current')).toBeNull()
      expect(within(nav).getByRole('link', { name: '匯出紀錄' }).getAttribute('aria-current')).toBeNull()
    }
    expect(main()).not.toMatch(/封鎖名單|匯出名單/)
  })

  it('事件屬性頁的導覽仍標在欄位管理', async () => {
    mockApi()
    await openProps(user())
    expect(within(await sideNav()).getByRole('link', { name: '欄位管理' }).getAttribute('aria-current')).toBe('page')
  })

  it('編輯頁收成圖示軌時，欄位管理有圖示與名稱', async () => {
    mockApi()
    start('/journeys/J1/edit')
    const link = within(await sideNav()).getByRole('link', { name: '欄位管理' })
    expect(link.querySelector('svg')).not.toBeNull()
  })

  it.each(['EDITOR', 'VIEWER'] as Role[])('%s：「資料設定」只有「封鎖名單」，不列「欄位管理」', async (role) => {
    mockApi({ role })
    start('/account/password')
    await sideNav()
    expect(screen.queryByRole('link', { name: '欄位管理' })).toBeNull()
    expect(screen.queryByRole('link', { name: '匯出紀錄' })).toBeNull()
    expect(document.body.textContent).toContain('資料設定')
    expect(screen.getAllByRole('link', { name: '封鎖名單' }).length).toBeGreaterThan(0)
  })
})

describe('非管理員開網址', () => {
  it.each([
    ['EDITOR', '編輯者'],
    ['VIEWER', '檢視者'],
  ] as const)('%s：清單頁與屬性頁都是整頁說明，沒有寫入鈕', async (role, label) => {
    mockApi()
    const u = user()
    await openFields(u)
    const listUrl = window.location.pathname + window.location.search
    cleanup()
    reset()
    mockApi()
    await openProps(u)
    const propsUrl = window.location.pathname + window.location.search

    for (const url of [listUrl, propsUrl]) {
      cleanup()
      reset()
      const other = mockApi({ role })
      start(url)
      await screen.findByRole('heading', { name: '只有管理員能管理欄位' })
      expect(main()).toContain(`你的角色是${label}`)
      expect(screen.getByRole('link', { name: '回受眾列表' }).getAttribute('href')).toBe('/audience')
      expect(screen.queryByRole('button', { name: /新增|啟用|停用|修改|不使用/ })).toBeNull()
      expect(other.writes()).toHaveLength(0)
    }
  })
})

describe('空狀態', () => {
  it('沒有待確認：整塊不顯示，頁籤沒有數字', async () => {
    mockApi({ fields: [field('phone', { display_name: '手機' })], events: [] })
    await openFields(user())
    await row('phone')
    expect(main()).not.toContain('等你確認')
    expect(norm(tab('客戶欄位').textContent)).toBe('客戶欄位')
    expect(norm(tab('事件').textContent)).toBe('事件')
  })

  it('完全沒有欄位／事件：說明＋新增', async () => {
    mockApi({ fields: [], events: [] })
    const u = user()
    await openFields(u)
    await screen.findByText('還沒有任何欄位')
    expect(screen.getAllByRole('button', { name: '新增欄位' }).length).toBeGreaterThan(0)
    await u.click(tab('事件'))
    await screen.findByText('還沒有任何事件')
    expect(screen.getAllByRole('button', { name: '新增事件' }).length).toBeGreaterThan(0)
  })

  it('事件還沒有屬性', async () => {
    mockApi()
    await openProps(user(), '註冊會員')
    await screen.findByText('「註冊會員」還沒有屬性')
    expect(screen.getAllByRole('button', { name: '新增屬性' }).length).toBeGreaterThan(0)
  })

  it('篩選沒有項目：一句說明', async () => {
    mockApi({ fields: [field('phone', { display_name: '手機' })] })
    const u = user()
    await openFields(u)
    await row('phone')
    await u.click(chip('已停用'))
    await waitFor(() => expect(main()).toMatch(/沒有已停用的/))
    expect(rows('phone')).toHaveLength(0)
  })
})

describe('載入中與載入失敗', () => {
  it('載入中顯示骨架（role=status），不先顯示空狀態', async () => {
    const api = mockApi()
    api.override = (c) =>
      c.method === 'GET' && (c.path === '/api/v1/fields' || c.path === '/api/v1/event-definitions') ? new Promise<Response>(() => {}) : null
    await gotoFields(user())
    await waitFor(() => expect(screen.getAllByRole('status').some((s) => s.textContent!.includes('載入中'))).toBe(true))
    expect(main()).not.toContain('還沒有任何欄位')
  })

  it.each([
    ['客戶欄位', '/api/v1/fields', 'phone'],
    ['事件', '/api/v1/event-definitions', 'order_completed'],
  ] as const)('%s載入失敗：錯誤框附請求代碼，重試後載入', async (which, path, code) => {
    const api = mockApi()
    api.override = (c) => (c.method === 'GET' && c.path === path ? problem(500, 'INTERNAL_ERROR') : null)
    const u = user()
    await gotoFields(u)
    if (which === '事件') {
      await waitFor(() => expect(tab('事件')).toBeTruthy())
      await u.click(tab('事件'))
    }
    const retry = (await screen.findAllByRole('button', { name: '重試' }))[0]
    expect(screen.getAllByRole('alert')[0].textContent).toContain('REQ-INTERNAL_ERROR')
    expect(main()).not.toMatch(/還沒有任何/)
    api.override = () => null
    await u.click(retry)
    await row(code)
  })

  it('事件清單可正常進入（對照）', async () => {
    mockApi({ events: [event('order_completed', { display_name: '完成訂單' })] })
    await openEvents(user())
  })
})
