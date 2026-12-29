// 整批解除（設計稿 lb-*）：原因＋重打筆數。沒有回應時先查這一批還剩多少。
import { useId, useRef, useState, type ReactNode } from 'react'
import {
  ApiError,
  liftSuppressionImport,
  liftSuppressionRule,
  listSuppressionImports,
  listSuppressionRules,
  listSuppressions,
} from '../../api/client'
import { Dialog } from '../review/Dialog'
import { countMatches, num } from '../entry-holds/model'
import { DialogButton } from './DialogButton'
import { asApiError, isUnsure } from './model'
import { Note } from './Note'
import { ReasonField } from './ReasonField'
import { RejectedNote } from './RejectedNote'
import { unsureLead, unsureLifts } from './unsure'
import { useRefocus, useSending } from './useSending'

export interface Batch {
  kind: 'import' | 'rule'
  id: string
  /** 提示裡怎麼叫這一批 */
  name: string
  count: number
}

type View =
  /** checked = 按「查結果」回來，這一批還有沒解除的 */
  | { kind: 'form'; checked?: boolean; rejected?: ApiError; earlier?: boolean }
  | { kind: 'unknown'; error: ApiError }
  /** 已經沒有可解除的 */
  | { kind: 'empty' }
  | { kind: 'gone' }
  | { kind: 'ruleActive' }
  | { kind: 'forbidden' }

/** 這一批現在還有幾筆；null = 查不出幾筆（清單裡找不到） */
async function remaining(batch: Batch): Promise<number | null> {
  const key = batch.kind === 'import' ? { import_id: batch.id } : { rule_id: batch.id }
  const some = await listSuppressions({ ...key, limit: 1 })
  if (some.items.length === 0) return 0
  if (batch.kind === 'rule') {
    const rules = await listSuppressionRules('REMOVED')
    return rules.items.find((r) => r.rule_id === batch.id)?.active_count ?? null
  }
  let cursor: string | undefined
  do {
    const page = await listSuppressionImports({ cursor, limit: 100 })
    const found = page.items.find((i) => i.import_id === batch.id)
    if (found) return found.active_count
    cursor = page.next_cursor ?? undefined
  } while (cursor)
  return null
}

export function BatchDialog({
  batch,
  heading,
  summary,
  points,
  onDone,
  onClose,
}: {
  batch: Batch
  heading: string
  /** hold-sum 右邊那段 */
  summary: ReactNode
  points: ReactNode
  onDone: (lifted: number) => void
  onClose: (changed: boolean) => void
}) {
  const [count, setCount] = useState(batch.count)
  const [view, setView] = useState<View>({ kind: 'form' })
  const [reason, setReason] = useState('')
  const [typed, setTyped] = useState('')
  const attempted = useRef(false)
  const { busy, sending, guarded } = useSending()
  const anchor = useRefocus(view.kind)
  const inputId = useId()
  const unit = batch.kind === 'import' ? '筆' : '人'
  const noun = batch.kind === 'import' ? '筆數' : '人數'
  const key = `${batch.kind}:${batch.id}`
  const unsure = unsureLifts.has(key)
  const ready = reason.trim() !== '' && countMatches(typed, count)
  const close = () => {
    if (!sending.current) onClose(attempted.current)
  }

  const submit = () =>
    guarded(async () => {
      attempted.current = true
      const already = unsureLifts.has(key)
      unsureLifts.add(key)
      try {
        const lift = batch.kind === 'import' ? liftSuppressionImport : liftSuppressionRule
        const res = await lift(batch.id, reason.trim())
        unsureLifts.delete(key)
        onDone(res.lifted_count)
      } catch (e) {
        const error = asApiError(e)
        if (!isUnsure(error) && !already) unsureLifts.delete(key)
        if (error.status === 401) return
        if (error.code === 'SUPPRESSION_LIFTED') setView({ kind: 'empty' })
        else if (error.code === 'SUPPRESSION_RULE_ACTIVE') setView({ kind: 'ruleActive' })
        else if (error.status === 404) setView({ kind: 'gone' })
        else if (error.code === 'FORBIDDEN') setView({ kind: 'forbidden' })
        else if (isUnsure(error)) setView({ kind: 'unknown', error })
        else setView({ kind: 'form', rejected: error, earlier: already })
      }
    })

  const check = () =>
    guarded(async () => {
      try {
        const left = await remaining(batch)
        if (left === 0) return setView({ kind: 'empty' })
        if (left === null) return
        if (left !== count) setTyped('')
        setCount(left)
        setView({ kind: 'form', checked: true })
      } catch (e) {
        const error = asApiError(e)
        if (error.status !== 401) setView({ kind: 'unknown', error })
      }
    })

  const reasonField = <ReasonField label="解除原因（必填，每一筆都會記下）" value={reason} readOnly={busy} onChange={setReason} />
  const cancel = <DialogButton label="取消" secondary off={busy} onClick={close} />
  const only = (label: string, secondary = false) => (
    <div className="dlg-actions">
      <DialogButton label={label} secondary={secondary} autofocus onClick={close} />
    </div>
  )
  const stop = (message: ReactNode, tone: 'error' | 'warn' = 'error') => (
    <>
      <Note tone={tone}>{message}</Note>
      {only('關閉並更新清單')}
    </>
  )

  let content
  if (view.kind === 'empty') {
    content = stop(
      <>
        <b>這一批已經全部解除了。</b>
        {/* 自己那次結果不明時，可能就是那一次做成的 */}
        {unsure ? '' : '可能剛被其他管理員解除。'}
      </>,
      'warn',
    )
  } else if (view.kind === 'gone') {
    content = stop(
      <>
        <b>{batch.kind === 'import' ? '找不到這次上傳。' : '找不到這個退訂欄位。'}</b>清單可能是舊的。
      </>,
    )
  } else if (view.kind === 'ruleActive') {
    content = stop(
      <>
        <b>
          {unsure ? '' : '沒有解除，'}「{batch.name}」還是退訂欄位。
        </b>
        要先移除指定，才能整批解除。
      </>,
      'warn',
    )
  } else if (view.kind === 'forbidden') {
    content = (
      <>
        <Note>
          <b>{unsure ? '' : '沒有解除，'}你的角色已經不是管理員。</b>請其他管理員處理。
        </Note>
        {only('關閉', true)}
      </>
    )
  } else if (view.kind === 'unknown') {
    content = (
      <>
        <Note error={view.error}>
          <b>{unsureLead(view.error.status)}不確定有沒有解除。</b>先查這一批還剩幾筆，你填的原因會留著。
        </Note>
        {reasonField}
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="查結果" busy={busy} onClick={() => void check()} />
        </div>
      </>
    )
  } else {
    content = (
      <>
        {view.checked && (
          <Note tone="info">
            <b>查過了，還沒看到剛才那次的結果。</b>這一批現在還有<span className="nw">{`${num(count)} ${unit}`}</span>，可以再按一次。
          </Note>
        )}
        {view.rejected && <RejectedNote error={view.rejected} earlier={!!view.earlier} verb="解除" />}
        <div className="hold-sum">
          <div className="hold-cnt">
            <strong>
              {num(count)} <small>{unit}</small>
            </strong>
          </div>
          <p>{summary}</p>
        </div>
        <ul className="dlg-list">{points}</ul>
        {reasonField}
        <div className="field dlg-field hold-key">
          <label htmlFor={inputId}>
            輸入{noun} {num(count)} 以確認
          </label>
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            readOnly={busy}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <div className="dlg-actions">
          {cancel}
          <DialogButton
            label={busy ? '解除中…' : `解除 ${num(count)} ${unit}`}
            off={!ready}
            busy={busy}
            onClick={() => void submit()}
          />
        </div>
      </>
    )
  }

  return (
    <Dialog title={heading} onClose={close}>
      <div className="hold-dlg" ref={anchor}>
        {content}
      </div>
    </Dialog>
  )
}
