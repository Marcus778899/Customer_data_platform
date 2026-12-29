import type { KeyboardEvent, ReactNode } from 'react'
import type { Delivery, EnrollmentDetail, JourneyVersion, TraceEntry } from '../../api/types'
import { CodeText, KeyValues } from '../../components/KeyValues'
import { CopyButton } from '../../components/ui'
import { formatLocal, utcOffsetLabel } from '../../format'
import { cancelWhy, deliveryStatusText, localizeIsoInText, messageTypeText, skipReasonText } from '../../plain'
import { audienceOf, membershipsOf } from './model'

const both = (iso: string) => `${formatLocal(iso, true)}（UTC ${iso}）`

/** 原生 summary 的 Enter 啟動在部分環境（含 jsdom）不會觸發；自行切換並阻止預設，避免瀏覽器重複切換 */
function toggleOnEnter(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Enter') return
  const box = e.currentTarget.parentElement
  if (box instanceof HTMLDetailsElement) {
    e.preventDefault()
    box.open = !box.open
  }
}

function Row({ k, children, className }: { k: string; children: ReactNode; className?: string }) {
  return (
    <>
      <dt>{k}</dt>
      <dd className={className}>{children}</dd>
    </>
  )
}

const resultText = (x: Delivery) => `${deliveryStatusText(x.status)}（${x.status}）`
const cancelReasonText = (x: Delivery) =>
  x.cancel_reason ? `${cancelWhy(x.cancel_reason) || '未知'}（${x.cancel_reason}）` : '未記錄（v0.3.0 前的紀錄）'

const audienceText = (def: JourneyVersion | null, segmentId: unknown) => {
  const a = audienceOf(def, segmentId)
  return a ? `${a.name}（第 ${a.version} 版）` : '指定的受眾'
}

/** 判斷值裡的受眾 ID 換成名稱（D-080：畫面不出現受眾 ID） */
function evaluatedOf(s: TraceEntry, def: JourneyVersion | null): Record<string, unknown> {
  const out = { ...s.evaluated }
  if ('segment_id' in out) {
    out.segment_id = audienceText(def, out.segment_id)
  }
  const used = membershipsOf(s)
  if (used.length) out.segment_memberships = Object.fromEntries(used.map(([id, member], i) => [audienceOf(def, id)?.name ?? `指定的受眾 ${i + 1}`, member]))
  return out
}

/** 進階資訊：ID、技術名稱、UTC 原值、判斷值、系統原因文字、觸發事件（預設收合） */
export function Advanced({ d, def = null }: { d: EnrollmentDetail; def?: JourneyVersion | null }) {
  const masked = new Set(d.masked_paths)
  const t = d.trigger_snapshot
  const wc = d.wake_condition
  const byAudience = t.source_type === 'AUDIENCE'
  const entry = byAudience ? d.trace.find((s) => s.node_type === 'AudienceSourceNode') : undefined
  return (
    <details className="card adv">
      <summary onKeyDown={toggleOnEnter}>進階資訊（給技術人員排查問題用）</summary>
      <p className="muted">一般使用不需要看這一區。時間以你的瀏覽器時區（{utcOffsetLabel()}）顯示，括號內為 UTC 原值。</p>
      <dl className="kv">
        <Row k="進度編號">
          <span className="mono">{d.enrollment_id}</span> <CopyButton text={d.enrollment_id} label="複製進度編號" />
        </Row>
        <Row k="客戶 ID">
          <span className="mono">{d.profile_id}</span>
        </Row>
        <Row k="旅程">
          {d.journey_name}（第 {d.journey_version} 版）<span className="mono"> · {d.journey_id}</span>
        </Row>
        <Row k="加入時間">{both(d.enrolled_at)}</Row>
        {wc?.wake_at && <Row k="預計繼續時間">{both(wc.wake_at)}</Row>}
        {wc?.timeout_at && <Row k="逾時時間">{both(wc.timeout_at)}</Row>}
        {d.terminated_at && <Row k="結束時間">{both(d.terminated_at)}</Row>}
        {d.termination_reason && <Row k="結束原因（系統文字）">{localizeIsoInText(d.termination_reason)}</Row>}
        <Row k="目前步驟的技術名稱">
          <span className="mono">
            {d.current_node_type} · {d.current_node_id}
          </span>
        </Row>
        <Row k="資料更新時間（as_of）">{both(d.as_of)}</Row>
      </dl>
      {masked.size > 0 && (
        <>
          <h4>已遮罩的欄位（遮罩值無法解除，也不提供複製）</h4>
          <ul className="mono">
            {[...masked].map((p) => (
              <li key={p} className="path">
                <CodeText code={p} />
              </li>
            ))}
          </ul>
        </>
      )}
      <h4>每一步的技術細節</h4>
      {d.trace.map((s, i) => {
        const evaluated = evaluatedOf(s, def)
        const delivery = s.node_type === 'SendMessageNode' ? d.delivery_history.find((x) => x.trace_seq === s.seq) : undefined
        const isSend = s.node_type === 'SendMessageNode'
        const str = (v: unknown) => (typeof v === 'string' ? v : null)
        const skipReason = isSend ? (delivery?.skip_reason ?? str(s.evaluated.skip_reason)) : null
        const type = isSend ? (delivery?.message_type ?? str(s.evaluated.message_type)) : null
        return (
        <div key={s.seq} className="tech-step">
          <p>
            <strong>
              {s.seq}.{' '}
              <span className="mono">
                {s.node_type} · {s.node_id}
              </span>
            </strong>
          </p>
          <dl className="kv">
            <Row k="進入時間">{both(s.entered_at)}</Row>
            <Row k="離開時間">{s.exited_at ? both(s.exited_at) : '尚未離開'}</Row>
            <Row k="出口">
              <span className="mono">{s.out_port ?? '—'}</span>
            </Row>
            <Row k="系統原因文字">{localizeIsoInText(s.decision_reason)}</Row>
            {delivery && (
              <Row k="發送結果" className={delivery.status === 'CANCELLED' ? 'cancel-row' : undefined}>
                {resultText(delivery)}
              </Row>
            )}
            {skipReason && (
              <Row k="未發送的原因">
                {skipReasonText(skipReason)}（{skipReason}）
              </Row>
            )}
            {type && (
              <Row k="訊息類型">
                {messageTypeText(type)}（{type}）
              </Row>
            )}
            {delivery?.status === 'CANCELLED' && (
              <>
                <Row k="取消原因" className="cancel-row">
                  {cancelReasonText(delivery)}
                </Row>
                <Row k="取消時間">{both(delivery.attempted_at)}</Row>
              </>
            )}
          </dl>
          {Object.keys(evaluated).length > 0 && (
            <details>
              <summary>判斷時取得的值（{Object.keys(evaluated).length}）</summary>
              <KeyValues data={evaluated} basePath={`trace[${i}].evaluated`} masked={masked} />
            </details>
          )}
        </div>
        )
      })}
      <h4>觸發事件</h4>
      <dl className="kv">
        <Row k="事件">{byAudience ? '進入受眾' : `${t.event_name}（${both(t.occurred_at)}）`}</Row>
        {byAudience && <Row k="檢查時間">{both(t.occurred_at)}</Row>}
        {entry && <Row k="受眾">{audienceText(def, entry.evaluated.segment_id)}</Row>}
        <Row k="事件 ID">
          <span className="mono">{t.event_id}</span>
        </Row>
        <Row k={byAudience ? '觸發來源' : '來源類型'}>{byAudience ? '受眾' : <span className="mono">{t.source_type}</span>}</Row>
      </dl>
      {!(byAudience && Object.keys(t.properties).length === 0) && (
        <>
          <h4>事件屬性</h4>
          {Object.keys(t.properties).length > 0 ? (
            <KeyValues data={t.properties} basePath="trigger_snapshot.properties" masked={masked} />
          ) : (
            <p className="muted">此事件沒有屬性。</p>
          )}
        </>
      )}
      <h4>客戶屬性快照</h4>
      {Object.keys(t.profile_snapshot).length > 0 ? (
        <KeyValues data={t.profile_snapshot} basePath="trigger_snapshot.profile_snapshot" masked={masked} />
      ) : (
        <p className="muted">此版本未記錄客戶屬性快照。</p>
      )}
      {Object.keys(d.variables).length > 0 && (
        <>
          <h4>旅程變數</h4>
          <KeyValues data={d.variables} basePath="variables" masked={masked} />
        </>
      )}
    </details>
  )
}
