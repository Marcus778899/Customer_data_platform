import { AppLink } from '../../components/AppLink'

export function NotFoundAudience() {
  return (
    <div className="card msg">
      <h1 className="h1-card">找不到這個受眾</h1>
      <p>可能已被刪除，或網址有誤。</p>
      <AppLink className="btn secondary" to="/audience">
        回受眾列表
      </AppLink>
    </div>
  )
}
