// 確認事件並啟用：事件與填了名稱的屬性一次送出；部分失敗留在對話框標出那幾列
import { Fragment, useId, useState } from 'react'
import { ApiError, updateEventDefinition, updateField } from '../../api/client'
import type { DataType, EventDefinition, FieldDefinition, Sensitivity } from '../../api/types'
import { LucideIcon } from '../../components/LucideIcon'
import { Dialog } from '../review/Dialog'
import { Code } from './Code'
import { DialogActions } from './DialogActions'
import { FieldError } from './FieldError'
import { OptionsInput, SensitivityOptions, TextInput, TypeOptions } from './inputs'
import { eventTakenMessage, failureMessage, nameTakenMessage, optionsError, parseOptions, NAME_REQUIRED } from './model'
import { useSubmit } from './useSubmit'

interface Row {
  field: FieldDefinition
  name: string
  type: DataType
  sensitivity: Sensitivity
  options: string
  done: boolean
  nameError?: string | null
  optionsError?: string | null
}

export function ConfirmEventDialog({
  event,
  pending,
  hasProps,
  onClose,
  onSaved,
}: {
  event: EventDefinition
  /** 這個事件待確認的屬性 */
  pending: FieldDefinition[]
  hasProps: boolean
  /** changed = 已經有東西寫入成功，呼叫端要重抓 */
  onClose: (changed: boolean) => void
  onSaved: (name: string) => void
}) {
  const [name, setName] = useState(event.display_name ?? '')
  const [eventDone, setEventDone] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[]>(() =>
    pending.map((field) => ({
      field,
      name: field.display_name ?? '',
      type: field.data_type,
      sensitivity: field.sensitivity,
      options: field.allowed_values.join('\n'),
      done: false,
    })),
  )
  const { busy, submit } = useSubmit()
  const rowErrorId = useId()
  const patch = (i: number, p: Partial<Row>) => setRows((all) => all.map((r, at) => (at === i ? { ...r, ...p } : r)))

  function save() {
    const trimmed = name.trim()
    setNameError(trimmed ? null : NAME_REQUIRED)
    setFormError(null)
    const next: Row[] = rows.map((r) => ({
      ...r,
      nameError: null,
      optionsError: !r.done && r.name.trim() && r.type === 'ENUM' ? optionsError(parseOptions(r.options)) : null,
    }))
    setRows(next)
    if (!trimmed || next.some((r) => r.optionsError)) return

    let current = trimmed
    return submit(
      async () => {
        if (!eventDone) {
          await updateEventDefinition(event.event_name, { display_name: trimmed, status: 'ACTIVE' })
          setEventDone(true)
        }
        let failed = false
        for (const [i, r] of next.entries()) {
          current = r.name.trim()
          if (r.done || !current) continue
          try {
            await updateField(r.field.field_id, {
              status: 'ACTIVE',
              display_name: current,
              data_type: r.type,
              sensitivity: r.sensitivity,
              allowed_values: r.type === 'ENUM' ? parseOptions(r.options) : [],
            })
            patch(i, { done: true })
          } catch (e) {
            if (e instanceof ApiError && e.status === 401) throw e
            failed = true
            const taken = e instanceof ApiError && e.code === 'DISPLAY_NAME_TAKEN'
            patch(i, { nameError: taken ? nameTakenMessage('屬性', current) : failureMessage(e) })
          }
        }
        if (!failed) onSaved(trimmed)
      },
      (e) => {
        if (e instanceof ApiError && e.code === 'DISPLAY_NAME_TAKEN') setNameError(eventTakenMessage(trimmed))
        else setFormError(failureMessage(e))
      },
    )
  }

  return (
    <Dialog title="確認事件並啟用" onClose={() => onClose(eventDone)} onEnter={() => !busy && save()}>
      <p className={rows.length ? 'fm-wide' : undefined}>
        <span className="fm-code">
          <Code value={event.event_name} />
        </span>
      </p>
      {event.status === 'DISABLED' && <p>這個事件之前選了「不使用」，還沒取過名稱。填好名稱才能啟用。</p>}
      <TextInput
        label="顯示名稱"
        hint={name.trim() ? `選單和白話句都會寫「${name.trim()}」` : '選單和白話句都會用這個名字'}
        placeholder="例：申請退貨"
        maxLength={50}
        disabled={eventDone}
        value={name}
        onChange={(v) => {
          setName(v)
          setNameError(null)
        }}
        error={nameError}
      />
      {rows.length > 0 ? (
        <div className="scroll">
          <table className="stack">
            <caption className="muted">
              這個事件帶的屬性。先不填名稱的不會出現在選單裡，之後可以到這個事件的「屬性」補。
            </caption>
            <thead>
              <tr>
                <th scope="col">代碼</th>
                <th scope="col">顯示名稱</th>
                <th scope="col">型別</th>
                <th scope="col">敏感等級</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const key = r.field.key
                const errId = `${rowErrorId}-${r.field.field_id}`
                return (
                  <Fragment key={r.field.field_id}>
                    <tr>
                      <td data-label="代碼">
                        <span className="fm-code">
                          <Code value={key} />
                        </span>
                        {r.done && (
                          <span className="fm-done">
                            <LucideIcon name="check" />
                            <span className="sr">已啟用</span>
                          </span>
                        )}
                      </td>
                      <td data-label="顯示名稱">
                        <input
                          type="text"
                          aria-label={`${key} 的顯示名稱`}
                          aria-invalid={r.nameError ? true : undefined}
                          aria-describedby={r.nameError ? errId : undefined}
                          maxLength={50}
                          disabled={r.done}
                          value={r.name}
                          onChange={(e) => patch(i, { name: e.target.value, nameError: null })}
                        />
                        <FieldError id={errId} message={r.nameError} />
                      </td>
                      <td data-label="型別">
                        <select
                          aria-label={`${key} 的型別`}
                          disabled={r.done}
                          value={r.type}
                          onChange={(e) => patch(i, { type: e.target.value as DataType })}
                        >
                          <TypeOptions />
                        </select>
                      </td>
                      <td data-label="敏感等級">
                        <select
                          aria-label={`${key} 的敏感等級`}
                          disabled={r.done}
                          value={r.sensitivity}
                          onChange={(e) => patch(i, { sensitivity: e.target.value as Sensitivity })}
                        >
                          <SensitivityOptions />
                        </select>
                      </td>
                    </tr>
                    {r.type === 'ENUM' && (
                      <tr className="fm-optrow">
                        <td colSpan={4}>
                          <OptionsInput
                            label={`「${r.name.trim() || key}」的選項`}
                            hint="一行一個，最多 100 個。要跟資料裡的寫法完全一樣"
                            disabled={r.done}
                            value={r.options}
                            onChange={(v) => patch(i, { options: v, optionsError: null })}
                            error={r.optionsError}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        !hasProps && <p className="muted">這個事件還沒有屬性。</p>
      )}
      <FieldError message={formError} />
      <DialogActions label="啟用事件" busy={busy} onClose={() => onClose(eventDone)} onConfirm={save} />
    </Dialog>
  )
}
