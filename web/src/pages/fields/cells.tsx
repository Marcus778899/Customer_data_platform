// 清單裡共用的儲存格
import type { ReactNode } from 'react'
import type { DefinitionStatus, UsedByCount } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { Badge } from '../../components/ui'
import { Code } from './Code'
import { usageParts } from './model'
import { listPath } from './paths'

export function NameCell({ name, code }: { name: string | null; code: string }) {
  if (name === null) return <strong className="fm-code fm-raw">{code}</strong>
  return (
    <>
      <strong>
        <Code value={name} />
      </strong>
      <span className="fm-code">
        <Code value={code} />
      </span>
    </>
  )
}

/** 是不是退訂欄位：還在讀、讀不到、是、不是 */
export type OptOut = 'loading' | 'unknown' | boolean

/** optOut 不傳 = 這一列沒有退訂這件事（事件、事件屬性） */
export function Usage({ used, optOut }: { used: UsedByCount; optOut?: OptOut }) {
  if (optOut === 'loading')
    return (
      <>
        <span className="sr">載入中</span>
        <span className="skel" />
      </>
    )
  const parts: { key: string; node: ReactNode }[] = usageParts(used).map((p) => ({ key: p, node: p }))
  if (optOut === true) parts.push({ key: 'opt-out', node: <AppLink to={listPath('opt-out')}>退訂欄位</AppLink> })
  if (parts.length === 0) return <>{optOut === 'unknown' ? '沒有受眾和旅程用到' : '還沒用到'}</>
  return (
    <>
      {parts.map((p, i) => (
        <span className="nw" key={p.key}>
          {p.node}
          {i < parts.length - 1 ? '、' : ''}
        </span>
      ))}
    </>
  )
}

export function StatusCell({ status, review, unnamed }: { status: DefinitionStatus; review: boolean; unnamed: boolean }) {
  return (
    <>
      <Badge tone={status === 'ACTIVE' ? 'success' : 'neutral'}>{status === 'ACTIVE' ? '使用中' : '已停用'}</Badge>
      {review && (
        <>
          {' '}
          <Badge tone="warning">待補名稱</Badge>
        </>
      )}
      {unnamed && (
        <>
          {' '}
          <span className="fm-none">沒取過名稱</span>
        </>
      )}
    </>
  )
}

/** 修改＋停用／啟用；沒取過名稱的只有「確認並啟用」 */
export function RowActions({
  name,
  code,
  status,
  busy,
  onEdit,
  onDisable,
  onEnable,
}: {
  name: string | null
  code: string
  status: DefinitionStatus
  busy: boolean
  onEdit: () => void
  onDisable: () => void
  onEnable: () => void
}) {
  const label = name ?? code
  return (
    <div className="fm-act">
      {name !== null && (
        <button type="button" className="btn secondary sm" aria-label={`修改${label}`} onClick={onEdit}>
          修改
        </button>
      )}
      {status === 'ACTIVE' ? (
        <button type="button" className="btn ghost-dark sm" aria-label={`停用${label}`} onClick={onDisable}>
          停用
        </button>
      ) : (
        <button
          type="button"
          className={`btn sm ${name === null ? 'secondary' : 'ghost-dark'}`}
          aria-label={`${name === null ? '確認並啟用' : '啟用'}${label}`}
          aria-disabled={busy}
          onClick={() => !busy && onEnable()}
        >
          {name === null ? '確認並啟用' : '啟用'}
        </button>
      )}
    </div>
  )
}
