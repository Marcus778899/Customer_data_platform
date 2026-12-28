/** 放行／略過沒成功後的重讀判斷（entry-hold-ui review 建議 6） */
import { describe, expect, it } from 'vitest'
import type { EntryHold } from '../../../src/api/types'
import { afterReread, type Reread } from '../../../src/pages/entry-holds/model'

const hold = (over: Partial<EntryHold> = {}) => ({ status: 'OPEN', waiting_count: 100, resolved_by: null, ...over }) as EntryHold
const run = (over: Partial<Reread>) =>
  afterReread({
    cause: 'failed', mode: 'release', submitted: 100, requestId: 'R', result: { hold: hold() },
    unsureHere: false, unsureBefore: false, userId: 'me', ...over,
  })

describe('afterReread', () => {
  it.each([
    [{ result: { status: 404 } }, { kind: 'gone' }],
    [{ result: { status: 403 } }, { kind: 'forbidden', unsure: true }],
    [{ result: { status: 0 }, cause: 'closed' }, { kind: 'stale', unsure: false }],
    [{ result: { status: 0 }, cause: 'closed', unsureBefore: true }, { kind: 'stale', unsure: true }],
    [{ result: { status: 500 }, cause: 'changed' }, { kind: 'unread' }],
    [{ result: { status: 500 }, cause: 'failed' }, { kind: 'unknown' }],
  ] as [Partial<Reread>, object][])('讀不到：%j', (over, view) => {
    expect(run(over).view).toEqual(view)
  })

  it.each([
    ['別人處理', false, false, 'other', true],
    ['這個對話框有過結果不明', true, false, 'other', false],
    ['之前結果不明且是自己名下', false, true, 'me', false],
    ['之前結果不明但是別人處理', false, true, 'other', true],
  ])('已處理：%s', (_n, unsureHere, unsureBefore, by, notSent) => {
    const done = hold({ status: 'RELEASED', resolved_by: { user_id: by, display_name: by } })
    expect(run({ unsureHere, unsureBefore, result: { hold: done } }).view).toEqual({ kind: 'closed', hold: done, notSent })
  })

  it.each([
    [101, true, true],
    [100, false, true],
    [99, false, true],
  ])('409 人數變動後讀到 %i 人：increased=%s，要重打', (waiting, increased, retype) => {
    const next = run({ cause: 'changed', result: { hold: hold({ waiting_count: waiting }) } })
    expect(next.view).toEqual({ kind: 'form', notice: { type: 'changed', previous: 100, increased } })
    expect(next.retype).toBe(retype)
  })

  it('沒回應、人數沒變：可以再試；人數變多：重打', () => {
    expect(run({}).view).toEqual({ kind: 'form', notice: { type: 'failed', requestId: 'R', action: '放行' } })
    expect(run({}).retype).toBe(false)
    expect(run({ result: { hold: hold({ waiting_count: 150 }) } }).retype).toBe(true)
  })

  it('沒有人在等 → 恢復入口；恢復入口時又有人 → 改走放行', () => {
    expect(run({ result: { hold: hold({ waiting_count: 0 }) } }).mode).toBe('restore')
    expect(run({ mode: 'restore', submitted: 0, cause: 'changed' }).mode).toBe('release')
  })
})
