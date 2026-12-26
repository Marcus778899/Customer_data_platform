import { ApiError } from '../../api/client'
import { ErrorBox } from '../../components/ui'
import { NotFoundAudience } from './NotFoundAudience'

export function LoadFailed({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  if (error.status === 404) return <NotFoundAudience />
  return <ErrorBox title="暫時無法載入這個受眾。" error={error} onRetry={onRetry} />
}
