// 「重新登入」：檢查期間鎖住；還登入著才做 onIn；確認不了就在旁邊說明
import { useEffect, useRef, useState } from 'react'
import { checkSession, type ApiError, type Stay } from '../../api/client'
import { DialogButton } from '../suppressions/DialogButton'
import { asApiError } from '../suppressions/model'
import { uncheckedText, type LoginCheck } from './model'

/** 重新登入：session 真的過期就照既有處理到登入頁 */
export async function relogin(stay?: Stay): Promise<LoginCheck> {
  try {
    await checkSession(stay)
    return 'in'
  } catch (e) {
    const failed = asApiError(e)
    return failed.status === 401 ? 'out' : failed
  }
}

export function useLoginCheck(onLogin: () => Promise<LoginCheck>, onIn: () => void) {
  const [checking, setChecking] = useState(false)
  const [failed, setFailed] = useState<ApiError | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const check = async () => {
    setChecking(true)
    setFailed(null)
    const result = await onLogin()
    // 等的時候對話框或提示已經不在了：不可動到後來打開的東西
    if (!alive.current) return
    setChecking(false)
    if (result === 'in') onIn()
    else if (result !== 'out') setFailed(result)
  }
  return {
    text: failed && uncheckedText(failed),
    button: (autofocus: boolean, secondary: boolean) => (
      <DialogButton label="重新登入" autofocus={autofocus} secondary={secondary} busy={checking} onClick={() => void check()} />
    ),
  }
}
