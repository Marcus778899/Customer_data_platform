// @vitest-environment jsdom
/**
 * F-28 補充：「接下來」只列確定會走到的步驟；停在「等事件」時摘要卡不猜下一步。
 * 列到第一個還不知道走哪一條的步驟為止（那一步本身要列）：條件、A/B、等事件的出口接到不同步驟就停，都接到同一步就繼續。
 * 只接一個出口（發佈的版本不會有，裁定沒說停不停）：停或照列都接受，只要求不受資料順序影響。沒設時限的等事件本來就只有一個出口，照列。
 * 發送照走「送出後」。
 */
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EnrollmentDetail, JourneyVersion } from '../../../src/api/types'
import { buildSteps, buildSummary, upcomingSteps } from '../../../src/pages/trace/model'
import {
  NOW_EARLY, VER, cardText, freezeNow, heading, journeyVersion, json, norm, openTrace, resetEnv, stepItems, teardown,
  timeline, traceEntry, unfreeze, waiting,
} from '../trace-plain-rewrite/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown(); unfreeze() })

type Out = Record<string, string>
interface N { id: string; type: string; name: string | null; config: Record<string, unknown>; outputs: Out }
const n = (id: string, type: string, outputs: Out = {}, config: Record<string, unknown> = {}, name: string | null = id): N => ({ id, type, name, config, outputs })
const def = (nodes: N[]) => ({ entry_node: nodes[0].id, nodes }) as unknown as JourneyVersion

type Kind = '條件' | 'A/B' | '等事件' | '等事件（沒時限）'
type Shape = '同一步' | '不同步' | '只接一個'
const PORTS: Record<Kind, string[]> = { 條件: ['yes', 'no'], 'A/B': ['v1', 'v2', 'v3'], 等事件: ['occurred', 'timeout'], '等事件（沒時限）': ['occurred'] }

/** swap：目標對調；reverse：outputs 的鍵順序倒過來。兩者都不可以影響結果 */
function branch(id: string, kind: Kind, shape: Shape, a: string, b: string, { swap = false, reverse = false } = {}): N {
  const ports = PORTS[kind]
  let entries: [string, string][] =
    shape === '同一步' ? ports.map((p) => [p, a]) : shape === '不同步' ? ports.map((p, i) => [p, (i === 0) !== swap ? a : b]) : [[ports[swap ? ports.length - 1 : 0], a]]
  if (reverse) entries = [...entries].reverse()
  const outputs = Object.fromEntries(entries)
  if (kind === '條件') return n(id, 'ConditionNode', outputs, { condition: { op: 'AND', children: [] } })
  if (kind === 'A/B') return n(id, 'SplitTestNode', outputs, { variants: ports.map((port, i) => ({ port, label: `組${i}`, weight: 33 })) })
  return n(id, 'WaitForEventNode', outputs, { event_name: 'order_completed', ...(kind === '等事件' ? { timeout: 'P3D' } : {}) })
}
const ORDERS = [{}, { swap: true }, { reverse: true }, { swap: true, reverse: true }]
const TAILS: N[] = [n('a', 'MergeNode', { next: 'end' }), n('b', 'MergeNode', { next: 'end2' }), n('end', 'EndNode'), n('end2', 'EndNode')]

const DEADLINE = '2026-10-21T02:00:00Z'
const AT = '10/21（三）10:00'
const wake = (type: 'TIMER' | 'EVENT', wake_at: string | null, timeout_at: string | null = null) => ({
  type, wake_at, event_name: type === 'EVENT' ? 'order_completed' : null, signal_name: null, timeout_at,
})

/** 目前停在 cur（軌跡最後一筆、未離開）；open=false：軌跡還沒有這一站 */
function detail(cur: N, over: Record<string, unknown> = {}, open = true) {
  const waitingAt = cur.type === 'WaitDelayNode' || cur.type === 'WaitForEventNode'
  return waiting({
    status: waitingAt ? 'WAITING' : 'ACTIVE',
    current_node_id: cur.id, current_node_type: cur.type, current_node_name: cur.name,
    wake_condition: cur.type === 'WaitDelayNode' ? wake('TIMER', DEADLINE) : cur.type === 'WaitForEventNode' ? wake('EVENT', cur.config.timeout ? DEADLINE : null) : null,
    trace: open ? [traceEntry(1, cur.id, cur.type, cur.name, { exited_at: null, out_port: null })] : [],
    ...over,
  }) as unknown as EnrollmentDetail
}

const NOW = NOW_EARLY
const ids = (d: EnrollmentDetail, v: JourneyVersion) => upcomingSteps(d, v).map((u) => u.key)
/** 清單、時間軸的「接下來」要一致 */
function expectList(d: EnrollmentDetail, v: JourneyVersion, want: string[]) {
  expect(ids(d, v)).toEqual(want)
  expect(buildSteps(d, v, NOW).filter((s) => s.kind === 'next').map((s) => s.key)).toEqual(want.map((id) => `u${id}`))
}

const SENTENCE = '在等客戶的下一個動作。'
const UNTIL = (at: string) => `${at} 之後還沒等到，會改走「沒等到」的路線。`

// ---------- 目前停的不是分支：後面第一個分支 ----------
const BEFORE: [string, (next: string) => N][] = [
  ['開始後', (next) => n('cur', 'EventSourceNode', { next }, { event_name: 'cart_item_added' })],
  ['等一段時間', (next) => n('cur', 'WaitDelayNode', { next }, { duration: 'P3D' })],
  ['發送處理中', (next) => n('cur', 'SendMessageNode', { sent: next }, { template_id: 't', channel_id: 'c' })],
]
const AFTER: [Kind, Shape, string[]][] = [
  ['條件', '同一步', ['br', 'a', 'end']], ['條件', '不同步', ['br']],
  ['A/B', '同一步', ['br', 'a', 'end']], ['A/B', '不同步', ['br']],
  ['等事件', '同一步', ['br', 'a', 'end']], ['等事件', '不同步', ['br']],
  ['等事件（沒時限）', '同一步', ['br', 'a', 'end']],
]

describe.each(BEFORE)('%s', (_p, curOf) => {
  const cur = curOf('br')

  it('後面沒有分支：一路列到結束', () => {
    expectList(detail(curOf('a')), def([curOf('a'), ...TAILS]), ['a', 'end'])
  })

  it.each(['條件', 'A/B', '等事件'] as Kind[])('後面是%s、只接一個出口：停或照列都可以，不受資料順序影響', (kind) => {
    const got = ORDERS.map((order) => ids(detail(cur), def([cur, branch('br', kind, '只接一個', 'a', 'b', order), ...TAILS])))
    expect([['br'], ['br', 'a', 'end']]).toContainEqual(got[0])
    for (const g of got) expect(g).toEqual(got[0])
  })

  it.each(AFTER)('後面是%s、出口%s → %j（出口順序、目標對調都一樣）', (kind, shape, want) => {
    for (const order of ORDERS) {
      const v = def([cur, branch('br', kind, shape, 'a', 'b', order), ...TAILS])
      expectList(detail(cur), v, want)
    }
  })
})

describe('發送的「被略過時」接到別處：照走「送出後」', () => {
  it.each([false, true])('鍵順序倒過來=%s', (reverse) => {
    const outs: [string, string][] = [['sent', 'a'], ['skipped', 'b']]
    const cur = n('cur', 'SendMessageNode', Object.fromEntries(reverse ? outs.reverse() : outs))
    expectList(detail(cur), def([cur, ...TAILS]), ['a', 'end'])
    const first = n('first', 'WaitDelayNode', { next: 'cur' }, { duration: 'P3D' })
    expectList(detail(first), def([first, cur, ...TAILS]), ['cur', 'a', 'end'])
  })
})

// ---------- 目前停的就是分支 ----------
const AT_BRANCH: [string, Kind, Shape, string[]][] = [
  ['條件處理中', '條件', '同一步', ['a', 'end']], ['條件處理中', '條件', '不同步', []],
  ['A/B 處理中', 'A/B', '同一步', ['a', 'end']], ['A/B 處理中', 'A/B', '不同步', []],
  ['等事件', '等事件', '同一步', ['a', 'end']], ['等事件', '等事件', '不同步', []],
  ['等事件（沒時限）', '等事件（沒時限）', '同一步', ['a', 'end']],
]

describe.each(AT_BRANCH)('%s（出口%s=%s）', (_p, kind, shape, want) => {
  it('清單；出口順序、目標對調都一樣', () => {
    for (const order of ORDERS) {
      const cur = branch('cur', kind, shape, 'a', 'b', order)
      expectList(detail(cur), def([cur, ...TAILS]), want)
    }
  })

  it('軌跡還沒有這一站：這一站本身要列，之後照同一個規則', () => {
    const cur = branch('cur', kind, shape, 'a', 'b')
    expect(ids(detail(cur, {}, false), def([cur, ...TAILS]))).toEqual(['cur', ...want])
  })
})

describe.each(['條件', 'A/B', '等事件'] as Kind[])('停在%s、只接一個出口', (kind) => {
  it('停或照列都可以，不受資料順序影響', () => {
    const got = ORDERS.map((order) => {
      const cur = branch('cur', kind, '只接一個', 'a', 'b', order)
      return ids(detail(cur), def([cur, ...TAILS]))
    })
    expect([[], ['a', 'end']]).toContainEqual(got[0])
    for (const g of got) expect(g).toEqual(got[0])
  })
})

describe('接到同一步之後又遇到分支', () => {
  it.each([
    ['條件', 'A/B'], ['A/B', '等事件'], ['等事件', '條件'],
  ] as [Kind, Kind][])('%s（同一步）→ %s（不同步）：停在第二個', (one, two) => {
    for (const order of ORDERS) {
      const cur = branch('cur', one, '同一步', 'br', 'b', order)
      expectList(detail(cur), def([cur, branch('br', two, '不同步', 'a', 'b', order), ...TAILS]), ['br'])
      const first = n('first', 'WaitDelayNode', { next: 'cur' }, { duration: 'P3D' })
      expectList(detail(first), def([first, cur, branch('br', two, '不同步', 'a', 'b', order), ...TAILS]), ['cur', 'br'])
    }
  })
})

describe('有迴圈', () => {
  const cur = n('cur', 'WaitDelayNode', { next: 'br' }, { duration: 'P3D' })
  it.each(['條件', 'A/B', '等事件'] as Kind[])('%s 一條回頭、一條往下：停在它', (kind) => {
    for (const order of ORDERS) expectList(detail(cur), def([cur, branch('br', kind, '不同步', 'cur', 'a', order), ...TAILS]), ['br'])
  })

  it.each(['條件', 'A/B', '等事件'] as Kind[])('%s 全部回到目前這一步：列得完、不重複', (kind) => {
    const got = ids(detail(cur), def([cur, branch('br', kind, '同一步', 'cur', 'a')]))
    expect([['br'], ['br', 'cur']]).toContainEqual(got)
  })

  it('目前是分支、出口都繞回自己：列得完、不重複', () => {
    const c = branch('cur', '條件', '同一步', 'm', 'b')
    const got = ids(detail(c), def([c, n('m', 'MergeNode', { next: 'cur' })]))
    expect(got[0]).toBe('m')
    expect(new Set(got).size).toBe(got.length)
    expect(got.length).toBeLessThanOrEqual(2)
  })
})

describe('時間軸「預計 … 之後」', () => {
  const times = (d: EnrollmentDetail, v: JourneyVersion) => buildSteps(d, v, NOW).filter((s) => s.kind === 'next').map((s) => s.time)

  it('等一段時間：第一步照舊寫預計', () => {
    const cur = n('cur', 'WaitDelayNode', { next: 'br' }, { duration: 'P3D' })
    expect(times(detail(cur), def([cur, branch('br', '條件', '不同步', 'a', 'b'), ...TAILS]))).toEqual([`預計 ${AT} 之後`])
  })

  it.each(['等事件', '等事件（沒時限）'] as Kind[])('停在%s、都接同一步：照列，沒有一步寫預計', (kind) => {
    const cur = branch('cur', kind, '同一步', 'a', 'b')
    expect(times(detail(cur), def([cur, ...TAILS]))).toEqual([null, null])
  })

  it('停在等事件、接到不同步驟：整條時間軸沒有「預計」', () => {
    const cur = branch('cur', '等事件', '不同步', 'a', 'b')
    const all = buildSteps(detail(cur), def([cur, ...TAILS]), NOW)
    expect(JSON.stringify(all)).not.toContain('預計')
  })
})

describe('摘要卡「接下來會發生什麼」', () => {
  const q = '接下來會發生什麼？'
  const row = (d: EnrollmentDetail, v: JourneyVersion | null, state: 'ok' | 'loading' | 'failed' = 'ok') => buildSummary(d, v, state, NOW).rows[1]
  const HINT = '暫時無法顯示後續步驟。'

  const WAKES: [string, ReturnType<typeof wake>, string | undefined][] = [
    ['期限在 wake_at', wake('EVENT', DEADLINE), UNTIL(AT)],
    ['期限在 timeout_at', wake('EVENT', null, DEADLINE), UNTIL(AT)],
    ['沒有期限', wake('EVENT', null), undefined],
    ['期限已過', wake('EVENT', '2026-10-18T02:30:00Z'), UNTIL('今天 10:30')],
  ]
  describe.each(['同一步', '不同步', '只接一個'] as Shape[])('停在等事件、出口%s', (shape) => {
    it.each(WAKES)('%s', (_n, wake_condition, rest) => {
      for (const order of ORDERS) {
        const cur = branch('cur', '等事件', shape, 'a', 'b', order)
        const d = detail(cur, { wake_condition })
        const v = def([cur, ...TAILS])
        expect(row(d, v)).toEqual({ q, strong: SENTENCE, rest })
        expect(row(d, null, 'loading')).toEqual({ q, strong: SENTENCE, rest })
        expect(row(d, null, 'failed')).toEqual({ q, strong: SENTENCE, rest, hint: HINT })
      }
    })
  })

  it.each(['條件', 'A/B', '等事件'] as Kind[])('停在等一段時間、下一步是%s：時間與下一步照舊', (kind) => {
    const cur = n('cur', 'WaitDelayNode', { next: 'br' }, { duration: 'P3D' })
    const v = def([cur, branch('br', kind, '不同步', 'a', 'b'), ...TAILS])
    const title = upcomingSteps(detail(cur), v)[0].title
    expect(title).toContain('br')
    expect(row(detail(cur), v)).toEqual({ q, strong: `${AT} 之後`, rest: `自動繼續，下一步是「${title}」。`, hint: '實際時間可能晚幾分鐘。' })
    expect(row(detail(cur), null, 'failed')).toEqual({ q, strong: `預計 ${AT} 之後自動繼續。`, hint: HINT })
  })

  it('停在分支、處理中：照舊「通常幾秒內會到下一步」', () => {
    const cur = branch('cur', '條件', '不同步', 'a', 'b')
    expect(row(detail(cur), def([cur, ...TAILS]))).toEqual({ q, strong: '通常幾秒內會到下一步。' })
  })
})

// ---------- 畫面 ----------
describe('旅程進度頁', () => {
  /** 直線旅程的 wait_1 換成指定節點 */
  const version = (node: N, extra: N[] = []) =>
    journeyVersion({
      nodes: [
        ...journeyVersion().nodes.map((x) => (x.id === 'wait_1' ? node : x.id === 'src_1' ? { ...x, outputs: { next: node.id } } : x)),
        ...extra,
      ],
    })
  const thanks = n('thanks', 'SendMessageNode', { sent: 'end_1' }, { template_id: 't', channel_id: 'c' }, '謝謝下單')
  const wfe = (outputs: Out) => n('wfe', 'WaitForEventNode', outputs, { event_name: 'order_completed', timeout: 'P3D' }, '等下單')
  async function open(node: N, d: unknown, extra: N[] = []) {
    freezeNow(NOW)
    openTrace({ [`GET ${VER}`]: () => json(version(node, extra)) }, d)
    await heading()
    return stepItems(await timeline()).map(norm)
  }

  it.each([
    ['timeout 在前（uat 的重現）', { timeout: 'send_1', occurred: 'thanks' }],
    ['occurred 在前', { occurred: 'thanks', timeout: 'send_1' }],
  ] as [string, Out][])('等事件、兩個出口不同步，%s：不猜下一步', async (_n, outputs) => {
    const node = wfe(outputs)
    const steps = await open(node, detail(node), [thanks])
    expect(steps.filter((s) => s.includes('接下來'))).toEqual([])
    expect(cardText()).toContain(SENTENCE)
    expect(cardText()).toContain(UNTIL(AT))
    expect(cardText()).not.toContain('下一步是')
    expect(cardText()).not.toContain('自動繼續')
    expect((await timeline()).textContent).not.toContain('預計')
  })

  it('等事件、兩個出口接同一步：照列，不寫預計', async () => {
    const node = wfe({ occurred: 'send_1', timeout: 'send_1' })
    const steps = await open(node, detail(node))
    expect(steps.filter((s) => s.includes('接下來'))).toHaveLength(2)
    expect((await timeline()).textContent).not.toContain('預計')
  })

  it('等一段時間後是條件：列到條件為止', async () => {
    const node = n('wait_1', 'WaitDelayNode', { next: 'cond' }, { duration: 'P3D' }, '等 3 天')
    const cond = n('cond', 'ConditionNode', { yes: 'send_1', no: 'end_1' }, { condition: { op: 'AND', children: [] } }, '有下單嗎')
    const next = (await open(node, waiting(), [cond])).filter((s) => s.includes('接下來'))
    expect(next).toHaveLength(1)
    expect(next[0]).toContain('有下單嗎')
    expect(next[0]).toContain('預計')
  })

  it('條件處理中、兩邊不同步：沒有「接下來」', async () => {
    const cond = n('cond', 'ConditionNode', { yes: 'send_1', no: 'end_1' }, { condition: { op: 'AND', children: [] } }, '有下單嗎')
    const steps = await open(cond, detail(cond))
    expect(steps.filter((s) => s.includes('接下來'))).toEqual([])
    expect(steps.at(-1)).toContain('目前在這裡')
  })
})
