// @vitest-environment jsdom
/**
 * audience-builder-ui 回歸：高度敏感欄位在「哪個數字／哪個屬性／哪個日期」也要鎖（驗收條件 5、fields.md §3），
 * 停用欄位在彙總、期間錨點下拉與受眾頁要標「已停用」（fields.md §2）。
 */
import { cleanup, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addKind, and, attr, audiences, control, fields, has, json, mockApi, openEdit, openNew, openView, pick, reset, squash,
  user, waitText, type Api, type Leaf, type Role, type User,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

type Field = ReturnType<typeof fields>[number]

/** 換掉欄位字典（仍照 status、scope、event_name 篩選） */
function dictionary(api: Api, list: Field[]) {
  api.override = (c) => {
    if (c.method !== 'GET' || c.path !== '/api/v1/fields') return null
    const statuses = (c.query.get('status') ?? 'ACTIVE').split(',')
    const scope = c.query.get('scope')
    const event = c.query.get('event_name')
    return json({
      items: list.filter((f) => statuses.includes(f.status as string) && (!scope || f.scope === scope) && (!event || f.event_name === event)),
    })
  }
}
const like = (key: string, over: Record<string, unknown>) => ({ ...fields().find((f) => f.key === key)!, ...over }) as Field
const withSecrets = () => [
  ...fields(),
  like('amount', { field_id: 'F-secret-cost', key: 'secret_cost', ref: 'properties.secret_cost', display_name: '進貨成本', sensitivity: 'RESTRICTED' }),
  like('registered_at', { field_id: 'F-secret-date', key: 'secret_date', ref: 'secret_date', display_name: '確診日', sensitivity: 'RESTRICTED' }),
]
const option = (label: string, text: string) => [...control(label).options].find((o) => squash(o.textContent).includes(text))

async function newBehavior(role: Role): Promise<User> {
  const api = mockApi({ role })
  dictionary(api, withSecrets())
  const u = user()
  await openNew(u)
  await addKind(u, '客戶做過的事')
  await pick(u, '事件', '完成訂單')
  return u
}

const SECRETS = [
  { measure: '金額或數量', label: '哪個數字', secret: '進貨成本', open: '訂單金額' },
  { measure: '有幾種不同的', label: '哪個屬性', secret: '進貨成本', open: '訂單金額' },
]

describe('高度敏感欄位在彙總與期間錨點下拉', () => {
  it.each(SECRETS)('編輯者：「$label」列得出、不能選、標「只有管理員能用」', async ({ measure, label, secret, open }) => {
    const u = await newBehavior('EDITOR')
    await pick(u, '算什麼', measure)
    await waitFor(() => expect(option(label, secret)).toBeDefined())
    expect(option(label, secret)!.disabled).toBe(true)
    expect(option(label, secret)!.textContent).toContain('只有管理員能用')
    expect(option(label, open)!.disabled).toBe(false)
  })

  it('編輯者：「哪個日期」列得出、不能選、標「只有管理員能用」', async () => {
    const u = await newBehavior('EDITOR')
    await pick(u, '算什麼', '做了幾次')
    await pick(u, '期間', '從客戶的某個日期算起')
    await waitFor(() => expect(option('哪個日期', '確診日')).toBeDefined())
    expect(option('哪個日期', '確診日')!.disabled).toBe(true)
    expect(option('哪個日期', '確診日')!.textContent).toContain('只有管理員能用')
    expect(option('哪個日期', '註冊日')!.disabled).toBe(false)
  })

  it('管理員：三個下拉都可以選高度敏感欄位', async () => {
    const u = await newBehavior('ADMIN')
    for (const { measure, label, secret } of SECRETS) {
      await pick(u, '算什麼', measure)
      await waitFor(() => expect(option(label, secret)?.disabled).toBe(false))
    }
    await pick(u, '期間', '從客戶的某個日期算起')
    await waitFor(() => expect(option('哪個日期', '確診日')?.disabled).toBe(false))
  })
})

describe('停用欄位標「已停用」', () => {
  const anchored: Leaf = {
    type: 'behavior', event: 'order_completed', occurrence: 'AGGREGATE',
    aggregation: { function: 'SUM', field: 'properties.amount' }, operator: 'GTE', value: 100,
    time_window: { kind: 'PROFILE_RELATIVE', anchor_field: 'registered_at', offset: 'P30D', direction: 'AFTER' },
  }
  const disabledList = (...keys: string[]) => fields().map((f) => (keys.includes(f.key) ? ({ ...f, status: 'DISABLED' } as Field) : f))

  function saved(leaf: Leaf, keys: string[]) {
    const data = audiences()
    data[1].definition = { tree: and(leaf), exclusions: [] }
    const api = mockApi({ audiences: data })
    dictionary(api, disabledList(...keys))
    return api
  }

  it('編輯頁：彙總與期間錨點下拉裡已在用的停用欄位標「（已停用）」', async () => {
    saved(anchored, ['amount', 'registered_at'])
    await openEdit(user(), '客訴處理中')
    await waitFor(() => expect(squash(control('哪個數字').selectedOptions[0]?.textContent)).toBe('訂單金額（已停用）'))
    await waitFor(() => expect(squash(control('哪個日期').selectedOptions[0]?.textContent)).toBe('註冊日（已停用）'))
  })

  it.each([
    { name: '客戶屬性', leaf: attr('store_code', 'EQ', 'TPE-07') as Leaf, keys: [] as string[], field: '門市代碼' },
    { name: '彙總的數字', leaf: { ...anchored, time_window: undefined } as Leaf, keys: ['amount'], field: '訂單金額' },
    { name: '期間錨點', leaf: anchored, keys: ['registered_at'], field: '註冊日' },
  ])('受眾頁（唯讀）：$name 是停用欄位時看得出已停用', async ({ leaf, keys, field }) => {
    saved(leaf, keys)
    await openView(user(), '客訴處理中')
    await waitText(field)
    await waitFor(() => has('已停用'))
  })
})
