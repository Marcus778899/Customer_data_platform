// @vitest-environment jsdom
/**
 * audience-builder-ui 回歸：值本身含分隔符號（半形逗號、全形逗號、頓號、空白）時換比較方式（驗收條件 2，仲裁 ae21835）。
 *   - 仲裁「規則」表：換比較後只有新控制項看得到的值才存在，帶不過去就清空、標「還沒填」、不送。
 *   - 仲裁「多值的控制項怎麼選」表：固定選項、有建議值的 ARRAY 用點選式；其他寫得進輸入框就用輸入框，
 *     寫不出來就用只列已選值的點選式（剛載入、還沒換比較的條件也一樣）。
 * 每條斷言：控制項、畫面上的值、送出的值三者一致。
 */
import { cleanup, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addKind, and, attr, audiences, button, fields, json, lastTry, leaves, main, mockApi, NOW, openEdit, openNew, pick,
  reset, squash, type, user, type Api, type Leaf, type User,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const LABEL: Record<string, string> = {
  EQ: '等於', NEQ: '不等於', CONTAINS: '包含', NOT_CONTAINS: '不包含', STARTS_WITH: '開頭是', ENDS_WITH: '結尾是',
  IN: '是其中之一', NOT_IN: '不是其中任何一個', CONTAINS_ANY: '包含任一個', CONTAINS_ALL: '全部包含', IS_EMPTY: '是空的',
  IS_NOT_NULL: '有填', IS_NULL: '沒填',
}
const MANY = ['IN', 'NOT_IN', 'CONTAINS_ANY', 'CONTAINS_ALL']
const NONE = ['IS_EMPTY', 'IS_NOT_NULL', 'IS_NULL']

/** 選項本身含半形逗號、頓號、全形逗號、空白 */
const TIERS = ['銀卡', '金卡,白金', '鑽石、黑卡', '尊榮，VIP', 'Black Card']
/** 興趣標籤的建議值：也有含分隔符號的 */
const INTERESTS = ['保健', '保養,彩妝', '香氛、精油']

interface Spec {
  title: string
  field: string
  /** 多值比較固定用點選式，列出的全部選項；沒給 = 視寫不寫得進輸入框 */
  options?: string[]
  /** 固定選項：整個值就是一個選項，不切分 */
  whole?: boolean
  ops: string[]
}
const TEXT: Spec = {
  title: '文字', field: 'city',
  ops: ['EQ', 'NEQ', 'CONTAINS', 'NOT_CONTAINS', 'STARTS_WITH', 'ENDS_WITH', 'IN', 'NOT_IN', 'IS_NOT_NULL', 'IS_NULL'],
}
const TYPED_ARRAY: Spec = {
  title: '多選清單（自己打）', field: 'allergens',
  ops: ['CONTAINS_ANY', 'CONTAINS_ALL', 'NOT_CONTAINS', 'IS_EMPTY', 'IS_NOT_NULL', 'IS_NULL'],
}
const CHIP_ARRAY: Spec = { ...TYPED_ARRAY, title: '多選清單（點選）', field: 'interests', options: INTERESTS }
const ENUM: Spec = {
  title: '固定選項', field: 'member_tier', options: TIERS, whole: true,
  ops: ['EQ', 'NEQ', 'IN', 'NOT_IN', 'IS_NOT_NULL', 'IS_NULL'],
}

// ---------- 仲裁兩張表 ----------
const split = (s: string) => s.split(/[,，、]/).map((v) => v.trim()).filter(Boolean)
/** 輸入框寫得出這份清單 */
const writable = (list: string[]) => JSON.stringify(split(list.join(', '))) === JSON.stringify(list)

/** 換到 op 之後該有的值：單值是字串（null = 清空）、多值是清單、不用填值是 undefined */
function after(spec: Spec, source: string | string[], op: string): string | string[] | null | undefined {
  if (NONE.includes(op)) return undefined
  if (MANY.includes(op)) {
    if (Array.isArray(source)) return source
    return spec.whole ? [source] : split(source)
  }
  if (!Array.isArray(source)) return source
  return source.length === 1 ? source[0] : null
}

// ---------- 畫面 ----------
const cardAt = (n: number) => button(`移除條件 ${n}`).closest('li') as HTMLElement
const toggles = (card: HTMLElement) => [...card.querySelectorAll('[aria-pressed]')]
const valueBox = (card: HTMLElement) => within(card).queryByLabelText<HTMLInputElement>('值')
const tidy = (list: string[]) => list.map((v) => v.trim()).sort()

/** 這張卡的控制項與畫面上的值，要是 op 配 value 該有的樣子 */
function expectCard(card: HTMLElement, spec: Spec, op: string, value: ReturnType<typeof after>, why: string) {
  if (value === undefined) {
    expect(valueBox(card), `${why}：不用填值`).toBeNull()
    expect(toggles(card), `${why}：不用填值`).toHaveLength(0)
    return
  }
  if (!MANY.includes(op)) {
    expect(toggles(card), `${why}：單值不是點選式`).toHaveLength(0)
    expect(valueBox(card)?.value, `${why}：畫面上的值`).toBe(value ?? '')
    return
  }
  const list = value as string[]
  if (spec.options || !writable(list)) {
    expect(valueBox(card), `${why}：應該是點選式`).toBeNull()
    const labels = (els: Element[]) => tidy(els.map((b) => b.textContent ?? ''))
    expect(labels(toggles(card).filter((b) => b.getAttribute('aria-pressed') === 'true')), `${why}：按下的選項`).toEqual(tidy(list))
    // 沒有固定選項或建議值時只列已選的值
    if (!spec.options) expect(labels(toggles(card)), `${why}：只列已選的值`).toEqual(tidy(list))
  } else {
    expect(toggles(card), `${why}：應該是輸入框`).toHaveLength(0)
    expect(valueBox(card), `${why}：應該是輸入框`).not.toBeNull()
    expect(split(valueBox(card)!.value), `${why}：輸入框讀出來的值`).toEqual(list)
  }
}

const sortMany = (l: Leaf): Leaf => (MANY.includes(l.operator as string) && Array.isArray(l.value) ? { ...l, value: [...l.value].sort() } : l)

const STABLE = attr('line_bound', 'EQ', true)
const filled = (value: ReturnType<typeof after>) => value !== null && !(Array.isArray(value) && !value.length)

/** 送出的條件與「還沒填」標示要跟畫面一致；entries 依序是第 2、3…個條件 */
async function expectSent(api: Api, spec: Spec, entries: { op: string; value: ReturnType<typeof after> }[], why: string) {
  const expected = [STABLE, ...entries.filter((e) => filled(e.value)).map((e) => sortMany(attr(spec.field, e.op, e.value)))]
  const unfilled = entries.flatMap((e, i) => (filled(e.value) ? [] : [i + 2]))
  await waitFor(
    () => expect(leaves(lastTry(api)!.definition.tree).map(sortMany), `${why}：送出的值`).toEqual(expected),
    { timeout: 3000 },
  )
  await waitFor(() => {
    if (unfilled.length) expect(main(), why).toContain(`條件${unfilled.join('、')}還沒填完`)
    else expect(main(), why).not.toContain('還沒填完')
  })
}

async function choose(u: User, card: HTMLElement, op: string) {
  const select = within(card).getByLabelText<HTMLSelectElement>('比較')
  const found = [...select.options].find((x) => squash(x.textContent) === squash(LABEL[op]))
  expect(found, `比較選單沒有「${LABEL[op]}」`).toBeDefined()
  await u.selectOptions(select, found!)
}

/** 點選式要等建議值載入 */
async function ready(card: HTMLElement, spec: Spec, op: string) {
  if (spec.options && MANY.includes(op)) await waitFor(() => expect(toggles(card).length).toBeGreaterThan(0))
}

/** 固定選項與建議值換成含分隔符號的 */
function withSeparators(api: Api): Api {
  api.override = (c) => {
    if (c.method !== 'GET') return null
    if (c.path === '/api/v1/fields') {
      const statuses = (c.query.get('status') ?? 'ACTIVE').split(',')
      const scope = c.query.get('scope')
      const event = c.query.get('event_name')
      const items = fields()
        .map((f) => (f.key === 'member_tier' ? { ...f, allowed_values: TIERS } : f))
        .filter((f) => statuses.includes(f.status) && (!scope || f.scope === scope) && (!event || f.event_name === event))
      return json({ items })
    }
    if (c.path === '/api/v1/fields/F-p-interests/values') return json({ items: INTERESTS, as_of: NOW() })
    return null
  }
  return api
}

/** 打開一個已存的受眾：固定的第 1 個條件，加上 count 個一樣的原條件 */
async function openStored(spec: Spec, op: string, source: string | string[], count: number) {
  const data = audiences()
  data[1].definition = { tree: and(STABLE, ...Array.from({ length: count }, () => attr(spec.field, op, source))), exclusions: [] }
  const api = withSeparators(mockApi({ audiences: data }))
  const u = user()
  await openEdit(u, '客訴處理中')
  await waitFor(() => expect(within(cardAt(2)).getByLabelText<HTMLSelectElement>('比較').value).toBe(op))
  return { api, u }
}

/** 已存條件換成其他每一種比較，每個目標一張卡 */
async function switchStored(spec: Spec, from: string, source: string | string[]) {
  const targets = spec.ops.filter((op) => op !== from)
  const { api, u } = await openStored(spec, from, source, targets.length)
  const why = (op: string) => `${LABEL[from]} ${JSON.stringify(source)} → ${LABEL[op]}`
  const entries = targets.map((op) => ({ op, value: after(spec, source, op) }))
  for (const [i, { op, value }] of entries.entries()) {
    const card = cardAt(i + 2)
    await choose(u, card, op)
    await ready(card, spec, op)
    expectCard(card, spec, op, value, why(op))
  }
  await expectSent(api, spec, entries, why('全部'))
}

// ---------- 起點一：已存的條件 ----------
const EVERY_TEXT = ['台北市, 台中市', '台北市，台中市', '台北市、台中市', '台北,', ',', 'New York', ' 台北市 ']
const LISTS = [
  ['台北市'], ['台北市', '台中市'], ['台北,市'], ['台北,市', '台中市'], ['台北，市'], ['台北、市'], [' 台北市 '], ['New York'],
]
const pairs = <T,>(ops: string[], values: T[]) => ops.flatMap((op) => values.map((v) => [op, v] as const))
const show = <T,>(rows: (readonly [string, T])[]) => rows.map(([op, v]) => [LABEL[op], JSON.stringify(v), op, v] as const)

describe('已存的單值含分隔符號，換成其他每一種', () => {
  // 各單值比較的畫面相同：「等於」跑全部樣本，其他輪流分配
  const singles = ['NEQ', 'CONTAINS', 'NOT_CONTAINS', 'STARTS_WITH', 'ENDS_WITH']
  const rows = [
    ...pairs(['EQ'], EVERY_TEXT),
    ...singles.flatMap((op, i) => pairs([op], [EVERY_TEXT[i % 3], EVERY_TEXT[3 + (i % 4)]])),
  ]
  it.each(show(rows))('文字：%s %s', async (_l, _v, op, value) => {
    await switchStored(TEXT, op, value)
  })

  it.each(show(pairs(['NOT_CONTAINS'], ['花生, 蝦', '花生，蝦', '花生、蝦', '花生,', ',', 'tree nut'])))(
    '多選清單（自己打）：%s %s',
    async (_l, _v, op, value) => {
      await switchStored(TYPED_ARRAY, op, value)
    },
  )

  it.each(show(pairs(['NOT_CONTAINS'], ['保養,彩妝', '保健, 香氛', '香氛、精油', ','])))(
    '多選清單（點選）：%s %s',
    async (_l, _v, op, value) => {
      await switchStored(CHIP_ARRAY, op, value)
    },
  )

  it.each(show(pairs(['EQ', 'NEQ'], TIERS)))('固定選項（不切分）：%s %s', async (_l, _v, op, value) => {
    await switchStored(ENUM, op, value)
  })
})

describe('已存的清單含分隔符號，換成其他每一種', () => {
  it.each(show(pairs(['IN', 'NOT_IN'], LISTS)))('文字：%s %s', async (_l, _v, op, value) => {
    await switchStored(TEXT, op, value)
  })

  it.each(show(pairs(['CONTAINS_ANY', 'CONTAINS_ALL'], [['花生,蝦'], ['花生,蝦', '蟹'], ['花生、蝦'], ['花生', '蝦']])))(
    '多選清單（自己打）：%s %s',
    async (_l, _v, op, value) => {
      await switchStored(TYPED_ARRAY, op, value)
    },
  )

  it.each(show(pairs(['CONTAINS_ANY', 'CONTAINS_ALL'], [['保養,彩妝'], ['保養,彩妝', '保健'], ['香氛、精油']])))(
    '多選清單（點選）：%s %s',
    async (_l, _v, op, value) => {
      await switchStored(CHIP_ARRAY, op, value)
    },
  )

  it.each(show(pairs(['IN', 'NOT_IN'], [['金卡,白金'], ['鑽石、黑卡', '尊榮，VIP'], ['Black Card']])))(
    '固定選項：%s %s',
    async (_l, _v, op, value) => {
      await switchStored(ENUM, op, value)
    },
  )
})

describe('剛載入、還沒換比較的清單', () => {
  it.each([
    [TEXT, 'IN', ['台北,市']],
    [TEXT, 'NOT_IN', ['台北,市', '台中市']],
    [TEXT, 'IN', [' 台北市 ']],
    [TEXT, 'IN', ['New York', '台中市']],
    [TYPED_ARRAY, 'CONTAINS_ALL', ['花生,蝦']],
    [TYPED_ARRAY, 'CONTAINS_ANY', ['花生、蝦', '蟹']],
    [CHIP_ARRAY, 'CONTAINS_ANY', ['保養,彩妝']],
    [ENUM, 'IN', ['金卡,白金']],
  ] as const)('%o %s %j：控制項看得到每一個值', async (spec, op, list) => {
    await openStored(spec, op, [...list], 1)
    await ready(cardAt(2), spec, op)
    expectCard(cardAt(2), spec, op, [...list], `載入 ${LABEL[op]} ${JSON.stringify(list)}`)
  })

  it.each([
    [TEXT, 'IN', '台北,市', '台中市'],
    [TYPED_ARRAY, 'CONTAINS_ANY', '花生、蝦', '蟹'],
  ] as const)('%o %s：點掉寫不出來的「%s」後回到輸入框', async (spec, op, odd, rest) => {
    const { api, u } = await openStored(spec, op, [odd, rest], 1)
    await u.click(within(cardAt(2)).getByRole('button', { name: odd }))
    expectCard(cardAt(2), spec, op, [rest], `點掉「${odd}」`)
    await expectSent(api, spec, [{ op, value: [rest] }], `點掉「${odd}」`)
  })
})

// ---------- 起點二：剛在畫面上填的值 ----------
async function fresh(label: string) {
  const api = withSeparators(mockApi())
  const u = user()
  await openNew(u)
  await addKind(u, '客戶資料')
  await pick(u, '欄位', '已綁定 LINE')
  await addKind(u, '客戶資料')
  await pick(u, '欄位', label)
  return { api, u }
}

/** 第 2 個條件換到 op：畫面與送出都要符合表 */
async function follow(api: Api, u: User, spec: Spec, source: string | string[], op: string, why: string) {
  const value = after(spec, source, op)
  await choose(u, cardAt(2), op)
  await ready(cardAt(2), spec, op)
  expectCard(cardAt(2), spec, op, value, why)
  await expectSent(api, spec, [{ op, value }], why)
}

describe('剛在畫面上打的值換比較', () => {
  it.each([
    ['EQ', '台北市, 台中市', 'IN'],
    ['CONTAINS', '台北市、台中市', 'NOT_IN'],
    ['NEQ', '台北市，台中市', 'NOT_IN'],
    ['EQ', '台北,', 'IN'],
    ['EQ', ',', 'NOT_IN'],
    ['EQ', ' 台北市 ', 'IN'],
    ['STARTS_WITH', 'New York', 'IN'],
    ['EQ', '台北市, 台中市', 'CONTAINS'],
  ])('文字：%s「%s」→ %s', async (from, text, to) => {
    const { api, u } = await fresh('居住城市')
    await pick(u, '比較', LABEL[from])
    await type(u, '值', text)
    await expectSent(api, TEXT, [{ op: from, value: text }], `打完「${text}」`)
    await follow(api, u, TEXT, text, to, `${LABEL[from]}「${text}」→ ${LABEL[to]}`)
  })

  it.each([
    ['花生, 蝦', 'CONTAINS_ANY'],
    ['花生、蝦', 'CONTAINS_ALL'],
    ['花生，蝦', 'CONTAINS_ANY'],
    [',', 'CONTAINS_ALL'],
  ])('多選清單（自己打）：不包含「%s」→ %s', async (text, to) => {
    const { api, u } = await fresh('過敏原')
    await pick(u, '比較', '不包含')
    await type(u, '值', text)
    await expectSent(api, TYPED_ARRAY, [{ op: 'NOT_CONTAINS', value: text }], `打完「${text}」`)
    await follow(api, u, TYPED_ARRAY, text, to, `不包含「${text}」→ ${LABEL[to]}`)
  })

  it.each([
    ['保健, 保養', 'CONTAINS_ANY'],
    ['保健、保養', 'CONTAINS_ALL'],
  ])('多選清單（點選）：不包含打「%s」→ %s', async (text, to) => {
    const { api, u } = await fresh('興趣標籤')
    await pick(u, '比較', '不包含')
    await type(u, '值', text)
    await expectSent(api, CHIP_ARRAY, [{ op: 'NOT_CONTAINS', value: text }], `打完「${text}」`)
    await follow(api, u, CHIP_ARRAY, text, to, `不包含「${text}」→ ${LABEL[to]}`)
  })

  it.each(['NOT_IN', 'EQ'])('文字：用逗號打成兩個值的清單 → %s', async (to) => {
    const { api, u } = await fresh('居住城市')
    await pick(u, '比較', '是其中之一')
    await type(u, '值', '台北市，台中市')
    await expectSent(api, TEXT, [{ op: 'IN', value: ['台北市', '台中市'] }], '打完清單')
    await follow(api, u, TEXT, ['台北市', '台中市'], to, `清單 → ${LABEL[to]}`)
  })
})

describe('剛在畫面上點選的值換比較', () => {
  it.each(pairs(['金卡,白金', '鑽石、黑卡', '尊榮，VIP'], ['IN', 'NOT_IN']))(
    '固定選項：等於「%s」→ %s（整個值是一個選項）',
    async (tier, to) => {
      const { api, u } = await fresh('會員等級')
      await pick(u, '比較', '等於')
      await pick(u, '值', tier)
      await expectSent(api, ENUM, [{ op: 'EQ', value: tier }], `選好「${tier}」`)
      await follow(api, u, ENUM, tier, to, `等於「${tier}」→ ${LABEL[to]}`)
    },
  )

  it.each([
    [['金卡,白金'], 'EQ'],
    [['金卡,白金'], 'NOT_IN'],
    [['金卡,白金', '銀卡'], 'NEQ'],
  ])('固定選項：是其中之一點了 %j → %s', async (picked, to) => {
    const { api, u } = await fresh('會員等級')
    await pick(u, '比較', '是其中之一')
    for (const name of picked) await u.click(within(cardAt(2)).getByRole('button', { name }))
    await expectSent(api, ENUM, [{ op: 'IN', value: picked }], '點好選項')
    await follow(api, u, ENUM, picked, to, `點了 ${JSON.stringify(picked)} → ${LABEL[to]}`)
  })

  it.each(['CONTAINS_ALL', 'NOT_CONTAINS'])('多選清單（點選）：點了含逗號的建議值 → %s', async (to) => {
    const { api, u } = await fresh('興趣標籤')
    await pick(u, '比較', '包含任一個')
    await waitFor(() => within(cardAt(2)).getByRole('button', { name: '保養,彩妝' }))
    await u.click(within(cardAt(2)).getByRole('button', { name: '保養,彩妝' }))
    await expectSent(api, CHIP_ARRAY, [{ op: 'CONTAINS_ANY', value: ['保養,彩妝'] }], '點好建議值')
    await follow(api, u, CHIP_ARRAY, ['保養,彩妝'], to, `點了「保養,彩妝」→ ${LABEL[to]}`)
  })
})

describe('打了含千分位逗號的數字換比較', () => {
  it.each(['GT', 'BETWEEN', 'EQ'])('大於「1,000」→ %s：起值照留', async (to) => {
    const { api, u } = await fresh('累積點數')
    await pick(u, '比較', '至少')
    await type(u, '數值', '1,000')
    const card = () => cardAt(2)
    const sentLeaves = () => leaves(lastTry(api)!.definition.tree)
    await waitFor(() => expect(sentLeaves()).toEqual([STABLE, attr('points', 'GTE', 1000)]), { timeout: 3000 })
    const select = within(card()).getByLabelText<HTMLSelectElement>('比較')
    const label = { GT: '大於', BETWEEN: '介於', EQ: '等於' }[to]!
    await u.selectOptions(select, [...select.options].find((o) => squash(o.textContent) === label)!)
    const box = within(card()).getByLabelText<HTMLInputElement>(to === 'BETWEEN' ? '最小' : '數值')
    expect(box.value).toBe('1,000')
    if (to === 'BETWEEN') {
      expect(within(card()).getByLabelText<HTMLInputElement>('最大').value).toBe('')
      await waitFor(() => expect(main()).toContain('條件2還沒填完'))
      await waitFor(() => expect(sentLeaves()).toEqual([STABLE]), { timeout: 3000 })
    } else {
      await waitFor(() => expect(sentLeaves()).toEqual([STABLE, attr('points', to, 1000)]), { timeout: 3000 })
    }
  })
})
