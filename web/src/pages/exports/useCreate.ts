// 建立這一段的狀態（定案第 2 節）：讀已有的、送、查、重新登入都在這裡。每個 await 之後先看還在不在這一頁。
import { useRef, useState } from 'react'
import { createExport, listExports, type ApiError } from '../../api/client'
import type { ExportList, NewExportBody } from '../../api/types'
import { navigate } from '../../router'
import { asApiError } from '../suppressions/model'
import { useSending } from '../suppressions/useSending'
import {
  afterCheck, afterClose, afterLogin, afterSend, findMine, isAuto, preFailure, runOf,
  type Content, type Flow, type Run, type Why,
} from './create'
import { relogin } from './LoginButton'
import type { PageStay } from './useStay'

export type Doing = 'sending' | 'checking' | 'login' | 'finding'
export interface OpenDialog {
  content: Content
  /** true = 還沒按送出，看的是要送的內容 */
  confirming: boolean
}

/** 這一頁問清單：401、403 一律留在原頁 */
const QUIET = { redirectOn401: false, pageOn403: false }

export function useCreate(segmentId: string, userId: string, { goneRef, unconfirmedRef, stay, loginStay }: PageStay, onAuto: (why: Why) => void) {
  const [flow, setFlowState] = useState<Flow>({ step: 'idle' })
  /** 按鍵與非同步的結果讀這份：畫面還沒更新完時，flow 還是上一次的 */
  const flowRef = useRef<Flow>(flow)
  /** 第一次送出被擋在換新值那一步：回到確認內容，要說沒有開始 */
  const [notSent, setNotSent] = useState(false)
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const [doing, setDoing] = useState<Doing | null>(null)
  const [loginError, setLoginError] = useState<ApiError | null>(null)
  /** 整頁換成「已經被刪除」（關掉那個對話框之後） */
  const [deleted, setDeleted] = useState(false)
  const { sending, guarded } = useSending()

  /** 送出、查、登入、找：同一時間只做一件 */
  const run = (kind: Doing, work: () => Promise<void>) =>
    void guarded(async () => {
      setDoing(kind)
      setLoginError(null)
      setNotSent(false)
      try {
        await work()
      } finally {
        setDoing(null)
      }
    })

  /** 狀態只從這裡寫 */
  const setFlow = (next: Flow) => {
    flowRef.current = next
    unconfirmedRef.current = runOf(next) !== null
    setFlowState(next)
  }

  const apply = (next: Flow) => {
    setFlow(next)
    if ((next.step === 'unstarted' || next.step === 'blocked') && isAuto(next.why)) {
      setDialog(null)
      if (next.step === 'unstarted') setFlow({ step: 'idle' })
      onAuto(next.why)
    }
  }

  const go = (id: string, earlier: boolean) => navigate(`/exports/${encodeURIComponent(id)}`, { state: earlier ? { earlier } : null })

  async function post(now: NewExportBody, previous: Run | null, known: ReadonlySet<string>) {
    unconfirmedRef.current = true
    let asked = false
    const redirectOn401 = () => {
      asked = true
      return !goneRef.current && !previous
    }
    let made: ExportList
    try {
      made = await createExport(now, { redirectOn401, mayResend: () => !goneRef.current })
    } catch (e) {
      if (goneRef.current) return
      const next = afterSend(previous, now, known, asApiError(e))
      if (next !== 'login') return apply(next)
      apply({ step: 'idle' })
      setDialog((d) => d && { ...d, confirming: true })
      // 換 CSRF 途中的 401 不會自己到登入頁：問一次，真的過期就會過去
      if (!asked && (await relogin(stay)) !== 'out' && !goneRef.current) setNotSent(true)
      return
    }
    if (!goneRef.current) go(made.export_id, false)
  }

  /** 一直翻到第一筆記下的為止 */
  async function query(of: Run) {
    let cursor: string | undefined
    do {
      const page = await listExports({ segment_id: segmentId, cursor, limit: 100 }, QUIET)
      if (goneRef.current) return null
      const { found, done } = findMine(page.items, of, userId)
      if (done) return found
      cursor = page.next_cursor ?? undefined
    } while (cursor)
    return null
  }

  /** 查有沒有做成；thenSend = 沒有的話接著送這一份 */
  async function look(of: Run, now: NewExportBody, thenSend: boolean) {
    let result: { found: ExportList | null } | { error: ApiError }
    try {
      result = { found: await query(of) }
    } catch (e) {
      result = { error: asApiError(e) }
    }
    if (goneRef.current) return
    const next = afterCheck(of, now, result, thenSend)
    if (next.to === 'export') go(next.id, next.earlier)
    else if (next.to === 'send') await post(now, of, of.known)
    else apply(next.flow)
  }

  const send = (content: Content) => {
    setDialog((d) => d && { ...d, confirming: false })
    run('sending', async () => {
      const previous = runOf(flowRef.current)
      if (previous) return look(previous, content.body, true)
      let known: Set<string>
      try {
        const page = await listExports({ segment_id: segmentId, limit: 100 }, QUIET)
        known = new Set(page.items.map((e) => e.export_id))
      } catch (e) {
        if (!goneRef.current) apply(preFailure(asApiError(e)))
        return
      }
      if (!goneRef.current) await post(content.body, null, known)
    })
  }

  /** now = 畫面現在會送的內容 */
  const check = (now: NewExportBody) => {
    const of = runOf(flowRef.current)
    if (of) run('checking', () => look(of, now, false))
  }

  const login = (now: NewExportBody) =>
    run('login', async () => {
      const result = await relogin(loginStay)
      if (goneRef.current) return
      const next = afterLogin(flowRef.current, result)
      if (next === 'failed') setLoginError(result as ApiError)
      else if (next === 'confirm') {
        apply({ step: 'idle' })
        setDialog((d) => d && { ...d, confirming: true })
      } else if (next === 'check') await look(runOf(flowRef.current)!, now, false)
    })

  /** 「看正在製作的那一份」：查不到就到匯出紀錄 */
  const findPreparing = () =>
    run('finding', async () => {
      let mine: ExportList | undefined
      try {
        const page = await listExports({ segment_id: segmentId, status: 'PREPARING', limit: 100 }, QUIET)
        mine = page.items.find((e) => e.created_by.user_id === userId)
      } catch {
        // 任何原因查不到都到匯出紀錄
      }
      if (goneRef.current) return
      navigate(mine ? `/exports/${encodeURIComponent(mine.export_id)}` : `/exports?segment_id=${encodeURIComponent(segmentId)}`)
    })

  const open = (content: Content) => {
    setLoginError(null)
    setNotSent(false)
    setDialog({ content, confirming: true })
  }

  /** 取消、關閉、Esc 唯一的出口 */
  const leave = () => {
    const out = afterClose(flowRef.current, sending.current)
    if (!out) return
    setDialog(null)
    setFlow(out.flow)
    if (out.deleted) setDeleted(true)
  }

  return { flow, dialog, doing, loginError, notSent, deleted, open, leave, send, check, login, findPreparing }
}
