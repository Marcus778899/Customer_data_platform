// 下載的提示（設計稿 dl-states）：交出去之前說「這次沒有下載」，之後只說「還沒看到下載開始」
import type { ReactNode } from 'react'
import type { ApiError } from '../../api/client'
import { DialogButton } from '../suppressions/DialogButton'
import { useLoginCheck } from './LoginButton'
import { serverText, type LoginCheck } from './model'
import { ReqId } from './ReqId'
import type { Notice } from './useDownload'

export interface NoticeActions {
  close: () => void
  again: () => void
  retry: () => void
  refresh: () => void
  login: () => Promise<LoginCheck>
  /** 還登入著 */
  loggedIn: () => void
}

/** 進行中的動作與它的失敗 */
export interface NoticeState {
  again: boolean
  refreshing: boolean
  refreshFailed: ApiError | null
  /** 任何一顆更新按鈕在進行 */
  locked: boolean
}

type Before = Extract<Notice, { phase: 'before' }>['result']
type After = Extract<Notice, { phase: 'after' }>['result']

const BROWSER = '檔案可能已經在下載，請先看瀏覽器的下載清單。'

function Stopped({ result, state, on }: { result: Before; state: NoticeState; on: NoticeActions }) {
  const login = useLoginCheck(on.login, on.loggedIn)
  if (result.kind === 'expired' || result.kind === 'csvExpired') {
    return (
      <div className="msg warn" role="alert">
        <p>
          {result.kind === 'expired' ? (
            <>
              <b>這次沒有下載，這份名單已經到期。</b>內容不能再讀，也不能放到出件區。需要的話再匯出一次。
            </>
          ) : (
            <>
              <b>這次沒有下載，CSV 剛剛過期了。</b>名單還在，仍然可以放到出件區。需要新的 CSV 就再匯出一次。
            </>
          )}
        </p>
      </div>
    )
  }
  const [title, text, action] = {
    login: ['這次沒有下載，登入已經過期', '重新登入後會回到這一頁，再按一次下載。', null],
    forbidden: ['這次沒有下載，你的角色已經不能下載名單', '需要檔案請找管理員。', null],
    unusable: ['這次沒有下載，這份名單現在不能用', '畫面可能是舊的。', ['更新畫面', on.refresh]],
    retry: ['這次沒有下載', result.kind === 'retry' ? serverText(result.error) : '', ['再試一次', on.retry]],
  }[result.kind] as [string, string, [string, () => void] | null]
  return (
    <div className="msg error" role="alert">
      <p>
        <strong>{title}</strong>
      </p>
      <p>
        {text}
        {result.kind === 'retry' && <ReqId error={result.error} />}
      </p>
      {login.text && <p>{login.text}</p>}
      {result.kind === 'login' && <p>{login.button(false, true)}</p>}
      {result.kind === 'unusable' && state.refreshFailed && (
        <p>
          沒有更新到，畫面上是先前讀到的。
          <ReqId error={state.refreshFailed} />
        </p>
      )}
      {action && (
        <p>
          <button
            type="button"
            className={`btn secondary${result.kind === 'unusable' && state.refreshing ? ' btn-busy' : ''}`}
            aria-disabled={(result.kind === 'unusable' && state.locked) || undefined}
            aria-busy={(result.kind === 'unusable' && state.refreshing) || undefined}
            onClick={action[1]}
          >
            {result.kind === 'unusable' && state.refreshing ? '更新中…' : action[0]}
          </button>
        </p>
      )}
    </div>
  )
}

function Handed({ result, state, on }: { result: After; state: NoticeState; on: NoticeActions }) {
  const login = useLoginCheck(on.login, on.loggedIn)
  const close = <DialogButton label="關閉" secondary onClick={on.close} />
  let body: ReactNode
  let button = close
  switch (result.kind) {
    case 'started':
      body = (
        <>
          <b>已經開始下載。</b>這次已經留下一筆紀錄。檔案沒有出現，或瀏覽器顯示下載失敗，就再按一次。
        </>
      )
      break
    case 'waiting':
      body = (
        <>
          <b>還沒看到下載開始。</b>沒有檔案的話，再按一次「下載 CSV」。
        </>
      )
      break
    case 'unread':
      body = (
        <>
          <b>還沒看到下載開始，現在讀不到下載紀錄。</b>
          {BROWSER}真的沒有檔案，再按一次「下載 CSV」。
          <ReqId error={result.error} />
        </>
      )
      button = <DialogButton label="再看一次" secondary busy={state.again} onClick={on.again} />
      break
    case 'login':
      body = (
        <>
          <b>還沒看到下載開始，登入已經過期。</b>
          {BROWSER}重新登入後，「誰做過什麼」會列出這次有沒有下載。
          {login.text && ` ${login.text}`}
        </>
      )
      button = login.button(false, true)
      break
    case 'forbidden':
      body = (
        <>
          <b>還沒看到下載開始，你的角色已經不能看匯出紀錄。</b>
          {BROWSER}要查紀錄或重新下載，請找管理員。
        </>
      )
      break
    case 'csvGone':
      body = (
        <>
          <b>還沒看到下載開始，CSV 剛剛過期了。</b>
          {BROWSER}真的沒有檔案，就再匯出一次；名單還在，仍然可以放到出件區。
        </>
      )
      break
    case 'gone':
      body = (
        <>
          <b>還沒看到下載開始，這份名單已經到期。</b>
          {BROWSER}真的沒有檔案，就再匯出一次。
        </>
      )
  }
  const tone = result.kind === 'started' ? 'success' : 'info ex-info'
  return (
    <div className={`msg ${tone} flash`} role="status" key={result.kind}>
      <p>{body}</p>
      {button}
    </div>
  )
}

export function DownloadNotice({ notice, state, on }: { notice: Notice; state: NoticeState; on: NoticeActions }) {
  return notice.phase === 'before' ? (
    <Stopped result={notice.result} state={state} on={on} />
  ) : (
    <Handed result={notice.result} state={state} on={on} />
  )
}
