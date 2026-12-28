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
/** 查上傳紀錄的判定：added 就是最後填的那份；earlier 只查到先前的；unclear 分不出是哪一份 */
export interface Found {
  verdict: 'added' | 'earlier' | 'unclear'
  batch: SuppressionImport
  /** 紀錄裡配得上送出內容的批數 */
  count: number
}
export interface Done {
  kind: 'done'
  batch: SuppressionImport
  /** 從上傳紀錄查到的沒有人數明細 */
  result?: ImportResult
  found?: Found
}
export type UploadState =
  | { kind: 'idle' }
  | ({ kind: 'unknown'; error: ApiError } & Attempt)
  | ({ kind: 'notAdded' } & Attempt)
  /** prior = 之前送出過、結果不明的，再送之前仍要查 */
  | { kind: 'rejected'; error: ApiError; prior?: Attempt }
  | { kind: 'forbidden'; prior?: Attempt }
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

/**
 * 每按一次送出伺服器最多寫入一批，所以數字相同的批次要比「數字相同但內容不同的那幾份」多，
 * 才能確定最後填的那份在裡面。
 */
export function judge(batches: SuppressionImport[], sent: Sent[], current: NewImportBody, userId: string): Found | null {
  const hits = batches.filter((b) => sent.some((s) => matches(b, s, userId)))
  if (hits.length === 0) return null
  const mine = sent.find((s) => sameBody(s.body, current))
  const same = mine ? hits.filter((b) => matches(b, mine, userId)) : []
  if (same.length === 0) return { verdict: 'earlier', batch: hits[0], count: hits.length }
  const others = sent.filter((s) => !sameBody(s.body, current) && matches(same[0], s, userId))
  return { verdict: same.length > others.length ? 'added' : 'unclear', batch: same[0], count: hits.length }
}

/** 排在 before 前面（比它新）的全部批次 */
async function batchesSince(before: Attempt['before']) {
  const batches: SuppressionImport[] = []
  let cursor: string | undefined
  do {
    const page = await listSuppressionImports({ cursor, limit: 100 })
    for (const batch of page.items) {
      if (batch.import_id === before) return batches
      batches.push(batch)
    }
    cursor = page.next_cursor ?? undefined
  } while (cursor)
  return batches
}

export function useUpload() {
  const [state, setState] = useState<UploadState>({ kind: 'idle' })
  const { busy, guarded } = useSending()
  const { user } = useAuth()
  /** 改了選項：清掉被拒絕的訊息；之前送出過、結果不明的紀錄要留著 */
  const reset = useCallback(
    () =>
      setState((s) => {
        if (s.kind !== 'rejected' && s.kind !== 'forbidden') return s
        return s.prior ? { kind: 'notAdded', before: s.prior.before, sent: s.prior.sent } : { kind: 'idle' }
      }),
    [],
  )

  async function post(now: Sent, attempt: Attempt) {
    try {
      const res = await createSuppressionImport(now.body)
      setState({ kind: 'done', batch: res.import, result: res.result })
    } catch (e) {
      const error = asApiError(e)
      if (error.status === 401) return
      const prior = attempt.sent.length ? attempt : undefined
      if (isUnsure(error)) setState({ kind: 'unknown', error, before: attempt.before, sent: [...attempt.sent, now] })
      else if (error.code === 'FORBIDDEN') setState({ kind: 'forbidden', prior })
      else setState({ kind: 'rejected', error, prior })
    }
  }

  /** 查到了就顯示結果；回傳 false = 紀錄裡沒有 */
  async function show({ before, sent }: Attempt, current: NewImportBody) {
    const found = judge(await batchesSince(before), sent, current, user.user_id)
    if (found) setState({ kind: 'done', batch: found.batch, found })
    return found !== null
  }

  const failed = ({ before, sent }: Attempt, e: unknown) => {
    const error = asApiError(e)
    if (error.status !== 401) setState({ kind: 'unknown', error, before, sent })
  }

  const submit = (now: Sent) =>
    void guarded(async () => {
      const prior = state.kind === 'notAdded' ? state : state.kind === 'rejected' || state.kind === 'forbidden' ? state.prior : undefined
      if (prior) {
        // 送過而結果不明：再送之前先查，第一次可能只是比較慢
        try {
          if (await show(prior, now.body)) return
        } catch (e) {
          return failed(prior, e)
        }
        return post(now, prior)
      }
      let before: string | null | undefined
      try {
        before = (await listSuppressionImports({ limit: 1 })).items[0]?.import_id ?? null
      } catch (e) {
        if (asApiError(e).status === 401) return
      }
      await post(now, { before, sent: [] })
    })

  /** current = 畫面現在的內容 */
  const check = (current: NewImportBody) =>
    void guarded(async () => {
      if (state.kind !== 'unknown' || state.before === undefined) return
      try {
        if (!(await show(state, current))) setState({ kind: 'notAdded', before: state.before, sent: state.sent })
      } catch (e) {
        failed(state, e)
      }
    })

  return { state, busy, submit, check, reset }
}
