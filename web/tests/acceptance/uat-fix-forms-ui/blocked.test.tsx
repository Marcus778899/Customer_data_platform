// @vitest-environment jsdom
/**
 * F-8 受眾編輯頁「算不出來時」：docs/ui/uat-fix-v0.5.0.md 2.2 表。
 * 角色 × 用到高度敏感的地方 × 錯誤 × 存過、沒存過。錯誤碼依 docs/contracts/audience.md §2、§6。
 */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  S, addKind, attr, audiences, fields, json, mockApi, openNew, pick, problem, reset, squash, start, sumOver, type, user,
  type Api, type Leaf, type Role, type Stored, type User,
} from '../audience-builder-ui/fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const like = (key: string, over: Record<string, unknown>) => ({ ...fields().find((f) => f.key === key)!, ...over })
/** 多三個高度敏感欄位：加總的數字、期間的日期、事件屬性 */
const allFields = () => [
  ...fields(),
  like('amount', { field_id: 'F-secret-amount', key: 'secret_amount', ref: 'properties.secret_amount', display_name: '私密金額', sensitivity: 'RESTRICTED' }),
  like('registered_at', { field_id: 'F-secret-date', key: 'secret_date', ref: 'secret_date', display_name: '私密日期', sensitivity: 'RESTRICTED' }),
  like('category', {
    field_id: 'F-secret-flag', key: 'secret_flag', ref: 'properties.secret_flag', display_name: '私密註記', data_type: 'STRING',
    allowed_values: [], operators: ['EQ', 'IS_NULL'], sensitivity: 'RESTRICTED',
  }),
]

/** 高度敏感的下拉對非管理員是停用的；沒存過又非管理員只能這樣把條件造出來 */
async function choose(u: User, label: string, ref: string) {
  const find = () => screen.queryAllByLabelText(label).at(-1) as HTMLSelectElement | undefined
  await waitFor(() => expect([...(find()?.options ?? [])].map((o) => o.value)).toContain(ref))
  const select = find()!
  if ([...select.options].find((o) => o.value === ref)!.disabled) fireEvent.change(select, { target: { value: ref } })
  else await u.selectOptions(select, ref)
  expect(select.value).toBe(ref)
}

interface Usage {
  name: string
  restricted: boolean
  leaf: Leaf
  build: (u: User) => Promise<void>
}
const anyBehavior = async (u: User) => {
  await addKind(u, '客戶做過的事')
  await pick(u, '事件', '完成訂單')
  await pick(u, '算什麼', '有沒有做過')
}
const USAGES: Usage[] = [
  {
    name: '客戶資料', restricted: true, leaf: attr('id_card_no', 'EQ', 'A1'),
    build: async (u) => {
      await addKind(u, '客戶資料')
      await choose(u, '欄位', 'id_card_no')
      await type(u, '值', 'A1')
    },
  },
  {
    name: '加總的數字', restricted: true,
    leaf: {
      type: 'behavior', event: 'order_completed', occurrence: 'AGGREGATE',
      aggregation: { function: 'SUM', field: 'properties.secret_amount' }, operator: 'GTE', value: 5,
    },
    build: async (u) => {
      await addKind(u, '客戶做過的事')
      await pick(u, '事件', '完成訂單')
      await pick(u, '算什麼', '金額或數量')
      await choose(u, '哪個數字', 'properties.secret_amount')
      await type(u, '數值', '5')
    },
  },
  {
    name: '期間用的日期', restricted: true,
    leaf: {
      type: 'behavior', event: 'order_completed', occurrence: 'ANY',
      time_window: { kind: 'PROFILE_RELATIVE', anchor_field: 'secret_date', offset: 'P30D', direction: 'AFTER' },
    },
    build: async (u) => {
      await anyBehavior(u)
      await pick(u, '期間', '從客戶的某個日期算起')
      await choose(u, '哪個日期', 'secret_date')
      await type(u, '多久', '30')
    },
  },
  {
    name: '只算某些事件的屬性', restricted: true,
    leaf: { type: 'behavior', event: 'order_completed', occurrence: 'ANY', event_filter: attr('properties.secret_flag', 'EQ', 'x') },
    build: async (u) => {
      await anyBehavior(u)
      await u.click(screen.getByRole('button', { name: /只算某些事件/ }))
      await choose(u, '事件屬性', 'properties.secret_flag')
      await type(u, '值', 'x')
    },
  },
  {
    name: '沒有用到高度敏感', restricted: false, leaf: sumOver(),
    build: async (u) => {
      await addKind(u, '客戶資料')
      await pick(u, '欄位', '居住城市')
      await type(u, '值', '台北市')
    },
  },
]

type Kind = 'invalid' | 'timeout' | 'broken'
const ERRORS: { name: string; kind: Kind; reply: () => Response | Promise<Response> }[] = [
  { name: '400', kind: 'invalid', reply: () => problem(400, 'VALIDATION_FAILED', 'd', []) },
  { name: 'AUDIENCE_CYCLE', kind: 'invalid', reply: () => problem(409, 'AUDIENCE_CYCLE', '甲 → 甲', []) },
  { name: '逾時', kind: 'timeout', reply: () => problem(503, 'AUDIENCE_QUERY_TIMEOUT') },
  { name: '斷線', kind: 'broken', reply: () => Promise.reject(new TypeError('Failed to fetch')) },
  { name: '5xx', kind: 'broken', reply: () => problem(500, 'INTERNAL_ERROR') },
]

function setup(role: Role, usage: Usage, reply: () => Response | Promise<Response>): Api {
  const stored: Stored = { ...audiences()[3], segment_id: S.vip, name: '測試受眾', definition: { tree: usage.leaf, exclusions: [] } }
  const api = mockApi({ role, audiences: [...audiences().filter((a) => a.segment_id !== S.vip), stored] })
  api.override = (c) => {
    if (/\/(estimate|sample)$/.test(c.path)) return reply()
    if (c.method === 'GET' && c.path === '/api/v1/fields') return json({ items: allFields() })
    return null
  }
  return api
}

async function expectBlocked(locked: boolean, saved: boolean, kind: Kind) {
  const count = await screen.findByRole('region', { name: '人數預估' })
  const samples = (await screen.findByRole('heading', { name: '圈到的人像這樣' })).closest('section')!
  await waitFor(() => expect(count.textContent).toContain('算不出來'))
  const says = (el: Element) => squash(el.textContent)
  const has = (el: Element, text: string) => expect(says(el)).toContain(squash(text))
  const hasNot = (el: Element, text: string) => expect(says(el)).not.toContain(squash(text))
  const noRetry = () => {
    expect(within(count).queryByRole('button', { name: /再算一次/ })).toBeNull()
    expect(within(samples).queryByRole('button', { name: '重試' })).toBeNull()
  }

  if (kind === 'invalid' && locked) {
    const FIRST = '這個受眾用到只有管理員能用的欄位，這一頁算不出人數。'
    const SECOND = '存好的人數請看受眾頁。'
    await waitFor(() => has(count, FIRST))
    await waitFor(() => has(samples, '這個受眾用到只有管理員能用的欄位，所以這裡沒有樣本。'))
    hasNot(count, '先改好標紅的條件')
    hasNot(samples, '樣本載入失敗')
    noRetry()
    if (saved) {
      has(count, FIRST + SECOND)
      const link = within(count).getByRole('link', { name: '受眾頁' })
      expect(link.getAttribute('href')).toBe(`/audience/${S.vip}`)
      expect(link.classList.contains('nw')).toBe(true)
    } else {
      hasNot(count, SECOND)
      expect(within(count).queryByRole('link')).toBeNull()
    }
    return
  }
  hasNot(count, '只有管理員能用的欄位')
  hasNot(samples, '只有管理員能用的欄位')
  if (kind === 'invalid') {
    await waitFor(() => has(count, '先改好標紅的條件，才能算人數。'))
    await waitFor(() => has(samples, '條件改好後，這裡會出現樣本。'))
    hasNot(samples, '樣本載入失敗')
    noRetry()
  } else if (kind === 'timeout') {
    await waitFor(() => has(count, '條件太多，算太久了。'))
    await waitFor(() => has(samples, '算太久了，這次沒有樣本。'))
    expect(within(count).getByRole('button', { name: /再算一次/ })).toBeTruthy()
  } else {
    await waitFor(() => has(count, '人數載入失敗，請再試一次。'))
    await waitFor(() => has(samples, '樣本載入失敗，人數不受影響。'))
    expect(within(count).getByRole('button', { name: /再算一次/ })).toBeTruthy()
    expect(within(samples).getByRole('button', { name: '重試' })).toBeTruthy()
  }
}

const ROWS = (['EDITOR', 'ADMIN'] as const).flatMap((role) =>
  USAGES.flatMap((usage) => ERRORS.map((error) => ({ role, usage, error, title: `${role}・${usage.name}・${error.name}` }))),
)

describe('已經存過的受眾', () => {
  it.each(ROWS)('$title', async ({ role, usage, error }) => {
    setup(role, usage, error.reply)
    start(`/audience/${S.vip}/edit`)
    await screen.findByLabelText('受眾名稱')
    await expectBlocked(role !== 'ADMIN' && usage.restricted, true, error.kind)
  })
})

describe('還沒存過的受眾', () => {
  it.each(ROWS)('$title', async ({ role, usage, error }) => {
    setup(role, usage, error.reply)
    const u = user()
    await openNew(u)
    await usage.build(u)
    await expectBlocked(role !== 'ADMIN' && usage.restricted, false, error.kind)
  })
})
