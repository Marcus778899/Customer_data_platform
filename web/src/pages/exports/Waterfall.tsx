// 減法長條：受眾裡的人 → 被封鎖的 → 沒有聯絡方式的 → 放進名單（單筆頁與勾選頁共用）
import type { CSSProperties, ReactNode } from 'react'
import type { ExportColumn, ExportCounts } from '../../api/types'
import { noIdentifierText, num, percent } from './model'

export function Bar({ w, r, end }: { w: number; r?: number; end?: boolean }) {
  return (
    <span className={`bar${end ? ' end' : ''}`} aria-hidden="true">
      {w > 0 && <i style={{ '--w': `${w}%`, ...(r === undefined ? {} : { '--r': `${r}%` }) } as CSSProperties} />}
    </span>
  )
}

export function Row({ kind, label, value, children }: { kind: string; label: ReactNode; value: ReactNode; children?: ReactNode }) {
  return (
    <div className={kind}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {children}
    </div>
  )
}

export function Waterfall({
  counts: c,
  columns,
  consent,
  className,
  children,
}: {
  counts: ExportCounts
  /** null = 還沒勾聯絡方式：只列受眾與被封鎖 */
  columns: readonly Pick<ExportColumn, 'kind' | 'header'>[] | null
  /** 「放進名單」那一列下面的同意說明 */
  consent?: ReactNode
  className?: string
  children?: ReactNode
}) {
  const of = (n: number) => parseFloat(percent(n, c.members))
  const rest = Math.round((100 - of(c.exported)) * 100) / 100
  return (
    <dl className={`ex-wf${className ? ` ${className}` : ''}`}>
      <Row kind="was" label="受眾裡的人" value={num(c.members)}>
        <Bar w={100} />
      </Row>
      <Row kind="sup" label="被封鎖的，不放" value={`−${num(c.suppressed)}`}>
        <Bar end w={of(c.suppressed)} />
      </Row>
      {columns && (
        <>
          <Row kind="noid" label={noIdentifierText(columns)} value={`−${num(c.no_identifier)}`}>
            <Bar end w={of(c.no_identifier)} r={of(c.suppressed)} />
          </Row>
          <div className="in">
            <dt>
              放進名單{consent}
            </dt>
            <dd>{num(c.exported)}</dd>
            <span className="bar" aria-hidden="true">
              {c.exported > 0 && <i style={{ '--w': percent(c.exported, c.members) } as CSSProperties} />}
              {c.consent_unknown > 0 && (
                <i className="unk" style={{ '--w': percent(c.consent_unknown, c.members), '--r': `${rest}%` } as CSSProperties} />
              )}
            </span>
          </div>
        </>
      )}
      {children}
    </dl>
  )
}
