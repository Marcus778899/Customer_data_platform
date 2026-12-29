// 請求編號：有收到回應才有（斷線、逾時整段不顯示）
import type { ApiError } from '../../api/client'

export function ReqId({ error }: { error?: ApiError | null }) {
  if (!error?.requestId) return null
  return (
    <>
      {' '}
      <span className="mono nw">請求編號：{error.requestId}</span>
    </>
  )
}
