// 事件的屬性（docs/ui/audience.md fm-props）
import type { ReactNode } from 'react'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { FlashBar } from '../../components/Flash'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import { ErrorBox, Skeleton } from '../../components/ui'
import type { Loc } from '../../router'
import { Dialogs } from './Dialogs'
import { EmptyState } from './EmptyState'
import { FieldTable } from './FieldTable'
import { nameOfEvent, parseFilter } from './model'
import { NoAccess } from './NoAccess'
import { PageHead } from './PageHead'
import { listPath, propsPath } from './paths'
import { pendingFields } from './pendingFields'
import { PendingSection } from './PendingSection'
import { StatusChips } from './StatusChips'
import { useActions } from './useActions'
import { useDictionary } from './useDictionary'

export function FieldPropsPage({ eventName, loc }: { eventName: string; loc: Loc }) {
  const { user } = useAuth()
  return user.role === 'ADMIN' ? <Props eventName={eventName} loc={loc} /> : <NoAccess />
}

function Props({ eventName, loc }: { eventName: string; loc: Loc }) {
  const filter = parseFilter(new URLSearchParams(loc.search).get('status'))
  const dict = useDictionary()
  const actions = useActions(dict.reload)
  const error = dict.eventsError ?? dict.fieldsError
  const event = dict.events?.find((e) => e.event_name === eventName)
  const crumbs = [
    { label: '欄位管理', to: listPath('profile') },
    { label: '事件', to: listPath('events') },
  ]

  if (error || !dict.events || !dict.fields)
    return (
      <>
        <Crumbs items={[...crumbs, { label: '屬性' }]} />
        {error ? <ErrorBox title="暫時無法載入屬性。" error={error} onRetry={dict.reload} /> : <Skeleton lines={4} />}
      </>
    )
  if (!event)
    return (
      <div className="card msg">
        <h1 className="h1-card">找不到這個事件</h1>
        <p>網址可能有誤。</p>
        <AppLink className="btn secondary" to={listPath('events')}>
          回事件清單
        </AppLink>
      </div>
    )

  const label = nameOfEvent(event)
  const props = dict.fields.filter((f) => f.scope === 'EVENT' && f.event_name === eventName)
  const add = () =>
    actions.setOpen({ kind: 'field', target: { mode: 'new', scope: 'EVENT', eventName, eventLabel: label } })

  let body: ReactNode
  if (props.length === 0)
    body = (
      <EmptyState
        title={`「${label}」還沒有屬性`}
        lines={['這個事件送來帶有屬性的資料後，會出現在這裡等你確認。']}
        addLabel="新增屬性"
        onAdd={add}
      />
    )
  else
    body = (
      <>
        <PendingSection what="屬性" items={pendingFields(props, actions)} busy={actions.busy} />
        <StatusChips value={filter} href={(f) => propsPath(eventName, f)} />
        <FieldTable fields={props} what="屬性" filter={filter} actions={actions} />
      </>
    )

  return (
    <>
      <Crumbs items={[...crumbs, { label }]} />
      <FlashBar />
      <PageHead
        title={`「${label}」的屬性`}
        lead="用在「金額或數量」「有幾種不同的」和「只算某些事件」。"
        addLabel="新增屬性"
        onAdd={add}
      />
      {event.status === 'DISABLED' && (
        <p className="ef-warn fm-off">
          <LucideIcon name="triangle-alert" />
          <span>這個事件已停用，下面的屬性暫時都選不到。重新啟用事件後，每個屬性會恢復原本的狀態。</span>
          <button
            type="button"
            className="btn secondary sm"
            aria-disabled={actions.busy}
            onClick={() => !actions.busy && actions.enableEvent(event)}
          >
            啟用事件
          </button>
        </p>
      )}
      {actions.failed && <ErrorBox title="沒有儲存成功。" error={actions.failed.error} onRetry={actions.failed.retry} />}
      {body}
      <Dialogs actions={actions} fields={dict.fields} />
    </>
  )
}
