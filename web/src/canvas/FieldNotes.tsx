// 欄位下拉相關的說明：停用／未啟用的欄位、清單載入失敗、一個都沒啟用。
import type { FieldDefinition } from '../api/types'
import { useCanvasDict } from './dictionary'

/** 選著的欄位不能新選時，說明原因與去哪裡處理 */
export function FieldStatusNote({ field, def }: { field: string; def: FieldDefinition | undefined }) {
  const { dict } = useCanvasDict()
  if (!field || !dict?.fields || def?.status === 'ACTIVE') return null
  return (
    <p className="hint">
      {def?.status === 'DISABLED' ? '這個欄位已停用。請換一個，或請管理員到「欄位管理」啟用。' : '這個欄位還沒啟用。請管理員到「欄位管理」啟用。'}
    </p>
  )
}

export function FieldsFailed() {
  const { dict } = useCanvasDict()
  if (!dict?.fieldsError) return null
  return (
    <p className="ef-warn" role="alert">
      <span>欄位選單載入失敗，目前的設定不受影響。</span>
      <button type="button" className="btn secondary sm" onClick={dict.reload}>
        重試
      </button>
    </p>
  )
}
