// 受眾頁標頭的「匯出名單」（定案第 4 節）：自己有製作中的名單就換成連到那一份
import { useCallback } from 'react'
import { listExports } from '../../api/client'
import type { CurrentUser } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { useFetch } from '../../useFetch'

export function ExportAction({ segmentId, user }: { segmentId: string; user: CurrentUser }) {
  const admin = user.role === 'ADMIN'
  // 查不到就照常給「匯出名單」，不寫錯誤；403 不換整頁
  const load = useCallback(
    () => listExports({ segment_id: segmentId, status: 'PREPARING', limit: 100 }, { pageOn403: false }),
    [segmentId],
  )
  const { data } = useFetch(admin ? load : null)
  const label = (
    <>
      <LucideIcon name="file-down" />
      匯出名單
    </>
  )
  if (!admin) {
    return (
      <button
        type="button"
        className="btn secondary off"
        aria-disabled="true"
        aria-describedby={user.role === 'VIEWER' ? 'au-why' : 'au-export-why'}
      >
        {label}
      </button>
    )
  }
  const mine = data?.items
    .filter((e) => e.created_by.user_id === user.user_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  return (
    <AppLink
      className="btn secondary"
      to={mine ? `/exports/${encodeURIComponent(mine.export_id)}` : `/audience/${encodeURIComponent(segmentId)}/export`}
    >
      {mine ? <span className="ct-busy">名單製作中</span> : label}
    </AppLink>
  )
}
