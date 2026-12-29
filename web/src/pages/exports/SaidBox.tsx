// 那一句（定案 2.2、2.3）的樣子：對話框與頁面用同一個
import type { ReactNode } from 'react'
import { REMIND, type Paragraph, type Said } from './create'
import { ReqId } from './ReqId'

export function SaidBox({ said, where, children }: { said: Said; where: 'dialog' | 'page'; children?: ReactNode }) {
  return (
    <div
      className={`msg ${said.tone} ex-info${where === 'dialog' ? ' dlg-msg' : ''}`}
      role={said.tone === 'info' ? 'status' : 'alert'}
    >
      <p>
        <b>{said.lead}</b>
        {said.rest}
        <ReqId error={said.error} />
      </p>
      {said.remind && <p>{REMIND}</p>}
      {children}
    </div>
  )
}

/** 頁面上方那一塊：欄位、換版各一段 */
export function TopBox({ paragraphs }: { paragraphs: Paragraph[] }) {
  return (
    <div className="msg warn ex-info" role="alert">
      {paragraphs.map((p, i) => (
        <p key={i}>
          {p.lead && <b>{p.lead}</b>}
          {p.parts.map((part, at) =>
            typeof part === 'string' ? (
              part
            ) : (
              <span key={at} className="nw">
                {part[0]}
              </span>
            ),
          )}
          <ReqId error={p.error} />
        </p>
      ))}
    </div>
  )
}
