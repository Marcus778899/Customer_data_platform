// @vitest-environment jsdom
/**
 * 第 2 輪裁定 A（.agent/reports/review-diff-web.decisions2.md）與 D-1：
 * 審核頁任何一格都不可以出現程式的字或空的值；只改寫字，不改比對。裁定 C 建議 1：受眾改名後重試。
 */
import { describe, expect, it } from 'vitest'
import {
  NAME, SAME, SEG, all, audience, bold, card, expectNothing, json, leaf, line, lines, nd, overview, problem, rowOf, screen, seg, setup,
  show, table, userEvent, waitFor, def, type Def, type N,
} from './fixtures'

setup()

type C = Record<string, unknown>
const MISSING = Symbol('沒寫')
const ODD: [string, unknown][] = [
  ['沒寫', MISSING], ['null', null], ['空字串', ''], ['空物件', {}], ['有內容的物件', { min: 1 }],
  ['空清單', []], ['清單裡有物件', [{ a: 1 }]], ['是或否', true], ['數字', 3],
]
const obj = (base: C, key: string, v: unknown): C => {
  const out = { ...base, [key]: v }
  if (v === MISSING) delete out[key]
  return out
}

/* ---------- 整張表 ---------- */
/** v 省略 = 正常的那一版 */
interface Odd { v?: unknown }
const put = (p: Odd, base: C, key: string): C => ('v' in p ? obj(base, key, p.v) : base)

const tier = leaf('tier', 'GT', 'vip')
const total = leaf('properties.cart_total', 'GT', 500)
const SETTING_LABELS = [['同一位客戶可以再次進入嗎？', '達標事件', '隨時退出'], ['同一位客戶可以再次進入嗎？', '達標事件'], ['同一位客戶可以再次進入嗎？']]

function settings(p: Odd, variant: number): C {
  const reentry =
    variant === 0 ? put(p, { mode: 'ONCE' }, 'mode')
      : variant === 1 ? put(p, { mode: 'DEDUP_KEY', dedup_key_path: '$.trigger.properties.cart_id' }, 'dedup_key_path')
        : put(p, { mode: 'COOLDOWN', cooldown: 'P7D' }, 'cooldown')
  const event = variant === 0 ? put(p, { type: 'event', event: 'order_completed' }, 'event') : { type: 'event', event: 'order_completed' }
  const goal = variant === 1 ? put(p, { condition: event, window: 'P7D' }, 'window') : { condition: event, window: 'P7D' }
  const exits =
    variant === 0
      ? [put(p, tier, 'value'), put(p, { ...tier, operator: 'IN', value: ['vip'] }, 'value'), put(p, tier, 'operator'), put(p, tier, 'field')]
      : [tier]
  return { reentry, goal, global_exit: { conditions: exits } }
}

/** [節點名稱, 節點]：每個節點只換一個欄位 */
function oddNodes(p: Odd): N[] {
  const split = (v: C) => ({ variants: [v, { port: 'b', label: 'B 組', weight: 50 }] })
  const group = { port: 'a', label: 'A 組', weight: 50 }
  const send = { template_id: 'tpl', channel_id: 'ch' }
  const wait = (filter: C) => ({ event_name: 'cart_item_added', timeout: 'P1D', event_filter: all(filter) })
  const rows: [string, string, C][] = [
    ['條件的值', 'ConditionNode', { condition: all(put(p, tier, 'value')) }],
    ['條件的清單值', 'ConditionNode', { condition: all(put(p, { ...tier, operator: 'IN', value: ['vip'] }, 'value')) }],
    ['條件的比較方式', 'ConditionNode', { condition: all(put(p, tier, 'operator')) }],
    ['條件的欄位', 'ConditionNode', { condition: all(put(p, tier, 'field')) }],
    ['條件的受眾', 'ConditionNode', { condition: all(put(p, seg(SEG.vip), 'segment_id')) }],
    ['篩選的值', 'EventSourceNode', { event_name: 'cart_item_added', event_filter: all(put(p, total, 'value')) }],
    ['等事件篩選的值', 'WaitForEventNode', wait(put(p, total, 'value'))],
    ['篩選的比較方式', 'WaitForEventNode', wait(put(p, total, 'operator'))],
    ['篩選的欄位', 'WaitForEventNode', wait(put(p, total, 'field'))],
    ['分組比例', 'SplitTestNode', split(put(p, group, 'weight'))],
    ['分組名稱', 'SplitTestNode', split(put(p, group, 'label'))],
    ['範本', 'SendMessageNode', put(p, send, 'template_id')],
    ['管道', 'SendMessageNode', put(p, send, 'channel_id')],
    ['事件名稱', 'EventSourceNode', put(p, { event_name: 'order_completed' }, 'event_name')],
    ['限定受眾', 'EventSourceNode', { event_name: 'order_completed', profile_filter: put(p, seg(SEG.vip), 'segment_id') }],
    ['等待時間', 'WaitDelayNode', put(p, { duration: 'P2D' }, 'duration')],
    ['等事件時限', 'WaitForEventNode', put(p, { event_name: 'cart_item_added', timeout: 'P2D' }, 'timeout')],
    ['再回來的時間', 'AudienceSourceNode', put(p, { segment_id: SEG.value, debounce: 'P2D' }, 'debounce')],
    ['受眾入口', 'AudienceSourceNode', put(p, { segment_id: SEG.value, debounce: 'P2D' }, 'segment_id')],
  ]
  return rows.map(([name, type, config], i) => nd(`n${i}`, type, config, {}, name))
}

const tableDef = (p: Odd, variant: number): Def =>
  def([nd('start', 'StartNode'), ...(variant === 0 ? oddNodes(p) : [])], { settings: settings(p, variant) })

const PROGRAM_WORDS = /\[object Object\]|undefined|\bnull\b|NaN/
const EMPTY_VALUE = [
  /「」/,
  /(大於|至少|小於|至多|等於|包含|是其中之一|不是其中任何一個) ?($|：|）|、| 且| 或|；)/,
  /」 (?!且|或)/, // 比較方式是空的
  /(?<![\d）])%/, // 比例是空的
  /(範本|管道|目標|事件|最多|隔) ($|・|，|；)/,
  /(^|・)等 ?$/,
  /[：、・] *($|、)/,
]
const EMPTY_ADV = [/代碼：\s*($|、)/, /、\s*($|、)/, /(^|、|：)\d+ ($|、)/, /欄位：(v\d+ ?)?($|、)/]

/** 「哪一格：寫了什麼」；空陣列 = 沒有問題 */
function badCells(): string[] {
  const out: string[] = []
  const check = (where: string, text: string, patterns: RegExp[]) => {
    if (!text || PROGRAM_WORDS.test(text) || patterns.some((re) => re.test(text))) out.push(`${where}：「${text}」`)
  }
  for (const t of card().querySelectorAll('table'))
    for (const tr of t.querySelectorAll('tbody tr')) {
      const tds = [...tr.querySelectorAll('td')]
      tds.forEach((td, i) =>
        lines(td).forEach((text) => check(`${t.querySelector('caption')!.textContent}｜${tds[0].textContent}｜第 ${i + 1} 格`, text, EMPTY_VALUE)),
      )
    }
  card().querySelectorAll('details.adv p').forEach((p) => check('進階資訊', p.textContent ?? '', EMPTY_ADV))
  const word = PROGRAM_WORDS.exec(document.body.textContent ?? '')
  if (word) out.push(`整頁：${document.body.textContent!.slice(Math.max(0, word.index - 30), word.index + 30)}`)
  return out
}

const open = (base: Def, draft: Def) =>
  show({ base, draft, audiences: [audience(SEG.vip, NAME.vip), audience(SEG.value, NAME.value)], pins: { [SEG.vip]: 1, [SEG.value]: 1 }, basePins: { [SEG.vip]: 1, [SEG.value]: 1 } })

const labelsOf = (caption: string) => [...(table(caption)?.querySelectorAll('tbody tr') ?? [])].map((r) => r.querySelector('td')!.textContent)

describe('整張表：欄位 × 怪值 × 哪一版', () => {
  it('檢查本身不誤判：兩版都是正常的值', async () => {
    const d = tableDef({}, 0)
    const other = { ...d, nodes: d.nodes.map((n) => (n.type === 'StartNode' ? n : { ...n, name: `${n.name}改` })) }
    await open(d, other)
    expect(labelsOf('節點')).toHaveLength(oddNodes({}).length)
    expect(badCells()).toEqual([])
  })

  const CASES = (['上一版', '這次送審'] as const).flatMap((side) =>
    ODD.flatMap(([label, v]) => [0, 1, 2].map((variant) => [side, label, ['節點與隨時退出', '判斷欄位與達標期限', '隔多久'][variant], variant, v] as const)),
  )
  it.each(CASES)('%s：%s（%s）', async (side, _label, _group, variant, v) => {
    const odd = tableDef({ v }, variant)
    const normal = tableDef({}, variant)
    await (side === '上一版' ? open(odd, normal) : open(normal, odd))
    // 先確認這些格子真的畫出來了
    expect(labelsOf('旅程設定')).toEqual(expect.arrayContaining(SETTING_LABELS[variant]))
    if (variant === 0) expect(labelsOf('節點')).toEqual(expect.arrayContaining(['條件的清單值', '分組比例', '等待時間']))
    expect([...badCells(), ...(variant === 0 ? notUneditable(v, side === '上一版') : [])]).toEqual([])
  })
})

/** A1、A2：讀不懂的條件，那一格要寫（畫面無法編輯的條件） */
function notUneditable(v: unknown, before: boolean): string[] {
  const isText = typeof v === 'string'
  const badValue = v === MISSING || v === null || (typeof v === 'object' && v !== null)
  const names = [
    ...(badValue ? ['條件的值', '條件的清單值', '篩選的值', '等事件篩選的值'] : []),
    ...(isText ? [] : ['條件的比較方式', '條件的欄位', '篩選的比較方式', '篩選的欄位']),
  ]
  return names.flatMap((name) => {
    const text = rowOf('節點', name)[before ? 2 : 3].textContent ?? ''
    return text.includes(UNEDITABLE) ? [] : [`節點｜${name}｜沒有寫${UNEDITABLE}：「${text}」`]
  })
}

/* ---------- 完整的字 ---------- */
const UNEDITABLE = '（畫面無法編輯的條件）'
const exitsDef = (...conditions: C[]) => line({ settings: { global_exit: { conditions } } })
const exitLines = async (conditions: C[]) => {
  await open(exitsDef(...conditions), line())
  return lines(rowOf('旅程設定', '隨時退出')[1])
}
const one = (type: string, config: C) => def([nd('start', 'StartNode'), nd('x', type, config, {}, '這一步')])
/** 上一版那格，拿掉「這一步・」 */
const beforeCell = async (type: string, config: C, normal: C) => {
  await open(one(type, config), one(type, normal))
  return rowOf('節點', '這一步')[2].textContent!.replace('這一步・', '')
}

const BAD_CONDITIONS: [string, C][] = [
  ['值是物件', { ...tier, value: { min: 1 } }],
  ['清單裡有物件', { ...tier, operator: 'IN', value: [{ a: 1 }] }],
  ['清單是空的', { ...tier, operator: 'IN', value: [] }],
  ['值是 null', { ...tier, value: null }],
  ['沒寫值', obj(tier, 'value', MISSING)],
  ['比較方式是數字', { ...tier, operator: 3 }],
  ['欄位是數字', { ...tier, field: 3 }],
]

describe('A1、A2 整個條件寫（畫面無法編輯的條件）', () => {
  it.each(BAD_CONDITIONS)('隨時退出：%s，後面照寫結果', async (_t, c) => {
    expect(await exitLines([{ ...c, on_match: 'GOAL_MET' }])).toEqual([`${UNEDITABLE}：視為達標`])
  })
  it.each(BAD_CONDITIONS)('條件節點：%s', async (_t, c) => {
    expect(await beforeCell('ConditionNode', { condition: all(c) }, { condition: all(tier) })).toBe(UNEDITABLE)
  })
  it.each(BAD_CONDITIONS)('事件篩選：%s', async (_t, c) => {
    const cfg = (f: unknown) => ({ event_name: 'order_completed', event_filter: all(f) })
    const bad = { ...c, field: c.field === 3 ? 3 : 'properties.cart_total' }
    expect(await beforeCell('EventSourceNode', cfg(bad), cfg(total))).toBe(`事件「完成訂單」，條件：${UNEDITABLE}`)
  })
})

describe('A3 比例不是數字', () => {
  const split = (a: C) => ({ variants: [a, { port: 'b', label: 'B', weight: 50 }] })
  const normal = split({ port: 'a', label: 'A', weight: 50 })
  it.each(ODD.filter(([, v]) => typeof v !== 'number'))('%s', async (_t, v) => {
    expect(await beforeCell('SplitTestNode', split(obj({ port: 'a', label: 'A' }, 'weight', v)), normal)).toBe('2 組：A（比例讀不出來）、B 50%')
  })
  it('對照組', async () => {
    expect(await beforeCell('SplitTestNode', split({ port: 'a', label: 'A 組', is_control: true }), normal)).toBe(
      '2 組：A 組（對照組）（比例讀不出來）、B 50%',
    )
  })
})

describe('A4 形狀不對當成沒填', () => {
  const send = { template_id: 'tpl', channel_id: 'ch' }
  it.each([['有內容的物件', { min: 1 }], ['清單裡有物件', [{ a: 1 }]], ['是或否', true], ['數字', 3]] as const)('範本、管道：%s', async (_t, v) => {
    expect(await beforeCell('SendMessageNode', { template_id: v, channel_id: v }, send)).toBe('行銷訊息，範本 尚未填・管道 尚未填')
  })
  it('事件', async () => {
    expect(await beforeCell('EventSourceNode', { event_name: { a: 1 } }, { event_name: 'order_completed' })).toBe('事件 尚未設定')
  })
  it('等待時間', async () => {
    expect(await beforeCell('WaitDelayNode', { duration: true }, { duration: 'P2D' })).toBe('等 未設定')
  })
  it('等事件時限', async () => {
    const cfg = (timeout: unknown) => ({ event_name: 'order_completed', timeout })
    expect(await beforeCell('WaitForEventNode', cfg({}), cfg('P2D'))).toBe('不設時限，事件「完成訂單」')
  })
  it('再回來的時間', async () => {
    const cfg = (debounce: unknown) => ({ segment_id: SEG.value, debounce })
    expect(await beforeCell('AudienceSourceNode', cfg({}), cfg('P2D'))).toBe(`進入受眾「${NAME.value}」時（第 1 版），1 天內再回來不算重新進入`)
  })
  it('受眾：跟沒寫寫得一樣', async () => {
    const d = (a: C, b: C) => def([nd('start', 'StartNode'), nd('a', 'AudienceSourceNode', a, {}, '物件'), nd('b', 'AudienceSourceNode', b, {}, '沒寫')])
    const normal = { segment_id: SEG.value }
    await open(d({ segment_id: { a: 1 } }, {}), d(normal, normal))
    const written = (name: string) => rowOf('節點', name)[2].textContent!.replace(`${name}・`, '')
    expect(written('物件')).toBe(written('沒寫'))
  })
})

describe('正常的值寫法不變', () => {
  it.each([
    ['文字', { ...tier, operator: 'EQ', value: 'gold' }, '「會員分級」等於 gold'],
    ['數字', { ...tier, value: 500 }, '「會員分級」大於 500'],
    ['是', { ...tier, operator: 'EQ', value: true }, '「會員分級」是'],
    ['否', { ...tier, operator: 'EQ', value: false }, '「會員分級」否'],
    ['文字清單', { ...tier, operator: 'IN', value: ['a', 'b'] }, '「會員分級」是其中之一 a、b'],
    ['三種混在一起的清單', { ...tier, operator: 'IN', value: [1, true, 'x'] }, '「會員分級」是其中之一 1、true、x'],
    ['不需要值', obj({ ...tier, operator: 'IS_NOT_NULL' }, 'value', MISSING), '「會員分級」有填'],
  ] as const)('%s', async (_t, c, written) => {
    expect(await exitLines([c])).toEqual([`${written}：退出`])
  })
  it('比例是數字', async () => {
    const split = (weight: number) => ({ variants: [{ port: 'a', label: 'A', weight }, { port: 'b', label: 'B', weight: 100 - weight }] })
    expect(await beforeCell('SplitTestNode', split(30), split(50))).toBe('2 組：A 30%、B 70%')
  })
})

/* ---------- 比對不變 ---------- */
const UNREADABLE_PAIRS: [string, (v: number) => Def, [string, string]][] = [
  ['隨時退出的值', (v) => exitsDef({ ...tier, value: { min: v } }), ['旅程設定', '隨時退出']],
  ['條件節點的值', (v) => one('ConditionNode', { condition: all({ ...tier, value: { min: v } }) }), ['節點', '這一步']],
  ['事件篩選的值', (v) => one('EventSourceNode', { event_name: 'order_completed', event_filter: all({ ...total, value: { min: v } }) }), ['節點', '這一步']],
  ['分組比例', (v) => one('SplitTestNode', { variants: [{ port: 'a', label: 'A', weight: { x: v } }, { port: 'b', label: 'B', weight: 50 }] }), ['節點', '這一步']],
  ['範本', (v) => one('SendMessageNode', { template_id: { x: v }, channel_id: 'ch' }), ['節點', '這一步']],
]

describe('寫不出來的兩版：比對仍用原值', () => {
  it.each(UNREADABLE_PAIRS)('%s：原值不同仍算有改，接「寫出來跟上一版一樣」', async (_t, make, at) => {
    await open(make(1), make(2))
    const [caption, name] = at
    const row = rowOf(caption, name)
    const [before, after] = caption === '節點' ? [row[2], row[3]] : [row[1], row[2]]
    expect(after.textContent).toBe(`${before.textContent}${SAME}`)
    expect(after.textContent).not.toMatch(PROGRAM_WORDS)
    expect(overview()).toEqual(caption === '節點' ? ['沒有改', '修改 1 個', '沒有改'] : ['改了 1 項', '沒有改', '沒有改'])
  })
  it.each(UNREADABLE_PAIRS)('%s：兩版相同就是沒有改', async (_t, make) => {
    await open(make(1), make(1))
    expectNothing()
  })
})

/* ---------- 受眾改名（裁定 C，審查建議 1） ---------- */
it('頁面開著時受眾改名，按重試後兩格都寫新名、不加粗', async () => {
  const d = (name: string) =>
    def([nd('start', 'StartNode'), nd('c', 'ConditionNode', { condition: all(seg(SEG.vip)) }, {}, name), nd('o', 'ConditionNode', { condition: all(seg(SEG.active)) }, {}, '另一步')])
  let renamed = false
  const vip = () => json({ ...audience(SEG.vip, renamed ? '新名單' : '舊名單'), used_by: { journeys: [] } })
  await show({
    base: d('舊節點'),
    draft: d('新節點'),
    audiences: [audience(SEG.vip, '舊名單'), audience(SEG.active, NAME.active)],
    basePins: { [SEG.vip]: 1, [SEG.active]: 1 },
    pins: { [SEG.vip]: 1, [SEG.active]: 1 },
    routes: {
      [`GET /api/v1/audiences/${SEG.vip}`]: vip,
      [`GET /api/v1/audiences/${SEG.active}`]: () =>
        renamed ? json({ ...audience(SEG.active, NAME.active), used_by: { journeys: [] } }) : problem(500, 'INTERNAL_ERROR'),
    },
  })
  await waitFor(() => expect(rowOf('節點', '新節點')[3].textContent).toContain('「舊名單」'))
  renamed = true
  await userEvent.click(screen.getByRole('button', { name: /重試/ }))
  await waitFor(() => expect(rowOf('節點', '新節點')[3].textContent).toContain('「新名單」'), { timeout: 10000 })
  const row = rowOf('節點', '新節點')
  expect(row[2].textContent).toContain('「新名單」')
  expect([bold(row[2]), bold(row[3])]).toEqual([['舊節點'], ['新節點']])
})
