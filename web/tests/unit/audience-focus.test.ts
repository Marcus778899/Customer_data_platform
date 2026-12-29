// 移除後焦點去哪一張（ratify-v0.5.0.md A15-3）：下一個、上一個、外層那一組、整棵空了，含篩選裡面
import { describe, expect, it } from 'vitest'
import { emptyAttribute, emptyBehavior, emptyGroup } from '../../src/audience/draft'
import { focusAfterRemove } from '../../src/pages/audience/AudienceForm'

const [a, b, c, p, q, f1, f2, only] = Array.from({ length: 8 }, emptyAttribute)
const nested = emptyGroup('OR', [f1, f2])
const filter = emptyGroup('AND', [p, nested, q])
const behavior = { ...emptyBehavior(), filter }
const group = emptyGroup('OR', [b])
const root = emptyGroup('AND', [a, group, behavior, c])

describe('移除之後的焦點', () => {
  it.each([
    ['第一個：下一個', a.key, group.key],
    ['中間（一組）：下一個', group.key, behavior.key],
    ['最後：上一個', c.key, behavior.key],
    ['組內唯一的：外層那一組', b.key, group.key],
    ['篩選第一項：下一項', p.key, nested.key],
    ['篩選最後一項：上一項', q.key, nested.key],
    ['篩選裡的組中組', f2.key, f1.key],
  ])('%s', (_n, key, card) => {
    expect(focusAfterRemove(root, key)).toEqual({ card })
  })

  it('整棵空了', () => {
    expect(focusAfterRemove(emptyGroup('AND', [only]), only.key)).toBe('empty')
  })

  it('找不到', () => {
    expect(focusAfterRemove(root, 'nope')).toBeNull()
  })
})
