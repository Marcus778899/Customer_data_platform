// 一份名單（設計稿 ed-*、dl-*、ob-*）
import { useCallback, useEffect, useRef, useState } from 'react'
import { listExportEvents, listOutboundReaders } from '../../api/client'
import type { ExportEvent, ExportList, ExportView } from '../../api/types'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import { usePagedList } from '../../hooks'
import { useFetch } from '../../useFetch'
import { StayFlash } from '../suppressions/StayFlash'
import { AdminOnly } from './AdminOnly'
import { Advanced, ColumnsCard } from './Columns'
import { DownloadNotice } from './DownloadNotice'
import { EventLog } from './EventLog'
import { Lifeline } from './Lifeline'
import { LoadError } from './LoadError'
import { relogin } from './LoginButton'
import { badge, noticeHolds, num, shortDay, when, type ReaderKind } from './model'
import { Outbound, type ReaderAct } from './Outbound'
import { ReaderDialog } from './ReaderDialog'
import { ShareDialog } from './ShareDialog'
import { Summary } from './Summary'
import { Failed, Preparing } from './Unmade'
import { useDownload } from './useDownload'
import { useExport } from './useExport'

export function ExportPage({ id }: { id: string }) {
  return (
    <AdminOnly>
      <One id={id} />
    </AdminOnly>
  )
}

const crumbs = (name: string) => <Crumbs items={[{ label: '匯出紀錄', to: '/exports' }, { label: name }]} />

function NotFound() {
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])
  return (
    <>
      {crumbs('找不到')}
      <div className="card msg">
        <h1 className="h1-card" tabIndex={-1} ref={h1}>
          找不到這份名單
        </h1>
        <p>網址可能打錯了。匯出紀錄不會刪除，從清單可以找到。</p>
        <p>
          <AppLink className="btn secondary" to="/exports">
            看匯出紀錄
          </AppLink>
        </p>
      </div>
    </>
  )
}

function One({ id }: { id: string }) {
  const data = useExport(id)
  const { view, error, reload } = data

  if (view) return <Loaded id={id} view={view} data={data} />
  if (error?.status === 404) return <NotFound />
  if (error) {
    return (
      <>
        {crumbs('這份名單')}
        <LoadError title="暫時讀不到這份名單" error={error} onRetry={() => void reload()} />
      </>
    )
  }
  return (
    <div role="status" aria-busy="true">
      <span className="sr">載入中</span>
      <div className="ex-top" style={{ marginTop: 0 }}>
        <div className="ex-now">
          <span className="skel" style={{ width: '40%' }} />
          <span className="skel" style={{ width: '70%', height: 56 }} />
        </div>
        <div>
          <span className="skel" />
          <span className="skel" />
          <span className="skel" />
        </div>
      </div>
    </div>
  )
}

type Flash = { id: number; kind: ReaderKind; name: string }

const FLASH: Record<ReaderKind, (name: string) => [string, string?]> = {
  share: (name) => [`${name} 現在讀得到這份名單了。`, '要停止就按「收回」。'],
  reshare: (name) => [`${name} 現在讀得到這份名單了。`, '要停止就按「收回」。'],
  unshare: (name) => ['已經收回。', `${name} 再來讀就讀不到這份名單。`],
  remove: (name) => [`已經移除 ${name}。`],
}

function Loaded({ id, view, data }: { id: string; view: ExportView; data: ReturnType<typeof useExport> }) {
  const { error, finished, doubt, refreshing, stale, stay, sentRef } = data
  const { ticket, apply, applyWrite, markDoubt, reload, refresh, clearFinished } = data
  const { user } = useAuth()
  const e = view.export
  const listed = e.status === 'READY' || e.status === 'EXPIRED'
  const loadEvents = useCallback((cursor?: string) => listExportEvents(id, cursor ? { cursor } : stay), [id, stay])
  const log = usePagedList<ExportEvent>(listed ? loadEvents : null)
  const loadReaders = useCallback(() => listOutboundReaders(stay), [stay])
  const readers = useFetch(e.status === 'READY' ? loadReaders : null)
  const [act, setAct] = useState<ReaderAct | null>(null)
  const [flash, setFlash] = useState<Flash | null>(null)
  const flashes = useRef(0)
  /** 下載提示的「重新登入」成功幾次：提示整塊消失，要重新安置焦點 */
  const [relogged, setRelogged] = useState(0)
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])
  /** 建立時查到的是先前送出的那一份，內容跟剛才畫面上的不同 */
  const [earlier] = useState(() => (window.history.state as { earlier?: unknown } | null)?.earlier === true)

  // 焦點只在這裡安置：對話框關掉、「不確定」的內容換了、重新登入收掉提示後，
  // 原本有焦點的按鈕可能已經不在，放到一直都在的標題
  const outbound = useRef<HTMLHeadingElement>(null)
  const dialog = act !== null
  const expired = e.status === 'EXPIRED'
  useEffect(() => {
    if (!dialog && document.activeElement === document.body) (outbound.current ?? h1.current)?.focus({ preventScroll: true })
  }, [dialog, doubt, relogged, expired])

  // 讀屏只唸開著頁面時才到期的；名單到期就包含不能下載，只唸名單那句
  const [openedExpired] = useState(expired)
  const [hadCsv, setHadCsv] = useState(false)
  if (!hadCsv && e.status === 'READY' && e.csv_available) setHadCsv(true)
  const justExpired = expired
    ? openedExpired
      ? ''
      : '這份名單剛剛到期，內容不能再讀。'
    : hadCsv && e.status === 'READY' && !e.csv_available
      ? 'CSV 剛剛過期，不能再下載。'
      : ''

  // 重讀到的清單跟提示說的不一樣了，收掉（不是藏起來，之後也不再出現）
  if (flash && !noticeHolds(flash.kind, flash.name, e.readers)) setFlash(null)

  const download = useDownload(id, user.user_id, { ticket, fresh: apply, started: log.reload })

  const startDownload = () => {
    clearFinished()
    void download.download()
  }
  /** 「更新畫面」：讀成功才收掉下載提示 */
  const refreshPage = () =>
    void refresh('notice').then((ok) => {
      if (!ok) return
      download.dismiss()
      log.reload()
    })

  const reread = () => {
    void reload()
    log.reload()
    readers.reload()
  }
  /** 對話框唯一的出口（取消、關閉、關閉並更新、Esc） */
  const leave = (confirm: { name: string | null } | null) => {
    if (confirm) {
      markDoubt(confirm.name)
      reread()
    }
    sentRef.current = false
    setAct(null)
  }
  const done = (next: ExportList, name: string) => {
    const kind = act!.kind
    sentRef.current = false
    setAct(null)
    applyWrite(next)
    log.reload()
    readers.reload()
    setFlash({ id: ++flashes.current, kind, name })
  }
  const open = (next: ReaderAct) => {
    setFlash(null)
    sentRef.current = false
    setAct(next)
  }
  const handlers = {
    ticket,
    onFresh: apply,
    onDone: done,
    onUnsure: markDoubt,
    onLogin: relogin,
    onLeave: leave,
    stay,
    sentRef,
  }

  const b = badge(e)
  const csvOff = e.status === 'READY' && !e.csv_available
  const locked = csvOff || download.busy !== null
  const preparing = download.busy === 'download'
  const readerList = readers.data?.items ?? (readers.loading ? readers.last?.items : undefined)
  const [flashTitle, flashRest] = flash ? FLASH[flash.kind](flash.name) : []

  return (
    <>
      {crumbs(e.segment_name)}
      <p className="sr" role="status">
        {justExpired}
      </p>
      {earlier && (
        <div className="msg warn ex-notice" role="status">
          <p>這是先前送出的那一份，條件或欄位跟你剛才畫面上的不同。要照剛才的做，請再匯出一次。</p>
        </div>
      )}
      {finished && (
        <div className="msg success flash" role="status">
          <p>
            <b>名單做好了，</b>放進 {num(finished.export.counts?.exported ?? 0)} 人。
          </p>
          <button type="button" className="btn secondary sm" onClick={clearFinished}>
            關閉
          </button>
        </div>
      )}
      {download.notice && (
        <DownloadNotice
          notice={download.notice}
          state={{
            again: download.busy === 'again',
            refreshing: refreshing === 'notice',
            locked: refreshing !== undefined,
            refreshFailed: stale?.from === 'notice' ? stale.error : null,
          }}
          on={{
            close: download.dismiss,
            again: () => void download.again(),
            retry: startDownload,
            refresh: refreshPage,
            login: relogin,
            loggedIn: () => {
              download.dismiss()
              setRelogged((n) => n + 1)
              reread()
            },
          }}
        />
      )}
      <div className="jh notabs">
        <div className="jh-top">
          <div className="ttl">
            <h1 tabIndex={-1} ref={h1}>
              {e.segment_name}
            </h1>
            <ul className="meta2">
              <li className="b">
                <span className={`badge b-${b.tone}`}>{b.label}</span>
              </li>
              <li>{when(e.created_at)} 匯出</li>
              <li>{e.created_by.display_name}</li>
              <li>受眾第 {e.segment_version} 版</li>
            </ul>
          </div>
          {listed && (
            <div className="jh-acts">
              <AppLink className="btn secondary" to={`/audience/${encodeURIComponent(e.segment_id)}/export`}>
                再匯出一次
              </AppLink>
              {e.status === 'READY' && (
                <button
                  type="button"
                  className={`btn${locked ? ' off' : ''}${preparing ? ' btn-busy' : ''}`}
                  aria-disabled={locked || undefined}
                  aria-describedby={csvOff ? 'ex-why' : undefined}
                  onClick={() => !locked && startDownload()}
                >
                  {preparing ? (
                    '準備下載…'
                  ) : (
                    <>
                      <LucideIcon name="download" />
                      下載 CSV
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
        {e.status === 'READY' && (
          <p className="jh-why" id="ex-why">
            {csvOff ? (
              `CSV 在 ${shortDay(e.csv_expires_at!)} 過期，平台不再產生。名單還在，仍然可以放到出件區；需要新的 CSV 就再匯出一次。`
            ) : (
              <>
                <b>檔案裡是沒有遮罩的個資，下載後請自己保管。</b>每下載一次都會留一筆紀錄，中途斷線也算；檔案沒有完整下載，就再按一次。
              </>
            )}
          </p>
        )}
      </div>

      {e.status === 'PREPARING' && (
        <>
          <Preparing retrying={error !== undefined} />
          <ColumnsCard e={e} />
        </>
      )}
      {e.status === 'FAILED' && (
        <>
          <Failed e={e} />
          <Advanced e={e} />
        </>
      )}
      {listed && (
        <>
          <Summary
            e={e}
            suppressedSince={view.suppressed_since}
            onRecount={() => void refresh('recount')}
            recounting={refreshing === 'recount'}
            locked={refreshing !== undefined}
            recountFailed={stale?.from === 'recount' ? stale.error : null}
          />
          <Lifeline key={e.status} e={e} />
          <div className="au-ed">
            <div>
              {flash && (
                <StayFlash key={flash.id} onClose={() => setFlash(null)}>
                  <b>{flashTitle}</b>
                  {flashRest}
                </StayFlash>
              )}
              <Outbound
                e={e}
                readers={readerList}
                doubt={doubt}
                heading={outbound}
                onRetry={reread}
                onLogin={relogin}
                onAct={open}
              />
              <EventLog e={e} log={log} />
            </div>
            <div className="au-side">
              <ColumnsCard e={e} />
              <Advanced e={e} />
            </div>
          </div>
        </>
      )}

      {act?.kind === 'share' && <ShareDialog view={view} {...handlers} />}
      {act && act.kind !== 'share' && <ReaderDialog e={e} kind={act.kind} share={act.share} {...handlers} />}
    </>
  )
}
