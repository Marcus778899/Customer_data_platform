// 某一塊在原頁說明自己讀不到什麼：登入過期、角色變了、其他（定案 1.1、C6）
import type { ReactNode } from 'react'
import { REMIND } from './create'
import { useLoginCheck } from './LoginButton'
import type { LoginCheck } from './model'

export function LoginTrouble({ onLogin, onIn }: { onLogin: () => Promise<LoginCheck>; onIn: () => void }) {
  const login = useLoginCheck(onLogin, onIn)
  return (
    <div className="msg error ex-info ex-trouble" role="alert">
      <p>
        <b>登入已經過期。</b>
      </p>
      <p>{REMIND}</p>
      {login.text && <p>{login.text}</p>}
      <p>{login.button(false, true)}</p>
    </div>
  )
}

export function Trouble({ title, onRetry, children }: { title: string; onRetry: () => void; children?: ReactNode }) {
  return (
    <div className="msg error ex-info ex-trouble" role="alert">
      <p>
        <b>{title}</b>
      </p>
      <p>
        <button type="button" className="btn secondary" onClick={onRetry}>
          重試
        </button>
        {children}
      </p>
    </div>
  )
}
