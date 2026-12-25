import { useEffect, useRef } from 'react'
import { ROLE_LABEL, useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'

/** 非管理員開欄位管理的網址：整頁說明 */
export function NoAccess() {
  const { user } = useAuth()
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])
  return (
    <div className="card msg">
      <h1 className="h1-card" tabIndex={-1} ref={h1}>
        只有管理員能管理欄位
      </h1>
      <p>你的角色是{ROLE_LABEL[user.role]}。需要新欄位時，請管理員到這裡啟用。</p>
      <AppLink className="btn secondary" to="/audience">
        回受眾列表
      </AppLink>
    </div>
  )
}
