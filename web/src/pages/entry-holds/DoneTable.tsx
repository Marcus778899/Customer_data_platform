// 已處理的批次（設計稿 eh-done）；窄螢幕靠 table.stack 轉卡片
import type { EntryHold } from '../../api/types'
import { friendlyTime } from '../../canvas/Banners'
import { AppLink } from '../../components/AppLink'
import { Badge } from '../../components/ui'
import type { Tone } from '../../format'
import { num, resolverName } from './model'

const RESULT: Record<string, { label: string; tone: Tone }> = {
  RELEASED: { label: '已放行', tone: 'success' },
  SKIPPED: { label: '已略過', tone: 'neutral' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
}

export function DoneTable({ items, more }: { items: readonly EntryHold[]; more: boolean }) {
  return (
    <table className="stack hold-done">
      <caption>
        {more ? '已顯示' : '共'} {items.length} 批，依開始暫停的時間新到舊
      </caption>
      <thead>
        <tr>
          <th scope="col">結果</th>
          <th scope="col" className="r">
            人數
          </th>
          <th scope="col">旅程與受眾</th>
          <th scope="col">誰處理、說明</th>
        </tr>
      </thead>
      <tbody>
        {items.map((h) => {
          const r = RESULT[h.status] ?? { label: h.status, tone: 'neutral' as const }
          return (
            <tr key={h.hold_id}>
              <td data-label="結果">
                <Badge tone={r.tone}>{r.label}</Badge>
              </td>
              <td data-label="人數" className="r">
                {num(h.waiting_count)} 人
              </td>
              <td data-label="旅程">
                <AppLink to={`/journeys/${encodeURIComponent(h.journey_id)}`}>{h.journey_name}</AppLink>
                <small>來自受眾「{h.segment_name}」</small>
              </td>
              <td data-label="處理">
                {h.resolved_at ? (
                  <>
                    {friendlyTime(h.resolved_at)}
                    <small>{resolverName(h)}</small>
                  </>
                ) : (
                  resolverName(h)
                )}
                {h.note && <small>{h.note}</small>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
