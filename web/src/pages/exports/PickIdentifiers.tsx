// 用什麼聯絡他們（設計稿 en-*）
import type { RefObject } from 'react'
import type { ExportCounts, IdentifierType } from '../../api/types'
import { IDENTIFIER_HEADERS, IDENTIFIER_TYPES } from './create'
import { num, percent } from './model'

export function PickIdentifiers({
  picked,
  counts,
  computing,
  missing,
  locked,
  first,
  onToggle,
}: {
  picked: ReadonlySet<IdentifierType>
  /** 最近一次算好的人數；跟勾了什麼無關 */
  counts: ExportCounts | undefined
  computing: boolean
  /** 沒勾就按了匯出 */
  missing: boolean
  locked: boolean
  /** 第一個勾選框 */
  first: RefObject<HTMLInputElement | null>
  onToggle: (type: IdentifierType) => void
}) {
  return (
    <fieldset className="ex-pick ex-ids" aria-invalid={missing || undefined} aria-describedby={missing ? 'ex-ids-err' : undefined}>
      <legend>用什麼聯絡他們</legend>
      <p className="muted">勾好幾種也可以：有其中一種就放進名單，沒有的那一格留空。人數不含被封鎖的人。</p>
      <div className="ex-box">
        {IDENTIFIER_TYPES.map((type, i) => {
          const found = counts?.identifiers.find((x) => x.type === type)
          const all = counts ? counts.members - counts.suppressed : 0
          return (
            <label className="ex-row" key={type}>
              <input
                type="checkbox"
                ref={i === 0 ? first : undefined}
                checked={picked.has(type)}
                disabled={locked}
                onChange={() => onToggle(type)}
              />
              <b>
                {IDENTIFIER_HEADERS[type]}
                <small className="ex-pii">個資</small>
              </b>
              <span className="cov" aria-hidden="true">
                <i style={{ width: percent(found?.people ?? 0, all) }} />
              </span>
              {found ? (
                <span className={`cnt${found.people === 0 ? ' zero' : ''}`}>{found.people === 0 ? '沒有人有' : `${num(found.people)} 人有`}</span>
              ) : computing ? (
                <span className="skel" />
              ) : (
                <span className="cnt zero">沒有算出來</span>
              )}
              {!!found?.multiple && <small className="many">{num(found.multiple)} 人有兩個以上，只給最近加入的那一個</small>}
            </label>
          )
        })}
      </div>
      {missing && (
        <p className="err-text" id="ex-ids-err" role="alert">
          至少勾一種，對方才知道要聯絡誰。
        </p>
      )}
    </fieldset>
  )
}
