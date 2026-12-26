import { useCallback } from 'react'
import { getAudience } from '../../api/client'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { Skeleton } from '../../components/ui'
import { useFetch } from '../../useFetch'
import { AudienceForm } from './AudienceForm'
import { LoadFailed } from './LoadFailed'

function Existing({ id }: { id: string }) {
  const { data, error, reload } = useFetch(useCallback(() => getAudience(id), [id]))
  if (error) return <LoadFailed error={error} onRetry={reload} />
  if (!data) return <Skeleton lines={5} />
  return <AudienceForm audience={data} onReload={reload} />
}

/** id = null 是新增 */
export function AudienceEditPage({ id }: { id: string | null }) {
  const { user } = useAuth()
  if (user.role === 'VIEWER') {
    return (
      <div className="card msg">
        <h1 className="h1-card">你不能編輯受眾</h1>
        <p>你的角色是檢視者。要修改請找編輯者或管理員。</p>
        <AppLink className="btn secondary" to={id ? `/audience/${encodeURIComponent(id)}` : '/audience'}>
          {id ? '看這個受眾' : '回受眾列表'}
        </AppLink>
      </div>
    )
  }
  return id ? <Existing id={id} /> : <AudienceForm audience={null} onReload={() => undefined} />
}
