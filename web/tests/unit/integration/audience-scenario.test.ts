/**
 * 整合缺口：後端 AudienceScenarioAcceptanceTest 直接用 API 存「滿 5 萬、超過 90 天沒買、排除某受眾」的條件，
 * 前端整合測試只建單一屬性條件。這裡確認同一份 Definition 能用受眾畫面的卡片值組出來（不靠原節點原樣送回），
 * 並寫得出白話說明（布告欄 v0.5.0 驗收條件 1）。
 */
import { describe, expect, it } from 'vitest'
import type { AudienceNode, Definition, EventDefinition, FieldDefinition } from '../../../src/api/types'
import { build, fromDefinition, type Draft, type Lookup } from '../../../src/audience/draft'
import { describe as say, sentenceText, type Names } from '../../../src/audience/say'

const scenario: Definition = {
  tree: {
    op: 'AND',
    children: [
      {
        type: 'behavior', event: 'buy', occurrence: 'AGGREGATE', aggregation: { function: 'SUM', field: 'properties.amount' },
        operator: 'GTE', value: 50000, time_window: { kind: 'RELATIVE', last: 'P365D' },
      },
      { type: 'behavior', event: 'buy', occurrence: 'LAST_OCCURRED', operator: 'MORE_THAN_AGO', value: 'P90D' },
    ],
  } as AudienceNode,
  exclusions: [{ type: 'segment', segment_id: 'complaint' }],
}

const amount = { ref: 'properties.amount', display_name: '訂單金額', data_type: 'NUMBER' } as FieldDefinition
const look: Lookup = { field: (ref) => (ref === amount.ref ? amount : undefined), zone: 'Asia/Taipei' }
const names: Names = {
  field: look.field,
  event: () => ({ display_name: '完成訂單' }) as EventDefinition,
  audience: () => '客訴名單',
  zone: 'Asia/Taipei',
}

const withoutOrig = (d: Draft): Draft =>
  d.kind === 'group' ? { ...d, children: d.children.map(withoutOrig) } : { ...d, orig: undefined }

describe('v0.5.0 驗收條件 1 的圈人條件', () => {
  const draft = fromDefinition(scenario)
  const composed = { ...draft, root: { ...draft.root, children: draft.root.children.map(withoutOrig) } }

  it('卡片值組得出與後端整合測試相同的條件與排除', () => {
    const built = build(composed, look)
    expect([...built.problems]).toEqual([])
    expect(built.definition).toEqual(scenario)
  })

  it('白話說明寫得出金額門檻、近一年、超過 90 天與排除的受眾', () => {
    const text = sentenceText(say(composed, names))
    for (const part of ['完成訂單', '訂單金額', '50,000', '365 天', '超過 90 天', '不包含在「客訴名單」裡的人'])
      expect(text).toContain(part)
    expect(text).not.toContain('還沒填')
  })
})
