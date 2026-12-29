// `/audience/{segment_id}/export`：先登記網址與角色判斷；勾選頁由 export-create-ui 做
import { NotFoundPage } from '../NotFoundPage'
import { AdminOnly } from './AdminOnly'

export function ExportCreatePage() {
  return (
    <AdminOnly>
      <NotFoundPage />
    </AdminOnly>
  )
}
