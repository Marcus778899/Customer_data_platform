// 匯出勾選頁上方那一塊的 288 種狀態（ratify-v0.5.0.md 1.3）：同一句不重複、該說的都說
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../src/api/client'
import { topNotice, type Paragraph, type TopInput } from '../../../src/pages/exports/create'

const error = new ApiError(400, 'VALIDATION_FAILED', 'REQ-1')
const BLOCKS = [null, 'conflict', 'invalid', 'rejected'] as const
const PHASES = ['read', 'reading', 'failed'] as const
const BOOLS = [false, true] as const

const STATES = BLOCKS.flatMap((kind) =>
  BOOLS.flatMap((dropped) =>
    PHASES.flatMap((fields) =>
      BOOLS.flatMap((changed) => PHASES.flatMap((cond) => BOOLS.map((unconfirmed) => ({ kind, dropped, fields, changed, cond, unconfirmed })))),
    ),
  ),
)
const input = (s: (typeof STATES)[number]): TopInput => ({
  block: s.kind === null ? null : s.kind === 'conflict' ? { kind: s.kind } : { kind: s.kind, error },
  changed: s.changed,
  unconfirmed: s.unconfirmed,
  name: '沉睡',
  audience: { version: 4, who: '林佳穎', phase: s.cond },
  fields: { phase: s.fields, dropped: s.dropped ? { restricted: ['姓名'], gone: [] } : null },
})
const textOf = (p: Paragraph) => (p.lead ?? '') + p.parts.map((x) => (typeof x === 'string' ? x : x[0])).join('')
const times = (text: string, what: RegExp) => (text.match(what) ?? []).length

describe('上方提示的全部組合', () => {
  it('共 288 種', () => {
    expect(STATES).toHaveLength(288)
  })

  it.each(STATES.map((s) => [JSON.stringify(s), s] as const))('%s', (_n, s) => {
    const paragraphs = topNotice(input(s))
    const all = paragraphs.map(textOf).join('|')
    const versioned = s.changed || s.kind === 'conflict'
    const notStarted = !s.unconfirmed && s.kind !== null

    expect(paragraphs.length).toBeLessThanOrEqual(2)
    expect(times(all, /還沒有開始製作。/g)).toBe(notStarted ? 1 : 0)
    expect(times(all, /剛被[^「」]{0,20}改過/g)).toBe(versioned ? 1 : 0)
    expect(times(all, /「姓名」剛被改成高度敏感/g)).toBe(s.dropped ? 1 : 0)
    expect(times(all, /現在讀不到是哪一個/g)).toBe(!s.dropped && s.kind === 'invalid' && s.fields === 'failed' ? 1 : 0)
    expect(times(all, /正在讀新的條件/g)).toBe(versioned && s.cond === 'reading' ? 1 : 0)
    expect(times(all, /現在讀不到新的條件/g)).toBe(versioned && s.cond === 'failed' ? 1 : 0)
    if (s.unconfirmed) expect(all).not.toContain('重新整理')
    // 欄位那邊有事就不寫「勾選還在」
    if (s.dropped || (s.kind === 'invalid' && s.fields !== 'read')) expect(all.replace('其他勾選都還在。', '')).not.toMatch(/勾選(都)?還在/)
    // 「請重新整理」只在沒有別的事可說的時候
    const reload = !s.unconfirmed && (s.kind === 'rejected' || s.kind === 'invalid') && !s.dropped && !s.changed && !(s.kind === 'invalid' && s.fields !== 'read')
    expect(all.includes('請重新整理再試一次。')).toBe(reload)
    expect(paragraphs.some((p) => p.error)).toBe(reload)
  })

  it('「第 N 版」和最後一小句不拆行', () => {
    const [p] = topNotice({ ...input(STATES[0]), changed: true, audience: { version: 4, who: '', phase: 'read' } })
    expect(p.parts.filter((x) => typeof x !== 'string')).toEqual([['第 4 版'], ['請先看過再匯出。']])
  })
})
