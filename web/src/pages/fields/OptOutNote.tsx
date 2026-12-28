// 停用欄位時：它若也是退訂欄位，停用後照樣作用。讀不到規則不擋停用。
import { useCallback } from 'react'
import { listSuppressionRules } from '../../api/client'
import { useFetch } from '../../useFetch'

export function OptOutNote({ fieldId }: { fieldId: string }) {
  const rules = useFetch(useCallback(() => listSuppressionRules('ACTIVE'), []))
  if (!rules.data?.items.some((r) => r.field_id === fieldId)) return null
  return (
    <p>
      <b>它也是退訂欄位：停用後照樣會自動封鎖。</b>要停止，請到「退訂欄位」移除指定。
    </p>
  )
}
