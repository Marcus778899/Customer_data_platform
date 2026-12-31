// @vitest-environment jsdom
/**
 * 第 2 輪：A/B 的 variants 裡有讀不懂的項目（null、字串、沒有 port）時頁面不壞，停在那一步。
 * 發佈的版本有後端驗證擋著；這是舊資料或壞資料的防線。
 */
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { EnrollmentDetail, JourneyVersion } from '../../../src/api/types'
import { upcomingSteps } from '../../../src/pages/trace/model'
import {
  NOW_EARLY, VER, freezeNow, heading, journeyVersion, json, norm, openTrace, resetEnv, stepItems, teardown, timeline, traceEntry,
  unfreeze, waiting,
} from '../trace-plain-rewrite/fixtures'
import { openJourney, resetEnv as resetJourney, teardown as teardownJourney, API } from '../trace-branch-ui/fixtures'

afterEach(() => { cleanup(); teardown(); teardownJourney(); unfreeze() })

const V1 = { port: 'v1', label: '甲組', weight: 50 }
const V2 = { port: 'v2', label: '乙組', weight: 50 }
const BAD: [string, unknown[]][] = [
  ['只有 null', [null]],
  ['null 混在讀得懂的裡面', [null, V1, V2]],
  ['字串', ['v9', V1, V2]],
  ['沒有 port', [{ label: '沒有出口', weight: 0 }, V1, V2]],
  ['只有字串', ['v1', 'v2']],
  ['五組以上夾 null', [V1, V2, { ...V1, port: 'v3' }, { ...V1, port: 'v4' }, { ...V1, port: 'v5' }, null]],
]
const split = (variants: unknown[]) => ({
  id: 'ab', type: 'SplitTestNode', name: '分流', config: { variants, assignment_seed: 'STABLE' },
  outputs: { v1: 'send_1', v2: 'send_1', v3: 'send_1', v4: 'send_1', v5: 'send_1' },
})
const version = (variants: unknown[]) =>
  journeyVersion({
    nodes: [...journeyVersion().nodes.map((n) => (n.id === 'wait_1' ? { ...n, outputs: { next: 'ab' } } : n)), split(variants)],
  }) as unknown as JourneyVersion
const atSplit = () =>
  waiting({
    status: 'ACTIVE', current_node_id: 'ab', current_node_type: 'SplitTestNode', current_node_name: '分流', wake_condition: null,
    trace: [traceEntry(1, 'ab', 'SplitTestNode', '分流', { exited_at: null, out_port: null })],
  })

describe.each(BAD)('%s', (_n, variants) => {
  it('接下來清單停在分流那一步', () => {
    const keys = (d: unknown) => upcomingSteps(d as EnrollmentDetail, version(variants)).map((u) => u.key)
    expect(keys(waiting())).toEqual(['ab'])
    expect(keys(atSplit())).toEqual([])
  })

  it.each([['停在分流之前', waiting, 1], ['停在分流', atSplit, 0]] as [string, () => unknown, number][])(
    '旅程進度頁（%s）：不壞，步驟與流程圖都在', async (_c, detail, next) => {
      resetEnv()
      freezeNow(NOW_EARLY)
      openTrace({ [`GET ${VER}`]: () => json(version(variants)) }, detail())
      await heading()
      const steps = stepItems(await timeline()).map(norm)
      expect(steps.filter((s) => s.includes('接下來'))).toHaveLength(next)
      await waitFor(() => expect(document.querySelector('.react-flow__node')).not.toBeNull())
    })

  it('旅程頁：不壞，流程圖看得到分流卡', async () => {
    resetJourney()
    openJourney({ [`GET ${API}/versions/3`]: () => json(version(variants)) })
    await screen.findByRole('heading', { level: 1 })
    await waitFor(() => expect(document.querySelector('[data-testid="rf__node-ab"]')).not.toBeNull())
  })
})
