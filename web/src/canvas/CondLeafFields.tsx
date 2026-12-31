// 條件節點與退出屬性的一列「欄位、比較、值」。轉換規則全部在 leaf.ts。
import { useId, useState, type ReactNode } from 'react'
import type { DataType } from '../api/types'
import { useCanvasDict } from './dictionary'
import { FieldStatusNote } from './FieldNotes'
import { FieldSelect } from './FieldSelect'
import { inferType, pickField, pickOperator, readValue, setValue, viewOf, writeLeaf, type LeafView } from './leaf'
import { useLocked } from './lock'
import { OperatorSelect } from './OperatorSelect'
import type { TriggerContext } from './triggerNote'
import { ValueControl } from './ValueControl'

interface Leaf {
  field?: string
  operator?: string
  value?: unknown
}

const kindLabel = (value: unknown) => (typeof value === 'number' || (Array.isArray(value) && typeof value[0] === 'number') ? '數字' : typeof value === 'boolean' ? '是或否' : '文字')

export function CondLeafFields<T extends Leaf>({
  leaf,
  entry,
  trigger,
  labels,
  onChange,
  action,
}: {
  leaf: T
  /** 進入事件（可用的觸發事件屬性） */
  entry: readonly string[]
  /** 查不到事件屬性時說明原因用 */
  trigger?: TriggerContext
  labels: { field: string; operator: string; value: string }
  onChange: (leaf: T) => void
  action?: ReactNode
}) {
  const uid = useId()
  const locked = useLocked()
  const { dict, isAdmin, condField, profileFields, triggerProps } = useCanvasDict()
  const [local, setLocal] = useState<{ view: LeafView; written: string; type: DataType } | null>(null)
  const field = leaf.field ?? ''
  const def = field ? condField(field, entry) : undefined
  // 打到一半的字只在草稿裡的這一列沒被外部換掉時沿用，否則改顯示草稿本身
  const live = local && JSON.stringify(leaf) === local.written
  // 未登記的欄位只能由值推測型別；值清空後沿用編輯前推得的，重打時存下的型別才會跟原本一致
  const known = local?.view.field === field && (live || leaf.value === undefined) ? local.type : undefined
  const type: DataType = def?.data_type ?? known ?? inferType(leaf.value)
  const view = live ? local.view : viewOf({ field, operator: leaf.operator ?? '', value: leaf.value }, type)
  const read = readValue(view, type)
  const error = read.ok ? undefined : read.error
  const off = locked || !dict?.fields
  const commit = (next: LeafView, nextType: DataType = type) => {
    const out = writeLeaf(leaf, next, nextType)
    setLocal({ view: next, written: JSON.stringify(out), type: nextType })
    onChange(out)
  }
  const errorId = `${uid}-ve`
  return (
    <>
      <div className="cond-line">
        <FieldSelect
          label={labels.field}
          value={field}
          current={def}
          isAdmin={isAdmin}
          disabled={off}
          groups={[
            { label: '客戶資料', choices: profileFields() },
            { label: '這個事件的屬性', choices: triggerProps(entry) },
          ]}
          onChange={(ref) => {
            const next = condField(ref, entry)
            commit(pickField(ref), next?.data_type ?? 'STRING')
          }}
        />
        <OperatorSelect className="cond-cmp" label={labels.operator} value={view.operator} def={def} type={type} disabled={off} onChange={(op) => commit(pickOperator(view, op, type))} />
        <ValueControl label={labels.value} view={view} def={def} type={type} readOnly={off} invalid={!!error} describedBy={error ? errorId : undefined} onChange={(v) => commit(setValue(view, v))} />
        {action}
      </div>
      {error && (
        <p className="ferr" role="alert" id={errorId}>
          <span>{error}</span>
        </p>
      )}
      {!error && !read.ok && <p className="hint">還沒填</p>}
      <FieldStatusNote field={field} def={def} trigger={trigger} />
      {field && (
        <details className="adv">
          <summary>進階資訊</summary>
          <p className="mono">
            欄位代碼：{field}
            {/* 型別照草稿實際存的寫，不是照欄位定義重讀 */}
            {leaf.value !== undefined ? `・${kindLabel(leaf.value)}` : ''}
          </p>
        </details>
      )}
    </>
  )
}
