// 封鎖名單（名單／上傳紀錄兩個頁籤；docs/ui/suppression.md sp-*、si-*）
import { useEffect, useRef } from 'react'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import type { Loc } from '../../router'
import { ImportsTab } from './ImportsTab'
import { ListTab } from './ListTab'
import { ViewerWhy } from './ViewerWhy'

export function SuppressionsPage({ loc }: { loc: Loc }) {
  const { user } = useAuth()
  const imports = new URLSearchParams(loc.search).get('tab') === 'imports'
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])

  const tabs = (
    <nav className="fm-tabs" aria-label="封鎖名單分頁">
      <AppLink to="/suppressions" aria-current={imports ? undefined : 'page'}>
        名單
      </AppLink>
      <AppLink to="/suppressions?tab=imports" aria-current={imports ? 'page' : undefined}>
        上傳紀錄
      </AppLink>
    </nav>
  )

  return (
    <>
      <Crumbs items={[{ label: '封鎖名單' }]} />
      <div className="pagehead">
        <div>
          <h1 tabIndex={-1} ref={h1}>
            封鎖名單
          </h1>
          <p className="muted" style={{ maxWidth: '62ch' }}>名單上的人收不到任何管道的行銷訊息。交易通知（訂單、出貨、驗證碼）照常發送。</p>
        </div>
        <div className="head-act">
          {user.role === 'VIEWER' ? (
            <button type="button" className="btn off" aria-disabled="true" aria-describedby="sup-viewer">
              <LucideIcon name="file-up" />
              上傳名單
            </button>
          ) : (
            <AppLink className="btn" to="/suppressions/import">
              <LucideIcon name="file-up" />
              上傳名單
            </AppLink>
          )}
        </div>
      </div>
      {imports ? (
        <>
          {tabs}
          {user.role === 'VIEWER' && <ViewerWhy />}
          <ImportsTab />
        </>
      ) : (
        <ListTab loc={loc} tabs={tabs} />
      )}
    </>
  )
}
