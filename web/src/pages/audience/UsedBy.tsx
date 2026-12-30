import type { Audience } from '../../api/types'
import { AppLink } from '../../components/AppLink'

export function UsedBy({ usedBy }: { usedBy: Audience['used_by'] }) {
  const empty = !usedBy.audiences.length && !usedBy.journeys.length
  return (
    <section className="au-usedby">
      <div className="au-h">
        <h2>用在哪裡</h2>
      </div>
      {empty ? (
        <p className="muted">還沒用到。</p>
      ) : (
        <ul className="use au-use">
          {usedBy.audiences.map((a) => (
            <li key={a.segment_id}>
              <AppLink to={`/audience/${encodeURIComponent(a.segment_id)}`}>{a.name}</AppLink>
              <span>受眾</span>
            </li>
          ))}
          {usedBy.journeys.map((j) => (
            <li key={`${j.journey_id}-${j.version}`}>
              <AppLink to={`/journeys/${encodeURIComponent(j.journey_id)}`}>{j.name}</AppLink>
              <span>
                {j.version === null
                  ? j.segment_version === null
                    ? '旅程草稿，送審時用最新版'
                    : `旅程送審中，固定用第 ${j.segment_version} 版`
                  : `旅程 v${j.version} 進行中，固定用第 ${j.segment_version} 版`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
