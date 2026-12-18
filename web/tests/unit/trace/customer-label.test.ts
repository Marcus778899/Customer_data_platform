import { describe, expect, it } from 'vitest'
import type { EnrollmentDetail } from '../../../src/api/types'
import { customerLabel, detailName } from '../../../src/pages/trace/model'

const base = { masked_paths: [], trigger_snapshot: { profile_snapshot: {} } } as unknown as EnrollmentDetail
const withD = (o: Record<string, unknown>) => ({ ...base, ...o }) as unknown as EnrollmentDetail

describe('客戶標示順序', () => {
  it('快照沒姓名時用詳情的 profile_name，不需客戶資料', () => {
    const d = withD({ profile_name: 'Alice' })
    expect(detailName(d)).toBe('Alice')
    expect(customerLabel(d)).toEqual({ text: 'Alice', masked: false })
  })
  it('profile_name 空白視為沒有，改用 profile_identifier', () => {
    const d = withD({ profile_name: '  ', profile_identifier: { type: 'EMAIL', value: 'a***@x.com', masked: true } })
    expect(detailName(d)).toBeNull()
    expect(customerLabel(d)).toEqual({ text: 'a***@x.com', masked: true })
  })
  it('什麼都沒有才是未具名客戶', () => {
    expect(customerLabel(withD({ profile_name: null, profile_identifier: null }))).toEqual({ text: '未具名客戶', masked: false })
  })
})
