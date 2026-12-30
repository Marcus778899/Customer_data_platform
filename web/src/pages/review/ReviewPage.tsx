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
import { audienceRepinned, audienceSummarize, pinnedVersion } from './audienceSummary'
import { HeaderActions } from './HeaderActions'
import { CHANGE_LABEL, diffNodes, headerReason, reviewPageActions, type ActionKey } from './model'
import { PublishCounts } from './PublishCounts'
import { ReadingSkeleton } from './ReadingSkeleton'
import { audienceName, noChangeText, repinnedIndirect, reviewNames, unreadableLines } from './readState'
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
  const { names, used } = reviewNames(dict)
  const changes = data?.draft
    ? diffNodes(data.base, data.draft.definition, audienceSummarize(id, data.base, data.draft.definition, info, names, nameOf), audienceRepinned(id, data.base, info))
    : []
  const moved = repinnedIndirect(data?.base ?? null, {
    direct,
    versionOf: (segmentId) => pinnedVersion(info.get(segmentId), id),
    nameOf: (segmentId) => info.get(segmentId)?.name,
  })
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
  const count = (c: 'added' | 'modified' | 'removed') => changes.filter((x) => x.change === c).length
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
  // 「誰會進入」的事件名稱也算畫面上用到的，提示在它上面，要先取
  if (entries.length > 0) for (const n of draft.definition.nodes) if (n.type === 'EventSourceNode') names.event(String(n.config.event_name ?? ''))
  const lines = reading ? [] : unreadableLines(used.unreadable, failed.size > 0)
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
  const codes = [
    ['事件代碼', used.events],
    ['欄位代碼', used.fields],
  ] as const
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
    <div className="card">
      <h2 className="sec" ref={entries.length > 0 ? undefined : heading} tabIndex={-1}>
        {base !== null ? `跟 v${base} 比，這次改了什麼` : '這次送審的內容'}
      </h2>
      {reading ? (
        <ReadingSkeleton label="正在讀取變更" />
      ) : (
        <>
          <p>
            新增 {count('added')} 個節點・修改 {count('modified')} 個節點・刪除 {count('removed')} 個節點
          </p>
          {moved.map((m) => (
            <p key={m.id}>
              間接用到的受眾「<b>{m.name}</b>」從<span className="nw">第 {m.from} 版</span>換成<span className="nw">第 {m.to} 版</span>，會影響誰符合條件。
            </p>
          ))}
          {changes.length > 0 ? (
            <div className="scroll">
              <table className="stack rv-diff">
                <caption>節點變更明細</caption>
                <thead>
                  <tr>
                    <th scope="col">節點</th>
                    <th scope="col">變更</th>
                    <th scope="col">{base !== null ? `v${base}` : '之前'}</th>
                    <th scope="col">v{next}（這次送審）</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map((c) => (
                    <tr key={c.id}>
                      <td data-label="節點">{c.name}</td>
                      <td data-label="變更">
                        <span className={`chg chg-${c.change}`}>{CHANGE_LABEL[c.change]}</span>
                      </td>
                      <td data-label="之前">{c.before ?? '—'}</td>
                      <td data-label="這次送審">{c.after ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">{noChangeText(failed.size > 0, moved.length > 0)}</p>
          )}
          {used.events.size + used.fields.size > 1 && (
            <details className="adv">
              <summary>進階資訊</summary>
              {codes.map(
                ([label, list]) =>
                  list.size > 0 && (
                    <p key={label} className="mono">
                      {label}：{[...list].join('、')}
                    </p>
                  ),
              )}
            </details>
          )}
        </>
      )}
    </div>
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
                  nodes={draft.definition.nodes}
                  names={names}
                  info={info}
                  nameOf={nameOf}
                  dict={dict}
                  reading={reading}
                  headingRef={heading}
                />
              )}
              {transactional}
              {diff}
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
        </>
      )}
      <ActionDialogs open={open} detail={detail} review={review} onClose={() => setOpen(null)} onDone={done} onReload={reloadAll} />
    </>
  )
}
