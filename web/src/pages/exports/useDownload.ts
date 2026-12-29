// 下載 CSV：① 重讀確認 ② 交給瀏覽器 ③ 約 10 秒內看下載紀錄 ④ 還沒看到就再讀一次（只讀）
import { useEffect, useRef, useState } from 'react'
import { exportCsvPath, getExport, listExportEvents } from '../../api/client'
import type { ExportView } from '../../api/types'
import { asApiError } from '../suppressions/model'
import { isForbidden, isLogin, isStarted, judgeAfter, judgeBefore, type After, type Before, type Probe, type Read } from './model'

const WATCH_MS = 10_000
const WATCH_STEP_MS = 2000
const WATCH_REQUEST_MS = 3000

export type Notice =
  | { phase: 'before'; result: Exclude<Before, { kind: 'handover' }> }
  | { phase: 'after'; result: After }

const read = <T>(p: Promise<T>): Promise<Read<T>> =>
  p.then(
    (ok) => ({ ok }),
    (e: unknown) => ({ error: asApiError(e) }),
  )

async function probe(id: string): Promise<Probe> {
  const [view, events] = await Promise.all([read(getExport(id, { redirectOn401: false, pageOn403: false })), read(listExportEvents(id, { quiet: true }))])
  return { view, events }
}

const sleep = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms))

/** 同源的 `<a download>`：頁面不會被換掉，也不知道下載結果 */
function handOver(id: string) {
  const a = document.createElement('a')
  a.href = exportCsvPath(id)
  a.download = ''
  document.body.append(a)
  a.click()
  a.remove()
}

export function useDownload(
  id: string,
  me: string,
  on: { fresh: (view: ExportView) => void; started: () => void },
) {
  const [busy, setBusy] = useState<'download' | 'again' | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const running = useRef(false)
  /** 按下載時記下的紀錄；「再看一次」沿用 */
  const known = useRef<ReadonlySet<string>>(new Set())
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  function finish(result: After, p?: Probe) {
    setNotice({ phase: 'after', result })
    if (result.kind === 'started') on.started()
    if (p?.view.ok && (result.kind === 'gone' || result.kind === 'csvGone')) on.fresh(p.view.ok)
  }

  /** ③；回 null = 時間到還沒看到，或人已經離開 */
  async function watch(): Promise<After | null> {
    const end = Date.now() + WATCH_MS
    while (Date.now() < end) {
      await sleep(WATCH_STEP_MS)
      if (!alive.current) return null
      const res = await read(listExportEvents(id, { quiet: true, timeoutMs: WATCH_REQUEST_MS }))
      if (!alive.current) return null
      if (res.error && isLogin(res.error)) return { kind: 'login' }
      if (res.error && isForbidden(res.error)) return { kind: 'forbidden' }
      if (res.ok && isStarted(res.ok.items, known.current, me)) return { kind: 'started' }
    }
    return null
  }

  async function recheck() {
    const p = await probe(id)
    if (alive.current) finish(judgeAfter(p, known.current, me), p)
  }

  async function guarded(kind: 'download' | 'again', work: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(kind)
    try {
      await work()
    } finally {
      running.current = false
      if (alive.current) setBusy(null)
    }
  }

  const download = () =>
    guarded('download', async () => {
      setNotice(null)
      const p = await probe(id)
      // 還沒交出去人就離開了：內容是沒有遮罩的個資，不再交給瀏覽器
      if (!alive.current) return
      const before = judgeBefore(p)
      if (before.kind !== 'handover') {
        setNotice({ phase: 'before', result: before })
        if (p.view.ok && (before.kind === 'expired' || before.kind === 'csvExpired')) on.fresh(p.view.ok)
        return
      }
      known.current = before.known
      handOver(id)
      const seen = await watch()
      if (!alive.current) return
      if (seen) finish(seen)
      else await recheck()
    })

  const again = () => guarded('again', recheck)
  const dismiss = () => setNotice(null)
  return { busy, notice, download, again, dismiss }
}
