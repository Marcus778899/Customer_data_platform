// 欄位管理（客戶欄位／事件兩個頁籤；docs/ui/audience.md fm-list、fm-events）
import { useMemo, type ReactNode } from 'react'
import { listSuppressionRules } from '../../api/client'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { FlashBar } from '../../components/Flash'
import { Crumbs } from '../../components/Shell'
import { Badge, ErrorBox, Skeleton } from '../../components/ui'
import { friendlyTime } from '../../canvas/Banners'
import type { Loc } from '../../router'
import { useFetch } from '../../useFetch'
import { Dialogs } from './Dialogs'
import { EmptyState } from './EmptyState'
import { EventTable } from './EventTable'
import { FieldTable } from './FieldTable'
import { parseFilter, pendingEventCount } from './model'
import { NoAccess } from './NoAccess'
import { OptOutTab } from './OptOutTab'
import { PageHead } from './PageHead'
import { listPath, type FieldsTab } from './paths'
import { pendingFields } from './pendingFields'
import { PendingSection } from './PendingSection'
import { StatusChips } from './StatusChips'
import { useActions } from './useActions'
import { useDictionary } from './useDictionary'

export function FieldsPage({ loc }: { loc: Loc }) {
  const { user } = useAuth()
  return user.role === 'ADMIN' ? <FieldsList loc={loc} /> : <NoAccess />
}

function FieldsList({ loc }: { loc: Loc }) {
  const query = new URLSearchParams(loc.search)
  const requested = query.get('tab')
  const tab: FieldsTab = requested === 'events' || requested === 'opt-out' ? requested : 'profile'
  const filter = parseFilter(query.get('status'))
  const dict = useDictionary()
  const actions = useActions(dict.reload)
  const { fields, events } = dict
  // 每次切回客戶欄位都重讀；清單先畫，不等這一份
  const loadRules = useMemo(() => (tab === 'profile' ? () => listSuppressionRules('ACTIVE') : null), [tab])
  const rules = useFetch(loadRules)
  const optOut = rules.data ? new Set(rules.data.items.map((r) => r.field_id)) : rules.error ? 'unknown' : 'loading'

  const profile = fields?.filter((f) => f.scope === 'PROFILE')
  const profilePending = profile?.filter((f) => f.status === 'PENDING').length ?? 0
  const eventPending = events && fields ? pendingEventCount(events, fields) : 0
  const newEvents = events?.filter((e) => e.status === 'PENDING').length ?? 0
  // 分頁上的數字扣掉新事件，剩下的是清單上事件帶的新屬性
  const pendingProps = eventPending - newEvents
  const addField = () => actions.setOpen({ kind: 'field', target: { mode: 'new', scope: 'PROFILE' } })
  const addEvent = () => actions.setOpen({ kind: 'event', event: null })

  const tabs = (
    <nav className="fm-tabs" aria-label="欄位管理分頁">
      <AppLink to={listPath('profile')} aria-current={tab === 'profile' ? 'page' : undefined}>
        客戶欄位
        {profilePending > 0 && <Badge tone="warning">{profilePending} 待確認</Badge>}
      </AppLink>
      <AppLink to={listPath('events')} aria-current={tab === 'events' ? 'page' : undefined}>
        事件
        {eventPending > 0 && <Badge tone="warning">{eventPending} 待確認</Badge>}
      </AppLink>
      <AppLink to={listPath('opt-out')} aria-current={tab === 'opt-out' ? 'page' : undefined}>
        退訂欄位
      </AppLink>
    </nav>
  )
  if (tab === 'opt-out') return <OptOutTab tabs={tabs} />

  let body: ReactNode
  if (tab === 'profile') {
    if (dict.fieldsError) body = <ErrorBox title="暫時無法載入欄位。" error={dict.fieldsError} onRetry={dict.reloadFields} />
    else if (!profile) body = <Skeleton lines={4} />
    else if (profile.length === 0)
      body = (
        <EmptyState
          title="還沒有任何欄位"
          lines={['客戶資料送進來後，新欄位會出現在這裡等你確認。', '也可以先建好，等資料進來。']}
          addLabel="新增欄位"
          onAdd={addField}
        />
      )
    else
      body = (
        <>
          <PendingSection what="欄位" items={pendingFields(profile, actions)} busy={actions.busy} />
          <StatusChips value={filter} href={(f) => listPath(tab, f)} />
          <FieldTable fields={profile} what="欄位" filter={filter} actions={actions} optOut={optOut} />
        </>
      )
  } else {
    const error = dict.eventsError ?? dict.fieldsError
    if (error)
      body = <ErrorBox title="暫時無法載入事件。" error={error} onRetry={dict.eventsError ? dict.reload : dict.reloadFields} />
    else if (!events || !fields) body = <Skeleton lines={4} />
    else if (events.length === 0)
      body = (
        <EmptyState
          title="還沒有任何事件"
          lines={['事件送進來後，會出現在這裡等你確認。', '也可以先建好，等資料進來。']}
          addLabel="新增事件"
          onAdd={addEvent}
        />
      )
    else
      body = (
        <>
          <PendingSection
            what="事件"
            busy={actions.busy}
            items={events
              .filter((e) => e.status === 'PENDING')
              .map((e) => ({
                id: e.event_name,
                code: e.event_name,
                note: `${e.first_seen_at ? `${friendlyTime(e.first_seen_at)} 第一次收到，` : ''}近 30 天 ${e.recent_count.toLocaleString('en-US')} 次，帶 ${
                  fields.filter((f) => f.event_name === e.event_name).length
                } 個屬性。`,
                onIgnore: () => actions.ignoreEvent(e),
                onConfirm: () => actions.setOpen({ kind: 'confirmEvent', event: e }),
              }))}
          />
          {pendingProps > 0 && (
            <p className="muted">{`${newEvents > 0 ? '另外有' : '有'} ${pendingProps} 個新屬性等你確認，在「屬性」欄標著「待確認」的事件裡。`}</p>
          )}
          <StatusChips value={filter} href={(f) => listPath(tab, f)} />
          <EventTable events={events} fields={fields} filter={filter} actions={actions} />
        </>
      )
  }

  return (
    <>
      <Crumbs items={[{ label: '欄位管理' }]} />
      <FlashBar />
      <PageHead
        title="欄位管理"
        lead="在這裡啟用的欄位與事件，才會出現在受眾和旅程的選單裡。"
        addLabel={tab === 'events' ? '新增事件' : '新增欄位'}
        onAdd={tab === 'events' ? addEvent : addField}
      />
      {tabs}
      {actions.failed && <ErrorBox title="沒有儲存成功。" error={actions.failed.error} onRetry={actions.failed.retry} />}
      {body}
      <Dialogs actions={actions} fields={fields ?? []} />
    </>
  )
}
