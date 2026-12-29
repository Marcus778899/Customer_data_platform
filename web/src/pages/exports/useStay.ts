// 401、403 要不要留在原頁：「離開了、或有未確認的」就留（定案第 5 節），收到回應那一刻才問
import { useEffect, useRef, useState, type RefObject } from 'react'

export interface PageStay {
  /** 已經離開這一頁：之後回來的回應一律沒有作用 */
  goneRef: RefObject<boolean>
  /** 有未確認的建立：送出 POST 前一行設、結果確定時清 */
  unconfirmedRef: RefObject<boolean>
  stay: { redirectOn401: () => boolean; pageOn403: () => boolean }
  /** 人自己按「重新登入」：真的過期就過去，只有離開了才不導 */
  loginStay: { redirectOn401: () => boolean }
}

export function useStay(): PageStay {
  const goneRef = useRef(false)
  const unconfirmedRef = useRef(false)
  useEffect(() => {
    goneRef.current = false
    return () => {
      goneRef.current = true
    }
  }, [])
  const [stay] = useState(() => {
    const leaves = () => !goneRef.current && !unconfirmedRef.current
    return { redirectOn401: leaves, pageOn403: leaves }
  })
  const [loginStay] = useState(() => ({ redirectOn401: () => !goneRef.current }))
  return { goneRef, unconfirmedRef, stay, loginStay }
}
