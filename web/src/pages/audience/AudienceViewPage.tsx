import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { estimateAudience, getAudience, sampleAudience } from '../../api/client'
import type { Audience } from '../../api/types'
import { CountCard } from '../../audience/CountCard'
import { fromDefinition } from '../../audience/draft'
import { Hero } from '../../audience/Hero'
import { ReadOnlyList } from '../../audience/ReadOnlyList'
import { SamplePanel } from '../../audience/SamplePanel'
import { describe } from '../../audience/say'
import { shortTime } from '../../audience/time'
import { namesOf, useDictionary } from '../../audience/useDictionary'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { FlashBar } from '../../components/Flash'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import { Skeleton } from '../../components/ui'
import { useFetch } from '../../useFetch'
import { DeleteAudienceDialog } from './DeleteAudienceDialog'
import { ExportAction } from './ExportAction'
import { LoadFailed } from './LoadFailed'
import { MoreMenu } from './MoreMenu'
import { UsedBy } from './UsedBy'

function View({ audience }: { audience: Audience }) {
  const { user } = useAuth()
  const canEdit = user.role !== 'VIEWER'
  const id = audience.segment_id
  const dict = useDictionary({ audiences: false })
  const draft = useMemo(() => fromDefinition(audience.definition), [audience.definition])
  const names = namesOf(dict, audience.references)
  const estimate = useFetch(useCallback(() => estimateAudience(id), [id]))
  const sample = useFetch(useCallback(() => sampleAudience(id), [id]))
  const [deleting, setDeleting] = useState(false)
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])
  const edit = (
    <>
      <LucideIcon name="pencil" />
      編輯受眾
    </>
  )
  const retry = () => {
    estimate.reload()
    sample.reload()
  }
  return (
    <>
      <Crumbs items={[{ label: '受眾', to: '/audience' }, { label: audience.name }]} />
      <FlashBar />
      <div className="jh notabs">
        <div className="jh-top">
          <div className="ttl">
            <h1 tabIndex={-1} ref={h1}>
              {audience.name}
            </h1>
            <ul className="meta2">
              <li>第 {audience.version} 版</li>
              <li>{shortTime(audience.updated_at)} 修改</li>
              <li>{audience.updated_by?.display_name ?? '管理金鑰'}</li>
            </ul>
            {audience.description && <p className="au-desc">{audience.description}</p>}
          </div>
          <div className="jh-acts">
            <ExportAction segmentId={id} user={user} />
            {canEdit ? (
              <>
                <AppLink className="btn" to={`/audience/${encodeURIComponent(id)}/edit`}>
                  {edit}
                </AppLink>
                <MoreMenu
                  onDelete={() => setDeleting(true)}
                  exportsTo={user.role === 'ADMIN' ? `/exports?segment_id=${encodeURIComponent(id)}` : undefined}
                />
              </>
            ) : (
              <button type="button" className="btn" aria-disabled="true" aria-describedby="au-why">
                {edit}
              </button>
            )}
          </div>
        </div>
        {user.role === 'EDITOR' && (
          <p className="jh-why" id="au-export-why">
            匯出名單只有管理員可以操作。
          </p>
        )}
        {!canEdit && (
          <p className="jh-why" id="au-why">
            你的角色是檢視者。編輯受眾請找編輯者或管理員，匯出名單請找管理員。
          </p>
        )}
      </div>
      {dict.ready ? <Hero sentence={describe(draft, names)} big copy /> : <Skeleton lines={2} />}
      <div className="au-ed">
        <div>
          {dict.ready ? <ReadOnlyList root={draft.root} names={names} /> : <Skeleton />}
          {audience.definition.exclusions.length > 0 && (
            <section className="au-ex au-ex-view">
              <div className="au-h">
                <LucideIcon name="user-round-x" />
                <h2>要排除的人</h2>
              </div>
              <ul>
                {audience.definition.exclusions.map((e) => (
                  <li key={e.segment_id}>
                    <AppLink to={`/audience/${encodeURIComponent(e.segment_id)}`}>{names.audience(e.segment_id) ?? '（已刪除的受眾）'}</AppLink>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <UsedBy usedBy={audience.used_by} />
        </div>
        <div className="au-side">
          <CountCard
            estimate={estimate.data ?? estimate.last}
            error={estimate.error}
            busy={estimate.loading}
            excluding={audience.definition.exclusions.length > 0}
            onRetry={retry}
          />
          <SamplePanel
            sample={sample.error ? undefined : (sample.data ?? sample.last)}
            definition={audience.definition}
            names={names}
            error={sample.error}
            total={estimate.data?.count}
            onRetry={sample.reload}
            onShuffle={sample.reload}
          />
        </div>
      </div>
      {deleting && <DeleteAudienceDialog audience={audience} onClose={() => setDeleting(false)} />}
    </>
  )
}

export function AudienceViewPage({ id }: { id: string }) {
  const { data, error, reload } = useFetch(useCallback(() => getAudience(id), [id]))
  if (error) return <LoadFailed error={error} onRetry={reload} />
  if (!data) return <Skeleton lines={5} />
  return <View audience={data} />
}
