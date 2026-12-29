// @vitest-environment jsdom
/** A12-1～A12-4、V-6-1：摘要卡「訊息有送出嗎？」。整句比對（送出時間換成 T）。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import { resetEnv, teardown } from '../trace-branch-ui/fixtures'
import {
  NAMES, blockedStep, mainText, open, q3, q3Box, q3Strong, scene, sendStep, stepText, type Rec, type Scene, type Step,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const at = (h: number) => `2026-10-18T0${h}:00:00Z`
const T = '2026-10-18T01:00:00Z'

async function summary(s: Scene, strong: string, rest: string) {
  await open(scene(s).detail)
  expect(q3Strong()).toBe(strong)
  expect(q3()).toBe(`${strong}${rest}`)
}
/** n 則有紀錄的步驟；over 逐則覆寫 */
function recorded(list: Omit<Rec, 'of' | 'at'>[]) {
  const steps = list.map((_, i) => sendStep(`r${i}`, at(i + 2), `第${i + 1}則`))
  const records = list.map((r, i): Rec => ({ of: `r${i}`, at: at(i + 2), ...r }))
  return { steps, records }
}
const withSteps = (list: Omit<Rec, 'of' | 'at'>[], extra: Step[] = [], over: Partial<Scene> = {}): Scene => {
  const { steps, records } = recorded(list)
  return { steps: [...steps, ...extra], records, ...over }
}
const unrecorded = sendStep('lost', at(7), NAMES.target)
const UNKNOWN_NOTE = '另有 1 則查不到發送紀錄，無法確認有沒有送出。'

describe('A12-1：因封鎖沒發的五種句子都寫「當時」', () => {
  it('全部因封鎖、紀錄齊全', async () => {
    await summary(
      { steps: [blockedStep('a', at(2), '第1則'), blockedStep('b', at(3), '第2則')] },
      '沒有，當時客戶在封鎖名單上。', '2 則行銷訊息都沒有發。旅程照常走完。',
    )
    // 步驟的說明不改
    expect(stepText('第1則')).toContain('客戶在封鎖名單上，這則行銷訊息沒有發。旅程照常往下走，之後解除封鎖也不會補送。')
  })

  it('只有一則', async () => {
    await summary(
      { status: 'WAITING', steps: [blockedStep('a', at(2), '第1則')] },
      '沒有，當時客戶在封鎖名單上。', '1 則行銷訊息沒有發。旅程照常往下走。',
    )
  })

  it('紀錄不齊', async () => {
    await summary(
      { steps: [blockedStep('a', at(2), '第1則'), unrecorded] },
      '已知 1 則沒有發。', `因為當時客戶在封鎖名單上。旅程照常走完。${UNKNOWN_NOTE}`,
    )
  })

  it('還有別的原因', async () => {
    await summary(
      withSteps([{ status: 'CANCELLED', over: { cancel_reason: 'JOURNEY_STOPPED' } }], [blockedStep('a', at(6), '擋下')]),
      '沒有送出。', '1 則因為當時客戶在封鎖名單上沒有發，1 則因為旅程被停止而取消。',
    )
  })

  it('有送出行銷訊息', async () => {
    await summary(
      withSteps([{}], [blockedStep('a', at(6), '擋下')]),
      '送出 1 則，1 則沒有發。', '沒有發的是因為當時客戶在封鎖名單上；最近一則送出的是「第1則」，已於 T 送出。',
    )
  })

  it('有訊息還在排隊', async () => {
    await summary(
      withSteps([{ status: 'PENDING' }], [blockedStep('a', at(6), '擋下')], { status: 'WAITING' }),
      '還在排隊。', '「第1則」已排入發送、尚未送出。若超過 10 分鐘仍沒送出，請聯絡技術人員。另有 1 則因為當時客戶在封鎖名單上沒有發。',
    )
  })
})

describe('A12-2：送出的都是交易通知', () => {
  it('跟行銷訊息同一種開頭，不再寫「行銷訊息不會發給他」', async () => {
    await summary(
      withSteps([{ over: { message_type: 'TRANSACTIONAL' } }], [blockedStep('a', at(6), '擋下')]),
      '送出 1 則，1 則沒有發。', '沒有發的是因為當時客戶在封鎖名單上；「第1則」是交易通知，已於 T 送出。',
    )
    expect(mainText()).not.toContain('行銷訊息不會發給他')
  })
})

describe('A12-3：「查不到發送結果。」後面接「有 N 則」', () => {
  it('查不到的', async () => {
    await summary(
      { status: 'WAITING', steps: [sendStep('a', T, '第1則'), sendStep('b', at(2), '第2則')] },
      '查不到發送結果。', '有 2 則查不到發送紀錄，無法確認有沒有送出。',
    )
  })
  it('沒有載入到的', async () => {
    await summary(
      { steps: [sendStep('a', T, '第1則')], next: 'c1' },
      '查不到發送結果。', '有 1 則的結果沒有載入到，請在下方的「訊息發送紀錄」載入更早紀錄。',
    )
  })
  it('旅程停止時', async () => {
    await summary(
      { status: 'ABORTED', steps: [sendStep('a', T, '第1則'), sendStep('b', at(2), '第2則')] },
      '查不到發送結果。', '有 2 則查不到發送紀錄，無法確認有沒有送出。之後不會再有新的訊息。',
    )
  })
})

describe('A12-4：紀錄不齊、手上的都沒送出，粗體只說「已知」', () => {
  const cancelled = (reason: string | null) => ({ status: 'CANCELLED' as const, over: { cancel_reason: reason } })

  const CASES: [string, Omit<Rec, 'of' | 'at'>[], string, string, string][] = [
    ['取消：旅程被停止', [cancelled('JOURNEY_STOPPED')], '已知 1 則沒有送出。', '因為旅程被停止，已經取消。', '1 則訊息已取消、沒有送出。'],
    ['取消：客戶中途結束', [cancelled('ENROLLMENT_ENDED'), cancelled('ENROLLMENT_ENDED')], '已知 2 則沒有送出。', '因為客戶中途結束，已經取消。', '2 則訊息已取消、沒有送出。'],
    ['取消：兩種原因', [cancelled('JOURNEY_STOPPED'), cancelled('JOURNEY_STOPPED'), cancelled('ENROLLMENT_ENDED')], '已知 3 則沒有送出。', '已經取消（旅程被停止 2 則、客戶中途結束 1 則）。', '3 則訊息已取消'],
    ['取消：沒有原因', [cancelled(null), cancelled(null)], '已知 2 則沒有送出。', '已經取消。', '2 則訊息已取消、沒有送出。'],
    ['失敗', [{ status: 'FAILED' }, { status: 'FAILED' }], '已知 2 則發送失敗。', '結果記在下方的訊息發送紀錄。', '沒有。發送失敗'],
    ['略過', [{ status: 'SKIPPED', over: { skip_reason: 'FREQUENCY_CAP' } }], '已知 1 則沒有發。', '原因見下方的訊息發送紀錄。', '有 1 則訊息未發送'],
  ]

  it.each(CASES)('%s', async (_n, list, strong, rest, old) => {
    await summary(withSteps(list, [unrecorded]), strong, `${rest}${UNKNOWN_NOTE}`)
    expect(q3()).not.toContain(old)
  })

  it.each(CASES)('%s：紀錄沒載入到也算不齊', async (_n, list, strong, rest) => {
    const lost = sendStep('lost', T, NAMES.target)
    await summary(
      withSteps(list, [lost], { next: 'c1' }),
      strong, `${rest}另有 1 則的結果沒有載入到，請在下方的「訊息發送紀錄」載入更早紀錄。`,
    )
  })

  const COMPLETE: [string, Omit<Rec, 'of' | 'at'>[], string][] = [
    ['取消', [cancelled('JOURNEY_STOPPED')], '沒有送出。因為旅程被停止，1 則訊息已取消、沒有送出。'],
    ['兩種原因', [cancelled('JOURNEY_STOPPED'), cancelled('ENROLLMENT_ENDED')], '沒有送出。2 則訊息已取消、沒有送出（旅程被停止 1 則、客戶中途結束 1 則）。'],
    ['沒有原因', [cancelled(null)], '沒有送出。1 則訊息已取消、沒有送出。'],
    ['失敗', [{ status: 'FAILED' }], '沒有。發送失敗，結果記在下方的訊息發送紀錄。'],
    ['略過', [{ status: 'SKIPPED', over: { skip_reason: 'FREQUENCY_CAP' } }], '沒有。有 1 則訊息未發送，原因見下方的訊息發送紀錄。'],
  ]
  it.each(COMPLETE)('紀錄齊全時原句不變：%s', async (_n, list, whole) => {
    await open(scene(withSteps(list)).detail)
    expect(q3()).toBe(whole)
  })
})

describe('V-6-1：數字和「則」不拆行', () => {
  /** 文字裡每個「N 則」都整段包在不換行的 span.nw 裡（規格指定的寫法） */
  function expectKeptTogether(root: Element, atLeast: number) {
    const unit = /\d[\d,]* (?:則|筆|人)/g
    const whole = root.textContent!.match(unit) ?? []
    expect(whole.length, root.textContent!).toBeGreaterThanOrEqual(atLeast)
    const kept = [...root.querySelectorAll('span.nw')].flatMap((s) => s.textContent!.match(unit) ?? [])
    expect(kept).toEqual(whole)
  }

  it('粗體與補充句', async () => {
    await open(scene(withSteps([{}], [blockedStep('a', at(6), '擋下'), unrecorded])).detail)
    expect(q3Strong()).toBe('已知送出 1 則，1 則沒有發。')
    expectKeptTogether(q3Box().querySelector('p strong')!, 2)
    expectKeptTogether(q3Box().querySelector('p')!, 3)
  })

  it('其他兩題的數字也一樣', async () => {
    await open(scene(withSteps([{ status: 'PENDING' }])).detail)
    const card = screen.getByRole('status', { name: '目前進度摘要' })
    expect(card.textContent).toContain('還有 1 則訊息在排隊')
    expectKeptTogether(card, 1)
  })
})
