// 指定退訂欄位：選欄位、選值，右邊算出現在就會封鎖誰。人數跟著選擇即時算，沒有人數不能送。
import { useId, useMemo, useRef, useState } from 'react'
import { ApiError, createSuppressionRule, listFields, listSuppressionRules, previewSuppressionRule } from '../../api/client'
import type { FieldDefinition, SuppressionRule } from '../../api/types'
import { navigate } from '../../router'
import { useFetch } from '../../useFetch'
import { Dialog } from '../review/Dialog'
import { DialogButton } from '../suppressions/DialogButton'
import { asApiError, isUnsure } from '../suppressions/model'
import { Note } from '../suppressions/Note'
import { RejectedNote } from '../suppressions/RejectedNote'
import { unsureLead } from '../suppressions/unsure'
import { useRefocus, useSending } from '../suppressions/useSending'
import { RuleForm, type Choice } from './RuleForm'
import { RulePreviewPanel } from './RulePreviewPanel'
import { RuleSentence } from './ruleText'

type View =
  /** checkedField = 按「查結果」回來，那個欄位還不是退訂欄位 */
  | { kind: 'form'; checkedField?: string; rejected?: ApiError }
  | { kind: 'unknown'; error: ApiError }
  | { kind: 'exists'; unsure: boolean; otherValues?: boolean }
  | { kind: 'gone'; unsure: boolean }
  | { kind: 'forbidden'; unsure: boolean }

const loadFields = () => listFields({ scope: 'PROFILE' })
/** 不分順序與大小寫；null = 只要有填就算 */
export function sameValues(a: string[] | null, b: string[] | null) {
  if (!a || !b) return a === b
  const key = (v: string[]) => JSON.stringify(v.map((x) => x.toLowerCase()).sort())
  return key(a) === key(b)
}

const noChoice: Choice = { mode: null, bool: null, values: [] }

/** null = 還沒選好；values null = 只要有填就算 */
export function ruleValues(field: FieldDefinition | undefined, choice: Choice): { values: string[] | null } | null {
  if (!field) return null
  if (field.data_type === 'DATE' || field.data_type === 'DATETIME') return { values: null }
  if (field.data_type === 'BOOLEAN') return choice.bool ? { values: [choice.bool] } : null
  if (choice.mode === 'any') return { values: null }
  return choice.mode === 'values' && choice.values.length > 0 ? { values: choice.values } : null
}

export function SetRuleDialog({
  used,
  onDone,
  onClose,
}: {
  used: SuppressionRule[]
  onDone: (rule: SuppressionRule, previewed: number) => void
  onClose: (changed: boolean) => void
}) {
  const [view, setView] = useState<View>({ kind: 'form' })
  const [fieldId, setFieldId] = useState('')
  const [choice, setChoice] = useState<Choice>(noChoice)
  const attempted = useRef(false)
  const [hadUnsure, setHadUnsure] = useState(false)
  const { busy, sending, guarded } = useSending()
  const selectId = useId()
  const fields = useFetch(loadFields)
  const all = fields.data?.items ?? []
  const usedIds = new Set(used.map((r) => r.field_id))
  const eligible = all.filter((f) => f.status === 'ACTIVE' && f.data_type !== 'ARRAY' && !usedIds.has(f.field_id))
  const field = eligible.find((f) => f.field_id === fieldId)
  const chosen = ruleValues(field, choice)
  /* 用字串當預覽的依賴：值沒變就不重算；空字串 = 還沒選好 */
  const key = chosen ? `${JSON.stringify(chosen.values)}` : ''
  const load = useMemo(
    () => (fieldId && key ? () => previewSuppressionRule(fieldId, JSON.parse(key) as string[] | null) : null),
    [fieldId, key],
  )
  const preview = useFetch(load)
  const ready = load ? preview.data : undefined
  // 算人數被拒絕的原因跟送出時一樣，走同一套畫面
  const refused = load ? preview.error : undefined
  const shown: View =
    view.kind !== 'form' || !refused
      ? view
      : refused.code === 'SUPPRESSION_RULE_EXISTS'
        ? { kind: 'exists', unsure: hadUnsure }
        : refused.status === 404
          ? { kind: 'gone', unsure: hadUnsure }
          : refused.code === 'FORBIDDEN'
            ? { kind: 'forbidden', unsure: hadUnsure }
            : view
  const anchor = useRefocus(shown.kind)
  const close = () => {
    // 不是表單、也不是查結果，代表清單可能是舊的
    if (!sending.current) onClose(attempted.current || shown.kind === 'exists' || shown.kind === 'gone' || shown.kind === 'forbidden')
  }

  const submit = () =>
    guarded(async () => {
      if (!ready || !chosen) return
      attempted.current = true
      try {
        onDone(await createSuppressionRule(fieldId, chosen.values), ready.matched)
      } catch (e) {
        const error = asApiError(e)
        if (error.status === 401) return
        if (error.code === 'SUPPRESSION_RULE_EXISTS') setView({ kind: 'exists', unsure: hadUnsure })
        else if (error.status === 404) setView({ kind: 'gone', unsure: hadUnsure })
        else if (error.code === 'FORBIDDEN') setView({ kind: 'forbidden', unsure: hadUnsure })
        else if (isUnsure(error)) {
          setHadUnsure(true)
          setView({ kind: 'unknown', error })
        } else setView({ kind: 'form', rejected: error })
      }
    })

  const check = () =>
    guarded(async () => {
      try {
        const now = await listSuppressionRules('ACTIVE')
        const found = now.items.find((r) => r.field_id === fieldId)
        if (!found) setView({ kind: 'form', checkedField: fieldId })
        else if (chosen && sameValues(found.values, chosen.values)) onDone(found, ready?.matched ?? found.active_count)
        // 別人用不同的值指定了：生效的不是你選的
        else setView({ kind: 'exists', unsure: hadUnsure, otherValues: true })
      } catch (e) {
        const error = asApiError(e)
        if (error.status !== 401) setView({ kind: 'unknown', error })
      }
    })

  const prefix = 'unsure' in shown && shown.unsure ? '' : '沒有指定，'
  const reread = (message: string, tone: 'warn' | 'error', detail = '清單可能是舊的。') => (
    <>
      <Note tone={tone}>
        <b>{message}</b>
        {detail}
      </Note>
      <div className="dlg-actions">
        <DialogButton label="關閉並更新清單" autofocus onClick={close} />
      </div>
    </>
  )
  const cancel = <DialogButton label="取消" secondary off={busy} onClick={close} />

  let content
  if (shown.kind === 'exists') {
    content = reread(
      `${prefix}「${field?.display_name ?? '這個欄位'}」已經是退訂欄位了。`,
      'warn',
      shown.otherValues ? '指定的值跟你這次選的不一樣。' : undefined,
    )
  } else if (shown.kind === 'gone') content = reread(`${prefix}找不到這個欄位。`, 'error')
  else if (shown.kind === 'forbidden') {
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
  } else if (shown.kind === 'unknown') {
    content = (
      <>
        <Note error={shown.error}>
          <b>{unsureLead(shown.error.status)}不確定有沒有指定。</b>先查現在的狀態，你選的內容會留著。
        </Note>
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="查結果" busy={busy} onClick={() => void check()} />
        </div>
      </>
    )
  } else if (fields.error) {
    content = (
      <>
        <Note error={fields.error}>暫時無法載入欄位。</Note>
        <div className="dlg-actions">
          {cancel}
          <DialogButton label="重試" onClick={fields.reload} />
        </div>
      </>
    )
  } else if (fields.data && eligible.length === 0) {
    content = (
      <>
        <p>
          <b>現在沒有可以指定的客戶欄位。</b>
        </p>
        <p>先到「客戶欄位」啟用代表退訂的那一個。多選清單和已經指定的欄位不能用。</p>
        <div className="dlg-actions">
          {cancel}
          <DialogButton
            label="到客戶欄位"
            onClick={() => {
              onClose(false)
              navigate('/fields')
            }}
          />
        </div>
      </>
    )
  } else {
    const count = ready?.matched ?? 0
    return (
      <Dialog title="指定退訂欄位" onClose={close}>
        {shown.kind === 'form' && field && shown.checkedField === field.field_id && (
          <Note tone="info">
            <b>查過了，還沒看到剛才那次的結果。</b>「{field.display_name ?? field.key}」現在還不是退訂欄位，可以再按一次。
          </Note>
        )}
        {shown.kind === 'form' && shown.rejected && <RejectedNote error={shown.rejected} earlier={hadUnsure} verb="指定" />}
        <div className="sup-set">
          <div>
            <div className="field">
              <label htmlFor={selectId}>哪個欄位代表退訂</label>
              <select
                id={selectId}
                value={fieldId}
                disabled={busy}
                data-autofocus=""
                onChange={(e) => {
                  setFieldId(e.target.value)
                  setChoice(noChoice)
                }}
              >
                <option value="">請選擇</option>
                {eligible.map((f) => (
                  <option key={f.field_id} value={f.field_id}>
                    {f.display_name ?? f.key}
                  </option>
                ))}
                {all.some((f) => f.data_type === 'ARRAY' || usedIds.has(f.field_id)) && (
                  <optgroup label="不能當退訂欄位">
                    {all
                      .filter((f) => f.data_type === 'ARRAY' || usedIds.has(f.field_id))
                      .map((f) => (
                        <option key={f.field_id} value={f.field_id} disabled>
                          {f.display_name ?? f.key}（{usedIds.has(f.field_id) ? '已經指定' : '多選清單'}）
                        </option>
                      ))}
                  </optgroup>
                )}
              </select>
            </div>
            {field && <RuleForm key={field.field_id} field={field} choice={choice} disabled={busy} onChange={setChoice} />}
            {field && chosen && (
              <RuleSentence name={field.display_name ?? field.key} values={chosen.values} boolean={field.data_type === 'BOOLEAN'} />
            )}
            {field && (field.data_type === 'DATE' || field.data_type === 'DATETIME') && (
              <p className="hint">日期欄位只看有沒有填，不看是哪一天。</p>
            )}
            {ready && (
              <ul className="dlg-list">
                <li>之後資料從別的值變成退訂值，就自動封鎖。</li>
                <li>來源改回「沒退訂」不會自動解除，只有管理員能解除。</li>
              </ul>
            )}
          </div>
          <div>
            <RulePreviewPanel
              preview={ready}
              loading={load !== null && preview.loading}
              error={load ? preview.error : undefined}
              values={chosen?.values ?? null}
              boolean={field?.data_type === 'BOOLEAN'}
              onRetry={preview.reload}
            />
          </div>
        </div>
        <div className="dlg-actions" ref={anchor}>
          {cancel}
          <DialogButton
            label={busy ? '指定中…' : count > 0 ? `指定並封鎖 ${count.toLocaleString('en-US')} 人` : '指定退訂欄位'}
            off={!ready}
            busy={busy}
            onClick={() => void submit()}
          />
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title="指定退訂欄位" onClose={close}>
      <div className="hold-dlg" ref={anchor}>
        {content}
      </div>
    </Dialog>
  )
}
