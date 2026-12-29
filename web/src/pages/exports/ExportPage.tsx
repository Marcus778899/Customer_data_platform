// 一份名單（設計稿 ed-*、dl-*、ob-*）
import { useCallback, useEffect, useRef, useState } from 'react'
import { getExport, listExportEvents, listOutboundReaders } from '../../api/client'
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
import { badge, num, shortDay, when } from './model'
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

function One({ id }: { id: string }) {
  const { view, error, finished, apply, reload, clearFinished } = useExport(id)

  if (view) {
    return (
      <Loaded
        id={id}
        view={view}
        retrying={error !== undefined}
        finished={finished}
        apply={apply}
        reload={() => void reload()}
        clearFinished={clearFinished}
      />
    )
  }
  if (error?.status === 404) {
    return (
      <>
        {crumbs('找不到')}
        <div className="card msg">
          <h1 className="h1-card">找不到這份名單</h1>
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

type Flash = { text: string; rest?: string }

function Loaded({
  id,
  view,
  retrying,
  finished,
  apply,
  reload,
  clearFinished,
}: {
  id: string
  view: ExportView
  retrying: boolean
  finished: ExportView | undefined
  apply: (view: ExportView) => void
  reload: () => void
  clearFinished: () => void
}) {
  const { user } = useAuth()
  const e = view.export
  const listed = e.status === 'READY' || e.status === 'EXPIRED'
  const loadEvents = useCallback((cursor?: string) => listExportEvents(id, { cursor }), [id])
  const log = usePagedList<ExportEvent>(listed ? loadEvents : null)
  const loadReaders = useCallback(() => listOutboundReaders(), [])
  const readers = useFetch(e.status === 'READY' ? loadReaders : null)
  const [act, setAct] = useState<ReaderAct | null>(null)
  const [flash, setFlash] = useState<Flash | null>(null)
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])

  const download = useDownload(id, user.user_id, { fresh: apply, started: log.reload })

  const startDownload = () => {
    setFlash(null)
    clearFinished()
    void download.download()
  }
  /** 重新登入：讓既有的 401 處理帶到登入頁（登入後回這一頁）；其實還登入著就更新畫面 */
  const login = () => {
    void getExport(id).then(
      (fresh) => {
        download.dismiss()
        apply(fresh)
      },
      () => undefined,
    )
  }

  const after = (changed: boolean) => {
    setAct(null)
    if (!changed) return
    reload()
    log.reload()
    readers.reload()
  }
  const done = (next: ExportList, name: string) => {
    const kind = act?.kind
    setAct(null)
    apply({ export: next, suppressed_since: view.suppressed_since })
    log.reload()
    readers.reload()
    download.dismiss()
    setFlash(
      kind === 'unshare'
        ? { text: '已經收回。', rest: `${name} 再來讀就讀不到這份名單。` }
        : kind === 'remove'
          ? { text: `已經移除 ${name}。` }
          : { text: `${name} 現在讀得到這份名單了。`, rest: '要停止就按「收回」。' },
    )
  }

  const b = badge(e)
  const csvOff = e.status === 'READY' && !e.csv_available
  const locked = csvOff || download.busy !== null
  const preparing = download.busy === 'download'
  const readerList = readers.data?.items ?? readers.last?.items

  return (
    <>
      {crumbs(e.segment_name)}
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
          again={download.busy === 'again'}
          on={{
            close: download.dismiss,
            again: () => void download.again(),
            retry: startDownload,
            refresh: () => {
              download.dismiss()
              reload()
              log.reload()
            },
            login,
          }}
        />
      )}
      {flash && (
        <StayFlash key={flash.text} onClose={() => setFlash(null)}>
          <b>{flash.text}</b>
          {flash.rest}
        </StayFlash>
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
          <Preparing retrying={retrying} />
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
          <Summary e={e} suppressedSince={view.suppressed_since} onRecount={reload} />
          <Lifeline key={e.status} e={e} />
          <div className="au-ed">
            <div>
              <Outbound e={e} readers={readerList} onAct={setAct} />
              <EventLog e={e} log={log} />
            </div>
            <div className="au-side">
              <ColumnsCard e={e} />
              <Advanced e={e} />
            </div>
          </div>
        </>
      )}

      {act?.kind === 'share' && <ShareDialog e={e} onFresh={apply} onDone={done} onClose={after} />}
      {act && act.kind !== 'share' && (
        <ReaderDialog e={e} kind={act.kind} share={act.share} onFresh={apply} onDone={done} onClose={after} />
      )}
    </>
  )
}
