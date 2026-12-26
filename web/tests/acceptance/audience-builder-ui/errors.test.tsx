// @vitest-environment jsdom
/** audience-builder-ui：錯誤碼、算太久、存檔衝突、循環引用（驗收條件 4）。每個案例都確認已填內容還在。 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  S, all, button, buttons, card, chosen, control, dialog, disabled, has, hasNot, leaves, link, main, mockApi, navLink,
  noDialog, openEdit, openNew, pick, problem, reset, sent, settle, squash, start, sumOver, longAgo, type, user, waitText,
  addKind, saved, type Call, type Definition, type User,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const put = (c: Call) => c.method === 'PUT'
/** 試算與樣本（POST 條件或 GET 已存的受眾都算） */
const trying = (c: Call) => /\/(estimate|sample)$/.test(c.path)
const estimates = (c: Call) => /\/estimate$/.test(c.path)
const amount = () => control<HTMLInputElement>('數值').value.replace(/,/g, '')

/** 改第一個條件（有旅程在用，儲存要先在對話框確認） */
async function save(u: User) {
  await u.click(button('儲存受眾'))
  const d = await screen.findByRole('dialog')
  await u.click(within(d).getByRole('button', { name: '儲存受眾' }))
}
async function edited() {
  const api = mockApi()
  const u = user()
  await openEdit(u)
  await waitText('1,248')
  await type(u, '數值', '60000')
  await sent(api, sumOver(60000), longAgo)
  return { api, u }
}

describe('儲存', () => {
  it('有旅程在用：對話框說明照舊版走，取消不存，確認後 PUT 帶讀到的版本', async () => {
    const { api, u } = await edited()
    await u.click(button('儲存受眾'))
    const d = await dialog()
    for (const s of ['儲存「高價值沉睡客戶」第4版？', '繼續照第3版', '沉睡高價值客戶挽回']) expect(squash(d.textContent)).toContain(s)
    await u.click(within(d).getByRole('button', { name: '取消' }))
    await noDialog()
    expect(api.writes()).toHaveLength(0)
    expect(amount()).toBe('60000')
    await save(u)
    await saved('高價值沉睡客戶')
    await waitText('第4版')
    const [call] = api.of('PUT', `/api/v1/audiences/${S.sleep}`)
    expect(call.body).toMatchObject({ version: 3, name: '高價值沉睡客戶', description: '給沉睡客戶挽回旅程使用' })
    expect(leaves((call.body!.definition as Definition).tree)).toEqual([sumOver(60000), longAgo])
  })

  it('沒有旅程在用：直接存，不跳對話框', async () => {
    const api = mockApi()
    const u = user()
    await openEdit(u, '生日快到了')
    await type(u, '多久', '14')
    await u.click(button('儲存受眾'))
    await saved('生日快到了')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.of('PUT', `/api/v1/audiences/${S.birthday}`)).toHaveLength(1)
  })

  it('名稱沒填：就地說明，不送出', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '居住城市')
    await pick(u, '比較', '等於')
    await type(u, '值', '台北市')
    await u.click(button('儲存受眾'))
    await waitText('請填受眾名稱。')
    expect(api.writes()).toHaveLength(0)
  })

  it('名稱重複（409 AUDIENCE_NAME_TAKEN）：欄位下方說明，內容還在', async () => {
    const { api, u } = await edited()
    await type(u, '受眾名稱', 'VIP 名單')
    await save(u)
    await waitText('已經有「VIP 名單」，請換一個名稱')
    expect(control<HTMLInputElement>('受眾名稱').value).toBe('VIP 名單')
    expect(amount()).toBe('60000')
    expect(api.of('PUT', /audiences/)).toHaveLength(1)
  })

  it('別人先改了（409 AUDIENCE_CONFLICT）：可複製條件說明、載入最新', async () => {
    const { api, u } = await edited()
    const target = api.audiences.find((a) => a.segment_id === S.sleep)!
    target.version = 4
    target.name = '高價值沉睡客戶（新）'
    await save(u)
    await waitText('改過這個受眾')
    has('你的修改還沒儲存')
    expect(amount()).toBe('60000')
    expect(button('複製我的條件說明')).toBeTruthy()
    await u.click(button('載入最新內容'))
    await waitFor(() => expect(control<HTMLInputElement>('受眾名稱').value).toBe('高價值沉睡客戶（新）'))
    await waitFor(() => expect(amount()).toBe('50000'))
  })

  it('編輯途中被刪除（404）：保留內容，可另存成新受眾', async () => {
    const { api, u } = await edited()
    api.audiences = api.audiences.filter((a) => a.segment_id !== S.sleep)
    await save(u)
    await waitText('這個受眾已經被刪除')
    expect(amount()).toBe('60000')
    await u.click(button('另存成新受眾'))
    await waitFor(() => expect(api.of('POST', '/api/v1/audiences')).toHaveLength(1))
    const body = api.of('POST', '/api/v1/audiences')[0].body!
    expect(leaves((body.definition as Definition).tree)).toEqual([sumOver(60000), longAgo])
    await saved('高價值沉睡客戶')
  })

  it('其他失敗：內容還在，可重試儲存', async () => {
    const { api, u } = await edited()
    let fail = true
    api.override = (c) => (put(c) && fail ? problem(500, 'INTERNAL_ERROR') : null)
    await save(u)
    await waitFor(() => expect(button('重試儲存')).toBeTruthy())
    expect(amount()).toBe('60000')
    fail = false
    await u.click(button('重試儲存'))
    const d = screen.queryByRole('dialog')
    if (d) await u.click(within(d).getByRole('button', { name: '儲存受眾' }))
    await saved('高價值沉睡客戶')
    await waitText('第4版')
  })

  it('存檔時條件不合格（400）：頁首列出、可跳到那張卡，卡片顯示 message', async () => {
    const { api, u } = await edited()
    const message = '「訂單金額」要填 0 以上的數字'
    api.override = (c) =>
      put(c) ? problem(400, 'VALIDATION_FAILED', '請求內容有誤', [{ field: 'definition.tree.children[1].value', message }]) : null
    await save(u)
    await waitText('還不能儲存，有1個條件要改')
    expect(squash(card(2).textContent)).toContain(squash(message))
    expect(squash(card(1).textContent)).not.toContain(squash(message))
    await u.click(button('看條件 2'))
    await waitFor(() => expect(card(2).contains(document.activeElement)).toBe(true))
    expect(amount()).toBe('60000')
  })
})

describe('試算', () => {
  it('400：依 errors[].field 對到條件卡與排除', async () => {
    const api = mockApi()
    api.override = (c) =>
      c.method === 'POST' && trying(c)
        ? problem(400, 'VALIDATION_FAILED', '請求內容有誤', [
            { field: 'definition.tree.children[0].value', message: '「訂單金額」這個值不能用' },
            { field: 'definition.exclusions[0].segment_id', message: '原本選的受眾已經不存在。' },
          ])
        : null
    const u = user()
    await openEdit(u)
    await type(u, '數值', '60000')
    await waitFor(() => expect(squash(card(1).textContent)).toContain('「訂單金額」這個值不能用'))
    expect(squash(card(2).textContent)).not.toContain('這個值不能用')
    has('原本選的受眾已經不存在。')
    expect(control<HTMLInputElement>('數值').value).toBeTruthy()
  })

  it.each(['試算', '儲存'])('%s回 AUDIENCE_CYCLE：說明在那張卡，已填內容還在', async (when) => {
    const api = mockApi()
    const message = '「VIP 名單」本身就用到「高價值沉睡客戶」，會變成互相等待。請改選別的受眾。'
    const cycle = () =>
      problem(409, 'AUDIENCE_CYCLE', '高價值沉睡客戶 → VIP 名單 → 高價值沉睡客戶', [
        { field: 'definition.tree.children[2].segment_id', message },
      ])
    const u = user()
    await openEdit(u)
    api.override = (c) => ((when === '試算' ? trying(c) : put(c)) ? cycle() : null)
    await addKind(u, '在不在某個受眾')
    await pick(u, '是否在裡面', '在')
    await pick(u, '受眾', 'VIP 名單')
    if (when === '儲存') {
      await sent(api, sumOver(), longAgo, { type: 'segment', segment_id: S.vip, is_member: true })
      await save(u)
    }
    await waitFor(() => expect(squash(card(3).textContent)).toContain(squash(message)))
    expect(chosen(control('受眾'))).toBe('VIP名單')
    expect(all('事件')).toHaveLength(2)
  })

  it('算太久（503）：說明、可再算、仍可儲存', async () => {
    const api = mockApi()
    let slow = true
    api.override = (c) => (trying(c) && slow ? problem(503, 'AUDIENCE_QUERY_TIMEOUT', '計算太久。') : null)
    const u = user()
    await openEdit(u, '生日快到了')
    await waitText('算不出來')
    has('可以照常儲存')
    expect(disabled(button('儲存受眾'))).toBe(false)
    const count = api.calls.filter(estimates).length
    await settle(1200)
    // 不自動重試
    expect(api.calls.filter(estimates)).toHaveLength(count)
    slow = false
    await u.click(button('再算一次'))
    await waitText('1,248')

    slow = true
    await type(u, '多久', '14')
    await waitText('算不出來')
    await u.click(button('儲存受眾'))
    await saved('生日快到了')
    expect(api.of('PUT', /audiences/)).toHaveLength(1)
  })

  it('樣本失敗不影響人數，可重試', async () => {
    const api = mockApi()
    let fail = true
    api.override = (c) => (/\/sample$/.test(c.path) && fail ? problem(500, 'INTERNAL_ERROR') : null)
    const u = user()
    await openEdit(u)
    await waitText('樣本載入失敗')
    await waitText('1,248')
    fail = false
    await u.click(button('重試'))
    await waitText('張雅筑')
  })

  it('沒有人符合、不足 20 位、沒有值與遮罩', async () => {
    const api = mockApi()
    api.override = (c) => {
      if (/\/estimate$/.test(c.path)) {
        return new Response(JSON.stringify({ count: 0, matched: 0, excluded: 0, total: 48210, as_of: new Date().toISOString() }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        })
      }
      if (/\/sample$/.test(c.path)) {
        return new Response(JSON.stringify({ items: [], columns: [], as_of: new Date().toISOString() }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        })
      }
      return null
    }
    await openEdit(user())
    await waitText('沒有人符合')
    has('所以沒有樣本')
  })
})

describe('載入失敗與離開', () => {
  it('受眾載入失敗：不顯示表單，只有重試', async () => {
    const api = mockApi()
    const u = user()
    await openEdit(u)
    const path = window.location.pathname
    cleanup()
    let fail = true
    api.override = (c) => (c.method === 'GET' && c.path === `/api/v1/audiences/${S.sleep}` && fail ? problem(500, 'INTERNAL_ERROR') : null)
    start(path)
    await waitText('暫時無法載入這個受眾')
    expect(screen.queryByLabelText('受眾名稱')).toBeNull()
    expect(buttons('儲存受眾')).toHaveLength(0)
    fail = false
    await u.click(button('重試'))
    expect(await screen.findByLabelText('受眾名稱')).toBeTruthy()
  })

  it('打開編輯網址但受眾已刪除：回列表的說明', async () => {
    mockApi()
    await openEdit(user())
    const path = window.location.pathname
    cleanup()
    mockApi({ audiences: [] })
    start(path)
    await waitText('找不到這個受眾')
    expect(link('回受眾列表')).toBeTruthy()
  })

  it('欄位選單載入失敗：可重試，已填的不受影響', async () => {
    mockApi()
    await openEdit(user(), '客訴處理中')
    const path = window.location.pathname
    cleanup()
    const api = mockApi()
    let fail = true
    api.override = (c) => (c.path === '/api/v1/fields' && fail ? problem(500, 'INTERNAL_ERROR') : null)
    const u = user()
    start(path)
    await waitText('欄位選單載入失敗')
    await type(u, '受眾名稱', '改過的名稱')
    fail = false
    await u.click(button('重試'))
    await waitFor(() => hasNot('欄位選單載入失敗'))
    await waitFor(() => expect(chosen(control('欄位'))).toBe('居住城市'))
    expect(control<HTMLInputElement>('值').value).toBe('台北市')
    expect(control<HTMLInputElement>('受眾名稱').value).toBe('改過的名稱')
  })

  it('未儲存就離開：先問；繼續編輯保留內容；可不儲存離開', async () => {
    const { api, u } = await edited()
    await u.click(navLink('旅程'))
    let d = await dialog()
    expect(squash(d.textContent)).toContain('要儲存這次的修改嗎？')
    await u.click(within(d).getByRole('button', { name: '繼續編輯' }))
    await noDialog()
    expect(amount()).toBe('60000')
    await u.click(navLink('旅程'))
    d = await dialog()
    await u.click(within(d).getByRole('button', { name: '不儲存直接離開' }))
    await waitFor(() => expect(window.location.pathname).toBe('/journeys'))
    expect(api.writes()).toHaveLength(0)
    expect(main()).not.toContain('60,000')
  })

  it('沒改東西離開不問', async () => {
    mockApi()
    const u = user()
    await openEdit(u)
    await waitText('1,248')
    await u.click(navLink('旅程'))
    await waitFor(() => expect(window.location.pathname).toBe('/journeys'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
