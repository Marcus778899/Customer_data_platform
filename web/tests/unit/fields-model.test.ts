import { describe, expect, it } from 'vitest'
import type { BehaviorCondition, EventDefinition, FieldDefinition } from '../../src/api/types'
import { codeError, inUseMessage, matchesFilter, parseFilter, pendingEventCount } from '../../src/pages/fields/model'
import { listPath, propsPath } from '../../src/pages/fields/paths'

const ev = (event_name: string, status: EventDefinition['status']) => ({ event_name, status }) as EventDefinition
const prop = (event_name: string, status: FieldDefinition['status']) =>
  ({ scope: 'EVENT', event_name, status }) as FieldDefinition

describe('欄位管理的彙總與格式', () => {
  it('事件頁籤待確認數：新事件＋清單上事件的新屬性，新事件自己的屬性不另計', () => {
    const events = [ev('a', 'PENDING'), ev('b', 'ACTIVE'), ev('c', 'DISABLED')]
    const fields = [prop('a', 'PENDING'), prop('b', 'PENDING'), prop('c', 'PENDING'), prop('b', 'ACTIVE')]
    expect(pendingEventCount(events, fields)).toBe(3)
  })

  it('篩選：待確認的不進清單；待補名稱看 needs_review', () => {
    expect(matchesFilter({ status: 'PENDING', needs_review: false }, 'all')).toBe(false)
    expect(matchesFilter({ status: 'DISABLED', needs_review: true }, 'review')).toBe(true)
    expect(matchesFilter({ status: 'ACTIVE', needs_review: false }, 'review')).toBe(false)
    expect(parseFilter('nope')).toBe('all')
  })

  it('網址：頁籤與篩選可組合，事件名稱要編碼', () => {
    expect(listPath('profile')).toBe('/fields')
    expect(listPath('events', 'disabled')).toBe('/fields?tab=events&status=disabled')
    expect(propsPath('a b', 'active')).toBe('/fields/events/a%20b?status=active')
  })

  it('使用中訊息：detail 原樣顯示，沒有 detail 才用通用句', () => {
    const detail = '受眾正在使用這個欄位，不能改型別：甲、乙'
    expect(inUseMessage(detail)).toBe(detail)
    expect(inUseMessage(null)).toBe('有受眾正在用，不能改型別。')
  })

  it('代碼邊界', () => {
    expect(codeError('a')).toBeNull()
    expect(codeError('a'.repeat(100))).toBeNull()
    expect(codeError('a'.repeat(101))).toContain('100')
    expect(codeError('')).not.toBeNull()
  })
})

describe('受眾條件型別', () => {
  it('行為條件的「介於」值是 [小, 大]（audience.md §3、§4）', () => {
    const between: BehaviorCondition = { type: 'behavior', event: 'e', occurrence: 'COUNT', operator: 'BETWEEN', value: [1, 3] }
    expect(between.value).toEqual([1, 3])
  })
})
