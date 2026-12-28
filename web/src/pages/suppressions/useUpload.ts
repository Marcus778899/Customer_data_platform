// 送出上傳。沒有回應時先查上傳紀錄，查不到才給再送。
import { useCallback, useState } from 'react'
import { ApiError, createSuppressionImport, listSuppressionImports } from '../../api/client'
import type { ImportResult, NewImportBody, SuppressionImport } from '../../api/types'
import { useAuth } from '../../auth'
import { asApiError, isUnsure } from './model'
import { useSending } from './useSending'

export interface Done {
  kind: 'done'
  batch: SuppressionImport
  /** 從上傳紀錄查到的沒有人數明細 */
  result?: ImportResult
}
export type UploadState =
  | { kind: 'idle' }
  | { kind: 'unknown'; body: NewImportBody; sentAt: number; error: ApiError }
  | { kind: 'notAdded'; body: NewImportBody }
  | { kind: 'rejected'; error: ApiError }
  | { kind: 'forbidden' }
  | Done

/** 使用者電腦跟伺服器的時間可能差一點 */
const CLOCK_SLACK_MS = 120_000

export function useUpload() {
  const [state, setState] = useState<UploadState>({ kind: 'idle' })
  const { busy, guarded } = useSending()
  const { user } = useAuth()
  const reset = useCallback(() => setState({ kind: 'idle' }), [])

  const submit = (body: NewImportBody) =>
    void guarded(async () => {
      const sentAt = Date.now()
      try {
        const res = await createSuppressionImport(body)
        setState({ kind: 'done', batch: res.import, result: res.result })
      } catch (e) {
        const error = asApiError(e)
        if (error.status === 401) return
        if (isUnsure(error)) setState({ kind: 'unknown', body, sentAt, error })
        else if (error.code === 'FORBIDDEN') setState({ kind: 'forbidden' })
        else setState({ kind: 'rejected', error })
      }
    })

  const check = () =>
    void guarded(async () => {
      if (state.kind !== 'unknown') return
      const { body, sentAt } = state
      try {
        const page = await listSuppressionImports({ limit: 100 })
        const found = page.items.find(
          (i) =>
            i.type === body.type &&
            i.total === body.values.length &&
            i.file_name === (body.file_name ?? null) &&
            i.note === (body.note ?? null) &&
            i.created_by?.user_id === user.user_id &&
            Date.parse(i.created_at) >= sentAt - CLOCK_SLACK_MS,
        )
        setState(found ? { kind: 'done', batch: found } : { kind: 'notAdded', body })
      } catch (e) {
        const error = asApiError(e)
        if (error.status !== 401) setState({ ...state, error })
      }
    })

  return { state, busy, submit, check, reset }
}
