// @vitest-environment jsdom
/** 節點表（review-diff.md 2.1、2.4、3.2；review.md 6.3 第 8 列、6.7） */
import { describe, expect, it } from 'vitest'
import {
  HIDDEN, NAME, SAME, SEG, add, all, audience, card, def, expectNothing, leaf, line, lines, msg, nd, overview, patch, rowOf, seg, setup, show,
  texts, type Def, type N, type Open,
} from './fixtures'

setup()

/** 只差一個節點 x_1（沒有接任何線、也沒有人接它） */
const withX = (x: N) => add(line(), x)
const x = (type: string, config: Record<string, unknown> = {}, name: string | null = '這一步') => nd('x_1', type, config, {}, name)
const compare = (a: N, b: N, extra: Partial<Open> = {}) => show({ base: withX(a), draft: withX(b), ...extra })
const only = () => {
  expect(overview()?.[1]).toBe('修改 1 個')
  const rows = texts('節點')
  expect(rows).toHaveLength(1)
  return rows[0]
}
const PINS = { [SEG.vip]: 2 }
/** x() 的 undefined 會被換成預設名稱，要整個拿掉鍵 */
const noName = (n: N) => Object.fromEntries(Object.entries(n).filter(([k]) => k !== 'name')) as unknown as N

describe('2.1 算修改（正反兩個方向）', () => {
  const CASES: [string, N, N, string, string][] = [
    ['名稱不同', x('EndNode', {}, '甲'), x('EndNode', {}, '乙'), '甲・旅程到這裡結束', '乙・旅程到這裡結束'],
    ['種類不同、設定都空', x('EndNode'), x('MergeNode'), '這一步・「結束」節點：旅程到這裡結束', '這一步・「合流」節點：兩條路在此會合'],
    ['條件的先後', x('ConditionNode', { condition: all(leaf('tier', 'EQ', 'a'), leaf('city', 'EQ', 'b')) }),
      x('ConditionNode', { condition: all(leaf('city', 'EQ', 'b'), leaf('tier', 'EQ', 'a')) }),
      '這一步・「會員分級」等於 a 且 「所在城市」等於 b', '這一步・「所在城市」等於 b 且 「會員分級」等於 a'],
    ['一樣寫不懂、但不同的時間', x('WaitDelayNode', { duration: 'PT1.5S' }), x('WaitDelayNode', { duration: 'PT2.5S' }), '這一步・等 PT1.5S', '這一步・等 PT2.5S'],
  ]
  it.each(CASES.flatMap(([t, a, b, sa, sb]) => [[`${t}（前→後）`, a, b, sa, sb] as const, [`${t}（後→前）`, b, a, sb, sa] as const]))(
    '%s',
    async (_t, a, b, before, after) => {
      await compare(a, b)
      expect(only().slice(1)).toEqual(['修改', before, after])
    },
  )

  it.each([[500, '500'], ['500', 500]])('500 與 "500"（%j → %j）', async (a, b) => {
    const c = (v: unknown) => x('ConditionNode', { condition: all(leaf('total_spent', 'GT', v)) })
    await compare(c(a), c(b))
    expect(only().slice(2)).toEqual(['這一步・「累積消費」大於 500', `這一步・「累積消費」大於 500${SAME}`])
  })
})

describe('2.1 不算修改（正反兩個方向）', () => {
  const wait = (config: Record<string, unknown>) => x('WaitForEventNode', { event_name: 'order_completed', ...config })
  const aud = (config: Record<string, unknown>) => x('AudienceSourceNode', { segment_id: SEG.value, ...config })
  const split = (v: Record<string, unknown>) => x('SplitTestNode', { variants: [{ port: 'v1', label: 'A 組', weight: 100, ...v }] })
  const CASES: [string, N, N][] = [
    ['名稱前後空白', x('EndNode', {}, '甲'), x('EndNode', {}, '  甲 ')],
    ['名稱 null 與空字串', x('EndNode', {}, null), x('EndNode', {}, '')],
    ['名稱 null 與只有空白', x('EndNode', {}, null), x('EndNode', {}, '   ')],
    ['名稱 null 與沒寫', x('EndNode', {}, null), noName(x('EndNode'))],
    ['沒有名稱與名稱剛好是種類名', x('EndNode', {}, null), x('EndNode', {}, '結束')],
    ['設定的鍵順序', x('SendMessageNode', { template_id: 't', channel_id: 'a' }), x('SendMessageNode', { channel_id: 'a', template_id: 't' })],
    ['template_id 前後空白', x('SendMessageNode', msg()), x('SendMessageNode', msg({ template_id: ' tpl ' }))],
    ['channel_id 前後空白', x('SendMessageNode', msg()), x('SendMessageNode', msg({ channel_id: 'a  ' }))],
    ['duration P7D 與 PT168H', x('WaitDelayNode', { duration: 'P7D' }), x('WaitDelayNode', { duration: 'PT168H' })],
    ['duration PT1H 與 PT3600S', x('WaitDelayNode', { duration: 'PT1H' }), x('WaitDelayNode', { duration: 'PT3600S' })],
    ['duration P1DT12H 與 PT36H', x('WaitDelayNode', { duration: 'P1DT12H' }), x('WaitDelayNode', { duration: 'PT36H' })],
    ['timeout P1D 與 PT24H', wait({ timeout: 'P1D' }), wait({ timeout: 'PT24H' })],
    ['debounce PT24H 與沒寫', aud({}), aud({ debounce: 'PT24H' })],
    ['is_control 沒寫與 false', split({}), split({ is_control: false })],
    ['is_control 沒寫與 null', split({}), split({ is_control: null })],
  ]
  it('「沒寫」那一筆真的沒有 name 鍵', () => expect('name' in noName(x('EndNode'))).toBe(false))

  it.each(CASES.flatMap(([t, a, b]) => [[`${t}（前→後）`, a, b] as const, [`${t}（後→前）`, b, a] as const]))('%s', async (_t, a, b) => {
    await compare(a, b)
    expectNothing()
  })

  it('只搬動畫布位置', async () => {
    const at = (px: number) => ({ layout: { nodes: { wait_1: { x: px, y: 0 } } } })
    await show({ draft: { ...line(), ...at(400) }, base: { ...line(), ...at(10) } })
    expectNothing()
  })

  it('接到哪裡換了不算修改節點', async () => {
    await show({ draft: patch(line(), 'wait_1', { outputs: { next: 'end_1' } }), base: line() })
    expect(overview()).toEqual(['沒有改', '沒有改', '改了 1 處'])
  })
})

/* ---------- 3.2 新增節點的下一步 ---------- */
describe('3.2 新增節點', () => {
  const T: N[] = [nd('t_a', 'SendMessageNode', msg(), {}, '提醒信'), nd('t_end', 'EndNode', {}, {}, null)]
  async function added(n: N) {
    const base = add(line(), ...T)
    await show({ base, draft: add(base, n) })
    return rowOf('節點', n.name!)
  }
  const block = (cell: Element, text: string) =>
    expect([...cell.querySelectorAll('div, p, li')].some((e) => e.textContent === text), `「${text}」要自己一行`).toBe(true)

  it('接了 1 個：另一行「下一步：「X」」', async () => {
    const r = await added(nd('x_1', 'WaitDelayNode', { duration: 'P2D' }, { next: 't_a' }, '這一步'))
    expect(r[3].textContent).toBe('等 2 天下一步：「提醒信」')
    block(r[3], '下一步：「提醒信」')
  })

  it('接了 2 個：照出口順序一行一個（outputs 的鍵順序反過來也一樣）；沒名稱的目標寫種類名', async () => {
    const r = await added(nd('x_1', 'ConditionNode', { condition: all(leaf('tier', 'EQ', 'gold')) }, { no: 't_end', yes: 't_a' }, '這一步'))
    expect(r[3].textContent).toBe('「會員分級」等於 gold下一步是：「提醒信」否：「結束」')
    expect(lines(r[3])).toEqual(['是：「提醒信」', '否：「結束」'])
  })

  it('等事件：事件發生時、逾時沒等到', async () => {
    const r = await added(nd('x_1', 'WaitForEventNode', { event_name: 'order_completed', timeout: 'P1D' }, { timeout: 't_end', occurred: 't_a' }, '這一步'))
    expect(lines(r[3])).toEqual(['事件發生時：「提醒信」', '逾時沒等到：「結束」'])
  })

  it('訊息「被略過時」有接：出口名稱不要括號', async () => {
    const r = await added(nd('x_1', 'SendMessageNode', msg(), { sent: 't_end', skipped: 't_a' }, '這一步'))
    expect(lines(r[3])).toEqual(['送出後：「結束」', '被略過時：「提醒信」'])
  })

  it('訊息「被略過時」沒接：只寫接了的那一個', async () => {
    const r = await added(nd('x_1', 'SendMessageNode', msg(), { sent: 't_end' }, '這一步'))
    expect(r[3].textContent).toBe('行銷訊息，範本 tpl・管道 a下一步：「結束」')
  })

  it('A/B：組名用原字（含括號），沒有組名寫第 N 組', async () => {
    const variants = [{ port: 'v1', label: 'B 組（八折）', weight: 50 }, { port: 'v2', label: '', weight: 50 }]
    const r = await added(nd('x_1', 'SplitTestNode', { variants }, { v2: 't_end', v1: 't_a' }, '這一步'))
    expect(lines(r[3])).toEqual(['B 組（八折）：「提醒信」', '第 2 組：「結束」'])
  })

  it('一條線都沒接：不寫「下一步」', async () => {
    const r = await added(nd('x_1', 'WaitDelayNode', { duration: 'P2D' }, {}, '這一步'))
    expect(r[3].textContent).toBe('等 2 天')
  })

  it.each([
    ['結束', nd('x_1', 'EndNode', {}, { next: 't_a' }, '這一步'), '旅程到這裡結束'],
    ['達標', nd('x_1', 'GoalNode', { goal_id: 'purchase' }, { next: 't_a' }, '這一步'), '客戶在這裡達標，目標 purchase'],
  ])('%s 不寫下一步', async (_t, n, text) => {
    expect((await added(n))[3].textContent).toBe(text)
  })

  it('刪除的節點不寫原本接到哪裡', async () => {
    const n = nd('x_1', 'WaitDelayNode', { duration: 'P2D' }, { next: 't_a' }, '這一步')
    const base = add(line(), ...T)
    await show({ base: add(base, n), draft: base })
    expect(rowOf('節點', '這一步')[2].textContent).toBe('等 2 天')
  })
})

/* ---------- 3.2 寫法 ---------- */
describe('3.2 開始、結束、達標、對照組', () => {
  it('開始', async () => {
    await show({ base: line(), draft: patch(line(), 'start', { name: '起點' }) })
    expect(texts('節點')).toEqual([['起點', '修改', '開始・旅程從這裡開始', '起點・旅程從這裡開始']])
  })

  it('結束只改名稱', async () => {
    await show({ base: line(), draft: patch(line(), 'end_1', { name: '感謝頁' }) })
    expect(texts('節點')).toEqual([['感謝頁', '修改', '結束・旅程到這裡結束', '感謝頁・旅程到這裡結束']])
  })

  it.each([{}, { goal_id: '' }, { goal_id: null }])('達標沒填目標 %j', async (config) => {
    await compare(x('GoalNode', config), x('GoalNode', { goal_id: 'purchase' }))
    expect(only().slice(2)).toEqual(['這一步・客戶在這裡達標，尚未設定目標', '這一步・客戶在這裡達標，目標 purchase'])
  })

  const split = (a: Record<string, unknown>, b: Record<string, unknown> = {}) =>
    x('SplitTestNode', { variants: [{ port: 'v1', label: 'A 組', weight: 50, ...a }, { port: 'v2', label: 'B 組', weight: 50, ...b }] })

  it('對照組：組名後面加（對照組）', async () => {
    await compare(split({}), split({ is_control: true }))
    expect(only().slice(2)).toEqual(['這一步・2 組：A 組 50%、B 組 50%', '這一步・2 組：A 組（對照組）50%、B 組 50%'])
  })

  it('組名裡已經有「對照組」就不重複', async () => {
    await compare(split({ label: '對照組' }), split({ label: '對照組', is_control: true }))
    expect(only()[3]).toBe(`這一步・2 組：對照組 50%、B 組 50%${SAME}`)
  })
})

describe('時間：換成秒再由大到小拆', () => {
  const CASES: [string, string][] = [
    ['P7D', '7 天'], ['PT168H', '7 天'], ['PT36H', '1 天 12 小時'], ['P1DT12H', '1 天 12 小時'], ['PT90M', '1 小時 30 分鐘'],
    ['PT90061S', '1 天 1 小時 1 分鐘 1 秒'], ['PT60S', '1 分鐘'], ['P1DT5M', '1 天 5 分鐘'], ['P0D', '0 秒'], ['PT0S', '0 秒'],
    ['PT1.5S', 'PT1.5S'], ['-P1D', '-P1D'], ['p7d', 'p7d'],
  ]
  it.each(CASES)('等待 %s → %s', async (iso, text) => {
    await compare(x('WaitDelayNode', { duration: 'PT7S' }), x('WaitDelayNode', { duration: iso }))
    expect(only()[3]).toBe(`這一步・等 ${text}`)
  })

  it('等事件的上限、受眾入口的間隔也一樣寫法', async () => {
    const base = add(line(), nd('w', 'WaitForEventNode', { event_name: 'order_completed', timeout: 'P1D' }, {}, '等下單'),
      nd('a', 'AudienceSourceNode', { segment_id: SEG.value }, {}, '受眾'))
    const draft = patch(patch(base, 'w', { config: { event_name: 'order_completed', timeout: 'PT36H' } }), 'a', { config: { segment_id: SEG.value, debounce: 'PT168H' } })
    await show({ base, draft })
    expect(rowOf('節點', '等下單')[3].textContent).toBe('等下單・最多 1 天 12 小時，事件「完成訂單」')
    expect(rowOf('節點', '受眾')[3].textContent).toContain('，7 天內再回來不算重新進入')
  })

  it('讀不懂的兩邊相同：不算修改', async () => {
    await compare(x('WaitDelayNode', { duration: 'p7d' }), x('WaitDelayNode', { duration: 'p7d' }))
    expectNothing()
  })

  it('p7d 與 P7D 不同：算', async () => {
    await compare(x('WaitDelayNode', { duration: 'p7d' }), x('WaitDelayNode', { duration: 'P7D' }))
    expect(only().slice(2)).toEqual(['這一步・等 p7d', '這一步・等 7 天'])
  })
})

describe('種類換了（ID 相同）', () => {
  const cond = x('ConditionNode', { condition: all(leaf('tier', 'EQ', 'gold')) })
  const wait = x('WaitDelayNode', { duration: 'P2D' })

  it('名稱後面加「「種類」節點：」', async () => {
    await compare(cond, wait)
    expect(only().slice(1)).toEqual(['修改', '這一步・「條件」節點：「會員分級」等於 gold', '這一步・「等待」節點：等 2 天'])
  })

  it('種類名相同（都是進入條件）不加', async () => {
    await compare(x('EventSourceNode', { event_name: 'order_completed' }), x('AudienceSourceNode', { segment_id: SEG.value }), { pins: { [SEG.value]: 3 } })
    expect(only().slice(2)).toEqual(['這一步・事件「完成訂單」', `這一步・進入受眾「${NAME.value}」時（第 3 版），1 天內再回來不算重新進入`])
  })
})

/* ---------- 「設定有改…」兩句 ---------- */
describe('設定有改，寫出來看不出來', () => {
  const cond = (amount: unknown, name: string, segment: string = SEG.vip) =>
    x('ConditionNode', { condition: all(seg(segment), leaf('total_spent', 'GT', amount)) }, name)
  const text = (name: string, v: number, amount: number) => `${name}・在「${NAME.vip}」裡（第 ${v} 版） 且 「累積消費」大於 ${amount}`
  const CASES = [false, true].flatMap((renamed) =>
    [false, true].flatMap((repinned) => ['沒改', '500→"500"', '500→600'].map((amount) => [renamed, repinned, amount] as const)),
  )
  it.each(CASES)('改名 %s × 受眾換版 %s × 金額 %s', async (renamed, repinned, amount) => {
    const to = amount === '沒改' ? 500 : amount === '500→"500"' ? '500' : 600
    const name = renamed ? '大額訂單' : '大單'
    await compare(cond(500, '大單'), cond(to, name), { basePins: PINS, pins: { [SEG.vip]: repinned ? 3 : 2 } })
    if (!renamed && !repinned && amount === '沒改') return expectNothing()
    const v = repinned ? 3 : 2
    const suffix = amount !== '500→"500"' ? '' : repinned ? HIDDEN : SAME
    expect(only().slice(2)).toEqual([text('大單', 2, 500), `${text(name, v, Number(to))}${suffix}`])
  })

  it('換成另一個同名、同版本的受眾', async () => {
    await compare(cond(500, '大單', SEG.vip), cond(500, '大單', SEG.active), {
      audiences: [audience(SEG.vip, NAME.vip), audience(SEG.active, NAME.vip)],
      pins: { [SEG.vip]: 2, [SEG.active]: 2 }, basePins: { [SEG.vip]: 2, [SEG.active]: 2 },
    })
    expect(only().slice(2)).toEqual([text('大單', 2, 500), `${text('大單', 2, 500)}${SAME}`])
  })
})

/* ---------- 上一版是 API 直接建立的 ---------- */
describe('上一版節點設定很怪：頁面照樣打得開', () => {
  const CASES: [string, N, N][] = [
    ['事件入口沒有 event_name', x('EventSourceNode', {}), x('EventSourceNode', { event_name: 'order_completed' })],
    ['事件篩選、限定受眾是怪值', x('EventSourceNode', { event_name: 'order_completed', event_filter: 'x', profile_filter: 7 }), x('EventSourceNode', { event_name: 'order_completed' })],
    ['等待沒有 duration', x('WaitDelayNode', {}), x('WaitDelayNode', { duration: 'PT1H' })],
    ['等待 duration 是數字', x('WaitDelayNode', { duration: 5 }), x('WaitDelayNode', { duration: 'PT1H' })],
    ['條件是 null', x('ConditionNode', { condition: null }), x('ConditionNode', { condition: all(leaf('tier', 'EQ', 'a')) })],
    ['條件種類不認得', x('ConditionNode', { condition: { type: 'mystery' } }), x('ConditionNode', { condition: all(leaf('tier', 'EQ', 'a')) })],
    ['分流沒有 variants', x('SplitTestNode', {}), x('SplitTestNode', { variants: [] })],
    ['訊息類型不認得', x('SendMessageNode', msg({ message_type: 'SPAM' })), x('SendMessageNode', msg())],
    ['不認得的節點種類', x('MysteryNode', { a: 1 }), x('EndNode')],
  ]
  it.each(CASES)('%s', async (_t, a, b) => {
    await compare(a, b)
    expect(card().querySelector('table')).toBeTruthy()
    expect(overview()?.[1]).toBe('修改 1 個')
  })

  it('outputs、name 缺欄位', async () => {
    const odd: Def = def(line().nodes.map((n) => ({ id: n.id, type: n.type, config: n.config }) as N))
    await show({ base: odd, draft: line() })
    expect(overview()).toEqual(['沒有改', '修改 3 個', '改了 3 處'])
  })
})
