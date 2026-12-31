// @vitest-environment jsdom
/** docs/ui/ratify-v0.5.0.md 1.2 的其他列：A6、A9-4、A13-1、A15-1、C-1、U-4、其他待辦 ①。 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import * as aud from '../audience-builder-ui/fixtures'
import * as reg from '../field-registry-ui/fixtures'
import * as holds from '../entry-hold-ui/fixtures'

afterEach(() => {
  cleanup()
  holds.teardown()
  aud.reset()
})

const tight = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '')

// ---------- A6 ----------
const birthdayColumn = { key: 'c1', path: 'definition.tree', kind: 'ATTRIBUTE', label: '生日', data_type: 'DATE' }
async function sampleWith(asOf: string, values: ({ value: string | null; masked: boolean })[], zone: 'ok' | 'unreadable' = 'ok') {
  const api = aud.mockApi()
  api.override = (c) => {
    if (/\/sample$/.test(c.path)) {
      return aud.json({
        columns: [birthdayColumn],
        items: values.map((v, i) => aud.person(i + 1, `客戶${i + 1}`, 'a***@example.com', { c1: v })),
        as_of: asOf,
      })
    }
    return zone === 'unreadable' && c.path === '/api/v1/settings' ? aud.problem(500, 'INTERNAL_ERROR') : null
  }
  await aud.openEdit(aud.user(), '生日快到了')
  const link = await screen.findByRole('link', { name: '客戶1' })
  return () => [...link.closest('section')!.querySelectorAll('li')].map((li) => tight(li.textContent))
}
const plain = (value: string | null) => ({ value, masked: false })

describe('A6 生日類條件的「為什麼符合」', () => {
  // 平台時區 Asia/Taipei；as_of 換算是 2026-12-29
  it.each([
    ['今天', '1990-12-29', '生日12-29，今天'],
    ['明天', '1990-12-30', '生日12-30，1天後'],
    ['跨年', '1985-01-03', '生日01-03，5天後'],
    ['昨天（下一次是明年）', '2001-12-28', '生日12-28，364天後'],
  ])('%s', async (_n, birthday, want) => {
    const rows = await sampleWith('2026-12-28T17:00:00Z', [plain(birthday)])
    await waitFor(() => expect(rows()[0]).toContain(want))
    expect(rows()[0]).not.toContain('天前')
  })

  it.each([
    ['2027-02-27T04:00:00Z', /02-(28|29)，1天後/],
    ['2027-02-28T04:00:00Z', /02-(28|29)，今天/],
  ])('2/29 在平年算 2/28（as_of %s）', async (asOf, want) => {
    const rows = await sampleWith(asOf, [plain('2000-02-29')])
    await waitFor(() => expect(rows()[0]).toMatch(want))
  })

  it('平台時區讀不到：只寫月日', async () => {
    const rows = await sampleWith('2026-12-29T02:00:00Z', [plain('1985-01-03')], 'unreadable')
    await waitFor(() => expect(rows()[0]).toContain('生日01-03'))
    expect(rows()[0]).not.toMatch(/天[前後]|今天/)
  })

  it('已遮罩、沒有填照原樣', async () => {
    const rows = await sampleWith('2026-12-29T02:00:00Z', [{ value: null, masked: true }, plain(null)])
    await waitFor(() => expect(rows()[0]).toContain('生日已遮罩'))
    expect(rows()[1]).toContain('生日沒有填')
  })
})

// ---------- C-1 ----------
describe('C-1 樣本人數照實際拿到的寫', () => {
  it.each([1, 3, 20])('%i 位', async (count) => {
    const api = aud.mockApi()
    api.override = (c) =>
      /\/sample$/.test(c.path)
        ? aud.json({ ...aud.sample(), items: Array.from({ length: count }, (_, i) => ({ ...aud.sample().items[0], profile_id: `P${i}` })) })
        : null
    const u = aud.user()
    await aud.openEdit(u)
    await u.click(await screen.findByRole('button', { name: `看 ${count} 位樣本` }))
    expect(await screen.findByRole('dialog', { name: `${count} 位樣本` })).toBeTruthy()
  })
})

// ---------- A13-1 ----------
describe('A13-1 請求編號', () => {
  it('寫「請求編號」，四個字不拆行、號碼可以折', async () => {
    const api = aud.mockApi()
    api.override = (c) => (c.path === '/api/v1/audiences' ? aud.problem(500, 'INTERNAL_ERROR') : null)
    aud.start()
    await aud.waitText('若持續發生，請回報請求編號 REQ-INTERNAL_ERROR。')
    aud.hasNot('請求代碼')
    const label = screen.getByText('請求編號', { selector: '.nw' })
    expect(label.textContent).not.toContain('REQ-')
  })
})

// ---------- A15-1 ----------
describe('A15-1 受眾頁「⋯」按 Esc', () => {
  it.each(['在「⋯」上', '在選單項目上'] as const)('焦點%s：收起並回到「⋯」', async (where) => {
    aud.mockApi()
    const u = aud.user()
    await aud.openView(u)
    const more = aud.button('更多')
    await u.click(more)
    const item = aud.button('刪除受眾')
    if (where === '在選單項目上') {
      item.focus()
      expect(document.activeElement).toBe(item)
    }
    await u.keyboard('{Escape}')
    await waitFor(() => expect(aud.buttons('刪除受眾')).toHaveLength(0))
    expect(document.activeElement).toBe(more)
  })
})

// ---------- U-4 ----------
const SAVE_AGAIN = '沒有儲存，你填的內容還在，可以再按一次。'
describe('U-4 儲存被 403 擋', () => {
  async function saveAudience(code: string) {
    const api = aud.mockApi()
    const u = aud.user()
    await aud.openEdit(u)
    api.override = (c) => (c.method === 'PUT' ? aud.problem(403, code) : null)
    await u.click(aud.button('儲存受眾'))
    return { api, u }
  }

  it('受眾：換 token 重送仍失敗（不是角色問題）', async () => {
    await saveAudience('CSRF_INVALID')
    await aud.waitText(SAVE_AGAIN)
    expect(aud.main()).toContain('請求編號')
    expect(aud.main()).toContain('REQ-CSRF_INVALID')
    aud.hasNot('沒有權限')
  })

  it('受眾：角色不對照原句', async () => {
    await saveAudience('FORBIDDEN')
    await aud.waitText('你的帳號沒有權限儲存這些條件。')
    aud.hasNot(SAVE_AGAIN)
  })

  async function saveField(code: string) {
    const api = reg.mockApi()
    const u = reg.user()
    await reg.openFields(u)
    await reg.press(u, await reg.row('member_tier'), /^修改/)
    const d = await reg.dialog()
    api.override = (c) => (c.method === 'PATCH' ? reg.problem(403, code) : null)
    await reg.press(u, d, '儲存')
    return d
  }

  it('欄位管理：換 token 重送仍失敗', async () => {
    const d = await saveField('CSRF_INVALID')
    await waitFor(() => expect(tight(reg.alerts(d))).toContain(SAVE_AGAIN))
    expect(reg.alerts(d)).toContain('請求編號')
    expect(reg.alerts(d)).toContain('REQ-CSRF_INVALID')
    expect(reg.alerts(d)).not.toContain('沒有權限')
  })

  it('欄位管理：角色不對照原句', async () => {
    const d = await saveField('FORBIDDEN')
    await waitFor(() => expect(reg.alerts(d)).toContain('你的帳號沒有權限執行這項操作。'))
    expect(tight(reg.alerts(d))).not.toContain(SAVE_AGAIN)
  })
})

// ---------- A9-4 ----------
describe('A9-4 型別不能改的說明', () => {
  it('在顯示名稱／型別那一列下面、選項與敏感等級上面；型別下拉指向它', async () => {
    const api = reg.mockApi()
    const u = reg.user()
    await reg.openFields(u)
    await reg.press(u, await reg.row('member_tier'), /^修改/)
    const d = await reg.dialog()
    const detail = reg.inUseDetail('高價值沉睡客戶')
    api.override = (c) => (c.method === 'PATCH' ? reg.problem(409, 'FIELD_IN_USE', detail) : null)
    await reg.press(u, d, '儲存')
    const message = await within(d).findByText(detail)
    const select = reg.typeSelect(d)
    const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(select, message), '在型別之後').toBe(true)
    expect(follows(message, reg.radio(d, '一般')), '在敏感等級之前').toBe(true)
    expect(follows(message, within(d).getByText('選項', { selector: 'label, legend' })), '在選項之前').toBe(true)
    // 佔滿對話框寬：不在「顯示名稱／型別」那一排裡
    let row: HTMLElement = select
    while (!row.contains(reg.textbox(d, /^顯示名稱/))) row = row.parentElement!
    expect(row.contains(message), '不在顯示名稱／型別那一排裡').toBe(false)
    expect(select.getAttribute('aria-invalid')).toBe('true')
    const described = (select.getAttribute('aria-describedby') ?? '').split(' ').map((id) => tight(document.getElementById(id)?.textContent)).join('')
    expect(described).toContain(tight(detail))
  })
})

// ---------- 其他待辦 ① ----------
describe('等待放行頁：共用的待處理數跟清單對不上', () => {
  it('重讀清單', async () => {
    const first = holds.hold()
    const later = holds.second()
    const now = [later, holds.zero()]
    let phase: 'before' | 'after' = 'before'
    let listReads = 0
    let releaseShared!: () => void
    const shared = new Promise<void>((r) => (releaseShared = r))
    const page = (items: unknown[]) => new Response(JSON.stringify({ items, next_cursor: null, open_count: items.length }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    const { api } = holds.openHolds({
      holds: [first],
      routes: {
        [`GET ${holds.HOLDS}`]: (c) => {
          // limit 是外框（導覽數字）那一支，沒有 limit 是清單
          if (new URLSearchParams(c.search).has('limit')) return phase === 'before' ? page([first]) : shared.then(() => page(now))
          if (phase === 'before') return page([first])
          listReads += 1
          return listReads === 1 ? page([]) : page(now)
        },
        [`POST ${holds.HOLDS}/${first.hold_id}/release`]: () => {
          phase = 'after'
          return new Response(JSON.stringify(holds.resolved('RELEASED', { hold_id: first.hold_id })), { status: 200, headers: { 'Content-Type': 'application/json' } })
        },
      },
    })
    await holds.openRelease(first)
    await holds.submitRelease()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.queryByRole('button', { name: holds.releaseLabel(first) })).toBeNull())
    expect(listReads).toBeGreaterThan(0)
    releaseShared()
    expect(await screen.findByRole('button', { name: holds.releaseLabel(later) })).toBeTruthy()
    expect(holds.posts(api)).toHaveLength(1)
  })
})
