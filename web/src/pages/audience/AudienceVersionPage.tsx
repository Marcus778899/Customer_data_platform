// 舊版：只顯示白話句與條件，不算人數
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { getAudience, getAudienceVersion } from '../../api/client'
import type { Audience, AudienceVersion } from '../../api/types'
import { fromDefinition } from '../../audience/draft'
import { Hero } from '../../audience/Hero'
import { ReadOnlyList } from '../../audience/ReadOnlyList'
import { describe } from '../../audience/say'
import { shortTime } from '../../audience/time'
import { namesOf, useDictionary } from '../../audience/useDictionary'
import { AppLink } from '../../components/AppLink'
import { Crumbs } from '../../components/Shell'
import { Skeleton } from '../../components/ui'
import { useFetch } from '../../useFetch'
import { LoadFailed } from './LoadFailed'

function View({ version, latest }: { version: AudienceVersion; latest: Audience }) {
  const dict = useDictionary()
  const draft = useMemo(() => fromDefinition(version.definition), [version.definition])
  const names = namesOf(dict, latest.references)
  const pinned = latest.used_by.journeys.filter((j) => j.segment_version === version.version).map((j) => `「${j.name}」`)
  const old = version.version < latest.version
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])
  const to = `/audience/${encodeURIComponent(latest.segment_id)}`
  // 名稱（欄位、事件、受眾）到齊才畫，避免先出現代碼或空白
  if (!dict.ready || (!dict.audiences && !dict.audiencesError)) return <Skeleton lines={5} />
  return (
    <>
      <Crumbs items={[{ label: '受眾', to: '/audience' }, { label: latest.name, to }, { label: `第 ${version.version} 版` }]} />
      <div className="jh notabs">
        <div className="jh-top">
          <div className="ttl">
            <h1 tabIndex={-1} ref={h1}>
              {version.name}
            </h1>
            <ul className="meta2">
              <li>第 {version.version} 版</li>
              <li>{shortTime(version.created_at)} 修改</li>
              <li>{version.created_by?.display_name ?? '管理金鑰'}</li>
            </ul>
          </div>
          <div className="jh-acts">
            <AppLink className="btn secondary" to={to}>
              {old ? `看最新的第 ${latest.version} 版` : '看這個受眾'}
            </AppLink>
          </div>
        </div>
        <p className="jh-why">
          你在看第 {version.version} 版{pinned.length > 0 && `，旅程${pinned.join('、')}固定用這一版`}。人數與樣本只算最新版，這裡不顯示。
        </p>
      </div>
      <Hero sentence={describe(draft, names)} />
      <ReadOnlyList root={draft.root} names={names} />
    </>
  )
}

export function AudienceVersionPage({ id, version }: { id: string; version: number }) {
  const { data, error, reload } = useFetch(
    useCallback(() => Promise.all([getAudienceVersion(id, version), getAudience(id)]), [id, version]),
  )
  if (error) return <LoadFailed error={error} onRetry={reload} />
  if (!data) return <Skeleton lines={5} />
  return <View version={data[0]} latest={data[1]} />
}
