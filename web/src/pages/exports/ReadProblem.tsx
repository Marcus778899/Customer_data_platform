// 對話框裡讀到「不能照原樣送」時的說明與按鈕
import { Note } from '../suppressions/Note'
import { DialogButton } from '../suppressions/DialogButton'
import type { Verb } from './FailureNote'
import { useLoginCheck } from './LoginButton'
import type { DialogState, LoginCheck } from './model'

const ACT: Record<Verb, [can: string, ask: string]> = {
  放成: ['放到出件區', '放'],
  收回: ['收回', '收回'],
  移除: ['移除', '移除'],
}

export function LoginButtons({ onLogin, onLeave }: { onLogin: () => Promise<LoginCheck>; onLeave: () => void }) {
  const login = useLoginCheck(onLogin, onLeave)
  return (
    <>
      {login.text && <Note>{login.text}</Note>}
      <div className="dlg-actions">
        <DialogButton label="關閉" secondary onClick={onLeave} />
        {login.button(true, false)}
      </div>
    </>
  )
}

export function ReadProblem({
  state,
  verb,
  name,
  onReload,
  onLeave,
  onLogin,
}: {
  state: DialogState
  verb: Verb
  name: string
  onReload: () => void
  /** 取消、關閉、關閉並更新都是同一件事 */
  onLeave: () => void
  onLogin: () => Promise<LoginCheck>
}) {
  const update = (
    <div className="dlg-actions">
      <DialogButton label="關閉並更新" autofocus onClick={onLeave} />
    </div>
  )
  if (state.kind === 'login') {
    return (
      <>
        <Note>
          <b>登入已經過期。</b>重新登入後會回到這一頁。
        </Note>
        <LoginButtons onLogin={onLogin} onLeave={onLeave} />
      </>
    )
  }
  if (state.kind === 'forbidden') {
    const [can, ask] = ACT[verb]
    return (
      <>
        <Note>
          <b>你的角色已經不能{can}。</b>要{ask}請找管理員。
        </Note>
        <div className="dlg-actions">
          <DialogButton label="關閉" autofocus onClick={onLeave} />
        </div>
      </>
    )
  }
  if (state.kind === 'expired' || state.kind === 'unusable') {
    return (
      <>
        <Note tone={state.kind === 'expired' ? 'warn' : 'error'}>
          {state.kind === 'expired' ? (
            <>
              <b>這份名單剛剛到期，</b>內容不能再讀。需要的話再匯出一次。
            </>
          ) : (
            <>
              <b>這份名單現在不能用。</b>畫面可能是舊的。
            </>
          )}
        </Note>
        {update}
      </>
    )
  }
  if (state.kind === 'changed') {
    return (
      <>
        <Note>
          {
            {
              shared: '這份已經放給它了。',
              revoked: `${name} 現在不能放：帳號已經撤銷。`,
              gone: `${name} 現在不能放：帳號已經不在。`,
              active: `${name} 的狀態剛剛變了，現在讀得到這份名單。請看過再決定。`,
            }[state.why]
          }
        </Note>
        {update}
      </>
    )
  }
  if (state.kind !== 'error') return null
  return (
    <>
      <Note error={state.error}>
        <b>
          {state.error.status === 0 ? '連不上伺服器，' : '暫時'}讀不到{state.what === 'readers' ? '帳號清單' : '這份名單的最新狀態'}。
        </b>
      </Note>
      <div className="dlg-actions">
        <DialogButton label="取消" secondary onClick={onLeave} />
        <DialogButton label="重新讀取" onClick={onReload} />
      </div>
    </>
  )
}
