import type { Definition, Sample } from '../api/types'
import { LucideIcon } from '../components/LucideIcon'
import { Dialog } from '../pages/review/Dialog'
import { count } from './CountCard'
import { ANY_NOTE, customerLink, loose, Why } from './SamplePanel'
import type { Names } from './say'

export function SampleDialog({
  sample,
  definition,
  names,
  total,
  onShuffle,
  onClose,
}: {
  sample: Sample
  definition: Definition
  names: Names
  total: number | undefined
  onShuffle: () => void
  onClose: () => void
}) {
  const items = sample.items
  const any = loose(sample, definition)
  const whyLabel = any ? '條件用到的資料' : '為什麼符合'
  return (
    <Dialog title={`${items.length} 位樣本`} onClose={onClose}>
      <p className="muted au-wide">
        {items.length < 20 ? `只有 ${items.length} 位，全部列在這裡。` : total !== undefined ? `從 ${count(total)} 人裡隨機挑的。` : '隨機挑的。'}
        個資已遮罩，不能解除。
        {any && ANY_NOTE}
      </p>
      <div className="scroll">
        <table className="stack">
          <thead>
            <tr>
              <th scope="col">客戶</th>
              <th scope="col">識別資訊</th>
              <th scope="col">{whyLabel}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.profile_id}>
                <td data-label="客戶">{customerLink(row)}</td>
                <td data-label="識別資訊">{row.profile_identifier?.value}</td>
                <td data-label={whyLabel}>
                  <Why row={row} sample={sample} definition={definition} names={names} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dlg-actions">
        <button type="button" className="btn secondary" onClick={onShuffle}>
          <LucideIcon name="shuffle" />
          換一批
        </button>
        <button type="button" className="btn" onClick={onClose}>
          關閉
        </button>
      </div>
    </Dialog>
  )
}
