// 匯出只有管理員：其他角色看整頁說明，裡面的頁面不會掛載，也就不打 API
import type { ReactNode } from 'react'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'

export function AdminOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (user.role === 'ADMIN') return children
  return (
    <div className="card msg">
      <h1 className="h1-card">只有管理員能匯出名單</h1>
      <p>名單裡是沒有遮罩的個資，所以只有管理員能匯出、下載和看匯出紀錄。需要名單時，請把受眾名稱告訴管理員。</p>
      <p>
        <AppLink className="btn secondary" to="/audience">
          回受眾
        </AppLink>
      </p>
    </div>
  )
}
