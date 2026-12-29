// 對話框裡的提示框
import type { ReactNode } from 'react'
import { RequestId } from '../../components/ui'
import type { ApiError } from '../../api/client'

/** info = 查過了、還沒看到結果（藍底，不打斷讀屏） */
export function Note({ tone = 'error', error, children }: { tone?: 'error' | 'warn' | 'info'; error?: ApiError | null; children: ReactNode }) {
  return (
    <div className={`msg ${tone}${tone === 'info' ? ' ex-info' : ''} dlg-msg`} role={tone === 'info' ? 'status' : 'alert'}>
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
