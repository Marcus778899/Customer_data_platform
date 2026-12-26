// @vitest-environment jsdom
/** audience-builder-ui：圈人（驗收條件 1）與條件的新增、修改、刪除（驗收條件 2）。 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  S, addKind, all, and, attr, audiences, button, buttons, card, chip, chipOn, chosen, control, deferred, dialog,
  disabled, estimate, h1, has, hasNot, json, lastTry, leaves, link, longAgo, main, mockApi, openEdit, openNew,
  pick, reset, saved, sent, settle, squash, start, sumOver, type, user, waitText, type Definition, type Tree, type User,
} from './fixtures'

afterEach(() => {
  cleanup()
  reset()
})

async function sumCondition(u: User) {
  await addKind(u, '客戶做過的事')
  await pick(u, '事件', '完成訂單')
  await pick(u, '算什麼', '金額或數量')
  await pick(u, '哪個數字', '訂單金額')
  await pick(u, '怎麼算', '加總')
  await pick(u, '比較', '至少')
  await type(u, '數值', '50000')
  await pick(u, '期間', '最近')
  await type(u, '多久', '365')
  await pick(u, '單位', '天')
}
async function cityCondition(u: User, value: string) {
  await addKind(u, '客戶資料')
  await pick(u, '欄位', '居住城市')
  await pick(u, '比較', '等於')
  if (value) await type(u, '值', value)
}

describe('驗收 1：近一年消費滿 5 萬、超過 90 天沒買、排除某受眾', () => {
  it('全程下拉與輸入值，看得到白話說明、人數、樣本，最後儲存', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    has('你想找哪一群人？')
    has('還沒有條件')
    expect(disabled(button('儲存受眾'))).toBe(true)
    await u.type(screen.getByLabelText('受眾名稱'), '久未回購的大戶')

    await sumCondition(u)
    await addKind(u, '客戶做過的事')
    await pick(u, '事件', '完成訂單')
    await pick(u, '算什麼', '最後一次距今')
    await pick(u, '比較', '超過')
    await type(u, '多久', '90')
    await pick(u, '單位', '天')
    has('從來沒有「完成訂單」的人不算在內')

    await u.click(button(/排除一個受眾/))
    await pick(u, '要排除的受眾', '客訴處理中')

    await sent(api, sumOver(), longAgo)
    await waitFor(() => expect(lastTry(api)!.definition.exclusions).toEqual([{ type: 'segment', segment_id: S.complaint }]))
    expect(lastTry(api)!.segment_id).toBeUndefined()
    const tree = lastTry(api)!.definition.tree as { op: string }
    expect(tree.op).toBe('AND')

    await waitText('1,248')
    for (const s of [
      '最近365天', '內「完成訂單」的', '訂單金額加總至少50,000', '而且', '最後一次「完成訂單」', '超過90天前', '不包含在「客訴處理中」裡的人',
      '會圈到', '全部客戶', '48,210', '占全部客戶2.6%',
    ]) has(s)
    for (const s of ['張雅筑', '62,300', '128天前', '王大明', '歐陽志明', '未具名客戶']) await waitText(s)
    // 右欄只放 4 位
    hasNot('李佩珊')
    hasNot('林小華')

    // 代碼不手打、也不顯示
    for (const code of ['order_completed', 'properties.amount']) expect(main()).not.toContain(code)

    await u.click(button('儲存受眾'))
    await saved('久未回購的大戶')
    const post = api.of('POST', '/api/v1/audiences')
    expect(post).toHaveLength(1)
    expect(post[0].body!.name).toBe('久未回購的大戶')
    const def = post[0].body!.definition as Definition
    expect(leaves(def.tree)).toEqual([sumOver(), longAgo])
    expect(def.exclusions).toEqual([{ type: 'segment', segment_id: S.complaint }])
  })

  it('改條件停手後才重算（不逐字送）；舊回應晚到會丟棄', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await sumCondition(u)
    await sent(api, sumOver())
    expect(api.tries().flatMap((t) => leaves(t.definition.tree)).map((l) => l.value)).not.toContain(5)

    const slow = deferred()
    api.override = (c) => {
      if (c.path !== '/api/v1/audiences/estimate') return null
      const value = leaves((c.body!.definition as Definition).tree)[0].value
      return value === 60000 ? slow.promise : json(estimate(value === 70000 ? 333 : 1248))
    }
    await type(u, '數值', '60000')
    await sent(api, sumOver(60000))
    await type(u, '數值', '70000')
    await sent(api, sumOver(70000))
    await waitText('333')
    slow.resolve(json(estimate(999)))
    await settle()
    has('333')
    hasNot('999')
  })

  it('沒填完的條件不送算，並標出還沒填', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await sumCondition(u)
    await sent(api, sumOver())
    await cityCondition(u, '')
    await waitText('條件2還沒填完，先不算進去')
    has('還沒填')
    await settle()
    for (const t of api.tries()) expect(leaves(t.definition.tree).map((l) => l.type)).not.toContain('attribute')
    await type(u, '值', '台北市')
    await sent(api, sumOver(), attr('city', 'EQ', '台北市'))
    await waitFor(() => hasNot('還沒填完'))
  })

  it('數字欄填錯（5萬）：說明怎麼填，且不送', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await sumCondition(u)
    await sent(api, sumOver())
    await type(u, '數值', '5萬')
    await waitText('要填數字，例如50000。不要加單位。')
    await settle()
    for (const t of api.tries()) {
      for (const l of leaves(t.definition.tree)) expect(typeof l.value).toBe('number')
    }
  })
})

describe('三種條件、排除、組合的新增、修改、刪除', () => {
  it('三種條件都能新增；新條件接在最後、焦點在第一格', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await cityCondition(u, '台北市')
    await addKind(u, '客戶做過的事')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('事件')
    await pick(u, '事件', '加入購物車')
    await pick(u, '算什麼', '有沒有做過')
    await pick(u, '期間', '從以前到現在')
    await addKind(u, '在不在某個受眾')
    expect(['是否在裡面', '受眾']).toContain(document.activeElement?.getAttribute('aria-label'))
    await pick(u, '是否在裡面', '不在')
    await pick(u, '受眾', '近期活躍客戶')
    await waitFor(() => {
      const got = leaves(lastTry(api)!.definition.tree).map((l) => ({ ...l, time_window: l.time_window ?? undefined }))
      expect(got).toEqual([
        attr('city', 'EQ', '台北市'),
        { type: 'behavior', event: 'cart_added', occurrence: 'ANY' },
        { type: 'segment', segment_id: S.active, is_member: false },
      ])
    })
    for (const s of ['「居住城市」', '台北市', '加入購物車', '近期活躍客戶']) has(s)
  })

  it('任一符合 → OR；改回全部符合 → AND', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await cityCondition(u, '台北市')
    await cityCondition(u, '高雄市')
    await u.click(button('任一符合'))
    expect(button('任一符合').getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect((lastTry(api)!.definition.tree as { op: string }).op).toBe('OR'))
    has('或')
    await u.click(button('全部符合'))
    await waitFor(() => expect((lastTry(api)!.definition.tree as { op: string }).op).toBe('AND'))
  })

  it('移除條件後可復原一次', async () => {
    const api = mockApi()
    const u = user()
    await openEdit(u)
    await sent(api, sumOver(), longAgo)
    await u.click(button('移除條件 1'))
    await sent(api, longAgo)
    expect(card(1).contains(document.activeElement)).toBe(true)
    await u.click(button('復原'))
    await sent(api, sumOver(), longAgo)
    expect(buttons('復原')).toHaveLength(0)
  })

  it('編輯既有受眾：帶出原本的值，修改後試算帶 segment_id', async () => {
    const api = mockApi()
    const u = user()
    await openEdit(u)
    await waitFor(() => expect(chosen(control('要排除的受眾'))).toBe('客訴處理中'))
    await waitFor(() => expect(chosen(control('事件', 0))).toBe('完成訂單'))
    expect(chosen(control('算什麼', 0))).toBe('金額或數量')
    expect(chosen(control('算什麼', 1))).toBe('最後一次距今')
    expect(control<HTMLInputElement>('數值').value.replace(/,/g, '')).toBe('50000')
    await type(u, '數值', '60000')
    await sent(api, sumOver(60000), longAgo)
    expect(lastTry(api)!.segment_id).toBe(S.sleep)
  })

  it('排除可新增、改選、移除', async () => {
    const api = mockApi()
    const u = user()
    await openEdit(u)
    await pick(u, '要排除的受眾', 'VIP 名單', 0)
    await waitFor(() => expect(lastTry(api)?.definition.exclusions).toEqual([{ type: 'segment', segment_id: S.vip }]))
    await u.click(button(/排除一個受眾/))
    await pick(u, '要排除的受眾', '客訴處理中')
    await waitFor(() =>
      expect(lastTry(api)?.definition.exclusions).toEqual([
        { type: 'segment', segment_id: S.vip },
        { type: 'segment', segment_id: S.complaint },
      ]),
    )
    await u.click(button('不排除VIP 名單'))
    await waitFor(() => expect(lastTry(api)?.definition.exclusions).toEqual([{ type: 'segment', segment_id: S.complaint }]))
  })

  it('一組條件：可新增、移除', async () => {
    mockApi()
    const u = user()
    await openNew(u)
    await cityCondition(u, '台北市')
    await u.click(button(/^一組條件/))
    await waitText('這一組裡')
    await u.click(button(/移除這組/))
    await waitFor(() => hasNot('這一組裡'))
    expect(all('欄位')).toHaveLength(1)
  })

  const grouped = (): Tree =>
    and(sumOver(), { op: 'OR', children: [attr('member_tier', 'EQ', '一般'), attr('city', 'EQ', '台北市')] })

  function withTree(tree: Tree) {
    const data = audiences()
    data[0].definition = { tree, exclusions: [] }
    return mockApi({ audiences: data })
  }

  it('組內的條件可改、可加、可移除；多於一個時「但不可以是」停用，只剩一個可選', async () => {
    const api = withTree(grouped())
    const u = user()
    await openEdit(u)
    await waitText('這一組裡')
    expect(disabled(button('但不可以是'))).toBe(true)
    await pick(u, '值', '金卡', 0)
    await sent(api, sumOver(), attr('member_tier', 'EQ', '金卡'), attr('city', 'EQ', '台北市'))

    const before = buttons(/^移除條件/).length
    await u.click(button(/加入這一組/))
    if (buttons(/^移除條件/).length === before) await addKind(u, '客戶資料')
    await waitFor(() => expect(buttons(/^移除條件/)).toHaveLength(before + 1))
    await u.click(buttons(/^移除條件/).at(-1)!)

    await u.click(button('移除條件 2b'))
    await sent(api, sumOver(), attr('member_tier', 'EQ', '金卡'))
    expect(disabled(button('但不可以是'))).toBe(false)
    await u.click(button('但不可以是'))
    await waitFor(() => {
      const tree = lastTry(api)!.definition.tree as { op: string; children: Tree[] }
      expect(tree.children[1]).toEqual({ op: 'NOT', children: [attr('member_tier', 'EQ', '金卡')] })
    })
    has('不可以是')
  })

  it('API 建立的更深結構照樣顯示、可改', async () => {
    const deep = and(sumOver(), {
      op: 'OR',
      children: [attr('city', 'EQ', '台北市'), and(attr('city', 'EQ', '台中市'), attr('city', 'EQ', '台南市'))],
    })
    const api = withTree(deep)
    const u = user()
    await openEdit(u)
    await waitFor(() => expect(all('值')).toHaveLength(3))
    await type(u, '值', '高雄市')
    await sent(api, sumOver(), attr('city', 'EQ', '台北市'), attr('city', 'EQ', '台中市'), attr('city', 'EQ', '高雄市'))
  })

  it('條件滿 50 個：加入鈕停用並說明', async () => {
    withTree(and(...Array.from({ length: 50 }, (_, i) => attr('city', 'EQ', `城市${i}`))))
    await openEdit(user())
    await waitText('最多50個條件')
    for (const k of ['客戶做過的事', '客戶資料', '在不在某個受眾']) {
      expect(disabled(screen.getAllByRole('button', { name: new RegExp(`^${k}`) }).at(-1)!)).toBe(true)
    }
  })

  it('排除滿 20 個：加入鈕停用', async () => {
    const data = audiences()
    data[0].definition = { tree: sumOver(), exclusions: Array.from({ length: 20 }, () => ({ type: 'segment' as const, segment_id: S.vip })) }
    mockApi({ audiences: data })
    await openEdit(user())
    await waitFor(() => expect(all('要排除的受眾')).toHaveLength(20))
    expect(disabled(button(/排除一個受眾/))).toBe(true)
  })

  it('沒有要排除的、也沒有條件時的起點：三種例子可直接開始', async () => {
    mockApi()
    const u = user()
    await openNew(u)
    await u.click(button(/^在不在某個受眾/))
    await pick(u, '受眾', 'VIP 名單')
    await waitText('VIP 名單')
  })

  it('固定選項用點選，可多選、可取消', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '會員等級')
    await pick(u, '比較', '是其中之一')
    await u.click(chip('銀卡'))
    await u.click(chip('金卡'))
    await sent(api, attr('member_tier', 'IN', ['銀卡', '金卡']))
    expect(chipOn(chip('金卡'))).toBe(true)
    await u.click(chip('銀卡'))
    await sent(api, attr('member_tier', 'IN', ['金卡']))
    expect(chipOn(chip('銀卡'))).toBe(false)
  })

  it('文字欄位打字時用 /values 給建議', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    await cityCondition(u, '台')
    await waitFor(() => expect(api.of('GET', '/api/v1/fields/F-p-city/values').length).toBeGreaterThan(0))
    await waitFor(() => {
      const found = [...document.querySelectorAll('option, [role="option"]')].some(
        (o) => o.textContent?.includes('台中市') || o.getAttribute('value') === '台中市',
      )
      expect(found).toBe(true)
    })
  })

  it('鍵盤可完成：Enter 新增與移除、空白鍵點選項，自製的按鈕可聚焦', async () => {
    const api = mockApi()
    const u = user()
    await openNew(u)
    screen.getAllByRole('button', { name: /^客戶資料/ }).at(-1)!.focus()
    await u.keyboard('{Enter}')
    await pick(u, '欄位', '會員等級')
    await pick(u, '比較', '是其中之一')
    chip('金卡').focus()
    await u.keyboard(' ')
    await sent(api, attr('member_tier', 'IN', ['金卡']))
    for (const el of document.querySelectorAll('main [role="button"]:not(button)')) expect(el.getAttribute('tabindex')).toBe('0')
    button('移除條件 1').focus()
    await u.keyboard('{Enter}')
    await waitFor(() => expect(buttons('移除條件 1')).toHaveLength(0))
  })

  it('沒有任何受眾可選時，受眾選單旁給「新增受眾」連結', async () => {
    mockApi({ audiences: [] })
    const u = user()
    start()
    await waitText('還沒有受眾')
    await u.click(screen.getAllByRole('link', { name: /新增受眾/ })[0])
    await h1('新的受眾')
    await addKind(u, '在不在某個受眾')
    await waitFor(() => expect(link(/新增受眾/)).toBeTruthy())
  })

  it('窄螢幕底部列的內容：人數與「看樣本」', async () => {
    mockApi()
    const u = user()
    await openEdit(u)
    await waitText('1,248')
    const see = button('看樣本')
    expect(squash(see.parentElement!.textContent)).toContain('1,248')
    await u.click(see)
    expect(squash((await dialog()).textContent)).toContain('張雅筑')
  })

  it('看 20 位樣本：對話框，換一批會重抽', async () => {
    const api = mockApi()
    const u = user()
    await openEdit(u)
    await u.click(await screen.findByRole('button', { name: /看 20 位樣本/ }))
    const d = await dialog()
    await waitFor(() => expect(squash(d.textContent)).toContain('林小華'))
    expect(squash(d.textContent)).toContain('訂單金額加總62,300')
    const calls = () => api.of('POST', '/api/v1/audiences/sample').length + api.of('GET', /\/sample$/).length
    const before = calls()
    await u.click(within(d).getByRole('button', { name: '換一批' }))
    await waitFor(() => expect(calls()).toBeGreaterThan(before))
  })
})
