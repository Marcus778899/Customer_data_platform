// 管理員審核頁（rv-review）：送審資訊、跟前一版比的變更摘要、核准或退回
import { useCallback, useId, useRef, useState } from 'react'
import { ApiError, getDraft, getJourney, getJourneyVersion } from '../../api/client'
import { useAuth } from '../../auth'
import type { Draft, JourneyDetail, JourneyVersion, Review } from '../../api/types'
import { useDictionary } from '../../audience/useDictionary'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import { Badge, ErrorBox, Time } from '../../components/ui'
import { JOURNEY_STATUS } from '../../format'
import { navigate } from '../../router'
import { useFetch } from '../../useFetch'
import { ActionDialogs, type OpenDialog } from './ActionDialogs'
import { audienceEntries, segmentsOf } from './audienceRefs'
import { ChangeCard } from './ChangeCard'
import { readableNode } from './diffSettings'
import { HeaderActions } from './HeaderActions'
import { buildChanges, headerReason, reviewPageActions, type ActionKey } from './model'
import { PublishCounts } from './PublishCounts'
import { audienceName, reviewNames, unreadableLines } from './readState'
import { TransactionalList } from './Transactional'
import { useAudienceInfo } from './useAudienceInfo'
import { WhoEnters } from './WhoEnters'

interface Loaded {
  detail: JourneyDetail
  draft: Draft | null
  review: Review | null
  base: JourneyVersion | null
}

async function loadReview(id: string): Promise<Loaded> {
  const detail = await getJourney(id)
  if (detail.review_status !== 'PENDING') return { detail, draft: null, review: null, base: null }
  let draft: Draft
  try {
    draft = await getDraft(id)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404 && e.code === 'DRAFT_NOT_FOUND') return { detail, draft: null, review: null, base: null }
    throw e
  }
  const review = draft.latest_review?.status === 'PENDING' ? draft.latest_review : null
  const baseNo = review?.base_version ?? null
  const base = baseNo !== null ? await getJourneyVersion(id, baseNo) : null
  return { detail, draft, review, base }
}

export function ReviewPage({ id }: { id: string }) {
  const { user } = useAuth()
  const load = useCallback(() => loadReview(id), [id])
  const { data, error, loading, reload } = useFetch(load)
  const [open, setOpen] = useState<OpenDialog>(null)
  const reasonId = useId()

  // 上一版用到的也要讀：間接用到的受眾換版本只能從這裡比出來
  const direct = new Set(data?.draft?.definition.nodes.flatMap(segmentsOf))
  const { info, failed, loading: readingAudiences, reload: reloadAudiences } = useAudienceInfo([
    ...direct,
    ...(data?.draft ? (data.base?.audiences ?? []).map((a) => a.segment_id) : []),
  ])
  const dict = useDictionary()
  // 明細讀不到時名稱改從受眾清單找，清單也有了結果才寫字
  const reading = readingAudiences || !dict.ready || (failed.size > 0 && !dict.audiences && !dict.audiencesError)
  // 「誰會進入」與差異表共用：明細 → 上一版 → 受眾清單 → 替代字
  const nameOf = (segmentId: string) =>
    audienceName(
      [info.get(segmentId), ...(data?.base?.audiences ?? []), ...(dict.audiences ?? [])].find((a) => a?.segment_id === segmentId)?.name,
      failed.has(segmentId),
    )
  /** 寫一遍整頁用到名稱的地方：誰會進入 → 這次改了什麼 */
  const write = (prior?: Parameters<typeof reviewNames>[1]) => {
    const { names, used } = reviewNames(dict, prior)
    const nodes = (data?.draft?.definition.nodes ?? []).map(readableNode)
    // 「誰會進入」在最上面，它的事件名稱先取
    if (audienceEntries(nodes).length > 0)
      for (const n of nodes) if (n.type === 'EventSourceNode') names.event(String(n.config.event_name ?? ''))
    const view = data?.draft
      ? buildChanges({ journeyId: id, base: data.base, draft: data.draft.definition, info, names, nameOf })
      : null
    return { names, used, view }
  }
  // 先寫一遍收集代碼，第二遍才編得出號碼
  const { names, used, view } = write(write().used)
  const heading = useRef<HTMLHeadingElement>(null)
  const retry = () => {
    reloadAudiences()
    dict.reload()
    // 提示收掉後焦點放到下面那一塊的標題
    heading.current?.focus()
  }

  const crumbs = (last: string) => <Crumbs items={[{ label: '旅程', to: '/journeys' }, { label: last }]} />
  const back = (
    <AppLink className="btn secondary" to="/journeys">
      回旅程列表
    </AppLink>
  )

  if (loading) {
    return (
      <>
        {crumbs('審核')}
        <div className="card" role="status" aria-label="載入審核內容中" aria-busy="true">
          <span className="skel" style={{ width: '40%' }} />
          <span className="skel" />
          <span className="skel" style={{ width: '70%' }} />
        </div>
      </>
    )
  }
  if (error?.status === 404) {
    return (
      <>
        {crumbs('找不到')}
        <div className="card msg">
          <h1 className="h1-card">找不到這個旅程。</h1>
          <p>可能已被刪除，或網址有誤。</p>
          <p>{back}</p>
        </div>
      </>
    )
  }
  if (error || !data) {
    return (
      <>
        {crumbs('審核')}
        {error && <ErrorBox title="暫時無法載入這次送審的內容。" error={error} onRetry={reload} />}
      </>
    )
  }

  const { detail, review, draft } = data
  const dj = encodeURIComponent(id)
  if (!review || !draft) {
    return (
      <>
        <Crumbs items={[{ label: '旅程', to: '/journeys' }, { label: detail.name, to: `/journeys/${dj}` }, { label: '審核' }]} />
        <div className="card msg">
          <h1 className="h1-card">這個旅程目前沒有待審核的送審。</h1>
          <p>可能已被撤回、核准或退回。</p>
          <p>
            <AppLink className="btn secondary" to={`/journeys/${dj}/history`}>
              看審核紀錄
            </AppLink>
          </p>
        </div>
      </>
    )
  }

  const next = (detail.latest_version ?? 0) + 1
  const st = JOURNEY_STATUS[detail.status] ?? { label: detail.status, tone: 'neutral' as const }
  const specs = reviewPageActions(review, user)
  const reason = headerReason(specs)
  const by = review.submitted_by?.display_name ?? '管理金鑰'
  const base = review.base_version
  const act = (k: ActionKey) => setOpen(k === 'approve' ? 'approve' : 'reject')
  const done = () => {
    setOpen(null)
    navigate(`/journeys/${dj}`)
  }
  const reloadAll = () => {
    setOpen(null)
    reload()
  }

  const entries = audienceEntries(draft.definition.nodes)
  const lines = reading ? [] : unreadableLines(used.unreadable, failed.size > 0, base === null)
  const problem = lines.length > 0 && (
    <div className="msg warn rv-note" role="alert">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p>
        <button type="button" className="btn secondary sm" onClick={retry}>
          <LucideIcon name="rotate-cw" />
          重試
        </button>
      </p>
    </div>
  )
  const transactional = (
    <TransactionalList
      nodes={review.transactional_nodes}
      mode="review"
      publishedVersion={detail.latest_version}
      baseVersion={base}
      onRetry={reload}
    />
  )
  const noteCard = (
    <div className="card">
      <p style={{ margin: 0 }}>
        {review.note ? <>說明：「{review.note}」</> : '沒有送審說明。'}
      </p>
      {detail.latest_version !== null && (
        <p className="muted" style={{ margin: 'var(--space-1) 0 0' }}>
          核准前上線的仍是 v{detail.latest_version}。
        </p>
      )}
    </div>
  )
  const roleNotice = user.role !== 'ADMIN' && (
    <div className="msg info notice">
      <p>你可以查看送審內容；若是你送的，可在旅程頁撤回送審。</p>
    </div>
  )
  const diff = (
    <ChangeCard
      view={view}
      base={base}
      next={next}
      latest={detail.latest_version}
      failed={failed.size > 0}
      reading={reading}
      codes={used}
      headingRef={entries.length > 0 ? undefined : heading}
    />
  )

  return (
    <>
      <Crumbs items={[{ label: '旅程', to: '/journeys' }, { label: detail.name, to: `/journeys/${dj}` }, { label: `審核 v${next}` }]} />
      <header className="jh notabs">
        <div className="jh-top">
          <div className="ttl">
            <h1>
              {detail.name}：審核 v{next}
            </h1>
            <ul className="meta2">
              {detail.latest_version !== null && (
                <>
                  <li className="b">
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </li>
                  <li>目前上線 v{detail.latest_version}</li>
                </>
              )}
              <li className="b">
                <Badge tone="info">審核中</Badge>
              </li>
              <li>{by}</li>
              <li>
                <Time iso={review.submitted_at} />
                &nbsp;送審
              </li>
              {base !== null && <li>基於 v{base}</li>}
            </ul>
          </div>
          <HeaderActions specs={specs} reasonId={reasonId} onAct={act} />
        </div>
        {reason && (
          <p className="jh-why" id={reasonId}>
            {reason}
          </p>
        )}
      </header>
      {entries.length === 0 && !detail.has_entry_hold ? (
        <>
          {noteCard}
          {roleNotice}
          {problem && <div style={{ margin: 'var(--space-4) 0' }}>{problem}</div>}
          <div style={{ margin: 'var(--space-4) 0' }}>{transactional}</div>
          {diff}
        </>
      ) : (
        <>
          {roleNotice}
          <div className="au-ed">
            <div className="rv-main">
              {problem}
              {entries.length > 0 && (
                <WhoEnters
                  journeyId={id}
                  nodes={draft.definition.nodes.map(readableNode)}
                  names={names}
                  info={info}
                  nameOf={nameOf}
                  dict={dict}
                  reading={reading}
                  headingRef={heading}
                />
              )}
              {transactional}
            </div>
            <div className="au-side rv-side">
              <PublishCounts
                journeyId={id}
                entries={entries}
                nameOf={(segmentId) => info.get(segmentId)?.name}
                action="核准"
                fresh={detail}
              />
              {noteCard}
            </div>
          </div>
          {diff}
        </>
      )}
      <ActionDialogs open={open} detail={detail} review={review} onClose={() => setOpen(null)} onDone={done} onReload={reloadAll} />
    </>
  )
}
