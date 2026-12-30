// @vitest-environment jsdom
/** 畫面那一格的字等於 diffNodes 的 before、after；讀取中與上一版事件屬性名稱 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Audience, DraftDefinition, JourneyVersion } from '../../../src/api/types'
import type { Names } from '../../../src/canvas/dictionary'
import { audienceRepinned, audienceSummarize } from '../../../src/pages/review/audienceSummary'
import { ChangeCard } from '../../../src/pages/review/ChangeCard'
import { buildChanges, diffNodes } from '../../../src/pages/review/model'
import { SEG, add, all, audience, json, leaf, line, msg, nd, open, problem, rowOf, screen, seg, setup, show, waitFor } from '../../acceptance/review-diff-web/fixtures'

setup()

const names: Names = {
  event: (e) => `事件${e}`,
  eventField: (event, ref) => `${event}的${ref}`,
  condField: (ref, entry) => `${entry.join('+')}的${ref}`,
  audience: () => undefined,
}
const nodes = (n: number, event: string) => [
  nd('start', 'StartNode', {}, { next: 'src' }),
  nd('src', 'EventSourceNode', { event_name: event, event_filter: all(leaf('properties.k', 'GT', n)), profile_filter: seg('v') }, { next: 'c' }, `入口${n}`),
  nd('c', 'ConditionNode', { condition: all(leaf('trigger.properties.k', 'EQ', n), seg('v')) }, {}, '很長很長很長很長很長的節點名稱'),
  nd('w', 'WaitForEventNode', { event_name: 'e', timeout: n === 1 ? 'P1D' : 'PT36H', event_filter: all(leaf('properties.k', 'EQ', 'x')) }),
  nd('s', 'SplitTestNode', { variants: [{ port: 'a', label: '對照', weight: 10 * n, is_control: true }, { port: 'b', label: '', weight: 1 }] }),
  nd('m', 'SendMessageNode', msg({ template_id: `範本名稱很長很長很長_${n}`, message_type: 'TRANSACTIONAL' })),
  nd('g', 'GoalNode', { goal_id: `g${n}` }),
  nd('h', 'ConditionNode', { condition: all(leaf('total', 'GT', n === 1 ? 500 : '500')) }),
  nd(`only${n}`, n === 1 ? 'WaitDelayNode' : 'EndNode', { duration: 'P2D' }),
]

it('每一格的字＝before、after（含新增、刪除、修改、換版）', () => {
  const draft = { name: 'n', description: null, settings: {}, entry_node: 'start', nodes: nodes(2, 'new') } as unknown as DraftDefinition
  const base = { ...draft, nodes: nodes(1, 'old'), audiences: [{ segment_id: 'v', name: '名單', version: 1 }] } as unknown as JourneyVersion
  const info = new Map([['v', { segment_id: 'v', name: '名單', used_by: { journeys: [{ journey_id: 'j', version: null, segment_version: 2 }] } } as unknown as Audience]])
  const nameOf = () => '名單'
  const view = buildChanges({ journeyId: 'j', base, draft, info, names, nameOf })
  const summarize = audienceSummarize('j', base, draft, info, names, nameOf)
  const masked = audienceSummarize('j', { ...base, audiences: [] }, draft, new Map(), names, nameOf)
  const expected = diffNodes(base, draft, summarize, audienceRepinned('j', base, info), masked)
  render(<ChangeCard view={view} base={3} next={4} latest={3} failed={false} reading={false} codes={{ events: new Set(), fields: new Set() }} />)
  const rows = [...document.querySelectorAll('table caption')].find((c) => c.textContent === '節點')!.closest('table')!.querySelectorAll('tbody tr')
  const shown = [...rows].map((r) =>
    [2, 3].map((i) => {
      const cell = r.querySelectorAll('td')[i].cloneNode(true) as Element
      cell.querySelector('.rv-next')?.remove()
      return cell.textContent
    }),
  )
  expect(shown).toEqual(expected.map((c) => [c.before ?? '—', c.after ?? '—']))
  expect(shown.length).toBeGreaterThan(8)
  // 換了進入事件：之前那格用上一版的事件查屬性名稱
  expect(shown.map((r) => r[0]).join()).toContain('old的properties.k')
  expect(shown.map((r) => r[0]).join()).toContain('old的trigger.properties.k')
  expect(shown.map((r) => r[1]).join()).not.toContain('old的')
})

describe('讀取中', () => {
  it('受眾明細失敗、清單還沒回來：仍是骨架', async () => {
    open({
      draft: add(line(), nd('c', 'ConditionNode', { condition: all(seg(SEG.vip)) })),
      base: line(),
      routes: {
        [`GET /api/v1/audiences/${SEG.vip}`]: () => problem(500, 'INTERNAL_ERROR'),
        'GET /api/v1/audiences': () => new Promise<Response>(() => {}),
      },
    })
    await waitFor(() => expect(screen.getByText('正在讀取變更')).toBeTruthy(), { timeout: 10000 })
    await new Promise((r) => setTimeout(r, 200))
    expect(screen.getByText('正在讀取變更')).toBeTruthy()
    expect(document.querySelector('table')).toBeNull()
  })
})

it('受眾改名：上一版那格寫當時的名稱，這次那格寫明細的現名', async () => {
  const d = (name: string) => add(line(), nd('c', 'ConditionNode', { condition: all(seg(SEG.vip)) }, {}, name))
  await show({
    base: d('舊節點'),
    draft: d('新節點'),
    audiences: [audience(SEG.vip, '舊名單')],
    basePins: { [SEG.vip]: 1 },
    pins: { [SEG.vip]: 1 },
    routes: { [`GET /api/v1/audiences/${SEG.vip}`]: () => json({ ...audience(SEG.vip, '新名單'), used_by: { journeys: [] } }) },
  })
  const row = rowOf('節點', '新節點')
  expect(row[2].textContent).toContain('「舊名單」')
  expect(row[3].textContent).toContain('「新名單」')
})
