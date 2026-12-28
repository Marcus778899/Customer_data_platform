// 怎麼來的：圖示＋來源＋檔名或欄位名＋說明
import type { Suppression } from '../../api/types'
import { LucideIcon, type LucideName } from '../../components/LucideIcon'
import { SOURCE_LABEL } from '../../plain'

export const SOURCE_ICON: Record<Suppression['source'], LucideName> = {
  MANUAL: 'hand',
  IMPORT: 'file-up',
  FIELD: 'table-properties',
}

export function SourceCell({ s }: { s: Suppression }) {
  const sub = s.source === 'IMPORT' ? (s.source_name ?? '（沒有檔名）') : s.source === 'FIELD' ? s.source_name : null
  return (
    <div className="sup-src">
      <LucideIcon name={SOURCE_ICON[s.source]} />
      <div>
        {SOURCE_LABEL[s.source]}
        {sub && (
          <small className="file" title={sub}>
            {sub}
          </small>
        )}
        {s.note && <small>「{s.note}」</small>}
      </div>
    </div>
  )
}
