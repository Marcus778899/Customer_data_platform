// @vitest-environment jsdom
/** 驗收條件 5、6：軌跡頁的「未發送」兩種時點、發送紀錄、摘要卡、進階資訊、走過的連線與節點。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, resetEnv, screen, teardown, userEvent, waitFor, within } from '../journey-canvas-ui/fixtures'
import { card, edgeHas, edgesRendered, openTrace } from '../trace-branch-ui/fixtures'
import { enrollmentDetail, json, journeyVersion, traceEntry, EID } from '../journey-customer-ui/fixtures'
import { text } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

type N = { id: string; type: string; name: string | null; config: Record<string, unknown>; outputs: Record<string, string> }
const send = (id: string, name: string, sent: string, extra: Record<string, unknown> = {}, skipped?: string): N => ({
  id, type: 'SendMessageNode', name, config: { template_id: `tpl_${id}`, channel_id: 'mock_default', ...extra },
  outputs: skipped ? { sent, skipped } : { sent },
})
const version = (nodes: N[]) =>
  journeyVersion(3, '', {
    nodes: [
      { id: 'start', type: 'StartNode', name: '開始', config: {}, outputs: { next: 'src_1' } },
      { id: 'src_1', type: 'EventSourceNode', name: '完成訂單', config: { event_name: 'order_completed' }, outputs: { next: nodes[0].id } },
      ...nodes,
      { id: 'end_1', type: 'EndNode', name: '結束', config: {}, outputs: {} },
    ],
  })
const THREE_SENDS = () => [send('s1', '加購優惠', 's2'), send('s2', '出貨通知', 's3', { message_type: 'TRANSACTIONAL' }), send('s3', '問卷抽獎', 'end_1')]

const delivery = (seq: number, name: string, over: Record<string, unknown> = {}) => ({
  idempotency_key: `k${seq}`, node_id: `s`, trace_seq: seq, node_name: name, template_id: 't', channel_id: 'mock_default', channel_type: 'MOCK',
  message_type: 'MARKETING', status: 'SENT', skip_reason: null, attempted_at: `2026-10-18T0${seq}:00:00Z`, delivery_id: null, ...over,
})
const blocked = (seq: number, name: string, over: Record<string, unknown> = {}) =>
  delivery(seq, name, { status: 'SKIPPED', skip_reason: 'SUPPRESSED', ...over })
const step = (seq: number, id: string, name: string, out = 'sent', evaluated: Record<string, unknown> = {}) =>
  traceEntry(seq, id, 'SendMessageNode', name, { out_port: out, evaluated, decision_reason: `原因-${id}` })
const skippedStep = (seq: number, id: string, name: string) =>
  step(seq, id, name, 'skipped', { message_type: 'MARKETING', skip_reason: 'SUPPRESSED' })

function detail(steps: unknown[], delivery_history: unknown[], over: Record<string, unknown> = {}) {
  return enrollmentDetail({
    status: 'COMPLETED', current_node_id: 'end_1', current_node_type: 'EndNode', current_node_name: '結束', wake_condition: null,
    terminated_at: '2026-10-18T09:00:00Z',
    trace: [traceEntry(1, 'src_1', 'EventSourceNode', '完成訂單'), ...steps, traceEntry(9, 'end_1', 'EndNode', '結束', { out_port: null })],
    delivery_history, ...over,
  })
}
async function open(d: Record<string, unknown>, v: unknown = version(THREE_SENDS())) {
  openTrace(d, v)
  await screen.findByRole('list', { name: /走過的步驟|步驟，由舊到新/ })
}
const stepOf = (name: string) => {
  const list = screen.getByRole('list', { name: /步驟，由舊到新/ })
  const hit = within(list).getAllByRole('listitem').find((li) => li.textContent!.includes(name))
  if (!hit) throw new Error(`時間軸沒有「${name}」`)
  return text(hit)
}
/** 摘要卡第三題 */
const q3 = () => text(screen.getByRole('heading', { name: '訊息有送出嗎？' }).parentElement!)
/** 進階資訊以外的畫面文字 */
const plain = () => {
  const clone = document.querySelector('main')!.cloneNode(true) as HTMLElement
  clone.querySelectorAll('details.adv').forEach((e) => e.remove())
  return text(clone)
}
const CODES = /SUPPRESSED|SKIPPED|MARKETING|TRANSACTIONAL|\bskipped\b/

describe('步驟：兩種未發送時點', () => {
  it('走到節點就擋下（out_port=skipped）', async () => {
    await open(detail([skippedStep(2, 's1', '加購優惠')], [blocked(2, '加購優惠')]))
    const t = stepOf('加購優惠')
    expect(t).toContain('未發送')
    expect(t).toMatch(/封鎖名單上.*沒有發/)
    expect(t).toContain('不會補送')
    expect(t).not.toMatch(/已完成|排好|送出前/)
  })

  it('排入後才擋下（out_port 仍是 sent，看發送紀錄）', async () => {
    await open(detail([step(2, 's1', '加購優惠')], [blocked(2, '加購優惠')]))
    const t = stepOf('加購優惠')
    expect(t).toContain('未發送')
    expect(t).toMatch(/(排好|排入).*(送出前).*封鎖名單/)
    expect(t).toContain('不會補送')
    expect(t).not.toContain('已完成')
  })

  it('其他略過原因照舊、不說成封鎖；被封鎖的那一步仍寫未發送', async () => {
    await open(detail(
      [step(2, 's1', '加購優惠'), skippedStep(3, 's3', '問卷抽獎')],
      [blocked(3, '問卷抽獎'), blocked(2, '加購優惠', { skip_reason: 'FREQUENCY_CAP' })],
    ))
    expect(stepOf('問卷抽獎')).toContain('未發送')
    expect(stepOf('加購優惠')).toContain('超過發送次數上限')
    expect(stepOf('加購優惠')).not.toContain('封鎖')
  })

  it('發送紀錄不在最新一批裡：仍看得出未發送，不寫查不到', async () => {
    await open(detail([skippedStep(2, 's1', '加購優惠')], [], { delivery_history_next_cursor: 'c1' }))
    const t = stepOf('加購優惠')
    expect(t).toContain('未發送')
    expect(t).toContain('封鎖名單')
    expect(t).not.toContain('查不到')
  })


  it('交易通知送出的步驟寫出這是交易通知；舊紀錄（類型 null）不寫類型', async () => {
    await open(detail(
      [step(2, 's1', '加購優惠'), step(3, 's2', '出貨通知')],
      [delivery(3, '出貨通知', { message_type: 'TRANSACTIONAL' }), delivery(2, '加購優惠', { message_type: null })],
    ))
    expect(stepOf('出貨通知')).toMatch(/已送出.*交易通知/)
    expect(stepOf('加購優惠')).toContain('訊息已送出')
    expect(stepOf('加購優惠')).not.toMatch(/行銷訊息|交易通知/)
  })

  it('跟「已取消」分得開', async () => {
    await open(detail(
      [skippedStep(2, 's1', '加購優惠'), step(3, 's3', '問卷抽獎')],
      [delivery(3, '問卷抽獎', { status: 'CANCELLED', cancel_reason: 'JOURNEY_STOPPED' }), blocked(2, '加購優惠')],
    ))
    expect(stepOf('問卷抽獎')).toContain('已取消')
    expect(stepOf('問卷抽獎')).not.toMatch(/未發送|封鎖/)
    expect(stepOf('加購優惠')).toContain('未發送')
    expect(stepOf('加購優惠')).not.toContain('取消')
  })
})

describe('發送紀錄', () => {
  const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)
  it('有「類型」欄：行銷／交易／舊紀錄寫「沒有記錄」；畫面不出現代碼', async () => {
    await open(detail(
      [skippedStep(2, 's1', '加購優惠'), step(3, 's2', '出貨通知'), step(4, 's3', '問卷抽獎')],
      [
        delivery(4, '問卷抽獎', { message_type: null }),
        delivery(3, '出貨通知', { message_type: 'TRANSACTIONAL' }),
        blocked(2, '加購優惠'),
      ],
    ))
    expect(within(screen.getByRole('table')).getByRole('columnheader', { name: '類型' })).toBeTruthy()
    const [old, ship, up] = rows().map((r) => text(r))
    expect(old).toContain('沒有記錄')
    expect(old).not.toMatch(/行銷訊息|交易通知/)
    expect(ship).toContain('交易通知')
    expect(up).toContain('行銷訊息')
    expect(up).toContain('未發送')
    expect(up).toContain('客戶在封鎖名單上')
    expect(plain()).not.toMatch(CODES)
  })

  it('載入更早紀錄的列也有類型', async () => {
    const d = detail([step(2, 's1', '加購優惠')], [delivery(2, '加購優惠')], { delivery_history_next_cursor: 'c1' })
    openTrace(d, version(THREE_SENDS()))
    const prev = globalThis.fetch
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes(`/enrollments/${EID}/deliveries`)
        ? Promise.resolve(json({ items: [blocked(1, '舊的那則')], next_cursor: null }))
        : prev(input, init))
    await userEvent.click(await screen.findByRole('button', { name: '載入更早紀錄' }))
    await waitFor(() => expect(rows()).toHaveLength(2))
    expect(text(rows()[1])).toContain('行銷訊息')
    expect(text(rows()[1])).toContain('客戶在封鎖名單上')
  })
})

describe('摘要卡：訊息有送出嗎', () => {
  it('全部因封鎖沒發', async () => {
    await open(detail([skippedStep(2, 's1', '加購優惠'), step(3, 's3', '問卷抽獎')], [blocked(3, '問卷抽獎'), blocked(2, '加購優惠')]))
    expect(q3()).toMatch(/沒有.*封鎖名單/)
    expect(q3()).toContain('2 則')
    expect(q3()).not.toMatch(/取消|查不到/)

    // 別的原因不說成封鎖；混合時不把全部算給封鎖
    cleanup()
    teardown()
    resetEnv()
    await open(detail(
      [step(2, 's1', '加購優惠'), step(3, 's3', '問卷抽獎')],
      [blocked(3, '問卷抽獎', { skip_reason: 'FREQUENCY_CAP' }), blocked(2, '加購優惠')],
    ))
    expect(q3()).toContain('沒有')
    expect(q3()).not.toMatch(/2 則[^。]*封鎖|2 則行銷訊息都/)
  })

  it('有送出（交易通知）也有沒發的', async () => {
    await open(detail(
      [skippedStep(2, 's1', '加購優惠'), step(3, 's2', '出貨通知'), skippedStep(4, 's3', '問卷抽獎')],
      [blocked(4, '問卷抽獎'), delivery(3, '出貨通知', { message_type: 'TRANSACTIONAL' }), blocked(2, '加購優惠')],
    ))
    expect(q3()).toContain('1 則')
    expect(q3()).toMatch(/2 則[^。]*(沒有發|未發送)/)
    expect(q3()).toContain('封鎖名單')
    expect(q3()).toContain('出貨通知')
    expect(q3()).toContain('交易通知')
  })

  it('沒發和被取消都有：兩個原因分開算', async () => {
    await open(detail(
      [skippedStep(2, 's1', '加購優惠'), step(3, 's3', '問卷抽獎')],
      [delivery(3, '問卷抽獎', { status: 'CANCELLED', cancel_reason: 'JOURNEY_STOPPED' }), blocked(2, '加購優惠')],
    ))
    expect(q3()).toContain('沒有送出')
    expect(q3()).toMatch(/1 則[^，。]*封鎖名單/)
    expect(q3()).toMatch(/1 則[^，。]*停止[^。]*取消/)
  })


  it('旅程還在走：不寫「走完」', async () => {
    await open(detail([skippedStep(2, 's1', '加購優惠')], [blocked(2, '加購優惠')], {
      status: 'WAITING', current_node_id: 's2', terminated_at: null,
    }))
    expect(q3()).toContain('封鎖名單')
    expect(q3()).not.toContain('走完')
  })
})

describe('進階資訊', () => {
  it('出口、發送結果、原因、類型：白話加原值', async () => {
    await open(detail([skippedStep(2, 's1', '加購優惠')], [blocked(2, '加購優惠')]))
    const adv = text(document.querySelector('details.adv'))
    expect(adv).toContain('skipped')
    expect(adv).toContain('未發送（SKIPPED）')
    expect(adv).toContain('客戶在封鎖名單上（SUPPRESSED）')
    expect(adv).toContain('行銷訊息（MARKETING）')
  })
})

describe('流程圖', () => {
  const openGraph = async (d: Record<string, unknown>, v: unknown) => {
    await open(d, v)
    await userEvent.click(screen.getByText(/查看流程圖/))
    await waitFor(() => expect(edgesRendered()).toBe(true))
  }
  const label = async (name: string) => (await card(new RegExp(name))).getAttribute('aria-label')!

  it('沒接「被略過時」：「送出後」那條線畫成走過；節點寫未發送', async () => {
    await openGraph(detail([skippedStep(2, 's1', '加購優惠'), step(3, 's2', '出貨通知')], [delivery(3, '出貨通知', { message_type: 'TRANSACTIONAL' }), blocked(2, '加購優惠')]), version(THREE_SENDS()))
    expect(edgeHas('s1:sent', 'taken')).toBe(true)
    expect(edgeHas('s1:sent', 'skipped')).toBe(false)
    expect(await label('加購優惠')).toContain('未發送')
    expect((await card(/加購優惠/)).textContent).toContain('封鎖名單')
    expect(await label('出貨通知')).toContain('交易通知')
    expect(await label('出貨通知')).toContain('已經過')
    expect(await label('出貨通知')).not.toContain('未發送')
  })

  it('有接「被略過時」：走那條線，「送出後」沒走', async () => {
    const nodes = [send('s1', '加購優惠', 's2', {}, 's3'), send('s2', '出貨通知', 'end_1'), send('s3', '問卷抽獎', 'end_1')]
    await openGraph(detail([skippedStep(2, 's1', '加購優惠'), step(3, 's3', '問卷抽獎')], [delivery(3, '問卷抽獎'), blocked(2, '加購優惠')]), version(nodes))
    expect(edgeHas('s1:skipped', 'taken')).toBe(true)
    expect(edgeHas('s1:sent', 'taken')).toBe(false)
    expect(await label('加購優惠')).toContain('未發送')
  })

  it('排入後才擋下：線照走 sent，節點寫未發送', async () => {
    await openGraph(detail([step(2, 's1', '加購優惠')], [blocked(2, '加購優惠')], { trace: [
      traceEntry(1, 'src_1', 'EventSourceNode', '完成訂單'), step(2, 's1', '加購優惠'), step(3, 's2', '出貨通知'),
    ] }), version(THREE_SENDS()))
    expect(edgeHas('s1:sent', 'taken')).toBe(true)
    expect(await label('加購優惠')).toContain('未發送')
  })

  it('同一節點經過兩次：看最後一次', async () => {
    const mk = (seq: number, b: boolean) => (b ? skippedStep(seq, 's1', '加購優惠') : step(seq, 's1', '加購優惠'))
    const twice = (lastBlocked: boolean) => openGraph(detail(
      [mk(2, !lastBlocked), mk(3, lastBlocked)],
      [lastBlocked ? blocked(3, '加購優惠') : delivery(3, '加購優惠'), lastBlocked ? delivery(2, '加購優惠') : blocked(2, '加購優惠')],
    ), version(THREE_SENDS()))
    await twice(true)
    expect(await label('加購優惠')).toContain('未發送')
    expect(await label('加購優惠')).not.toContain('已經過')

    cleanup()
    teardown()
    resetEnv()
    await twice(false)
    expect(await label('加購優惠')).toContain('已經過')
    expect(await label('加購優惠')).not.toContain('未發送')
  })
})
