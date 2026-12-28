// 對話框裡的提示框
import type { ReactNode } from 'react'
import { RequestId } from '../../components/ui'
import type { ApiError } from '../../api/client'

export function Note({ tone = 'error', error, children }: { tone?: 'error' | 'warn'; error?: ApiError | null; children: ReactNode }) {
  return (
    <div className={`msg ${tone} dlg-msg`} role="alert">
      <p>
        {children}
        {error?.requestId && (
          <>
            {' '}
            <RequestId error={error} />
          </>
        )}
      </p>
    </div>
  )
}
