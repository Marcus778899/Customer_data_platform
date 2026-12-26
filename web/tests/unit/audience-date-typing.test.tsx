// @vitest-environment jsdom
/** 日期欄逐字打年份時，欄位的值與型別都不能被改掉 */
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addKind, and, audiences, control, mockApi, openEdit, openNew, pick, reset, user,
} from '../acceptance/audience-builder-ui/fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const YEARS = ['0002', '0020', '0202', '2026']

function typeYears(label: string, rest: string, type: string) {
  for (const year of YEARS) {
    const value = `${year}${rest}`
    fireEvent.change(control(label), { target: { value } })
    const input = control(label) as unknown as HTMLInputElement
    expect(input.type, value).toBe(type)
    expect(input.value, value).toBe(value)
  }
}

describe.each(['Asia/Taipei', 'Asia/Kolkata'])('平台時區 %s', (zone) => {
  async function open() {
    const api = mockApi()
    api.override = (c) => (c.path === '/api/v1/settings' ? new Response(JSON.stringify({ time_zone: zone })) : null)
    const u = user()
    await openNew(u)
    return u
  }

  it('指定日期區間（TimeControls）', async () => {
    const u = await open()
    await addKind(u, '客戶做過的事')
    await pick(u, '事件', '完成訂單')
    await pick(u, '算什麼', '有沒有做過')
    await pick(u, '期間', '指定日期區間')
    typeYears('從', '-12-25', 'date')
    typeYears('到', '-12-25', 'date')
  })

  it('日期與時間欄位（DateTimeInput）', async () => {
    const u = await open()
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '最近登入時間')
    await pick(u, '比較', '早於')
    typeYears('日期與時間', '-12-25T10:00', 'datetime-local')
  })

  it('日期欄位', async () => {
    const u = await open()
    await addKind(u, '客戶資料')
    await pick(u, '欄位', '註冊日')
    await pick(u, '比較', '早於')
    typeYears('日期', '-12-25', 'date')
  })
})

it('已存的帶時間區間：時間改到 00:00 不換型別、不改值', async () => {
  const data = audiences()
  data[1].definition = {
    tree: and({
      type: 'behavior', event: 'order_completed', occurrence: 'ANY',
      time_window: { kind: 'ABSOLUTE', from: '2026-01-01T09:00:00+08:00', to: '2026-01-31T18:00:00+08:00' },
    }),
    exclusions: [],
  }
  mockApi({ audiences: data })
  await openEdit(user(), '客訴處理中')
  await waitFor(() => expect(control('從').value).toBe('2026-01-01T09:00'))
  for (const [label, value] of [['從', '2026-01-01T00:00'], ['到', '2026-01-31T00:00'], ['到', '2026-01-31T12:00']]) {
    fireEvent.change(control(label), { target: { value } })
    const input = control(label) as unknown as HTMLInputElement
    expect(input.type, value).toBe('datetime-local')
    expect(input.value, value).toBe(value)
  }
})
