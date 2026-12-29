// 勾選頁的受眾、名稱與換版（定案 1.1、1.3）：畫面上的條件句與版本永遠是同一份
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, getAudience, type Stay } from '../../api/client'
import type { Audience, ExportPreview } from '../../api/types'
import { fromDefinition } from '../../audience/draft'
import { describe, sentenceText } from '../../audience/say'
import { namesOf, useDictionary, type Dictionary } from '../../audience/useDictionary'
import { asApiError } from '../suppressions/model'
import { compareVersion } from './create'
import type { PageStay } from './useStay'

const READ_TIMEOUT_MS = 30_000

interface State {
  latest?: Audience
  /** 第一次就讀不到 */
  error?: ApiError
  reading: boolean
  /** 換版重讀失敗 */
  rereadError?: ApiError
  /** 換版重讀時受眾已經不在 */
  deleted: boolean
}

export function useSource(id: string, { goneRef, stay }: PageStay) {
  const [state, setState] = useState<State>({ reading: true, deleted: false })
  /** 名稱那一塊要分「登入過期」與「角色」 */
  const [nameCode, setNameCode] = useState<401 | 403 | null>(null)
  const nameStay = useMemo<Stay>(
    () => ({
      redirectOn401: () => {
        setNameCode(401)
        return stay.redirectOn401()
      },
      pageOn403: () => {
        setNameCode(403)
        return stay.pageOn403()
      },
    }),
    [stay],
  )
  const dict = useDictionary({ audiences: false, stay: nameStay })
  const { reload: reloadDict } = dict
  const reloadNames = useCallback(() => {
    setNameCode(null)
    reloadDict()
  }, [reloadDict])

  const read = useCallback(async (): Promise<{ audience?: Audience; error?: ApiError }> => {
    try {
      return { audience: await getAudience(id, { ...stay, timeoutMs: READ_TIMEOUT_MS }) }
    } catch (e) {
      return { error: asApiError(e) }
    }
  }, [id, stay])

  const first = useCallback(async () => {
    setState({ reading: true, deleted: false })
    const { audience, error } = await read()
    if (!goneRef.current) setState({ latest: audience, error, reading: false, deleted: false })
  }, [read, goneRef])
  useEffect(() => {
    let live = true
    queueMicrotask(() => live && void first())
    return () => {
      live = false
    }
  }, [first])

  /** 重讀過哪一次人數回應、讀到第幾版：沒有進展就不自己再讀 */
  const tried = useRef<{ result?: ExportPreview; version?: number }>({})
  const result = useRef<ExportPreview | undefined>(undefined)
  const busy = useRef(false)
  /** 受眾與名稱一起重讀 */
  const reread = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    const started = result.current
    setState((s) => ({ ...s, reading: true, rereadError: undefined }))
    reloadNames()
    const { audience, error } = await read()
    busy.current = false
    if (goneRef.current) return
    if (audience) tried.current = { result: started, version: audience.version }
    else tried.current = { result: result.current, version: undefined }
    setState((s) =>
      audience
        ? { ...s, latest: audience, reading: false }
        : { ...s, reading: false, rereadError: error, deleted: error?.status === 404 },
    )
  }, [read, reloadNames, goneRef])

  /** 人數回來時跟最新讀到的版本比（定案 1.3）；回 true = 人數比較舊，要重算 */
  const { latest, reading, rereadError } = state
  const follow = useCallback(
    (preview: ExportPreview | undefined) => {
      result.current = preview
      if (!preview || !latest || reading) return false
      const order = compareVersion(preview.segment_version, latest.version)
      if (order === 'older') return true
      const same = tried.current.result === preview && (tried.current.version === undefined || tried.current.version === latest.version)
      if (order === 'newer' && !same) void reread()
      return false
    },
    [latest, reading, reread],
  )

  // 畫面上那一份：名稱有結果了才換，換之前舊的條件句留著
  const [shown, setShown] = useState<{ audience: Audience; dict: Dictionary; seen?: number; changes: number }>()
  if (latest && dict.ready && (shown?.audience !== latest || shown.dict !== dict)) {
    const sentence = !dict.fieldsError && !dict.eventsError
    const seen = sentence ? latest.version : shown?.seen
    const changed = shown?.seen !== undefined && seen !== shown.seen
    setShown({ audience: latest, dict, seen, changes: (shown?.changes ?? 0) + (changed ? 1 : 0) })
  }
  const audience = shown?.audience ?? latest
  const namesFailed = !!shown && (shown.dict.fieldsError || shown.dict.eventsError)
  const sentence = useMemo(() => {
    if (!shown || shown.dict.fieldsError || shown.dict.eventsError) return null
    const draft = fromDefinition(shown.audience.definition)
    return sentenceText(describe(draft, namesOf(shown.dict, shown.audience.references)))
  }, [shown])

  return {
    audience,
    latest,
    error: state.error,
    deleted: state.deleted || state.error?.status === 404,
    /** 換版還沒換好 */
    reading: !!latest && (reading || !dict.ready || shown?.audience !== latest),
    rereadError,
    sentence,
    /** null = 名稱還在讀，或讀不到 */
    namesFailed,
    nameCode,
    /** 看過的條件句換版了幾次 */
    changes: shown?.changes ?? 0,
    retryFirst: first,
    reread,
    reloadNames,
    follow,
  }
}
