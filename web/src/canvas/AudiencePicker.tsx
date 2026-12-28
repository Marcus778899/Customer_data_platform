// 旅程畫布選受眾的下拉（受眾入口、事件限定受眾、條件節點共用）：載入中、失敗、沒有受眾、原本選的已刪除（docs/ui/audience.md「選單」）。
import { useId } from 'react'
import { AppLink } from '../components/AppLink'
import { useCanvasDict } from './dictionary'
import { ListState } from './FieldNotes'
import { useLocked } from './lock'

export function AudiencePicker({
  label,
  value,
  onChange,
  bare,
  hint,
  emptyText = '要先有受眾才能這樣進入。',
  publishedPin,
}: {
  label: string
  value: string
  onChange: (segmentId: string) => void
  /** 條件列：標籤只給讀屏，不另外顯示 */
  bare?: boolean
  hint?: string
  emptyText?: string
  /** 上線版本固定的受眾版本（journey = 旅程版本號） */
  publishedPin?: { journey: number; audiences: readonly { segment_id: string; version: number }[] }
}) {
  const id = useId()
  const errorId = `${id}-gone`
  const locked = useLocked()
  const { dict } = useCanvasDict()
  const list = dict?.audiences
  const failed = !!dict?.audiencesError
  const loading = !!dict && !list && !failed
  const none = list?.length === 0
  const found = list?.find((a) => a.segment_id === value)
  const gone = !!list && !!value && !found
  const pinned = publishedPin?.audiences.find((a) => a.segment_id === value)?.version
  const newer = found && pinned !== undefined && pinned < found.version ? found.version : null

  return (
    <div className="field">
      {!bare && <label htmlFor={id}>{label}</label>}
      <select
        id={id}
        aria-label={bare ? label : undefined}
        aria-busy={loading || undefined}
        aria-invalid={gone || undefined}
        aria-describedby={gone ? errorId : undefined}
        value={gone ? '' : value}
        disabled={locked || !list || (none && !value)}
        onChange={(e) => onChange(e.target.value)}
      >
        {list ? (
          <>
            <option value="" disabled={gone}>
              {gone ? '（請重新選擇）' : none ? '（還沒有受眾）' : '（選擇受眾）'}
            </option>
            {list.map((a) => (
              <option key={a.segment_id} value={a.segment_id}>
                {a.name}
              </option>
            ))}
          </>
        ) : (
          <option value={value}>{loading ? '載入中…' : value ? '原本選的受眾' : '（受眾選單沒有載入）'}</option>
        )}
      </select>
      {hint && <span className="hint">{hint}</span>}
      {dict && <ListState what="受眾" loading={loading} failed={failed} />}
      {none && (
        <p className="ef-warn">
          <span>{emptyText}</span>
          <AppLink to="/audience/new">新增受眾</AppLink>
        </p>
      )}
      {gone && (
        <p className="ferr" role="alert" id={errorId}>
          <span>原本選的受眾已經不存在。請選另一個，才能送審。</span>
        </p>
      )}
      {newer !== null && publishedPin && (
        <div className="wont quiet">
          <p>
            <b>送審後會改用第 {newer} 版</b>進行中的旅程 v{publishedPin.journey} 用的是第 {pinned} 版。換版後會重新計算誰已經在裡面。
          </p>
        </div>
      )}
    </div>
  )
}
