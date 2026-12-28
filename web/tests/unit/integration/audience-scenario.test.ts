/**
 * 守的是：已存好的「超過 90 天沒買」（LAST_OCCURRED MORE_THAN_AGO P90D）讀回卡片後，重新產生仍是同一個條件。
 * 用畫面組出整個圈人情境、白話說明與儲存內容由 acceptance/audience-builder-ui/builder.test.tsx「驗收 1」涵蓋；
 * 那裡與編輯既有受眾的測試都不會從讀回的卡片值重新產生這個條件（沒改的節點原樣送回）。
 */
import { describe, expect, it } from 'vitest'
import type { Definition } from '../../../src/api/types'
import { build, fromDefinition, type Draft } from '../../../src/audience/draft'

const saved: Definition = {
  tree: { type: 'behavior', event: 'buy', occurrence: 'LAST_OCCURRED', operator: 'MORE_THAN_AGO', value: 'P90D' },
  exclusions: [],
}

const withoutOrig = (d: Draft): Draft =>
  d.kind === 'group' ? { ...d, children: d.children.map(withoutOrig) } : { ...d, orig: undefined }

describe('讀回「最後一次距今」條件', () => {
  it('不靠原節點，由卡片值重新產生相同的條件', () => {
    const draft = fromDefinition(saved)
    const root = { ...draft.root, children: draft.root.children.map(withoutOrig) }
    const built = build({ ...draft, root }, { field: () => undefined, zone: 'Asia/Taipei' })
    expect([...built.problems]).toEqual([])
    expect(built.definition).toEqual(saved)
  })
})
