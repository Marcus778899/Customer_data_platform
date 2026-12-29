// 下拉相關的說明：停用／未啟用的欄位、清單載入中與失敗、一個都沒啟用。
import { useEffect, useState } from 'react'
import type { FieldDefinition } from '../api/types'
import { TRIGGER_PREFIX, useCanvasDict } from './dictionary'
import { triggerNote, type TriggerContext } from './triggerNote'

/** 選著的欄位不能新選時，說明原因與去哪裡處理；trigger 有給時，查不到的事件屬性另外說明 */
export function FieldStatusNote({ field, def, trigger }: { field: string; def: FieldDefinition | undefined; trigger?: TriggerContext }) {
  const { dict } = useCanvasDict()
  if (!field || !dict?.fields || def?.status === 'ACTIVE') return null
  const missing = trigger && field.startsWith(TRIGGER_PREFIX) ? triggerNote(trigger) : '這個欄位還沒啟用。請管理員到「欄位管理」啟用。'
  return <p className="hint">{def?.status === 'DISABLED' ? '這個欄位已停用。請換一個，或請管理員到「欄位管理」啟用。' : missing}</p>
}

/** 清單還沒回來：先顯示骨架；失敗或 3 秒未回換成警告＋重試（journey-builder.md「載入與失敗」） */
export function ListState({ what, loading, failed }: { what: '欄位' | '事件' | '受眾'; loading: boolean; failed: boolean }) {
  const { dict } = useCanvasDict()
  const [slow, setSlow] = useState(false)
  if (slow && !loading) setSlow(false)
  useEffect(() => {
    if (!loading) return
    const timer = window.setTimeout(() => setSlow(true), 3000)
    return () => window.clearTimeout(timer)
  }, [loading])
  if (failed || (slow && loading))
    return (
      <p className="ef-warn" role="alert">
        <span>{what}選單載入失敗，目前的設定不受影響。</span>
        <button type="button" className="btn secondary sm" onClick={dict?.reload}>
          重試
        </button>
      </p>
    )
  return loading ? <span className="skel" role="status" aria-label={`正在載入${what}`} /> : null
}

export function FieldsState() {
  const { dict } = useCanvasDict()
  if (!dict) return null
  return <ListState what="欄位" loading={!dict.fields && !dict.fieldsError} failed={dict.fieldsError} />
}

/** 要選欄位卻一個都沒得選 */
export function NoFieldsNote() {
  const { dict, profileFields, triggerProps } = useCanvasDict()
  const entry = dict?.events?.map((e) => e.event_name) ?? []
  if (!dict?.fields || !dict.events || profileFields().length + triggerProps(entry).length > 0) return null
  return <p className="ef-warn">管理員還沒啟用任何欄位。請管理員到「欄位管理」確認後再回來。</p>
}
