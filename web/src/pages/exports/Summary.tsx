// 名單人數：現在會給幾人，旁邊從受眾一路減下來（設計稿 ed-ready、ed-counts、ed-expired）
import type { CSSProperties, ReactNode } from 'react'
import type { ApiError } from '../../api/client'
import type { ExportList } from '../../api/types'
import { noIdentifierText, nowCount, num, percent, shortDay } from './model'
import { ReqId } from './ReqId'

function Bar({ w, r, end }: { w: number; r?: number; end?: boolean }) {
  return (
    <span className={`bar${end ? ' end' : ''}`} aria-hidden="true">
      {w > 0 && <i style={{ '--w': `${w}%`, ...(r === undefined ? {} : { '--r': `${r}%` }) } as CSSProperties} />}
    </span>
  )
}

function Row({ kind, label, value, children }: { kind: string; label: ReactNode; value: ReactNode; children?: ReactNode }) {
  return (
    <div className={kind}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {children}
    </div>
  )
}

function Waterfall({ e, suppressedSince }: { e: ExportList; suppressedSince: number | null }) {
  const c = e.counts!
  const gone = e.status === 'EXPIRED'
  const of = (n: number) => parseFloat(percent(n, c.members))
  const rest = Math.round((100 - of(c.exported)) * 100) / 100
  const now = nowCount(e, suppressedSince)
  let consent: ReactNode = null
  if (c.exported === 0) consent = <small>沒有人</small>
  else if (c.consent_unknown > 0) {
    consent = (
      <small>
        <span className="ex-unk" aria-hidden="true" />
        {c.consent_unknown === c.exported ? (
          <>
            全部都不知道有沒有<span className="nw">同意收行銷訊息</span>：可能沒有指定退訂欄位，或這些人都還沒有填
          </>
        ) : (
          <>
            其中 {num(c.consent_unknown)} 人不知道有沒有<span className="nw">同意收行銷訊息</span>，
            <span className="nw">照樣放進去</span>
          </>
        )}
      </small>
    )
  }
  return (
    <dl className="ex-wf wide">
      <Row kind="was" label="受眾裡的人" value={num(c.members)}>
        <Bar w={100} />
      </Row>
      <Row kind="sup" label="被封鎖的，不放" value={`−${num(c.suppressed)}`}>
        <Bar end w={of(c.suppressed)} />
      </Row>
      <Row kind="noid" label={noIdentifierText(e.columns)} value={`−${num(c.no_identifier)}`}>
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
      {!gone && (
        <Row
          kind="since"
          label={suppressedSince === 0 ? '名單做好之後才被封鎖的' : '名單做好之後才被封鎖的，也拿掉'}
          value={
            suppressedSince === null ? <span className="ex-gap">暫時算不出來</span> : suppressedSince === 0 ? '0' : `−${num(suppressedSince)}`
          }
        >
          {!!suppressedSince && <Bar end w={of(suppressedSince)} r={rest} />}
        </Row>
      )}
      {!gone && !!suppressedSince && now !== null && (
        <Row kind="now" label="現在會給" value={num(now)}>
          <Bar w={of(now)} />
        </Row>
      )}
    </dl>
  )
}

export function Summary({
  e,
  suppressedSince,
  onRecount,
  recounting,
  locked,
  recountFailed,
}: {
  e: ExportList
  suppressedSince: number | null
  onRecount: () => void
  recounting: boolean
  locked: boolean
  recountFailed: ApiError | null
}) {
  const c = e.counts
  if (!c) return null
  const gone = e.status === 'EXPIRED'
  const now = nowCount(e, suppressedSince)
  let text: ReactNode
  if (gone) {
    text = e.purged_at
      ? `名單內容已經在 ${shortDay(e.purged_at)} 刪除，不能再下載，出件區也讀不到。`
      : '名單內容已經讀不到，正在刪除，不能再下載，出件區也讀不到。'
  } else if (c.exported === 0) text = '名單是空的，CSV 只會有欄名那一列。每一步少了誰都列在這裡。'
  else if (suppressedSince === null) {
    text = (
      <>
        <span className="ex-gap">可能會再少幾人</span> 做好之後有誰被封鎖，現在暫時算不出來。下載和出件區還是會拿掉他們。
      </>
    )
  } else if (suppressedSince === 0) text = '放進名單的人現在都還在。'
  else {
    text = `放進名單 ${num(c.exported)} 人，做好之後又有 ${num(suppressedSince)} 人被封鎖。下載和出件區都不會給這 ${num(suppressedSince)} 人；解除封鎖後會再出現。`
  }
  return (
    <section className={`ex-top${gone ? ' gone' : ''}`} aria-label="名單人數">
      <div className="ex-now">
        <h2>{gone ? '當時放進名單' : now === null ? '放進名單' : '現在會給'}</h2>
        <p className="ex-big">
          <strong>{num(gone || now === null ? c.exported : now)}</strong>
          <span>人</span>
        </p>
        <p>{text}</p>
        {!gone && suppressedSince === null && (
          <button
            type="button"
            className={`btn link sm${recounting ? ' btn-busy' : ''}`}
            aria-disabled={locked || undefined}
            aria-busy={recounting || undefined}
            onClick={onRecount}
          >
            {recounting ? '重新計算中…' : '再算一次'}
          </button>
        )}
        {recountFailed && (
          <p role="alert">
            沒有更新到，這裡是先前讀到的內容。
            <ReqId error={recountFailed} />
          </p>
        )}
      </div>
      <div>
        <Waterfall e={e} suppressedSince={suppressedSince} />
      </div>
    </section>
  )
}
