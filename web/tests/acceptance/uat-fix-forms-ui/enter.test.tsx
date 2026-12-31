// @vitest-environment jsdom
/**
 * F-2 欄位管理四個對話框按 Enter、紅字照改哪格清哪格；F-12 高度敏感的說明。
 * docs/ui/uat-fix-v0.5.0.md 1.5、2.2。假後端沿用 field-registry-ui 的 fixtures（依 docs/contracts/fields.md）。
 */
import { cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  dialog, field, headButton, inUseDetail, mockApi, noDialog, openEvents, openFields, pending, press, problem, radio, reset, row,
  seedFields, textbox, typeSelect, user, type Api,
} from '../field-registry-ui/fixtures'

afterEach(() => {
  cleanup()
  reset()
})

type User = ReturnType<typeof user>
const hang = () => new Promise<Response>(() => {})
const settle = () => new Promise((r) => setTimeout(r, 100))
const button = (d: HTMLElement, name: string) => within(d).getByRole('button', { name })

/** 回傳 false = 這次按鍵有被 preventDefault */
const enter = (el: Element, init: KeyboardEventInit & { keyCode?: number } = {}) => {
  const e = createEvent.keyDown(el, { key: 'Enter', code: 'Enter', keyCode: 13, ...init })
  // 先確認造出來的事件真的是要測的那一種
  expect(e).toMatchObject({ key: 'Enter', keyCode: init.keyCode ?? 13, isComposing: init.isComposing ?? false, repeat: init.repeat ?? false })
  return fireEvent(el, e)
}

interface Case {
  name: string
  /** 開到對話框、內容填到按主要按鈕就會送出 */
  open: (u: User, api: Api) => Promise<HTMLElement>
  api?: () => Api
  /** 對話框裡要拿來按 Enter 的單行文字格 */
  inputs: RegExp[]
  primary: string
}

const renameApi = () =>
  mockApi({ fields: [...seedFields(), field('store_code_new', { display_name: '門市代碼' })] })

const CASES: Case[] = [
  {
    name: '欄位：新增',
    open: async (u) => {
      await openFields(u)
      await row('member_tier')
      await u.click(headButton('新增欄位'))
      const d = await dialog()
      await u.type(textbox(d, /^欄位代碼/), 'loyalty_points')
      await u.type(textbox(d, /^顯示名稱/), '紅利點數')
      return d
    },
    inputs: [/^欄位代碼/, /^顯示名稱/],
    primary: '新增並啟用',
  },
  {
    name: '欄位：修改',
    open: async (u) => {
      await openFields(u)
      await press(u, await row('member_tier'), '修改會員等級')
      return dialog()
    },
    inputs: [/^顯示名稱/, /^說明/],
    primary: '儲存',
  },
  {
    name: '欄位：確認並啟用',
    open: async (u) => {
      await openFields(u)
      await press(u, await pending('last_store_visit'), /^確認並啟用/)
      const d = await dialog()
      await u.type(textbox(d, /^顯示名稱/), '最近到店日')
      return d
    },
    inputs: [/^顯示名稱/, /^說明/],
    primary: '啟用欄位',
  },
  {
    name: '事件：新增',
    open: async (u) => {
      await openEvents(u)
      await u.click(headButton('新增事件'))
      const d = await dialog()
      await u.type(textbox(d, /^事件代碼/), 'refund_done')
      await u.type(textbox(d, /^顯示名稱/), '完成退款')
      return d
    },
    inputs: [/^事件代碼/, /^顯示名稱/, /^說明/],
    primary: '新增並啟用',
  },
  {
    name: '事件：修改',
    open: async (u) => {
      await openEvents(u)
      await press(u, await row('order_completed'), '修改完成訂單')
      return dialog()
    },
    inputs: [/^顯示名稱/, /^說明/],
    primary: '儲存',
  },
  {
    name: '確認事件並啟用',
    open: async (u) => {
      await openEvents(u)
      await press(u, await pending('return_requested'), /^確認並啟用/)
      const d = await dialog()
      await u.type(textbox(d, /^顯示名稱/), '申請退貨')
      return d
    },
    inputs: [/^顯示名稱/, /^refund_amount 的顯示名稱/],
    primary: '啟用事件',
  },
  {
    name: '啟用時取名',
    api: renameApi,
    open: async (u) => {
      await openFields(u)
      await row('store_code_new')
      const disabled = (await screen.findAllByRole('row')).find((r) => r.textContent!.includes('已停用') && r.textContent!.includes('門市代碼'))!
      await press(u, disabled, '啟用門市代碼')
      const d = await screen.findByRole('dialog', { name: '啟用「門市代碼」' })
      await u.clear(textbox(d, /^顯示名稱/))
      await u.type(textbox(d, /^顯示名稱/), '舊門市代碼')
      return d
    },
    inputs: [/^顯示名稱/],
    primary: '啟用欄位',
  },
]

async function opened(c: Case) {
  const api = (c.api ?? mockApi)()
  const u = user()
  const d = await c.open(u, api)
  const before = api.writes().length
  return { api, u, d, sent: () => api.writes().slice(before) }
}

describe.each(CASES)('$name：按 Enter', (c) => {
  it.each(c.inputs.map((name) => ({ name })))('在單行文字格 $name 等於按主要按鈕，只送一次', async ({ name }) => {
    const { d, sent } = await opened(c)
    expect(button(d, c.primary)).toBeTruthy()
    const input = textbox(d, name)
    expect(input.type).toBe('text')
    expect(enter(input)).toBe(false)
    await waitFor(() => expect(sent().length).toBeGreaterThan(0))
    await noDialog()
    // 確認事件會連屬性一起送，沒填名稱的屬性不送
    expect(sent()).toHaveLength(1)
  })

  it.each([
    ['選字中（isComposing）', { isComposing: true }],
    ['選字中（keyCode 229）', { keyCode: 229 }],
    ['長按（repeat）', { repeat: true }],
  ])('%s：不送出', async (_name, init) => {
    const { d, sent } = await opened(c)
    enter(textbox(d, c.inputs[0]), init)
    await settle()
    expect(sent()).toEqual([])
    expect(screen.getByRole('dialog')).toBe(d)
  })

  it('連按兩次（畫面還沒更新完）：只送一次', async () => {
    const { api, d, sent } = await opened(c)
    api.override = (x) => (x.method === 'GET' ? null : hang())
    const input = textbox(d, c.inputs[0])
    const press2 = () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    // 不包 act：兩次之間只讓出一個 microtask，跟瀏覽器兩個事件之間一樣
    press2()
    await Promise.resolve()
    press2()
    await settle()
    expect(sent()).toHaveLength(1)
  })

  it.each([
    ['按了主要按鈕之後', async (d: HTMLElement, u: User) => u.click(button(d, c.primary))],
    ['按了 Enter 之後', async (d: HTMLElement) => void enter(textbox(d, c.inputs[0]))],
  ])('送出中%s再按 Enter：不重複送', async (_name, first) => {
    const { api, u, d, sent } = await opened(c)
    api.override = (x) => (x.method === 'GET' ? null : hang())
    await first(d, u)
    await waitFor(() => expect(sent()).toHaveLength(1))
    await within(d).findByRole('button', { name: '處理中…' })
    enter(textbox(d, c.inputs[0]))
    await settle()
    expect(sent()).toHaveLength(1)
  })

  it('焦點在取消鈕、下拉、單選、勾選、多行格：照瀏覽器原本的，不送出也不攔', async () => {
    const { d, sent } = await opened(c)
    const others = [
      button(d, '取消'),
      ...d.querySelectorAll('select, textarea, input[type="radio"], input[type="checkbox"]'),
    ]
    for (const el of others) expect(enter(el), el.outerHTML.slice(0, 80)).toBe(true)
    await settle()
    expect(sent()).toEqual([])
  })
})

it('多行的「選項」按 Enter 是換行，不送出', async () => {
  const api = mockApi()
  const u = user()
  await openFields(u)
  await press(u, await row('member_tier'), '修改會員等級')
  const d = await dialog()
  const options = textbox(d, /^選項/)
  await u.type(options, '{Enter}白金卡')
  await settle()
  expect(options.value).toBe('銀卡\n金卡\n白金卡')
  expect(api.writes()).toEqual([])
})

it('內容沒填好時按 Enter：跟按主要按鈕一樣出紅字', async () => {
  const api = mockApi()
  const u = user()
  await openFields(u)
  await row('member_tier')
  await u.click(headButton('新增欄位'))
  const d = await dialog()
  await u.type(textbox(d, /^欄位代碼/), 'abc{Enter}')
  await waitFor(() => expect(d.textContent).toContain('請填顯示名稱。'))
  expect(api.writes()).toEqual([])
})

// ---------- 紅字 ----------
const CODE = '只能用小寫英文、數字和底線，開頭要是英文。'
const NAME = '請填顯示名稱。'
const OPTIONS = '至少要填一個選項。'
const FORM = '沒有儲存成功，你填的內容還在。請再試一次。'
const says = (d: HTMLElement, ...texts: string[]) => () => {
  for (const t of texts) expect(d.textContent).toContain(t)
}
const gone = (d: HTMLElement, text: string) => expect(d.textContent).not.toContain(text)

describe('改了哪一格，哪一格的紅字就消失', () => {
  it('新增欄位：代碼、名稱、選項各清各的', async () => {
    mockApi()
    const u = user()
    await openFields(u)
    await row('member_tier')
    await u.click(headButton('新增欄位'))
    const d = await dialog()
    await u.selectOptions(typeSelect(d), '固定選項')
    await u.click(button(d, '新增並啟用'))
    await waitFor(says(d, CODE, NAME, OPTIONS))
    await u.type(textbox(d, /^欄位代碼/), 'a')
    gone(d, CODE)
    says(d, NAME, OPTIONS)()
    await u.type(textbox(d, /^顯示名稱/), '名')
    gone(d, NAME)
    says(d, OPTIONS)()
    await u.type(textbox(d, /^選項/), '甲')
    gone(d, OPTIONS)
  })

  it('修改欄位：型別的紅字改了型別就消失，整張表單的錯誤留到下一次送出', async () => {
    const api = mockApi()
    const u = user()
    await openFields(u)
    await press(u, await row('member_tier'), '修改會員等級')
    const d = await dialog()
    api.override = (c) => (c.method === 'PATCH' ? problem(409, 'FIELD_IN_USE', inUseDetail('VIP')) : null)
    await u.selectOptions(typeSelect(d), '文字')
    await u.click(button(d, '儲存'))
    await waitFor(says(d, inUseDetail('VIP')))
    await u.type(textbox(d, /^顯示名稱/), '新')
    says(d, inUseDetail('VIP'))()
    await u.selectOptions(typeSelect(d), '固定選項')
    gone(d, inUseDetail('VIP'))

    api.override = (c) => (c.method === 'PATCH' ? problem(500, 'INTERNAL_ERROR') : null)
    await u.click(button(d, '儲存'))
    await waitFor(says(d, FORM))
    await u.type(textbox(d, /^顯示名稱/), '名')
    await u.type(textbox(d, /^說明/), '備註')
    await u.selectOptions(typeSelect(d), '文字')
    says(d, FORM)()
  })

  it('新增事件：代碼、名稱各清各的', async () => {
    mockApi()
    const u = user()
    await openEvents(u)
    await u.click(headButton('新增事件'))
    const d = await dialog()
    await u.click(button(d, '新增並啟用'))
    await waitFor(says(d, CODE, NAME))
    await u.type(textbox(d, /^顯示名稱/), '名')
    gone(d, NAME)
    says(d, CODE)()
    await u.type(textbox(d, /^事件代碼/), 'a')
    gone(d, CODE)
  })

  it('確認事件：事件名稱、各列名稱、各列選項各清各的', async () => {
    const api = mockApi()
    const u = user()
    await openEvents(u)
    await press(u, await pending('return_requested'), /^確認並啟用/)
    const d = await dialog()
    const rowName = (key: string) => textbox(d, new RegExp(`^${key} 的顯示名稱`))
    await u.selectOptions(within(d).getByRole('combobox', { name: 'refund_amount 的型別' }), '固定選項')
    await u.selectOptions(within(d).getByRole('combobox', { name: 'reason 的型別' }), '固定選項')
    await u.type(rowName('refund_amount'), '退款金額')
    await u.type(rowName('reason'), '原因')
    await u.click(button(d, '啟用事件'))
    const count = (text: string) => d.textContent!.split(text).length - 1
    await waitFor(() => expect([count(NAME), count(OPTIONS)]).toEqual([1, 2]))
    await u.type(textbox(d, /「退款金額」的選項/), '甲')
    expect([count(NAME), count(OPTIONS)]).toEqual([1, 1])
    await u.type(textbox(d, /^顯示名稱/), '申請退貨')
    expect([count(NAME), count(OPTIONS)]).toEqual([0, 1])
    await u.type(textbox(d, /「原因」的選項/), '乙')
    expect(count(OPTIONS)).toBe(0)

    // 屬性名稱被後端擋下的紅字：改那一列才消失
    api.override = (c) => (c.method === 'PATCH' && c.path.startsWith('/api/v1/fields/') ? problem(409, 'DISPLAY_NAME_TAKEN') : null)
    await u.click(button(d, '啟用事件'))
    const TAKEN = '已經有屬性叫'
    await waitFor(() => expect(count(TAKEN)).toBe(2))
    await u.type(rowName('refund_amount'), '2')
    expect(count(TAKEN)).toBe(1)
    expect(d.textContent).toContain('已經有屬性叫「原因」')
  })

  it('啟用時取名：名稱被用走的紅字，改名稱就消失', async () => {
    const c = CASES.find((x) => x.name === '啟用時取名')!
    renameApi()
    const u = user()
    await openFields(u)
    await row('store_code_new')
    const disabled = screen.getAllByRole('row').find((r) => r.textContent!.includes('已停用') && r.textContent!.includes('門市代碼'))!
    await press(u, disabled, '啟用門市代碼')
    const d = await screen.findByRole('dialog', { name: '啟用「門市代碼」' })
    const TAKEN = '停用期間，已經有別的欄位叫「門市代碼」'
    expect(d.textContent).toContain(TAKEN)
    await u.type(textbox(d, c.inputs[0]), '2')
    gone(d, TAKEN)
  })
})

describe('F-12 高度敏感的說明', () => {
  const HELP = '只有管理員能用在條件裡，樣本不顯示，也不能匯出。例：身分證字號、健康資料'

  it.each([
    ['新增', async (u: User) => u.click(headButton('新增欄位'))],
    ['修改', async (u: User) => press(u, await row('member_tier'), '修改會員等級')],
    ['確認並啟用', async (u: User) => press(u, await pending('last_store_visit'), /^確認並啟用/)],
  ])('%s', async (_name, open) => {
    mockApi()
    const u = user()
    await openFields(u)
    await row('member_tier')
    await open(u)
    const d = await dialog()
    expect(radio(d, '高度敏感').closest('label')!.querySelector('small')!.textContent).toBe(HELP)
  })
})
