// @vitest-environment jsdom
/**
 * canvas-audience-ui：旅程進度的受眾步驟（驗收條件 7；enrollment-trace.md「從受眾進入、受眾條件」；journeys.md §4.2 第 7 點）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'
import { NAME, SEG, all, audNode, journey, seg, expectNoSegmentId, quoted } from './fixtures'
import { API, ENR, openTrace, resetEnv, teardown } from '../trace-branch-ui/fixtures'
import { EID, backend, bodyText, enrollmentDetail, journeyVersion, json, problem, start, traceEntry } from '../journey-customer-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const version = (entryName: string | null, list = [
  { segment_id: SEG.value, name: NAME.value, version: 3 },
  { segment_id: SEG.active, name: NAME.active, version: 1 },
  { segment_id: SEG.vip, name: NAME.vip, version: 2 },
]) => journeyVersion(3, '等 3 天', {
  nodes: journey(audNode({}, entryName), all(seg(SEG.active), seg(SEG.vip, false))).nodes,
  audiences: list,
})

function detail(entryName: string | null, memberships: Record<string, boolean>, out: 'yes' | 'no' = 'yes') {
  return enrollmentDetail({
    status: 'COMPLETED', current_node_id: 'end_1', current_node_type: 'EndNode', current_node_name: '流程結束',
    terminated_at: '2026-10-18T03:00:00Z', wake_condition: null,
    trigger_snapshot: {
      event_id: '01JDEVENT00000000000000001', event_name: 'audience_entered', source_type: 'AUDIENCE',
      occurred_at: '2026-10-18T01:59:41Z', properties: {}, profile_snapshot: {},
    },
    trace: [
      traceEntry(1, 'aud_1', 'AudienceSourceNode', entryName, { evaluated: { segment_id: SEG.value, segment_version: 3 } }),
      traceEntry(2, 'cond_1', 'ConditionNode', '分流判斷', { out_port: out, evaluated: { segment_memberships: memberships } }),
      traceEntry(3, 'end_1', 'EndNode', '流程結束', { out_port: null }),
    ],
  })
}
const steps = async () => waitFor(() => expect(bodyText()).toContain('分流判斷'))

describe('從受眾進入', () => {
  it('標題、說明寫受眾名稱與版本，圖示是 target', async () => {
    openTrace(detail('進入沉睡客戶', { [SEG.active]: true }), version('進入沉睡客戶'))
    await waitFor(() => expect(bodyText()).toMatch(quoted('進入受眾', NAME.value, '，進入旅程')))
    expect(bodyText()).toContain('平台檢查時發現他開始符合這個受眾（第 3 版）。')
    const li = [...document.querySelectorAll('li')].find((x) => x.textContent!.includes('平台檢查時發現他'))!
    expect(li.querySelector('svg')!.querySelectorAll('circle').length, '圖示應為 target（三個同心圓）').toBe(3)
    expectNoSegmentId()
  })

  it('受眾名稱取不到：「＜節點名＞，進入旅程」，說明不寫受眾名稱', async () => {
    openTrace(detail('進入沉睡客戶', {}), version('進入沉睡客戶', []))
    await steps()
    await waitFor(() => expect(bodyText()).toContain('進入沉睡客戶，進入旅程'))
    expect(bodyText()).not.toMatch(/進入受眾[「『]/)
    expectNoSegmentId()
  })

  it('名稱與節點名都沒有：「符合受眾條件，進入旅程」', async () => {
    openTrace(detail(null, {}), version(null, []))
    await steps()
    await waitFor(() => expect(bodyText()).toContain('符合受眾條件，進入旅程'))
    expectNoSegmentId()
  })

  it('版本定義取不到：仍有替代句、不露 ID', async () => {
    backend({
      [`GET ${ENR}`]: () => json(detail(null, { [SEG.active]: true })),
      [`GET ${API}/versions/3`]: () => problem(500, 'INTERNAL_ERROR'),
    })
    start(`/enrollments/${EID}`)
    await waitFor(() => expect(bodyText()).toContain('符合受眾條件，進入旅程'))
  })

  it('進階資訊：觸發來源「受眾」、事件「進入受眾」、檢查時間、受眾名稱與版本；不列空的事件屬性', async () => {
    openTrace(detail('進入沉睡客戶', { [SEG.active]: true }), version('進入沉睡客戶'))
    await waitFor(() => expect(bodyText()).toMatch(quoted('進入受眾', NAME.value)))
    const adv = document.querySelector<HTMLElement>('details.adv')!
    const t = () => (adv.textContent ?? '').replace(/\s+/g, ' ')
    expect(t()).toContain('觸發來源')
    expect(t()).toContain('進入受眾')
    expect(t()).toContain('檢查時間')
    expect(t()).toContain(NAME.value)
    expect(t()).toContain('第 3 版')
    expect(t()).not.toContain('此事件沒有屬性')
    expectNoSegmentId()
  })
})

describe('條件步驟的受眾判斷', () => {
  const desc = async (want: string) => waitFor(() => {
    const li = [...document.querySelectorAll('ol > li')].find((x) => x.textContent!.includes('分流判斷'))!
    expect(li.querySelector('p')!.textContent).toBe(want)
  })

  it('在／不在寫在同一句，再寫整個條件的走向', async () => {
    openTrace(detail('進入沉睡客戶', { [SEG.active]: true, [SEG.vip]: false }), version('進入沉睡客戶'))
    await desc(`判斷時他在「${NAME.active}」裡、不在「${NAME.vip}」裡。整個條件的結果是走「是」。`)
    expectNoSegmentId()
  })

  it('不在、走「否」', async () => {
    openTrace(detail('進入沉睡客戶', { [SEG.active]: false }, 'no'), version('進入沉睡客戶'))
    await desc(`判斷時他不在「${NAME.active}」裡。整個條件的結果是走「否」。`)
  })

  it('名稱全部取不到：只寫整個條件的結果', async () => {
    openTrace(detail('進入沉睡客戶', { [SEG.gone]: true }), version('進入沉睡客戶', []))
    await steps()
    await desc('整個條件的結果是走「是」。')
    expect(bodyText()).not.toContain('條件指定的受眾')
    expectNoSegmentId()
  })
})
