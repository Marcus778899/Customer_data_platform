// 移除指定：已封鎖的不會解除
import { useRef, useState } from 'react'
import { ApiError, listSuppressionRules, removeSuppressionRule } from '../../api/client'
import type { SuppressionRule } from '../../api/types'
import { num } from '../entry-holds/model'
import { Dialog } from '../review/Dialog'
import { DialogButton } from '../suppressions/DialogButton'
import { asApiError, isUnsure } from '../suppressions/model'
import { Note } from '../suppressions/Note'
import { RejectedNote } from '../suppressions/RejectedNote'
import { unsureLead } from '../suppressions/unsure'
import { useRefocus, useSending } from '../suppressions/useSending'

type View =
  /** checked = 按「查結果」回來，還在使用中 */
  | { kind: 'form'; checked?: boolean; rejected?: ApiError; earlier?: boolean }
  | { kind: 'unknown'; error: ApiError }
  | { kind: 'removed' }
  | { kind: 'gone'; unsure: boolean }
  | { kind: 'forbidden'; unsure: boolean }

export function RemoveRuleDialog({
  rule,
  onDone,
  onClose,
}: {
  rule: SuppressionRule
  onDone: (rule: SuppressionRule) => void
  onClose: (changed: boolean) => void
}) {
  const [view, setView] = useState<View>({ kind: 'form' })
  const attempted = useRef(false)
  const unsure = useRef(false)
  const { busy, sending, guarded } = useSending()
  const anchor = useRefocus(view.kind)
  const close = () => {
    if (!sending.current) onClose(attempted.current)
  }

  const submit = () =>
    guarded(async () => {
      attempted.current = true
      try {
        onDone(await removeSuppressionRule(rule.rule_id))
      } catch (e) {
        const error = asApiError(e)
        if (error.status === 401) return
        if (error.code === 'SUPPRESSION_RULE_REMOVED') setView({ kind: 'removed' })
        else if (error.status === 404) setView({ kind: 'gone', unsure: unsure.current })
        else if (error.code === 'FORBIDDEN') setView({ kind: 'forbidden', unsure: unsure.current })
        else if (isUnsure(error)) {
          unsure.current = true
          setView({ kind: 'unknown', error })
        } else setView({ kind: 'form', rejected: error, earlier: unsure.current })
      }
    })

  const check = () =>
    guarded(async () => {
      try {
        const now = await listSuppressionRules('ACTIVE')
        if (now.items.some((r) => r.rule_id === rule.rule_id)) return setView({ kind: 'form', checked: true })
        const removed = await listSuppressionRules('REMOVED')
        const found = removed.items.find((r) => r.rule_id === rule.rule_id)
        if (found) onDone(found)
        else setView({ kind: 'gone', unsure: unsure.current })
      } catch (e) {
        const error = asApiError(e)
        if (error.status !== 401) setView({ kind: 'unknown', error })
      }
    })

  const prefix = (view.kind === 'gone' || view.kind === 'forbidden') && view.unsure ? '' : '沒有移除，'
  const reread = (message: string) => (
    <>
      <Note tone="warn">
        <b>{message}</b>清單可能是舊的。
      </Note>
      <div className="dlg-actions">
        <DialogButton label="關閉並更新清單" autofocus onClick={close} />
      </div>
    </>
  )

  let content
  if (view.kind === 'removed') content = reread(`「${rule.display_name}」已經移除了。`)
  else if (view.kind === 'gone') content = reread(`${prefix}找不到這個退訂欄位。`)
  else if (view.kind === 'forbidden') {
    content = (
      <>
        <Note>
          <b>{prefix}你的角色已經不是管理員。</b>請其他管理員處理。
        </Note>
        <div className="dlg-actions">
          <DialogButton label="關閉" secondary autofocus onClick={close} />
        </div>
      </>
    )
  } else if (view.kind === 'unknown') {
    content = (
      <>
        <Note error={view.error}>
          <b>{unsureLead(view.error.status)}不確定有沒有移除。</b>先查現在的狀態。
        </Note>
        <div className="dlg-actions">
          <DialogButton label="取消" secondary off={busy} onClick={close} />
          <DialogButton label="查結果" busy={busy} onClick={() => void check()} />
        </div>
      </>
    )
  } else {
    content = (
      <>
        {view.checked && (
          <Note tone="info">
            <b>查過了，還沒看到剛才那次的結果。</b>「{rule.display_name}」現在還是退訂欄位，可以再按一次。
          </Note>
        )}
        {view.rejected && <RejectedNote error={view.rejected} earlier={!!view.earlier} verb="移除" />}
        <ul className="dlg-list">
          <li>之後資料變成退訂，不會再自動封鎖。</li>
          <li>
            <b>已經封鎖的 {num(rule.active_count)} 人不會解除。</b>要讓他們恢復，移除後再按「整批解除」。
          </li>
          <li>要改成別的值，也是先移除再重新指定；重新指定時，現在符合的人會全部再封鎖一次。</li>
        </ul>
        <div className="dlg-actions">
          <DialogButton label="取消" secondary off={busy} onClick={close} />
          <DialogButton label={busy ? '移除中…' : '移除指定'} busy={busy} onClick={() => void submit()} />
        </div>
      </>
    )
  }

  return (
    <Dialog title={`移除退訂欄位「${rule.display_name}」？`} onClose={close}>
      <div className="hold-dlg" ref={anchor}>
        {content}
      </div>
    </Dialog>
  )
}
