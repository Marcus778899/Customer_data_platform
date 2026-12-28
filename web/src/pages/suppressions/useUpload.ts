// 送出上傳。沒有回應時查上傳紀錄：只認送出之後才出現、而且內容相同的批次，不比時間；認不出來就不猜。
import { useCallback, useState } from 'react'
import { ApiError, createSuppressionImport, listSuppressionImports } from '../../api/client'
import type { ImportResult, NewImportBody, SuppressionImport } from '../../api/types'
import { useAuth } from '../../auth'
import { asApiError, isUnsure } from './model'
import { useSending } from './useSending'

/** 送出過的一份：內容與送出當下預覽的人數 */
export interface Sent {
  body: NewImportBody
  preview: ImportResult
}
export interface Attempt {
  /** 第一次在前；查結果比對每一份 */
  sent: Sent[]
  /** 第一次送出前最新的一批；null = 當時一批都沒有；undefined = 沒讀到，之後不可以猜 */
  before: string | null | undefined
}
export interface Done {
  kind: 'done'
  batch: SuppressionImport
  /** 從上傳紀錄查到的沒有人數明細 */
  result?: ImportResult
  /** 查到的是先前送出的那一份，畫面現在選的內容沒有送 */
  stale?: boolean
}
export type UploadState =
  | { kind: 'idle' }
  | ({ kind: 'unknown'; error: ApiError } & Attempt)
  | ({ kind: 'notAdded' } & Attempt)
  | { kind: 'rejected'; error: ApiError }
  | { kind: 'forbidden' }
  | Done

export const matches = (batch: SuppressionImport, { body, preview }: Sent, userId: string) =>
  batch.type === body.type &&
  batch.total === body.values.length &&
  batch.added === preview.added &&
  batch.duplicated === preview.duplicated &&
  batch.invalid === preview.invalid &&
  batch.file_name === (body.file_name ?? null) &&
  batch.note === (body.note ?? null) &&
  batch.created_by?.user_id === userId

export const sameBody = (a: NewImportBody, b: NewImportBody) =>
  a.type === b.type &&
  a.file_name === b.file_name &&
  a.note === b.note &&
  a.values.length === b.values.length &&
  a.values.every((v, i) => v === b.values[i])

/** 排在 before 前面（比它新）的批次裡找送出過的那一份 */
async function findBatch({ sent, before }: Attempt, userId: string) {
  let cursor: string | undefined
  do {
    const page = await listSuppressionImports({ cursor, limit: 100 })
    for (const batch of page.items) {
      if (batch.import_id === before) return null
      const hit = sent.find((s) => matches(batch, s, userId))
      if (hit) return { batch, hit }
    }
    cursor = page.next_cursor ?? undefined
  } while (cursor)
  return null
}

export function useUpload() {
  const [state, setState] = useState<UploadState>({ kind: 'idle' })
  const { busy, guarded } = useSending()
  const { user } = useAuth()
  /** 改了選項：只清掉明確被拒絕的訊息；送出過、結果不明的紀錄要留著 */
  const reset = useCallback(
    () => setState((s) => (s.kind === 'rejected' || s.kind === 'forbidden' ? { kind: 'idle' } : s)),
    [],
  )

  async function post(now: Sent, attempt: Attempt) {
    try {
      const res = await createSuppressionImport(now.body)
      setState({ kind: 'done', batch: res.import, result: res.result })
    } catch (e) {
      const error = asApiError(e)
      if (error.status === 401) return
      if (isUnsure(error)) setState({ kind: 'unknown', error, before: attempt.before, sent: [...attempt.sent, now] })
      else if (error.code === 'FORBIDDEN') setState({ kind: 'forbidden' })
      else setState({ kind: 'rejected', error })
    }
  }

  const submit = (now: Sent) =>
    void guarded(async () => {
      let before: string | null | undefined
      try {
        before = (await listSuppressionImports({ limit: 1 })).items[0]?.import_id ?? null
      } catch (e) {
        if (asApiError(e).status === 401) return
      }
      await post(now, { before, sent: [] })
    })

  /** 查到了就顯示那一批；回傳 false = 紀錄裡沒有 */
  async function show(attempt: Attempt, current?: NewImportBody) {
    const found = await findBatch(attempt, user.user_id)
    if (found) setState({ kind: 'done', batch: found.batch, stale: current && !sameBody(current, found.hit.body) })
    return found !== null
  }

  const failed = (attempt: Attempt, e: unknown) => {
    const error = asApiError(e)
    if (error.status !== 401) setState({ kind: 'unknown', error, before: attempt.before, sent: attempt.sent })
  }

  const check = () =>
    void guarded(async () => {
      if (state.kind !== 'unknown' || state.before === undefined) return
      try {
        if (!(await show(state))) setState({ kind: 'notAdded', before: state.before, sent: state.sent })
      } catch (e) {
        failed(state, e)
      }
    })

  /** 再送之前先查一次：第一次可能只是比較慢 */
  const resend = (now: Sent) =>
    void guarded(async () => {
      if (state.kind !== 'notAdded') return
      try {
        if (await show(state, now.body)) return
      } catch (e) {
        return failed(state, e)
      }
      await post(now, state)
    })

  return { state, busy, submit, check, resend, reset }
}
