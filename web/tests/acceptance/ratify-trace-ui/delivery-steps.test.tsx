// @vitest-environment jsdom
/**
 * A12-5、A12-6、A12-7：沒有紀錄的發送步驟。步驟說明、摘要卡、紀錄區三處依同一個分法：
 * 「可能在更早的紀錄裡」＝還有下一頁，且 entered_at 沒有比手上最舊一筆的 attempted_at 晚（手上一筆都沒有也算）；
 * 其他＝查不到（還沒有結果）。比時間用時間值，不比字串。期望值由下面的 expected() 依規格獨立推算。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import { resetEnv, teardown, userEvent } from '../trace-branch-ui/fixtures'
import { json } from '../journey-customer-ui/fixtures'
import {
  DELIVERIES, NAMES, blockedStep, historyBlock, mainText, norm, open, q3, q3Strong, record, rows, scene, sendStep, stepText,
  type Rec, type Scene,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const NOT_LOADED = '這一步的發送紀錄還沒有載入到。請在下方的「訊息發送紀錄」載入更早紀錄，才知道有沒有送出。'
const UNKNOWN = '這一步查不到訊息的發送紀錄，無法確認訊息有沒有送出。'
const BLOCKED_AT_NODE = '客戶在封鎖名單上，這則行銷訊息沒有發。旅程照常往下走，之後解除封鎖也不會補送。'
const noteEarlier = (n: number) => `另有 ${n} 則的結果沒有載入到，請在下方的「訊息發送紀錄」載入更早紀錄。`
const noteUnknown = (n: number) => `另有 ${n} 則查不到發送紀錄，無法確認有沒有送出。`
const EMPTY_NOT_LOADED = '這裡沒有載入到發送紀錄。'
const EMPTY_MORE = `${EMPTY_NOT_LOADED}載入更早紀錄之後才看得到。`
const EMPTY_SEE_STEPS = `${EMPTY_NOT_LOADED}有沒有發送，看上方「走過的步驟」。`
const EMPTY_ENDED = '查不到訊息的發送紀錄。客戶走過「發送訊息」步驟，但目前沒有任何發送結果可顯示，請聯絡技術人員確認。'

/** 目標步驟的 entered_at 與手上最舊一筆的 attempted_at；小數位數故意不同，比字串會比錯 */
const RELATIONS = {
  none: { entered: '2026-10-18T03:00:00Z', oldest: null },
  earlier: { entered: '2026-10-18T03:00:00Z', oldest: '2026-10-18T03:00:00.250Z' },
  equal: { entered: '2026-10-18T03:00:00.5Z', oldest: '2026-10-18T03:00:00.500000Z' },
  later: { entered: '2026-10-18T03:00:00.250Z', oldest: '2026-10-18T03:00:00Z' },
} as const
type Relation = keyof typeof RELATIONS
type Status = 'WAITING' | 'COMPLETED' | 'ABORTED' | 'FAILED'
interface Case { next: boolean; relation: Relation; status: Status; blocked: boolean; sent: boolean }

const CASES: Case[] = []
for (const next of [true, false])
  for (const relation of Object.keys(RELATIONS) as Relation[])
    for (const status of ['WAITING', 'COMPLETED', 'ABORTED', 'FAILED'] as Status[])
      for (const blocked of [false, true])
        for (const sent of [true, false]) {
          if (relation === 'none' && sent) continue // 手上一筆都沒有，就不會有送出的紀錄
          CASES.push({ next, relation, status, blocked, sent })
        }

/** 手上有紀錄但沒有送出的：放一筆發送失敗的 */
function build(c: Case): Scene {
  const r = RELATIONS[c.relation]
  const steps = [sendStep('target', r.entered, NAMES.target)]
  const records: Rec[] = []
  if (r.oldest) {
    steps.push(sendStep('other', r.oldest, NAMES.other))
    records.push({ of: 'other', at: r.oldest, status: c.sent ? 'SENT' : 'FAILED' })
  }
  if (c.blocked) steps.push(blockedStep('blocked', '2026-10-18T04:00:00Z', NAMES.blocked))
  return { status: c.status, steps, records, next: c.next ? 'c1' : null }
}

function expected(c: Case) {
  const maybeEarlier = c.next && c.relation !== 'later'
  const hasRecord = c.relation !== 'none'
  const ended = c.status !== 'WAITING'
  const note = maybeEarlier ? noteEarlier(1) : noteUnknown(1)
  const stopped = c.status === 'ABORTED' ? '之後不會再有新的訊息。' : ''
  const step = maybeEarlier ? NOT_LOADED : UNKNOWN

  let strong: string
  let rest: string
  if (c.blocked) {
    const going = c.status === 'COMPLETED' ? '旅程照常走完。' : c.status === 'WAITING' ? '旅程照常往下走。' : ''
    if (c.sent) {
      strong = '已知送出 1 則，1 則沒有發。'
      rest = `沒有發的是因為當時客戶在封鎖名單上；最近一則送出的是「${NAMES.other}」，已於 T 送出。${note}${stopped}`
    } else if (hasRecord) {
      strong = '已知 2 則沒有送出。'
      rest = `1 則因為當時客戶在封鎖名單上沒有發，1 則發送失敗。${note}${stopped}`
    } else {
      strong = '已知 1 則沒有發。'
      rest = `因為當時客戶在封鎖名單上。${going}${note}${stopped}`
    }
  } else if (c.sent) {
    strong = '有。'
    rest = `「${NAMES.other}」已於 T 送出。${note}${stopped}`
  } else if (hasRecord) {
    strong = '已知 1 則發送失敗。'
    rest = `結果記在下方的訊息發送紀錄。${note}`
  } else if (c.status === 'COMPLETED' && !c.next) {
    // 旅程已經結束、紀錄齊全：照舊請聯絡技術人員
    strong = '查不到發送結果。'
    rest = '這位客戶走過「發送訊息」步驟，但目前查不到訊息的發送紀錄，請聯絡技術人員確認。'
  } else {
    strong = '查不到發送結果。'
    rest = `${note.replace('另有', '有')}${stopped}`
  }

  let empty: string | null = null
  if (!hasRecord) {
    if (c.next) empty = EMPTY_MORE
    else if (c.blocked) empty = EMPTY_SEE_STEPS
    else empty = ended ? EMPTY_ENDED : EMPTY_SEE_STEPS
  }
  return { step, strong, whole: `${strong}${rest}`, empty }
}

describe('沒有紀錄的發送步驟：下一頁 × 進入時間 × 旅程狀態 × 有沒有被擋 × 有沒有送出', () => {
  it.each(CASES)('下一頁=$next 時間=$relation $status 被擋=$blocked 送出=$sent', async (c) => {
    await open(scene(build(c)).detail)
    const e = expected(c)

    const step = stepText(NAMES.target)
    expect(step).toContain(e.step)
    expect(step).not.toContain(e.step === UNKNOWN ? NOT_LOADED : UNKNOWN)
    if (c.blocked) expect(stepText(NAMES.blocked)).toContain(BLOCKED_AT_NODE)

    expect(q3Strong()).toBe(e.strong)
    expect(q3()).toBe(e.whole)

    if (e.empty) expect(norm(historyBlock())).toBe(e.empty)
    else {
      expect(screen.getByRole('table')).toBeTruthy()
      expect(mainText()).not.toContain(EMPTY_NOT_LOADED)
    }
    expect(mainText()).not.toContain('按「載入更早紀錄」')
    expect(mainText()).not.toMatch(/SUPPRESSED|SKIPPED|MARKETING|TRANSACTIONAL|01J[0-9A-Z]{10}/)
  })
})

describe('兩個數字分開算', () => {
  const at = (h: string) => `2026-10-18T${h}Z`
  const both = (olderCount: number, newerCount: number, over: Partial<Scene> = {}): Scene => ({
    steps: [
      ...Array.from({ length: olderCount }, (_, i) => sendStep(`old${i}`, at(`01:0${i}:00`), `較早第${i + 1}步`)),
      sendStep('sent', at('03:00:00'), NAMES.other),
      ...Array.from({ length: newerCount }, (_, i) => sendStep(`new${i}`, at(`05:0${i}:00`), `較晚第${i + 1}步`)),
    ],
    records: [{ of: 'sent', at: at('03:00:00') }],
    next: 'c1',
    ...over,
  })

  it('兩種都有：兩句都寫，先「沒有載入到」再「查不到」；每一步各寫各的', async () => {
    await open(scene(both(2, 1)).detail)
    expect(q3()).toBe(`有。「${NAMES.other}」已於 T 送出。${noteEarlier(2)}${noteUnknown(1)}`)
    expect(stepText('較早第1步')).toContain(NOT_LOADED)
    expect(stepText('較早第2步')).toContain(NOT_LOADED)
    expect(stepText('較晚第1步')).toContain(UNKNOWN)
  })

  it('只有後一種、但有下一頁：只寫「查不到」，不叫人去載入', async () => {
    await open(scene(both(0, 2)).detail)
    expect(q3()).toBe(`有。「${NAMES.other}」已於 T 送出。${noteUnknown(2)}`)
    expect(stepText('較晚第1步')).toContain(UNKNOWN)
    expect(stepText('較晚第2步')).toContain(UNKNOWN)
    expect(screen.getByRole('button', { name: '載入更早紀錄' })).toBeTruthy()
  })

  it('比的是手上最舊一筆，不是最新一筆', async () => {
    await open(scene({
      steps: [
        sendStep('a', at('01:00:00'), '第一則'),
        sendStep('mid', at('02:00:00'), NAMES.target),
        sendStep('b', at('05:00:00'), '第三則'),
      ],
      records: [{ of: 'a', at: at('01:00:00') }, { of: 'b', at: at('05:00:00') }],
      next: 'c1',
    }).detail)
    expect(stepText(NAMES.target)).toContain(UNKNOWN)
    expect(q3()).toContain(noteUnknown(1))
    expect(q3()).not.toContain('沒有載入到')
  })

  it('載入更早紀錄後最舊一筆往前移：原本「沒有載入到」的步驟改成「查不到」，即使還有下一頁', async () => {
    const { detail, seqOf } = scene({
      steps: [
        sendStep('a', at('02:00:00'), '第一則'),
        sendStep('target', at('03:00:00'), NAMES.target),
        sendStep('b', at('05:00:00'), '第三則'),
      ],
      records: [{ of: 'b', at: at('05:00:00') }],
      next: 'c1',
    })
    await open(detail, {
      [`GET ${DELIVERIES}`]: () => json({ items: [record(seqOf('a'), '第一則', { at: at('02:00:00') })], next_cursor: 'c2' }),
    })
    expect(stepText(NAMES.target)).toContain(NOT_LOADED)
    expect(stepText('第一則')).toContain(NOT_LOADED)
    expect(q3()).toContain(noteEarlier(2))

    await userEvent.click(screen.getByRole('button', { name: '載入更早紀錄' }))
    await rows(2)
    expect(stepText(NAMES.target)).toContain(UNKNOWN)
    expect(q3()).toContain(noteUnknown(1))
    expect(q3()).not.toContain('沒有載入到')
  })

  it('一筆都沒載入到、還有下一頁，載完空頁後沒有下一頁、旅程還在進行：紀錄區改叫人看上方步驟', async () => {
    const { detail } = scene({ status: 'WAITING', steps: [sendStep('target', at('03:00:00'), NAMES.target)], next: 'c1' })
    await open(detail, { [`GET ${DELIVERIES}`]: () => json({ items: [], next_cursor: null }) })
    expect(norm(historyBlock())).toBe(EMPTY_MORE)
    expect(q3()).toBe(`查不到發送結果。${noteEarlier(1).replace('另有', '有')}`)

    await userEvent.click(screen.getByRole('button', { name: '載入更早紀錄' }))
    await screen.findByText(UNKNOWN)
    expect(norm(historyBlock())).toBe(EMPTY_SEE_STEPS)
    expect(q3()).toBe(`查不到發送結果。${noteUnknown(1).replace('另有', '有')}`)
  })

  it('還沒走到發送步驟：照舊寫「還沒有發出任何訊息」', async () => {
    await open(scene({ status: 'WAITING', steps: [] }).detail)
    expect(norm(historyBlock())).toBe('還沒有發出任何訊息。客戶走到「發送訊息」步驟時，這裡會出現每一則訊息和結果。')
  })
})
