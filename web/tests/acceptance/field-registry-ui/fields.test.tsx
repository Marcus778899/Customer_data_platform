// @vitest-environment jsdom
/** field-registry-ui：客戶欄位（驗收條件 1、2）。 */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  alerts, chip, dialog, headButton, inUseDetail, main, mockApi, noDialog, norm, openFields, pending, pendings, press, radio, reset,
  problem, row, rows, selected, statuses, tab, textbox, typeSelect, user,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

describe('清單與篩選', () => {
  it('待確認清單、頁籤待確認數、使用中與已停用清單的欄位資訊', async () => {
    mockApi()
    await openFields(user())
    await pending('last_store_visit')
    expect(main()).toContain('2 個新欄位等你確認')
    expect(norm(tab('客戶欄位').textContent)).toContain('2 待確認')
    expect(norm(tab('事件').textContent)).toMatch(/\d+ 待確認/)
    expect(rows('last_store_visit')).toHaveLength(0)

    const tier = norm((await row('member_tier')).textContent)
    for (const s of ['會員等級', '固定選項', '一般', '4 個受眾', '2 個旅程', '使用中']) expect(tier).toContain(s)
    const phone = norm((await row('phone')).textContent)
    for (const s of ['手機', '文字', '個資', '還沒用到']) expect(phone).toContain(s)
    expect((await row('id_card_no')).textContent).toContain('高度敏感')
    expect((await row('store_region')).textContent).toContain('待補名稱')
    expect((await row('store_code')).textContent).toContain('已停用')
    expect((await row('tmp_import_flag')).textContent).toContain('沒取過名稱')
    // 只列客戶屬性
    expect(rows('amount')).toHaveLength(0)
  })

  it('窄螢幕轉卡片用的表格標記：table.stack.fm-list 與每格的欄名', async () => {
    mockApi()
    await openFields(user())
    const r = await row('member_tier')
    expect(r.closest('table')!.matches('.stack.fm-list')).toBe(true)
    const labels = [...r.querySelectorAll('td[data-label]')].map((td) => td.getAttribute('data-label'))
    expect(labels).toEqual(expect.arrayContaining(['型別', '敏感等級', '用在', '狀態']))
  })

  it('全部／使用中／待補名稱／已停用', async () => {
    mockApi()
    const u = user()
    await openFields(u)
    await row('member_tier')
    expect(chip('全部').getAttribute('aria-pressed')).toBe('true')

    await u.click(chip('使用中'))
    await waitFor(() => expect(rows('store_code')).toHaveLength(0))
    expect(chip('使用中').getAttribute('aria-pressed')).toBe('true')
    expect(chip('全部').getAttribute('aria-pressed')).toBe('false')
    expect(rows('member_tier')).toHaveLength(1)
    expect(rows('tmp_import_flag')).toHaveLength(0)

    await u.click(chip('待補名稱'))
    await waitFor(() => expect(rows('member_tier')).toHaveLength(0))
    expect(rows('store_region')).toHaveLength(1)
    expect(rows('store_code')).toHaveLength(0)

    await u.click(chip('已停用'))
    await waitFor(() => expect(rows('store_code')).toHaveLength(1))
    expect(rows('tmp_import_flag')).toHaveLength(1)
    expect(rows('member_tier')).toHaveLength(0)
    expect(rows('store_region')).toHaveLength(0)

    await u.click(chip('全部'))
    await waitFor(() => expect(rows('member_tier')).toHaveLength(1))
    expect(rows('store_code')).toHaveLength(1)
  })
})

describe('確認、不使用', () => {
  it('確認並啟用：帶出推測型別與個資，PATCH 明寫名稱、型別、敏感等級，成功有提示並移到清單', async () => {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await press(u, await pending('last_store_visit'), /^確認並啟用/)
    const d = await dialog()
    expect(d.textContent).toContain('last_store_visit')
    expect(selected(typeSelect(d))).toBe('日期')
    expect([...typeSelect(d).options].map((o) => norm(o.textContent)).sort()).toEqual(
      ['文字', '數字', '日期', '日期與時間', '是或否', '固定選項', '多選清單'].sort(),
    )
    expect(radio(d, '個資').checked).toBe(true)
    await u.type(textbox(d, /^顯示名稱/), '最近到店日')
    await press(u, d, '啟用欄位')
    await noDialog()
    expect(api.writes()).toHaveLength(1)
    expect(api.writes()[0].method).toBe('PATCH')
    expect(api.writes()[0].path).toBe('/api/v1/fields/F-p-last_store_visit')
    expect(api.writes()[0].body).toMatchObject({ status: 'ACTIVE', display_name: '最近到店日', data_type: 'DATE', sensitivity: 'PII' })
    await waitFor(() => expect(statuses()).toContain('已啟用「最近到店日」'))
    await waitFor(() => expect(pendings('last_store_visit')).toHaveLength(0))
    expect((await row('last_store_visit')).textContent).toContain('使用中')
    await waitFor(() => expect(norm(tab('客戶欄位').textContent)).toContain('1 待確認'))
  })

  it('沒填名稱不能啟用', async () => {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await press(u, await pending('last_store_visit'), /^確認並啟用/)
    const d = await dialog()
    await u.type(textbox(d, /^顯示名稱/), '   ')
    await press(u, d, '啟用欄位')
    await waitFor(() => expect(alerts(d)).not.toBe(''))
    expect(screen.queryByRole('dialog')).not.toBeNull()
    expect(api.writes()).toHaveLength(0)
  })

  it('不使用：PATCH status=DISABLED，提示後出現在已停用', async () => {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await press(u, await pending('interest_tags'), /^不使用/)
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0].body).toMatchObject({ status: 'DISABLED' })
    await waitFor(() => expect(statuses()).toContain('不使用「interest_tags」'))
    expect((await row('interest_tags')).textContent).toContain('已停用')
    expect(pendings('interest_tags')).toHaveLength(0)
  })
})

describe('新增', () => {
  async function openNew() {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await row('member_tier')
    await u.click(headButton('新增欄位'))
    const d = await dialog()
    return { api, u, d }
  }
  const fill = async (u: ReturnType<typeof user>, d: HTMLElement, key: string, name: string) => {
    if (key) await u.type(textbox(d, /^欄位代碼/), key)
    if (name) await u.type(textbox(d, /^顯示名稱/), name)
  }

  it('敏感等級預選個資；POST 帶 PROFILE、代碼、名稱、型別，成功後出現在清單', async () => {
    const { api, u, d } = await openNew()
    expect(radio(d, '個資').checked).toBe(true)
    await fill(u, d, 'loyalty_points', '忠誠點數')
    await u.selectOptions(typeSelect(d), '數字')
    await u.click(radio(d, '內部'))
    await press(u, d, '新增並啟用')
    await noDialog()
    expect(api.writes()).toHaveLength(1)
    expect(api.writes()[0]).toMatchObject({
      method: 'POST', path: '/api/v1/fields',
      body: { scope: 'PROFILE', key: 'loyalty_points', display_name: '忠誠點數', data_type: 'NUMBER', sensitivity: 'INTERNAL' },
    })
    expect(api.writes()[0].body!.event_name ?? null).toBeNull()
    expect((await row('loyalty_points')).textContent).toContain('忠誠點數')
  })

  it.each(['Loyalty Points', '1st_visit', '_x', 'a-b', 'a'.repeat(101)])('代碼格式錯（%s）：欄位下方說明，不送出', async (key) => {
    const { api, u, d } = await openNew()
    fireEvent.change(textbox(d, /^欄位代碼/), { target: { value: key } })
    await u.type(textbox(d, /^顯示名稱/), '忠誠點數')
    await press(u, d, '新增並啟用')
    await waitFor(() => expect(alerts(d)).not.toBe(''))
    expect(textbox(d, /^欄位代碼/).getAttribute('aria-invalid')).toBe('true')
    expect(api.writes()).toHaveLength(0)
  })

  it('代碼剛好 100 字可以送出', async () => {
    const { api, u, d } = await openNew()
    fireEvent.change(textbox(d, /^欄位代碼/), { target: { value: 'a'.repeat(100) } })
    await u.type(textbox(d, /^顯示名稱/), '長代碼')
    await press(u, d, '新增並啟用')
    await noDialog()
    expect(api.writes()).toHaveLength(1)
  })

  it.each([
    ['使用中', 'member_tier', /已經有這個代碼.*會員等級/],
    ['待確認', 'last_store_visit', /等你確認/],
    ['已停用', 'store_code', /已停用/],
  ])('代碼已存在（%s）給對應的下一步', async (_, key, message) => {
    const { u, d } = await openNew()
    await fill(u, d, key, '另一個名稱')
    await press(u, d, '新增並啟用')
    await waitFor(() => expect(alerts(d)).toMatch(message))
    expect(textbox(d, /^欄位代碼/).value).toBe(key)
  })

  it('顯示名稱重複', async () => {
    const { u, d } = await openNew()
    await fill(u, d, 'another_tier', '會員等級')
    await press(u, d, '新增並啟用')
    await waitFor(() => expect(alerts(d)).toMatch(/「會員等級」.*名稱/))
    expect(textbox(d, /^顯示名稱/).value).toBe('會員等級')
  })

  it('固定選項：多一格「選項」，一行一個、去前後空白、略過空行', async () => {
    const { api, u, d } = await openNew()
    expect(within(d).queryByRole('textbox', { name: /^選項/ })).toBeNull()
    await fill(u, d, 'store_type', '門市類型')
    await u.selectOptions(typeSelect(d), '固定選項')
    fireEvent.change(textbox(d, /^選項/), { target: { value: '  直營 \n\n加盟\n   \n' } })
    await press(u, d, '新增並啟用')
    await noDialog()
    expect(api.writes()[0].body).toMatchObject({ data_type: 'ENUM', allowed_values: ['直營', '加盟'] })
  })

  it.each([
    ['沒填', ' \n \n', /選項/],
    ['重複（去空白後）', '直營\n加盟\n 直營 ', /直營.*重複/],
    ['超過 100 個', Array.from({ length: 101 }, (_, i) => `v${i}`).join('\n'), /100/],
    ['單一選項超過 200 字', 'x'.repeat(201), /200/],
  ])('固定選項%s：選項下方說明，不送出', async (_, value, message) => {
    const { api, u, d } = await openNew()
    await fill(u, d, 'store_type', '門市類型')
    await u.selectOptions(typeSelect(d), '固定選項')
    fireEvent.change(textbox(d, /^選項/), { target: { value } })
    await press(u, d, '新增並啟用')
    await waitFor(() => expect(alerts(d)).toMatch(message))
    expect(api.writes()).toHaveLength(0)
  })

  it('剛好 100 個、各 200 字內可以送出', async () => {
    const { api, u, d } = await openNew()
    await fill(u, d, 'store_type', '門市類型')
    await u.selectOptions(typeSelect(d), '固定選項')
    const values = ['x'.repeat(200), ...Array.from({ length: 99 }, (_, i) => `v${i}`)]
    fireEvent.change(textbox(d, /^選項/), { target: { value: values.join('\n') } })
    await press(u, d, '新增並啟用')
    await noDialog()
    expect(api.writes()[0].body!.allowed_values).toEqual(values)
  })

  it('取消不送出', async () => {
    const { api, u, d } = await openNew()
    await press(u, d, '取消')
    await noDialog()
    expect(api.writes()).toHaveLength(0)
  })
})

describe('修改', () => {
  async function openEdit(code: string) {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await press(u, await row(code), /^修改/)
    const d = await dialog()
    return { api, u, d }
  }

  it('帶出現值、代碼不能改；PATCH 送修改後的內容且不帶 status', async () => {
    const { api, u, d } = await openEdit('member_tier')
    expect(d.textContent).toContain('member_tier')
    expect(within(d).queryByRole('textbox', { name: /代碼/ })).toBeNull()
    expect(textbox(d, /^顯示名稱/).value).toBe('會員等級')
    expect(selected(typeSelect(d))).toBe('固定選項')
    expect(textbox(d, /^選項/).value).toBe('銀卡\n金卡')
    expect(radio(d, '一般').checked).toBe(true)
    await u.clear(textbox(d, /^顯示名稱/))
    await u.type(textbox(d, /^顯示名稱/), '會員級別')
    fireEvent.change(textbox(d, /^選項/), { target: { value: '銀卡\n金卡\n黑卡' } })
    await u.type(textbox(d, /^說明/), '年度結算')
    await press(u, d, '儲存')
    await noDialog()
    expect(api.writes()).toHaveLength(1)
    expect(api.writes()[0].path).toBe('/api/v1/fields/F-p-member_tier')
    expect(api.writes()[0].body).toMatchObject({ display_name: '會員級別', allowed_values: ['銀卡', '金卡', '黑卡'], description: '年度結算' })
    expect(api.writes()[0].body).not.toHaveProperty('status')
    await waitFor(() => expect(rows('member_tier')[0].textContent).toContain('會員級別'))
  })

  it('使用中不能改型別：型別下方列出受眾名稱，對話框留著', async () => {
    const { api, u, d } = await openEdit('member_tier')
    api.override = (c) => (c.method === 'PATCH' ? problem(409, 'FIELD_IN_USE', inUseDetail('高價值沉睡客戶', 'VIP 名單')) : null)
    await u.selectOptions(typeSelect(d), '文字')
    await press(u, d, '儲存')
    await waitFor(() => expect(alerts(d)).toContain('高價值沉睡客戶'))
    expect(alerts(d)).toContain('VIP 名單')
    // 回歸：detail 已是整句，原樣顯示，前端不可再加一次前綴
    expect(alerts(d)).toContain(inUseDetail('高價值沉睡客戶', 'VIP 名單'))
    expect(alerts(d).match(/不能改型別/g)).toHaveLength(1)
    expect(selected(typeSelect(d))).toBe('文字')
  })

  it('改名撞到別的使用中欄位', async () => {
    const { u, d } = await openEdit('phone')
    await u.clear(textbox(d, /^顯示名稱/))
    await u.type(textbox(d, /^顯示名稱/), '會員等級')
    await press(u, d, '儲存')
    await waitFor(() => expect(alerts(d)).toMatch(/「會員等級」.*名稱/))
  })

  it.each([
    [500, 'INTERNAL_ERROR'],
    [400, 'VALIDATION_FAILED'],
    [404, 'FIELD_NOT_FOUND'],
  ])('其他失敗（%i %s）：對話框與內容留著，可重試', async (status, code) => {
    const { api, u, d } = await openEdit('phone')
    api.override = (c) => (c.method === 'PATCH' ? problem(status, code) : null)
    await u.clear(textbox(d, /^顯示名稱/))
    await u.type(textbox(d, /^顯示名稱/), '行動電話')
    await press(u, d, '儲存')
    await waitFor(() => expect(alerts(d)).not.toBe(''))
    expect(textbox(d, /^顯示名稱/).value).toBe('行動電話')
    api.override = () => null
    await press(u, d, /重試/)
    await noDialog()
    expect(api.writes()).toHaveLength(2)
  })

  it('待補名稱的欄位儲存一次後不再標示', async () => {
    const { u, d } = await openEdit('store_region')
    await u.clear(textbox(d, /^顯示名稱/))
    await u.type(textbox(d, /^顯示名稱/), '門市區域')
    await press(u, d, '儲存')
    await noDialog()
    await waitFor(() => expect(rows('store_region')[0].textContent).toContain('門市區域'))
    expect(rows('store_region')[0].textContent).not.toContain('待補名稱')
  })
})

describe('停用與再啟用', () => {
  it('停用先確認（寫出在用的受眾數），取消不送；確認後 PATCH status=DISABLED', async () => {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await press(u, await row('member_tier'), /^停用/)
    let d = await dialog()
    expect(d.textContent).toContain('停用「會員等級」')
    expect(norm(d.textContent)).toContain('4 個受眾')
    await press(u, d, '取消')
    await noDialog()
    expect(api.writes()).toHaveLength(0)

    await press(u, await row('member_tier'), /^停用/)
    d = await dialog()
    await press(u, d, '停用欄位')
    await noDialog()
    expect(api.writes()).toHaveLength(1)
    expect(api.writes()[0].body).toMatchObject({ status: 'DISABLED' })
    await waitFor(() => expect(rows('member_tier')[0].textContent).toContain('已停用'))
  })

  it('取過名稱的按「啟用」直接送', async () => {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await press(u, await row('store_code'), /^啟用/)
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0].body).toMatchObject({ status: 'ACTIVE' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(rows('store_code')[0].textContent).toContain('使用中'))
    await waitFor(() => expect(statuses()).toContain('已啟用「門市代碼」'))
  })

  it('沒取過名稱的一定先開對話框：填名稱並確認型別、敏感等級', async () => {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await press(u, await row('tmp_import_flag'), /^確認並啟用/)
    const d = await dialog()
    expect(api.writes()).toHaveLength(0)
    expect(textbox(d, /^顯示名稱/).value).toBe('')
    await press(u, d, '啟用欄位')
    await waitFor(() => expect(alerts(d)).not.toBe(''))
    expect(api.writes()).toHaveLength(0)
    await u.type(textbox(d, /^顯示名稱/), '匯入批次')
    await press(u, d, '啟用欄位')
    await noDialog()
    expect(api.writes()[0].body).toMatchObject({ status: 'ACTIVE', display_name: '匯入批次', data_type: 'STRING', sensitivity: 'PII' })
  })

  it('啟用時名稱已被用走：同一對話框改名', async () => {
    const api = mockApi()
    api.fields.find((f) => f.key === 'phone')!.display_name = '門市代碼'
    const u = user()
    await openFields(u)
    await press(u, await row('store_code'), /^啟用/)
    const d = await dialog()
    await waitFor(() => expect(alerts(d)).toContain('門市代碼'))
    await u.clear(textbox(d, /^顯示名稱/))
    await u.type(textbox(d, /^顯示名稱/), '舊門市代碼')
    await press(u, d, '啟用欄位')
    await noDialog()
    expect(api.writes().at(-1)!.body).toMatchObject({ status: 'ACTIVE', display_name: '舊門市代碼' })
  })
})
