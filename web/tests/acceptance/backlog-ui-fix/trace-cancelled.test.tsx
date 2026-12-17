// @vitest-environment jsdom
/**
 * backlog-ui-fix：被取消的發送步驟在時間軸、流程圖、發送紀錄、進階資訊都顯示「已取消」與原因；「已中止」步驟看得到
 * （#264 F-36、F-58；docs/ui/backlog-ui.md「時間軸『已取消』」「流程圖節點狀態」「發送紀錄表」「進階資訊」「標頭狀態徽章」）。
 * 發送步驟＝提醒信（send_1，trace seq 3）；取消時間＝Delivery.attempted_at（預設 2026-10-20T02:00:05Z）。
 */
import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  VER, advanced, aborted, advancedText, completed, delivery, failed, freezeNow, heading, mainText, NOW_LATE, norm, openTrace, problem,
  resetEnv, stepItems, teardown, timeline, traceEntry, unfreeze, waiting,
} from '../trace-plain-rewrite/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown(); unfreeze() })

const cancelled = (over: Record<string, unknown> = {}) =>
  delivery(1, { status: 'CANCELLED', delivery_id: null, cancel_reason: 'JOURNEY_STOPPED', ...over })
const doneCancelled = (over: Record<string, unknown> = {}) => completed({ delivery_history: [cancelled(over)] })
/** 已中止、停在發送步驟，訊息被取消（停下的那一步優先標「已中止」） */
function abortedAtSend() {
  const base = completed()
  return aborted({
    current_node_id: 'send_1', current_node_type: 'SendMessageNode', current_node_name: '提醒信',
    trace: [base.trace[0], base.trace[1], traceEntry(3, 'send_1', 'SendMessageNode', '提醒信', { exited_at: null, out_port: null, decision_reason: '已排入發送。' })],
    delivery_history: [cancelled()],
  })
}

const sendStep = async () => {
  const li = stepItems(await timeline()).find((x) => norm(x).includes('發送訊息：提醒信'))
  if (!li) throw new Error('找不到發送訊息步驟')
  return li
}
const graphNode = (name: RegExp) => screen.findByRole('button', { name, hidden: true })
const legendText = () => norm(document.querySelector('ul.legend') ?? document.body)
const nodeListText = () => norm([...document.querySelectorAll('details')].find((d) => d.querySelector('summary')?.textContent?.includes('節點清單')) ?? document.body)

describe('時間軸', () => {
  it('被取消的發送步驟：kind cancel（class cancel）、狀態字「已取消」、圖示 aria-hidden；不再是「已完成」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled())
    await heading()
    const li = await sendStep()
    expect(li.classList.contains('cancel')).toBe(true)
    expect(li.querySelector('.slab')!.textContent).toContain('已取消')
    expect(norm(li)).not.toContain('已完成')
    const icon = li.querySelector('.slab svg')
    expect(icon, '狀態字前置 ban 圖示').not.toBeNull()
    expect(icon!.getAttribute('aria-hidden')).toBe('true')
    // 其他步驟不受影響
    const others = stepItems(await timeline()).filter((x) => x !== li)
    for (const o of others) expect(norm(o)).toContain('已完成')
  })

  it('說明：旅程被停止／客戶中途結束／原因 null 三種', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled())
    await heading()
    expect(norm(await sendStep())).toContain('旅程被停止，訊息已取消、沒有送出。')
    cleanup(); teardown()
    resetEnv()
    openTrace({}, doneCancelled({ cancel_reason: 'ENROLLMENT_ENDED' }))
    await heading()
    expect(norm(await sendStep())).toContain('客戶中途結束，訊息已取消、沒有送出。')
    cleanup(); teardown()
    resetEnv()
    openTrace({}, doneCancelled({ cancel_reason: null }))
    await heading()
    const s = norm(await sendStep())
    expect(s).toContain('訊息已取消，沒有送出。')
    expect(s).not.toMatch(/旅程被停止|客戶中途結束/)
  })

  it('時間「進入時間 → 取消時間 取消」：進入 10/20（二）10:00、取消 10/21 11:30（現在是 10/22，顯示『昨天 11:30』），分隔符「→」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled({ attempted_at: '2026-10-21T03:30:00Z' }))
    await heading()
    const time = ((await sendStep()).querySelector('.stime')!.textContent ?? '').replace(/\s+/g, ' ')
    expect(time).toMatch(/10\/20（二）10:00 → 昨天 11:30 取消$/)
  })

  it('取不到旅程定義：時間軸仍標「已取消」（只靠 delivery_history）', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${VER}`]: () => problem(500, 'INTERNAL_ERROR') }, doneCancelled())
    await heading()
    const li = await sendStep()
    expect(li.classList.contains('cancel')).toBe(true)
    expect(norm(li)).toContain('已取消')
  })

  it('已中止的步驟看得到：class stopped、不是 skip（skip 會被全站「跳到主要內容」樣式移出畫面）；狀態字前置圖示', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, aborted())
    await heading()
    const li = stepItems(await timeline()).find((x) => norm(x).includes('等 3 天'))!
    expect(norm(li)).toContain('已中止')
    expect(li.classList.contains('stopped')).toBe(true)
    expect(li.classList.contains('skip')).toBe(false)
    expect(li.querySelector('.slab svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('停下的那一步優先「已中止」：中止在發送步驟、訊息被取消 → 仍是 stopped／已中止，不是 cancel', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, abortedAtSend())
    await heading()
    const li = await sendStep()
    expect(li.classList.contains('stopped')).toBe(true)
    expect(li.classList.contains('cancel')).toBe(false)
    expect(li.querySelector('.slab')!.textContent).toContain('已中止')
    expect(li.querySelector('.slab')!.textContent).not.toContain('已取消')
  })

  it('發生問題的步驟也有圖示，仍標「發生問題」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, failed())
    await heading()
    const li = await sendStep()
    expect(li.querySelector('.slab')!.textContent).toContain('發生問題')
    expect(li.querySelector('.slab svg')).not.toBeNull()
  })
})

describe('流程圖', () => {
  it('取消的節點：class cancelled、文字與 aria-label 帶「已取消」與原因；已走過的節點「已經過」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled())
    await heading()
    const n = await graphNode(/提醒信/)
    expect(n.classList.contains('cancelled')).toBe(true)
    expect(n.querySelector('.n-state')!.textContent).toContain('已取消')
    expect(n.getAttribute('aria-label')).toContain('已取消')
    expect(n.getAttribute('aria-label')).toContain('旅程被停止')
    expect(n.textContent).toContain('旅程被停止') // 副行寫取消原因白話
    expect(n.textContent).not.toMatch(/已經過/)
    const prev = await graphNode(/加入購物車/)
    expect(prev.classList.contains('visited')).toBe(true)
    expect(prev.getAttribute('aria-label')).toContain('已經過')
  })

  it('已經過／目前位置的狀態用圖示，不再是 ✓ ● 符號；狀態字不變', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, waiting())
    await heading()
    const v = await graphNode(/加入購物車/)
    expect(v.querySelector('.n-state')!.textContent).toContain('已經過')
    expect(v.querySelector('.n-state svg')).not.toBeNull()
    expect(v.textContent).not.toContain('✓')
    const c = await graphNode(/等 3 天/)
    expect(c.querySelector('.n-state')!.textContent).toContain('目前位置')
    expect(c.querySelector('.n-state svg')).not.toBeNull()
    expect(c.textContent).not.toContain('●')
  })

  it('已中止：停下的節點 class stopped、「已中止」；發生問題：class failed、「發生問題」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, aborted())
    await heading()
    const s = await graphNode(/等 3 天/)
    expect(s.classList.contains('stopped')).toBe(true)
    expect(s.querySelector('.n-state')!.textContent).toContain('已中止')
    expect(s.getAttribute('aria-label')).toContain('已中止')
    cleanup(); teardown()
    resetEnv()
    openTrace({}, failed())
    await heading()
    const f = await graphNode(/提醒信/)
    expect(f.classList.contains('failed')).toBe(true)
    expect(f.querySelector('.n-state')!.textContent).toContain('發生問題')
    expect(f.getAttribute('aria-label')).toContain('發生問題')
  })

  it('已中止在發送步驟且訊息被取消：圖上仍是「已中止」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, abortedAtSend())
    await heading()
    const s = await graphNode(/提醒信/)
    expect(s.classList.contains('stopped')).toBe(true)
    expect(s.classList.contains('cancelled')).toBe(false)
  })

  it('圖例只列出現的狀態、不列類別色塊；文字版統計加「已取消 N 個」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled())
    await heading()
    await graphNode(/提醒信/)
    const lg = legendText()
    expect(lg).toContain('已經過')
    expect(lg).toContain('已取消')
    for (const w of ['目前位置', '已中止', '發生問題', '未經過']) expect(lg, w).not.toContain(w)
    for (const w of ['來源', '等待', '分流', '發送', '出口']) expect(lg, `類別 ${w}`).not.toContain(w)
    expect(nodeListText()).toContain('已取消 1 個')
  })

  it('圖例：進行中出現已經過、目前位置、未經過；中止出現「已中止」；發生問題出現「發生問題」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, waiting())
    await heading()
    await graphNode(/等 3 天/)
    for (const w of ['已經過', '目前位置', '未經過']) expect(legendText(), w).toContain(w)
    expect(legendText()).not.toMatch(/已取消|已中止|發生問題/)
    cleanup(); teardown()
    resetEnv()
    openTrace({}, aborted())
    await heading()
    await graphNode(/等 3 天/)
    expect(legendText()).toContain('已中止')
    expect(nodeListText()).toContain('已中止 1 個')
    cleanup(); teardown()
    resetEnv()
    openTrace({}, failed())
    await heading()
    await graphNode(/提醒信/)
    expect(legendText()).toContain('發生問題')
  })
})

describe('發送紀錄表', () => {
  it('結果欄：「已取消」徽章後加灰字原因（同一格 .res-cell），時間欄 td.nw', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled())
    await heading()
    const tr = screen.getByRole('table').querySelector('tbody tr')!
    const res = tr.querySelector('td .res-cell')
    expect(res, '結果格要有 .res-cell').not.toBeNull()
    expect(res!.querySelector('.badge')!.textContent).toContain('已取消')
    expect(res!.querySelector('.res-why')!.textContent).toContain('旅程被停止')
    expect(tr.querySelector('td')!.classList.contains('nw')).toBe(true)
  })

  it('客戶中途結束：原因「客戶中途結束」；原因 null：不加原因；已送出沒有原因', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled({ cancel_reason: 'ENROLLMENT_ENDED' }))
    await heading()
    expect(screen.getByRole('table').querySelector('.res-why')!.textContent).toContain('客戶中途結束')
    cleanup(); teardown()
    resetEnv()
    openTrace({}, doneCancelled({ cancel_reason: null }))
    await heading()
    expect(screen.getByRole('table').querySelector('.res-why')).toBeNull()
    expect(screen.getByRole('table').textContent).toContain('已取消')
    cleanup(); teardown()
    resetEnv()
    openTrace({}, completed())
    await heading()
    expect(screen.getByRole('table').querySelector('.res-why')).toBeNull()
  })
})

describe('進階資訊', () => {
  const techStep = (seq: number) => [...advanced().querySelectorAll('.tech-step')].find((e) => (e.textContent ?? '').trim().startsWith(`${seq}.`))!

  it('發送步驟在「系統原因文字」下加「發送結果」，CANCELLED 再加「取消原因」「取消時間」（本地＋UTC）', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled())
    await heading()
    const t = norm(techStep(3))
    expect(t).toContain('發送結果')
    expect(t).toContain('已取消（CANCELLED）')
    expect(t).toContain('取消原因')
    expect(t).toContain('旅程被停止（JOURNEY_STOPPED）')
    expect(t).toContain('取消時間')
    expect(t).toContain('2026-10-20T02:00:05Z')
    expect(t.indexOf('系統原因文字')).toBeLessThan(t.indexOf('發送結果'))
    expect(t.indexOf('發送結果')).toBeLessThan(t.indexOf('取消原因'))
  })

  it('取消原因：ENROLLMENT_ENDED「客戶中途結束（ENROLLMENT_ENDED）」；null「未記錄（v0.3.0 前的紀錄）」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled({ cancel_reason: 'ENROLLMENT_ENDED' }))
    await heading()
    expect(norm(techStep(3))).toContain('客戶中途結束（ENROLLMENT_ENDED）')
    cleanup(); teardown()
    resetEnv()
    openTrace({}, doneCancelled({ cancel_reason: null }))
    await heading()
    expect(norm(techStep(3))).toContain('未記錄（v0.3.0 前的紀錄）')
  })

  it('已送出：有「發送結果」（已送出（SENT））但沒有取消原因／取消時間；非發送步驟都沒有「發送結果」', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, completed())
    await heading()
    const t = norm(techStep(3))
    expect(t).toContain('發送結果')
    expect(t).toContain('已送出（SENT）')
    expect(t).not.toMatch(/取消原因|取消時間/)
    expect(norm(techStep(1))).not.toContain('發送結果')
    expect(norm(techStep(2))).not.toContain('發送結果')
    expect(advancedText()).toContain('系統原因文字')
  })

  it('主要區（扣掉進階資訊）不出現 CANCELLED／JOURNEY_STOPPED 等代碼（D-080）', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, doneCancelled())
    await heading()
    expect(mainText()).not.toMatch(/CANCELLED|JOURNEY_STOPPED|ENROLLMENT_ENDED/)
  })
})

describe('標頭狀態徽章', () => {
  it('已中止／發生問題前置圖示（1em、aria-hidden）；同一頁同一個字只有一種畫法（時間軸狀態字的圖示也在）', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, aborted())
    await heading()
    const badge = [...document.querySelectorAll('.head-act .badge')].find((b) => (b.textContent ?? '').includes('已中止'))!
    expect(badge.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    cleanup(); teardown()
    resetEnv()
    openTrace({}, failed())
    await heading()
    const bad = [...document.querySelectorAll('.head-act .badge')].find((b) => (b.textContent ?? '').includes('發生'))!
    expect(bad.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })
  it('已完成的旅程標頭徽章沒有圖示（只有已中止／已取消／發生問題有）', async () => {
    freezeNow(NOW_LATE)
    openTrace({}, completed())
    await heading()
    const b = document.querySelector('.head-act .badge')!
    expect(b.querySelector('svg')).toBeNull()
  })
})
