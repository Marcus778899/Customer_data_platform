import type { ApiError } from '../../api/client'
import { serverText } from './model'
import { ReqId } from './ReqId'

export function LoadError({ title, text, error, onRetry }: { title: string; text?: string; error: ApiError; onRetry: () => void }) {
  return (
    <div className="msg error" role="alert">
      <p>
        <strong>{title}</strong>
      </p>
      <p>
        {text ?? serverText(error)}
        <ReqId error={error} />
      </p>
      <p>
        <button type="button" className="btn secondary" onClick={onRetry}>
          重試
        </button>
      </p>
    </div>
  )
}
