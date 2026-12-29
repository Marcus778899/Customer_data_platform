/** 第 2 輪定案 §2～§4 的表：出件區三種狀態、對話框能不能送、提示還算不算。 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../src/api/client'
import type { ExportList, ExportShare, OutboundReader } from '../../../src/api/types'
import {
  judgeDialog, knowledge, maySend, noticeHolds, type DialogRead, type ReaderKind,
} from '../../../src/pages/exports/model'

const KINDS: ReaderKind[] = ['share', 'reshare', 'remove', 'unshare']
const who = { user_id: 'u', display_name: 'u' }
const share = (status: ExportShare['status'], name = 'a'): ExportShare => ({ name, status, shared_by: who, shared_at: '' })
const reader = (status: OutboundReader['status'] = 'ACTIVE'): OutboundReader => ({ name: 'a', status })
const e = (status: ExportList['status'] = 'READY', readers: ExportShare[] = [share('MISSING')]) => ({
  ok: { export: { status, readers } as ExportList, suppressed_since: 0 },
})
const fail = (status: number, code: string | null = null) => ({ error: new ApiError(status, code, null) })
const read = (view: DialogRead['view'] = e(), readers: DialogRead['readers'] = { ok: [reader()] }): DialogRead => ({ view, readers })

describe('讀到什麼、能不能送', () => {
  const rows: [string, DialogRead | null, string][] = [
    ['還沒讀完', null, 'loading'],
    ['500', read(fail(500)), 'error'],
    ['斷線', read(fail(0)), 'error'],
    ['403', read(fail(403, 'FORBIDDEN')), 'forbidden'],
    ['帳號清單 403', read(e(), fail(403, 'FORBIDDEN')), 'forbidden'],
    ['404', read(fail(404, 'EXPORT_NOT_FOUND')), 'unusable'],
    ['到期', read(e('EXPIRED')), 'expired'],
    ['沒做好', read(e('PREPARING')), 'unusable'],
    ['401', read(fail(401)), 'login'],
    ['401 優先於 403', read(fail(403, 'FORBIDDEN'), fail(401)), 'login'],
  ]
  it.each(rows.flatMap(([title, r, kind]) => KINDS.map((k) => [title, k, r, kind] as const)))(
    '%s（%s）',
    (_, k, r, kind) => {
      const state = judgeDialog(k, r, share('MISSING'))
      expect(state.kind).toBe(kind)
      expect(maySend(k, state.kind)).toBe(k === 'unshare' && (kind === 'loading' || kind === 'error'))
    },
  )

  it.each(KINDS)('讀到跟打開時一樣：%s 可以送', (k) => {
    expect(maySend(k, judgeDialog(k, read(), share('MISSING')).kind)).toBe(true)
  })

  it.each<[string, DialogRead, string]>([
    ['已經放過', read(e('READY', [share('ACTIVE')])), 'shared'],
    ['帳號撤銷', read(e(), { ok: [reader('REVOKED')] }), 'revoked'],
    ['帳號不在', read(e(), { ok: [] }), 'gone'],
  ])('重新放：%s', (_, r, why) => expect(judgeDialog('reshare', r, share('MISSING'))).toEqual({ kind: 'changed', why }))

  it('移除：變成可以讀就不能送；本來就可以讀的照送', () => {
    const now = read(e('READY', [share('ACTIVE')]))
    expect(judgeDialog('remove', now, share('MISSING'))).toEqual({ kind: 'changed', why: 'active' })
    expect(judgeDialog('remove', read(), share('REVOKED')).kind).toBe('ready')
  })

  it.each<ReaderKind>(['share', 'unshare'])('%s：狀態不同照新的清單', (k) =>
    expect(judgeDialog(k, read(e('READY', [share('ACTIVE')])), share('MISSING')).kind).toBe('ready'))
})

describe('出件區三種狀態', () => {
  it.each([
    [undefined, 'known'],
    [{ name: 'a', failed: false }, 'checking'],
    [{ name: null, failed: true }, 'unsure'],
  ] as const)('%o', (doubt, kind) => expect(knowledge(doubt)).toBe(kind))
})

describe('成功提示還算不算', () => {
  it.each<[ReaderKind, ExportShare[], boolean]>([
    ['share', [share('ACTIVE')], true],
    ['share', [], false],
    ['reshare', [share('MISSING')], false],
    ['unshare', [], true],
    ['unshare', [share('ACTIVE')], false],
    ['remove', [share('ACTIVE', 'b')], true],
    ['remove', [share('MISSING')], false],
  ])('%s %o', (kind, shares, holds) => expect(noticeHolds(kind, 'a', shares)).toBe(holds))
})
