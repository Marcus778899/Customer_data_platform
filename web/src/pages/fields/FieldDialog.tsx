// 欄位／事件屬性的對話框：新增、修改、確認啟用
import { useId, useState } from 'react'
import { ApiError, createField, listFields, updateField } from '../../api/client'
import type { DataType, FieldDefinition, FieldPatch, Sensitivity } from '../../api/types'
import { Dialog } from '../review/Dialog'
import { Code } from './Code'
import { DialogActions } from './DialogActions'
import { FieldError } from './FieldError'
import { OptionsInput, SensitivityRadios, TextInput, TypeSelect } from './inputs'
import {
  ALL_STATUSES,
  NAME_REQUIRED,
  codeError,
  existsMessage,
  failureMessage,
  inUseMessage,
  nameTakenMessage,
  optionsError,
  parseOptions,
} from './model'
import { useSubmit } from './useSubmit'

export type FieldDialogMode =
  | { mode: 'new'; scope: 'PROFILE' }
  | { mode: 'new'; scope: 'EVENT'; eventName: string; eventLabel: string }
  | { mode: 'edit' | 'confirm'; field: FieldDefinition }

interface Errors {
  code?: string | null
  name?: string | null
  type?: string | null
  options?: string | null
  form?: string | null
}

const OPTIONS_HINT = '一行一個，最多 100 個。要跟資料裡的寫法完全一樣，選單會照這裡的順序列出'

export function FieldDialog({
  target,
  onClose,
  onSaved,
}: {
  target: FieldDialogMode
  onClose: () => void
  /** 帶啟用成功的名稱（確認啟用時），給提示條用 */
  onSaved: (enabled?: string) => void
}) {
  const field = target.mode === 'new' ? null : target.field
  const scope = target.mode === 'new' ? target.scope : target.field.scope
  const eventName = target.mode === 'new' ? (target.scope === 'EVENT' ? target.eventName : null) : target.field.event_name
  const kind = scope === 'EVENT' ? '屬性' : '欄位'
  const [code, setCode] = useState('')
  const [name, setName] = useState(field?.display_name ?? '')
  const [type, setType] = useState<DataType>(field?.data_type ?? 'STRING')
  const [sensitivity, setSensitivity] = useState<Sensitivity>(field?.sensitivity ?? 'PII')
  const [options, setOptions] = useState(field?.allowed_values.join('\n') ?? '')
  const [description, setDescription] = useState(field?.description ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const { busy, submit } = useSubmit()
  const typeErrorId = useId()
  /** 改了哪一格，哪一格的紅字就消失；整張表單的錯誤留到下一次送出 */
  const edit = <T,>(key: Exclude<keyof Errors, 'form'>, set: (v: T) => void) => (value: T) => {
    set(value)
    setErrors((e) => ({ ...e, [key]: null }))
  }

  function save() {
    const trimmed = name.trim()
    const values = type === 'ENUM' ? parseOptions(options) : []
    const found: Errors = {
      code: target.mode === 'new' ? codeError(code) : null,
      name: trimmed ? null : NAME_REQUIRED,
      options: type === 'ENUM' ? optionsError(values) : null,
    }
    setErrors(found)
    if (found.code || found.name || found.options) return

    return submit(
      async () => {
        if (target.mode === 'new') {
          await createField({
            scope,
            ...(eventName ? { event_name: eventName } : {}),
            key: code,
            display_name: trimmed,
            data_type: type,
            sensitivity,
            ...(type === 'ENUM' ? { allowed_values: values } : {}),
          })
          onSaved()
          return
        }
        const body: FieldPatch = {
          display_name: trimmed,
          data_type: type,
          sensitivity,
          allowed_values: values,
          description: description.trim() || null,
          ...(target.mode === 'confirm' ? { status: 'ACTIVE' } : {}),
        }
        await updateField(target.field.field_id, body)
        onSaved(target.mode === 'confirm' ? trimmed : undefined)
      },
      async (e) => {
        const reason = e instanceof ApiError ? e.code : null
        if (reason === 'DISPLAY_NAME_TAKEN') setErrors({ name: nameTakenMessage(kind, trimmed) })
        else if (reason === 'FIELD_IN_USE') setErrors({ type: inUseMessage((e as ApiError).detail) })
        else if (reason === 'DEFINITION_EXISTS') {
          // 重抓一次找出那一筆的狀態（可能是別人剛建的）
          const list = await listFields({ scope, event_name: eventName ?? undefined, status: [...ALL_STATUSES] }).catch(
            () => null,
          )
          setErrors({ code: existsMessage(list?.items.find((f) => f.key === code)) })
        } else setErrors({ form: failureMessage(e) })
      },
    )
  }

  const title =
    target.mode === 'new'
      ? target.scope === 'EVENT'
        ? `新增「${target.eventLabel}」的屬性`
        : '新增欄位'
      : target.mode === 'edit'
        ? `修改「${target.field.display_name ?? target.field.key}」`
        : '確認欄位並啟用'
  const action =
    errors.form && target.mode === 'edit'
      ? '重試儲存'
      : errors.form
        ? '重試'
        : target.mode === 'new'
          ? '新增並啟用'
          : target.mode === 'edit'
            ? '儲存'
            : '啟用欄位'

  return (
    <Dialog title={title} onClose={onClose} onEnter={() => !busy && save()}>
      {target.mode === 'new' && (
        <p>
          資料還沒送來也可以先建好{scope === 'PROFILE' ? '，讓同事先組受眾' : ''}。資料要用同一個代碼送進來才會對上。
        </p>
      )}
      {field && (
        <p>
          <span className="fm-code">
            <Code value={field.key} />
          </span>
          {target.mode === 'edit' && '\u3000代碼不能改'}
        </p>
      )}
      {target.mode === 'confirm' && field?.status === 'DISABLED' && (
        <p>這個{kind}之前選了「不使用」，還沒取過名稱。填好下面幾項才能啟用。</p>
      )}
      <div className="two">
        {target.mode === 'new' && (
          <TextInput label={`${kind}代碼`} hint="跟送資料的人確認" code value={code} onChange={edit('code', setCode)} error={errors.code} />
        )}
        <TextInput
          label="顯示名稱"
          hint={
            target.mode === 'confirm' ? '大家在選單裡看到的名字' : target.mode === 'edit' ? '改了之後，白話句會一起換' : undefined
          }
          placeholder={target.mode === 'confirm' && field?.status === 'DISABLED' ? '例：匯入批次' : undefined}
          maxLength={50}
          value={name}
          onChange={edit('name', setName)}
          error={errors.name}
        />
        {target.mode !== 'new' && (
          <TypeSelect
            value={type}
            onChange={edit('type', setType)}
            error={errors.type}
            errorId={typeErrorId}
            hint={target.mode === 'confirm' ? '依收到的資料猜的，請確認' : undefined}
          />
        )}
      </div>
      {/* 型別不能改的說明很長：放在那一排下面、佔滿對話框寬 */}
      <FieldError id={typeErrorId} message={errors.type} />
      {target.mode === 'new' && <TypeSelect value={type} onChange={edit('type', setType)} />}
      {type === 'ENUM' && (
        <OptionsInput label="選項" hint={OPTIONS_HINT} value={options} onChange={edit('options', setOptions)} error={errors.options} />
      )}
      <SensitivityRadios value={sensitivity} onChange={setSensitivity} />
      {target.mode !== 'new' && (
        <TextInput label="說明（選填）" maxLength={200} value={description} onChange={setDescription} />
      )}
      <FieldError message={errors.form} />
      <DialogActions label={action} busy={busy} onClose={onClose} onConfirm={save} />
    </Dialog>
  )
}
