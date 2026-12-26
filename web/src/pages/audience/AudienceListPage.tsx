import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { listAudiences } from '../../api/client'
import type { AudienceSummary } from '../../api/types'
import { summaryText } from '../../audience/say'
import { fromDefinition } from '../../audience/draft'
import { shortTime } from '../../audience/time'
import { namesOf, useDictionary, type Dictionary } from '../../audience/useDictionary'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { FlashBar } from '../../components/Flash'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import { ErrorBox, Skeleton } from '../../components/ui'
import { usePagedList } from '../../hooks'
import { navigate, type Loc } from '../../router'
import { CountCell } from './CountCell'
import { createCountQueue, type CountQueue } from './countQueue'
import { usedParts } from './usage'

function Row({ item, dict, queue }: { item: AudienceSummary; dict: Dictionary; queue: CountQueue }) {
  const draft = useMemo(() => fromDefinition(item.definition), [item.definition])
  const sentence = dict.ready ? summaryText(draft, namesOf(dict, item.references)) : ''
  const used = usedParts(item.used_by_count)
  return (
    <tr>
      <td>
        <AppLink className="au-name" to={`/audience/${encodeURIComponent(item.segment_id)}`}>
          {item.name}
        </AppLink>
        {sentence ? (
          <span className="au-sub" title={sentence}>
            {sentence}
          </span>
        ) : (
          <span className="skel" aria-hidden="true" />
        )}
      </td>
      <td className="r" data-label="人數">
        <CountCell id={item.segment_id} name={item.name} queue={queue} />
      </td>
      <td data-label="用在">
        {used.length
          ? used.map((part, i) => (
              <span className="nw" key={part}>
                {part}
                {i < used.length - 1 && '、'}
              </span>
            ))
          : '還沒用到'}
      </td>
      <td data-label="最後修改">
        <span className="nw">{shortTime(item.updated_at)}</span>
        <span className="au-when">{item.updated_by?.display_name ?? '管理金鑰'}</span>
      </td>
    </tr>
  )
}

export function AudienceListPage({ loc }: { loc: Loc }) {
  const { user } = useAuth()
  const canEdit = user.role !== 'VIEWER'
  const q = new URLSearchParams(loc.search).get('q') ?? ''
  const [input, setInput] = useState(q)
  const [seen, setSeen] = useState(q)
  if (seen !== q) {
    setSeen(q)
    setInput(q)
  }
  const load = useCallback((cursor?: string) => listAudiences({ q, cursor }), [q])
  const { data, items, next, error, reload, loadMore, moreBusy, moreError } = usePagedList(load)
  const dict = useDictionary({ audiences: false })
  const [queue] = useState(createCountQueue)
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h1.current?.focus(), [])

  const search = (value: string) => navigate(value ? `/audience?q=${encodeURIComponent(value)}` : '/audience')
  function submit(e: FormEvent) {
    e.preventDefault()
    search(input.trim())
  }
  const add = canEdit && (
    <AppLink className="btn" to="/audience/new">
      <LucideIcon name="plus" />
      新增受眾
    </AppLink>
  )

  return (
    <>
      <Crumbs items={[{ label: '受眾' }]} />
      <FlashBar />
      <div className="pagehead">
        <div>
          <h1 tabIndex={-1} ref={h1}>
            受眾
          </h1>
          <p className="muted">用條件圈出一群客戶，給旅程使用。名單會隨客戶資料自動更新。</p>
        </div>
        <div className="head-act">{add}</div>
      </div>
      <form className="toolbar" role="search" onSubmit={submit}>
        <div className="field au-search">
          <label htmlFor="au-q">找受眾</label>
          <input id="au-q" type="search" placeholder="輸入名稱" value={input} onChange={(e) => setInput(e.target.value)} />
        </div>
      </form>
      {error ? (
        <ErrorBox title="暫時無法載入受眾。" error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton lines={5} />
      ) : items.length === 0 ? (
        q ? (
          <div className="card msg">
            <h2 className="sec">沒有名稱包含「{q}」的受眾</h2>
            <p>
              <button type="button" className="btn secondary" onClick={() => search('')}>
                清除搜尋
              </button>
            </p>
          </div>
        ) : (
          <div className="card msg">
            <h2 className="sec">還沒有受眾</h2>
            {canEdit ? (
              <p>
                先想一句話：你想找哪一群人？
                <br />
                例如「半年沒回來買的老客戶」。
              </p>
            ) : (
              <p>編輯者或管理員建立後，會出現在這裡。</p>
            )}
          </div>
        )
      ) : (
        <>
          <table className="stack au-list">
            <caption className="muted">最近修改的在前</caption>
            <thead>
              <tr>
                <th scope="col">受眾</th>
                <th scope="col" className="r">
                  人數
                </th>
                <th scope="col">用在</th>
                <th scope="col">最後修改</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <Row key={item.segment_id} item={item} dict={dict} queue={queue} />
              ))}
            </tbody>
          </table>
          {moreError ? (
            <p className="ef-warn au-more" role="alert">
              <LucideIcon name="triangle-alert" />
              <span>後面的受眾載入失敗。</span>
              <button type="button" className="btn secondary sm" onClick={() => void loadMore()}>
                重試
              </button>
            </p>
          ) : (
            next && (
              <p className="au-more">
                <button type="button" className="btn secondary" aria-disabled={moreBusy} onClick={() => !moreBusy && void loadMore()}>
                  {moreBusy ? '載入中…' : '載入更多'}
                </button>
              </p>
            )
          )}
        </>
      )}
    </>
  )
}
