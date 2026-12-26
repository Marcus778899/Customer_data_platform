// @vitest-environment jsdom
/** audience-builder-ui：每種運算子與時間（驗收條件 2；用語見設計稿 ae-ops、值的型別見 audience.md §3、§4）。 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addKind, all, attr, button, buttons, chip, control, has, leaves, lastTry, mockApi, openNew, options, pick, reset, sent, settle,
  type, user, waitText, type Api, type Leaf,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

async function attribute(field: string) {
  const api = mockApi()
  const u = user()
  await openNew(u)
  await addKind(u, '客戶資料')
  await pick(u, '欄位', field)
  return { api, u }
}
async function behavior(event = '完成訂單') {
  const api = mockApi()
  const u = user()
  await openNew(u)
  await addKind(u, '客戶做過的事')
  await pick(u, '事件', event)
  return { api, u }
}
const menu = async (expected: string[]) => {
  await waitFor(() => expect(options(control('比較'))).toEqual(expected))
}
const dateInputs = () => [...document.querySelectorAll<HTMLInputElement>('main input[type="date"]')]
const setDate = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } })

describe('客戶資料：比較選單與值的型別', () => {
  it('文字：清單、單值、多值（逗號分隔）', async () => {
    const { api, u } = await attribute('居住城市')
    await menu(['等於', '不等於', '包含', '不包含', '開頭是', '結尾是', '是其中之一', '不是其中任何一個', '有填', '沒填'])
    for (const [label, op] of [['等於', 'EQ'], ['不等於', 'NEQ'], ['包含', 'CONTAINS'], ['不包含', 'NOT_CONTAINS'], ['開頭是', 'STARTS_WITH'], ['結尾是', 'ENDS_WITH']]) {
      await pick(u, '比較', label)
      await type(u, '值', '台北')
      await sent(api, attr('city', op, '台北'))
    }
  })

  it('文字：是其中之一、不是其中任何一個、有填、沒填', async () => {
    const { api, u } = await attribute('居住城市')
    for (const [label, op] of [['是其中之一', 'IN'], ['不是其中任何一個', 'NOT_IN']]) {
      await pick(u, '比較', label)
      await type(u, '值', '台北市, 新北市, 基隆市')
      await sent(api, attr('city', op, ['台北市', '新北市', '基隆市']))
    }
    for (const [label, op] of [['有填', 'IS_NOT_NULL'], ['沒填', 'IS_NULL']]) {
      await pick(u, '比較', label)
      expect(all('值')).toHaveLength(0)
      await sent(api, attr('city', op))
    }
  })

  it('數字：送 number；介於填兩格', async () => {
    const { api, u } = await attribute('累積點數')
    await menu(['大於', '至少', '小於', '至多', '介於', '等於', '不等於', '有填', '沒填'])
    for (const [label, op] of [['大於', 'GT'], ['至少', 'GTE'], ['小於', 'LT'], ['至多', 'LTE'], ['等於', 'EQ'], ['不等於', 'NEQ']]) {
      await pick(u, '比較', label)
      await type(u, '數值', '1000')
      await sent(api, attr('points', op, 1000))
    }
    await pick(u, '比較', '介於')
    await type(u, '最小', '1000')
    await type(u, '最大', '5000')
    await sent(api, attr('points', 'BETWEEN', [1000, 5000]))
  })

  it('是或否：直接選，送 boolean', async () => {
    const { api, u } = await attribute('已綁定 LINE')
    await menu(['是', '否', '有填', '沒填'])
    await pick(u, '比較', '是')
    await sent(api, attr('line_bound', 'EQ', true))
    await pick(u, '比較', '否')
    await sent(api, attr('line_bound', 'EQ', false))
    await pick(u, '比較', '沒填')
    await sent(api, attr('line_bound', 'IS_NULL'))
  })

  it('固定選項：等於／不等於從選項挑；不是其中任何一個可多挑', async () => {
    const { api, u } = await attribute('會員等級')
    await menu(['等於', '不等於', '是其中之一', '不是其中任何一個', '有填', '沒填'])
    for (const [label, op] of [['等於', 'EQ'], ['不等於', 'NEQ']]) {
      await pick(u, '比較', label)
      await pick(u, '值', '金卡')
      await sent(api, attr('member_tier', op, '金卡'))
    }
    // 切換前可能保留已選的金卡：沒選到才點
    await pick(u, '比較', '不是其中任何一個')
    const gold = chip('金卡')
    if (!(gold.getAttribute('aria-pressed') === 'true' || (gold as HTMLInputElement).checked)) await u.click(gold)
    await sent(api, attr('member_tier', 'NOT_IN', ['金卡']))
  })

  it('多選清單（有建議值）：包含任一個、全部包含用點選；是空的不帶值', async () => {
    const { api, u } = await attribute('興趣標籤')
    await menu(['包含任一個', '全部包含', '不包含', '是空的', '有填', '沒填'])
    await pick(u, '比較', '包含任一個')
    await waitFor(() => chip('保養'))
    await u.click(chip('保養'))
    await sent(api, attr('interests', 'CONTAINS_ANY', ['保養']))
    await pick(u, '比較', '全部包含')
    await u.click(chip('彩妝'))
    await waitFor(() => {
      const leaf = leaves(lastTry(api)!.definition.tree)[0]
      expect(leaf.operator).toBe('CONTAINS_ALL')
      expect(leaf.value).toContain('彩妝')
    })
    await pick(u, '比較', '是空的')
    await sent(api, attr('interests', 'IS_EMPTY'))
  })

  it('多選清單（沒有建議值）：自己打；不包含一次一個字串', async () => {
    const { api, u } = await attribute('過敏原')
    await pick(u, '比較', '不包含')
    await type(u, '值', '花生')
    await sent(api, attr('allergens', 'NOT_CONTAINS', '花生'))
    await pick(u, '比較', '包含任一個')
    await type(u, '值', '花生, 蝦')
    await sent(api, attr('allergens', 'CONTAINS_ANY', ['花生', '蝦']))
  })

  it('日期：清單；早於、晚於、介於送 YYYY-MM-DD', async () => {
    const { api, u } = await attribute('生日')
    await menu(['早於', '晚於', '介於', '在最近', '超過（多久以前）', '在未來', '每年這天在未來', '有填', '沒填'])
    for (const [label, op] of [['早於', 'BEFORE'], ['晚於', 'AFTER']]) {
      await pick(u, '比較', label)
      await waitFor(() => expect(dateInputs()).toHaveLength(1))
      setDate(dateInputs()[0], '2000-01-31')
      await sent(api, attr('birthday', op, '2000-01-31'))
    }
    await pick(u, '比較', '介於')
    await waitFor(() => expect(dateInputs()).toHaveLength(2))
    setDate(dateInputs()[0], '1990-01-01')
    setDate(dateInputs()[1], '1999-12-31')
    await sent(api, attr('birthday', 'BETWEEN', ['1990-01-01', '1999-12-31']))
  })

  it('日期：期間與每年這天；沒有小時', async () => {
    const { api, u } = await attribute('生日')
    for (const [label, op] of [['在最近', 'WITHIN_LAST'], ['超過（多久以前）', 'MORE_THAN_AGO'], ['在未來', 'WITHIN_NEXT']]) {
      await pick(u, '比較', label)
      await type(u, '多久', '7')
      await pick(u, '單位', '天')
      expect(options(control('單位'))).not.toContain('小時')
      await sent(api, attr('birthday', op, 'P7D'))
    }
    await pick(u, '比較', '每年這天在未來')
    await type(u, '多久', '30')
    await sent(api, attr('birthday', 'ANNIVERSARY_WITHIN_NEXT', 'P30D'))
    has('每年')
  })

  it('日期與時間：小時、天；早於用平台時區換算', async () => {
    const api = mockApi()
    api.timeZone = 'Asia/Kolkata'
    const u = user()
    await openNew(u)
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '最近登入時間')
    await menu(['早於', '晚於', '介於', '在最近', '超過（多久以前）', '在未來', '有填', '沒填'])
    await pick(u, '比較', '在最近')
    await type(u, '多久', '12')
    await pick(u, '單位', '小時')
    await sent(api, attr('last_login_at', 'WITHIN_LAST', 'PT12H'))
    await pick(u, '比較', '早於')
    await waitFor(() => control('日期與時間'))
    fireEvent.change(control<HTMLInputElement>('日期與時間'), { target: { value: '2026-11-01T09:00' } })
    await waitFor(() => {
      const leaf = leaves(lastTry(api)!.definition.tree)[0]
      expect(leaf.operator).toBe('BEFORE')
      expect(String(leaf.value)).toMatch(/(Z|[+-]\d\d:\d\d)$/)
      expect(Date.parse(String(leaf.value))).toBe(Date.parse('2026-11-01T09:00:00+05:30'))
    })
    has('Asia/Kolkata')
  })
})

describe('客戶做過的事：每種算法', () => {
  const forever = (leaf: Leaf | undefined) => ({ ...leaf, time_window: leaf?.time_window ?? undefined })
  const lastLeaf = (api: Api) => leaves(lastTry(api)!.definition.tree)[0]
  const base = { type: 'behavior', event: 'order_completed' }

  it('算什麼的選項；有沒有做過、從來沒做過', async () => {
    const { api, u } = await behavior()
    expect(options(control('算什麼')).sort()).toEqual(
      ['有沒有做過', '從來沒做過', '做了幾次', '金額或數量', '有幾種不同的', '最後一次距今', '第一次距今'].sort(),
    )
    for (const [label, occurrence] of [['有沒有做過', 'ANY'], ['從來沒做過', 'NEVER']]) {
      await pick(u, '算什麼', label)
      await pick(u, '期間', '從以前到現在')
      await waitFor(() => expect(forever(lastLeaf(api))).toEqual({ ...base, occurrence }))
    }
  })

  it('做了幾次：每種比較與介於', async () => {
    const { api, u } = await behavior()
    await pick(u, '算什麼', '做了幾次')
    await pick(u, '期間', '從以前到現在')
    await menu(['大於', '至少', '小於', '至多', '介於', '等於', '不等於'])
    for (const [label, operator] of [['大於', 'GT'], ['至少', 'GTE'], ['小於', 'LT'], ['至多', 'LTE'], ['等於', 'EQ'], ['不等於', 'NEQ']]) {
      await pick(u, '比較', label)
      await type(u, '次數', '3')
      await waitFor(() => expect(forever(lastLeaf(api))).toEqual({ ...base, occurrence: 'COUNT', operator, value: 3 }))
    }
    await pick(u, '比較', '介於')
    await type(u, '最小', '2')
    await type(u, '最大', '8')
    await waitFor(() => expect(forever(lastLeaf(api))).toEqual({ ...base, occurrence: 'COUNT', operator: 'BETWEEN', value: [2, 8] }))
  })

  it('金額或數量：只列數字屬性；加總、平均、最大、最小', async () => {
    const { api, u } = await behavior()
    await pick(u, '算什麼', '金額或數量')
    await waitFor(() => expect(options(control('哪個數字')).sort()).toEqual(['商品件數', '訂單金額'].sort()))
    await pick(u, '哪個數字', '商品件數')
    await pick(u, '期間', '從以前到現在')
    await pick(u, '比較', '大於')
    await type(u, '數值', '10')
    for (const [label, fn] of [['加總', 'SUM'], ['平均', 'AVG'], ['最大', 'MAX'], ['最小', 'MIN']]) {
      await pick(u, '怎麼算', label)
      await waitFor(() =>
        expect(forever(lastLeaf(api))).toEqual({
          ...base, occurrence: 'AGGREGATE', aggregation: { function: fn, field: 'properties.item_count' }, operator: 'GT', value: 10,
        }),
      )
    }
  })

  it('有幾種不同的：列全部屬性、單位「種」', async () => {
    const { api, u } = await behavior()
    await pick(u, '算什麼', '有幾種不同的')
    await waitFor(() => expect(options(control('哪個屬性')).sort()).toEqual(['商品件數', '商品類別', '訂單金額'].sort()))
    await pick(u, '哪個屬性', '商品類別')
    await pick(u, '比較', '至少')
    await type(u, '種數', '3')
    await pick(u, '期間', '從以前到現在')
    await waitFor(() =>
      expect(forever(lastLeaf(api))).toEqual({
        ...base, occurrence: 'AGGREGATE', aggregation: { function: 'DISTINCT_COUNT', field: 'properties.category' }, operator: 'GTE', value: 3,
      }),
    )
    has('種')
  })

  it('最後一次、第一次距今：超過、不到；沒有期間選單', async () => {
    const { api, u } = await behavior()
    for (const [label, occurrence] of [['最後一次距今', 'LAST_OCCURRED'], ['第一次距今', 'FIRST_OCCURRED']]) {
      await pick(u, '算什麼', label)
      await menu(['超過', '不到'])
      expect(all('期間')).toHaveLength(0)
      for (const [cmp, operator] of [['超過', 'MORE_THAN_AGO'], ['不到', 'WITHIN_LAST']]) {
        await pick(u, '比較', cmp)
        await type(u, '多久', '30')
        await pick(u, '單位', '天')
        await sent(api, { ...base, occurrence, operator, value: 'P30D' })
      }
    }
    has('從來沒有「完成訂單」的人不算在內')
  })
})

describe('期間', () => {
  async function count(event = '瀏覽商品') {
    const { api, u } = await behavior(event)
    await pick(u, '算什麼', '做了幾次')
    await pick(u, '比較', '至少')
    await type(u, '次數', '5')
    return { api, u }
  }
  const leaf = { type: 'behavior', event: 'product_viewed', occurrence: 'COUNT', operator: 'GTE', value: 5 }
  const relative = (api: Api, last: string) => {
    return sent(api, { ...leaf, time_window: { kind: 'RELATIVE', last } })
  }

  it('最近：小時、天、個月（30 天）、年（365 天），說明寫天數', async () => {
    const { api, u } = await count()
    await pick(u, '期間', '最近')
    expect(options(control('單位')).sort()).toEqual(['小時', '天', '個月', '年'].sort())
    await type(u, '多久', '12')
    await pick(u, '單位', '小時')
    await relative(api, 'PT12H')
    await type(u, '多久', '3')
    await pick(u, '單位', '個月')
    await relative(api, 'P90D')
    await waitText('最近90天')
    has('3個月以90天計算')
    await type(u, '多久', '2')
    await pick(u, '單位', '年')
    await relative(api, 'P730D')
    await waitText('最近730天')
  })

  it('指定日期區間：以平台時區換算、結束日含當天、同一天可選', async () => {
    const api = mockApi()
    api.timeZone = 'Asia/Kolkata'
    const u = user()
    await openNew(u)
    await addKind(u, '客戶做過的事')
    await pick(u, '事件', '瀏覽商品')
    await pick(u, '算什麼', '有沒有做過')
    await pick(u, '期間', '指定日期區間')
    await waitFor(() => expect((control<HTMLInputElement>('從')).disabled).toBe(false))
    const range = (from: string, to: string) =>
      waitFor(() => {
        const w = leaves(lastTry(api)!.definition.tree)[0].time_window as { kind: string; from: string; to: string }
        expect(w.kind).toBe('ABSOLUTE')
        expect(w.from).toMatch(/(Z|[+-]\d\d:\d\d)$/)
        expect(Date.parse(w.from)).toBe(Date.parse(from))
        expect(Date.parse(w.to)).toBe(Date.parse(to))
      })
    setDate(control<HTMLInputElement>('從'), '2026-11-01')
    setDate(control<HTMLInputElement>('到'), '2026-11-11')
    await range('2026-11-01T00:00:00+05:30', '2026-11-12T00:00:00+05:30')
    has('結束日含當天')
    has('Asia/Kolkata')
    setDate(control<HTMLInputElement>('到'), '2026-11-01')
    await range('2026-11-01T00:00:00+05:30', '2026-11-02T00:00:00+05:30')

    // 結束早於開始：標錯、不送
    const before = api.tries().length
    setDate(control<HTMLInputElement>('到'), '2026-10-31')
    await settle()
    for (const t of api.tries().slice(before)) expect(leaves(t.definition.tree)).toHaveLength(0)
    expect(control('到').getAttribute('aria-invalid') === 'true' || document.querySelector('main [role="alert"]') !== null).toBe(true)
  })

  it('平台時區取不到：日期輸入停用，可重試，不退回瀏覽器時區', async () => {
    const api = mockApi()
    let fail = true
    api.override = (c) =>
      c.path === '/api/v1/settings' && fail
        ? new Response('{"code":"INTERNAL_ERROR","status":500}', { status: 500, headers: { 'Content-Type': 'application/problem+json' } })
        : null
    const u = user()
    await openNew(u)
    await addKind(u, '客戶做過的事')
    await pick(u, '事件', '瀏覽商品')
    await pick(u, '算什麼', '有沒有做過')
    await pick(u, '期間', '指定日期區間')
    await waitText('平台時區載入失敗')
    expect(control<HTMLInputElement>('從').disabled).toBe(true)
    expect(control<HTMLInputElement>('到').disabled).toBe(true)
    fail = false
    await u.click(button('重試'))
    await waitFor(() => expect(control<HTMLInputElement>('從').disabled).toBe(false))
  })

  it('從客戶的某個日期算起：只列客戶的日期欄位；之後、之前', async () => {
    const { api, u } = await count()
    await pick(u, '期間', '從客戶的某個日期算起')
    await waitFor(() => expect(options(control('哪個日期'))).toContain('註冊日'))
    expect(options(control('哪個日期'))).not.toContain('居住城市')
    await pick(u, '哪個日期', '註冊日')
    await type(u, '多久', '30')
    await pick(u, '單位', '天')
    for (const [label, direction] of [['之後', 'AFTER'], ['之前', 'BEFORE']]) {
      await pick(u, '方向', label)
      await sent(api, { ...leaf, time_window: { kind: 'PROFILE_RELATIVE', anchor_field: 'registered_at', offset: 'P30D', direction } })
    }
  })

  it('只算某些事件：加、改、全部／任一、不篩選了', async () => {
    const { api, u } = await count('完成訂單')
    await pick(u, '期間', '從以前到現在')
    await u.click(button(/只算某些事件/))
    await pick(u, '事件屬性', '商品類別')
    await pick(u, '比較', '等於')
    await pick(u, '值', '彩妝')
    const filter = () => leaves(lastTry(api)!.definition.tree)[0].event_filter as { op?: string; children?: unknown[] }
    const flat = () => {
      const f = filter()
      return f.children ?? [f]
    }
    await waitFor(() => expect(flat()).toEqual([attr('properties.category', 'EQ', '彩妝')]))
    await u.click(button(/再加一項/))
    await pick(u, '事件屬性', '訂單金額')
    await pick(u, '比較', '至少')
    await type(u, '數值', '1000')
    await waitFor(() => expect(flat()).toEqual([attr('properties.category', 'EQ', '彩妝'), attr('properties.amount', 'GTE', 1000)]))
    expect(filter().op).toBe('AND')
    await u.click(buttons('任一符合').at(-1)!)
    await waitFor(() => expect(filter().op).toBe('OR'))
    await u.click(button('不篩選了'))
    await waitFor(() => expect(leaves(lastTry(api)!.definition.tree)[0].event_filter ?? null).toBeNull())
  })
})
