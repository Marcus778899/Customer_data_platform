// @vitest-environment jsdom
/**
 * audience-builder-ui 回歸：換比較方式後，畫面顯示什麼就送什麼；帶不過去就清空、標「還沒填」且不送（驗收條件 2）。
 * 不規定舊值要不要帶過去：切換後讀畫面上的值，要求送出的條件與它一致。
 * 每條先打開一個受眾：第 1 個條件固定不動，其餘每個條件都是同一個「原比較」，各換成一個不同的比較。
 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addKind, and, attr, audiences, button, control, lastTry, leaves, main, mockApi, openEdit, openNew, pick, reset,
  squash, type, user, type Api, type Leaf, type User,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

type Kind = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'DATETIME' | 'ENUM' | 'ARRAY'
/** op 是畫面值（是或否的 TRUE／FALSE 送出時是 EQ） */
interface Op { label: string; op: string; value?: unknown }
const o = (label: string, op: string, value?: unknown): Op => ({ label, op, value })
const EMPTY = [o('有填', 'IS_NOT_NULL'), o('沒填', 'IS_NULL')]
const AT = '2026-01-31T09:00:00+08:00'

const TYPES: { title: string; type: Kind; field: string; chips?: string[]; ops: Op[] }[] = [
  {
    title: '文字', type: 'STRING', field: 'city',
    ops: [
      o('等於', 'EQ', '台北市'), o('不等於', 'NEQ', '台北市'), o('包含', 'CONTAINS', '台北'), o('不包含', 'NOT_CONTAINS', '台北'),
      o('開頭是', 'STARTS_WITH', '台'), o('結尾是', 'ENDS_WITH', '市'),
      o('是其中之一', 'IN', ['台北市', '台中市']), o('不是其中任何一個', 'NOT_IN', ['台北市', '台中市']), ...EMPTY,
    ],
  },
  {
    title: '數字', type: 'NUMBER', field: 'points',
    ops: [
      o('大於', 'GT', 1000), o('至少', 'GTE', 1000), o('小於', 'LT', 1000), o('至多', 'LTE', 1000), o('介於', 'BETWEEN', [1000, 5000]),
      o('等於', 'EQ', 1000), o('不等於', 'NEQ', 1000), ...EMPTY,
    ],
  },
  { title: '是或否', type: 'BOOLEAN', field: 'line_bound', ops: [o('是', 'TRUE'), o('否', 'FALSE'), ...EMPTY] },
  {
    title: '固定選項', type: 'ENUM', field: 'member_tier',
    ops: [
      o('等於', 'EQ', '金卡'), o('不等於', 'NEQ', '金卡'),
      o('是其中之一', 'IN', ['銀卡', '金卡']), o('不是其中任何一個', 'NOT_IN', ['金卡']), ...EMPTY,
    ],
  },
  {
    title: '多選清單（點選）', type: 'ARRAY', field: 'interests', chips: ['CONTAINS_ANY', 'CONTAINS_ALL'],
    ops: [
      o('包含任一個', 'CONTAINS_ANY', ['保健', '保養']), o('全部包含', 'CONTAINS_ALL', ['保健', '保養']),
      o('不包含', 'NOT_CONTAINS', '保養'), o('是空的', 'IS_EMPTY'), ...EMPTY,
    ],
  },
  {
    title: '多選清單（自己打）', type: 'ARRAY', field: 'allergens',
    ops: [
      o('包含任一個', 'CONTAINS_ANY', ['花生', '蝦']), o('全部包含', 'CONTAINS_ALL', ['花生', '蝦']),
      o('不包含', 'NOT_CONTAINS', '花生'), o('是空的', 'IS_EMPTY'), ...EMPTY,
    ],
  },
  {
    title: '日期', type: 'DATE', field: 'registered_at',
    ops: [
      o('早於', 'BEFORE', '2026-01-31'), o('晚於', 'AFTER', '2026-01-31'), o('介於', 'BETWEEN', ['2026-01-01', '2026-01-31']),
      o('在最近', 'WITHIN_LAST', 'P30D'), o('超過（多久以前）', 'MORE_THAN_AGO', 'P30D'), o('在未來', 'WITHIN_NEXT', 'P30D'),
      o('每年這天在未來', 'ANNIVERSARY_WITHIN_NEXT', 'P7D'), ...EMPTY,
    ],
  },
  {
    title: '日期與時間', type: 'DATETIME', field: 'last_login_at',
    ops: [
      o('早於', 'BEFORE', AT), o('晚於', 'AFTER', AT), o('介於', 'BETWEEN', ['2026-01-01T00:00:00+08:00', AT]),
      o('在最近', 'WITHIN_LAST', 'PT12H'), o('超過（多久以前）', 'MORE_THAN_AGO', 'P30D'), o('在未來', 'WITHIN_NEXT', 'P30D'), ...EMPTY,
    ],
  },
]

const STABLE = attr('line_bound', 'EQ', true)
const UNFILLED = Symbol('unfilled')
const MANY = ['IN', 'NOT_IN', 'CONTAINS_ANY', 'CONTAINS_ALL']
const instant = (s: unknown) => (typeof s === 'string' && /T.*(Z|[+-]\d\d:\d\d)$/.test(s) ? Date.parse(s) : s)

/** 照卡片上看得到的值，這個比較應該送什麼 */
function shown(card: HTMLElement, type: Kind, op: string): unknown {
  const q = within(card)
  const read = (label: string) => q.getByLabelText<HTMLInputElement>(label).value.trim()
  if (['IS_NULL', 'IS_NOT_NULL', 'IS_EMPTY'].includes(op)) return undefined
  if (type === 'BOOLEAN') return op === 'TRUE'
  const toggles = [...card.querySelectorAll('[aria-pressed]')]
  if (toggles.length) {
    const on = toggles.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent!.trim())
    return on.length ? on.sort() : UNFILLED
  }
  if (type === 'NUMBER') {
    const texts = op === 'BETWEEN' ? [read('最小'), read('最大')] : [read('數值')]
    if (texts.some((t) => !t)) return UNFILLED
    const numbers = texts.map((t) => Number(t.replace(/,/g, '')))
    return op === 'BETWEEN' ? numbers : numbers[0]
  }
  if (type === 'DATE' || type === 'DATETIME') {
    if (['WITHIN_LAST', 'MORE_THAN_AGO', 'WITHIN_NEXT', 'ANNIVERSARY_WITHIN_NEXT'].includes(op)) {
      const n = Number(read('多久'))
      if (!read('多久')) return UNFILLED
      const unit = op === 'ANNIVERSARY_WITHIN_NEXT' ? 'D' : read('單位')
      return unit === 'H' ? `PT${n}H` : `P${n * ({ D: 1, M: 30, Y: 365 } as Record<string, number>)[unit]}D`
    }
    const labels = op === 'BETWEEN' ? ['從', '到'] : [type === 'DATE' ? '日期' : '日期與時間']
    const texts = labels.map(read)
    if (texts.some((t) => !t)) return UNFILLED
    // 平台時區 Asia/Taipei
    const values = texts.map((t) => (type === 'DATETIME' ? Date.parse(`${t}+08:00`) : t))
    return op === 'BETWEEN' ? values : values[0]
  }
  const value = read('值')
  if (!value) return UNFILLED
  return MANY.includes(op) ? value.split(/[,，、]/).map((v) => v.trim()).filter(Boolean).sort() : value
}

/** 送出的值轉成跟 shown() 同一種寫法 */
function comparable(leaf: Leaf, type: Kind): Leaf {
  const v = leaf.value
  if (v === undefined) return leaf
  const norm = type === 'DATETIME' ? instant : (x: unknown) => x
  if (!Array.isArray(v)) return { ...leaf, value: norm(v) }
  return { ...leaf, value: MANY.includes(leaf.operator as string) ? [...v].sort() : v.map(norm) }
}

const cardAt = (n: number) => button(`移除條件 ${n}`).closest('li') as HTMLElement

async function choose(u: User, card: HTMLElement, label: string) {
  const select = within(card).getByLabelText<HTMLSelectElement>('比較')
  const found = [...select.options].find((x) => squash(x.textContent) === squash(label))
  expect(found, `比較選單沒有「${label}」`).toBeDefined()
  await u.selectOptions(select, found!)
}

/** 點選式清單等建議值載入完 */
async function ready(card: HTMLElement, chips: string[] | undefined, op: string) {
  if (chips?.includes(op)) await waitFor(() => expect(card.querySelector('[aria-pressed]')).not.toBeNull())
}

/** 每個目標開一個原比較的條件，各自換過去（via = 中途先換成別的），最後比對送出的內容與畫面 */
async function switchAll(spec: (typeof TYPES)[number], from: Op, targets: Op[], via?: Op) {
  const leaf = () =>
    spec.type === 'BOOLEAN' && (from.op === 'TRUE' || from.op === 'FALSE')
      ? attr(spec.field, 'EQ', from.op === 'TRUE')
      : attr(spec.field, from.op, from.value)
  const data = audiences()
  data[1].definition = { tree: and(STABLE, ...targets.map(leaf)), exclusions: [] }
  const api = mockApi({ audiences: data })
  const u = user()
  await openEdit(u, '客訴處理中')
  await waitFor(() => expect(within(cardAt(2)).getByLabelText<HTMLSelectElement>('比較').options.length).toBeGreaterThan(1))

  const expected: Leaf[] = [STABLE]
  const unfilled: number[] = []
  for (const [i, to] of targets.entries()) {
    const card = cardAt(i + 2)
    await ready(card, spec.chips, from.op)
    if (via) await choose(u, card, via.label)
    await choose(u, card, to.label)
    await ready(card, spec.chips, to.op)
    const value = shown(card, spec.type, to.op)
    const operator = to.op === 'TRUE' || to.op === 'FALSE' ? 'EQ' : to.op
    if (value === UNFILLED) unfilled.push(i + 2)
    else expected.push(attr(spec.field, operator, value))
  }

  const why = `${from.label}${via ? ` → ${via.label}` : ''} → [${targets.map((t) => t.label).join('、')}]：送出的要跟畫面一致`
  await waitFor(
    () => expect(leaves(lastTry(api)!.definition.tree).map((l) => comparable(l, spec.type)), why).toEqual(expected),
    { timeout: 3000 },
  )
  await waitFor(() => {
    if (unfilled.length) expect(main(), why).toContain(`條件${unfilled.join('、')}還沒填完`)
    else expect(main(), why).not.toContain('還沒填完')
  })
}

describe.each(TYPES)('$title：已存的條件換比較', (spec) => {
  // 原比較是「有填／沒填／是空的」時沒有舊值可看，另外由「中途換成沒填」涵蓋
  const froms = spec.ops.filter((x) => x.value !== undefined || spec.type === 'BOOLEAN')

  it.each(froms)('從「$label」換成其他每一種', async (from) => {
    await switchAll(spec, from, spec.ops.filter((x) => x.op !== from.op))
  })

  it.each(froms)('從「$label」先換成「沒填」再換成其他每一種', async (from) => {
    const none = spec.ops.find((x) => x.op === 'IS_NULL')!
    if (from.op === 'IS_NULL') return
    await switchAll(spec, from, spec.ops.filter((x) => x.op !== 'IS_NULL'), none)
  })
})

describe('剛在畫面上填的值換比較', () => {
  const sentNow = (api: Api, ...expected: Leaf[]) =>
    waitFor(() => expect(leaves(lastTry(api)!.definition.tree)).toEqual(expected), { timeout: 3000 })
  async function fresh(field: string): Promise<{ api: Api; u: User }> {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '已綁定 LINE')
    await addKind(u, '客戶資料')
    await pick(u, '欄位', field)
    return { api, u }
  }
  /** 換過去之後，第 2 個條件送出的要跟畫面一致 */
  async function follow(api: Api, u: User, field: string, type: Kind, to: Op) {
    const card = cardAt(2)
    await choose(u, card, to.label)
    const value = shown(card, type, to.op)
    await sentNow(api, STABLE, ...(value === UNFILLED ? [] : [attr(field, to.op, value)]))
    if (value === UNFILLED) await waitFor(() => expect(main()).toContain('條件2還沒填完'))
  }

  it('文字：多個值 → 等於', async () => {
    const { api, u } = await fresh('居住城市')
    await pick(u, '比較', '是其中之一')
    await type(u, '值', '台北市, 台中市')
    await sentNow(api, STABLE, attr('city', 'IN', ['台北市', '台中市']))
    await follow(api, u, 'city', 'STRING', o('等於', 'EQ'))
  })

  it('固定選項：等於「金卡」→ 是其中之一，再點銀卡不會讓金卡無聲消失', async () => {
    const { api, u } = await fresh('會員等級')
    await pick(u, '比較', '等於')
    await pick(u, '值', '金卡')
    await sentNow(api, STABLE, attr('member_tier', 'EQ', '金卡'))
    await follow(api, u, 'member_tier', 'ENUM', o('是其中之一', 'IN'))
    const card = cardAt(2)
    await u.click(within(card).getByRole('button', { name: '銀卡' }))
    const value = shown(card, 'ENUM', 'IN')
    await sentNow(api, STABLE, attr('member_tier', 'IN', value))
  })

  it('多選清單：點選的值 → 不包含', async () => {
    const { api, u } = await fresh('興趣標籤')
    await pick(u, '比較', '包含任一個')
    await waitFor(() => within(cardAt(2)).getByRole('button', { name: '保養' }))
    await u.click(within(cardAt(2)).getByRole('button', { name: '保養' }))
    await sentNow(api, STABLE, attr('interests', 'CONTAINS_ANY', ['保養']))
    await follow(api, u, 'interests', 'ARRAY', o('不包含', 'NOT_CONTAINS'))
  })

  it.each([o('早於', 'BEFORE'), o('晚於', 'AFTER'), o('介於', 'BETWEEN')])('日期：剛填好在最近 30 天 → $label', async (to) => {
    const { api, u } = await fresh('註冊日')
    await pick(u, '比較', '在最近')
    await type(u, '多久', '30')
    await sentNow(api, STABLE, attr('registered_at', 'WITHIN_LAST', 'P30D'))
    await follow(api, u, 'registered_at', 'DATE', to)
  })
})

describe('「只算某些事件」的事件屬性換比較', () => {
  it('固定選項：等於 → 是其中之一', async () => {
    const data = audiences()
    const bought: Leaf = {
      type: 'behavior', event: 'order_completed', occurrence: 'ANY', event_filter: attr('properties.category', 'EQ', '彩妝'),
    }
    data[1].definition = { tree: bought, exclusions: [] }
    const api = mockApi({ audiences: data })
    const u = user()
    await openEdit(u, '客訴處理中')
    await waitFor(() => expect(control('事件屬性').value).toBe('properties.category'))
    await pick(u, '比較', '是其中之一')
    const filter = within(screen.getByRole('group', { name: '只算符合這些的事件' }))
    const on = filter.queryAllByRole('button', { pressed: true }).map((b) => b.textContent!.trim())
    await waitFor(() => {
      if (on.length) expect((leaves(lastTry(api)!.definition.tree)[0].event_filter as Leaf).value).toEqual(on)
      else expect(main()).toContain('條件1還沒填完')
    }, { timeout: 3000 })
  })
})
