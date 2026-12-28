// 上傳名單（設計稿 up-*）：左邊選哪個檔案、哪一欄，右邊先把人數算清楚
import { useEffect, useRef } from 'react'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { Crumbs } from '../../components/Shell'
import { UploadForm } from './UploadForm'

export function UploadPage() {
  const { user } = useAuth()
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])
  const crumbs = <Crumbs items={[{ label: '封鎖名單', to: '/suppressions' }, { label: '上傳名單' }]} />

  if (user.role === 'VIEWER') {
    return (
      <>
        {crumbs}
        <div className="card msg">
          <h1 className="h1-card" tabIndex={-1} ref={h1}>
            你的角色不能上傳名單
          </h1>
          <p>檢視者可以查名單。要加入請找編輯者或管理員。</p>
          <AppLink className="btn secondary" to="/suppressions">
            回封鎖名單
          </AppLink>
        </div>
      </>
    )
  }
  return (
    <>
      {crumbs}
      <div className="pagehead">
        <div>
          <h1 tabIndex={-1} ref={h1}>
            上傳名單
          </h1>
          <p className="muted" style={{ maxWidth: '62ch' }}>
            檔案在你的電腦上讀取，只會送出你選的那一欄。一次最多 50,000 列。
          </p>
        </div>
      </div>
      <UploadForm />
    </>
  )
}
