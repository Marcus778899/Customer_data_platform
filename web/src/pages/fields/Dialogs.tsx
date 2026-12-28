import { updateEventDefinition, updateField } from '../../api/client'
import type { FieldDefinition } from '../../api/types'
import { ConfirmEventDialog } from './ConfirmEventDialog'
import { DisableDialog } from './DisableDialog'
import { EventDialog } from './EventDialog'
import { FieldDialog } from './FieldDialog'
import { nameOfEvent, nameOfField } from './model'
import { OptOutNote } from './OptOutNote'
import { RenameDialog } from './RenameDialog'
import { enabledFlash, type Actions } from './useActions'

export function Dialogs({ actions, fields }: { actions: Actions; fields: FieldDefinition[] }) {
  const { open, close, saved } = actions
  if (!open) return null
  const enabled = (name: string) => {
    enabledFlash(name)
    saved()
  }
  switch (open.kind) {
    case 'field':
      return <FieldDialog target={open.target} onClose={close} onSaved={(name) => (name ? enabled(name) : saved())} />
    case 'event':
      return <EventDialog event={open.event} onClose={close} onSaved={saved} />
    case 'confirmEvent': {
      const props = fields.filter((f) => f.scope === 'EVENT' && f.event_name === open.event.event_name)
      return (
        <ConfirmEventDialog
          event={open.event}
          pending={props.filter((f) => f.status === 'PENDING')}
          hasProps={props.length > 0}
          onClose={(changed) => (changed ? saved() : close())}
          onSaved={enabled}
        />
      )
    }
    case 'disableField':
      return (
        <DisableDialog
          name={nameOfField(open.field)}
          kind="欄位"
          extra={open.field.scope === 'PROFILE' && <OptOutNote fieldId={open.field.field_id} />}
          usedBy={open.field.used_by_count}
          onClose={close}
          onDisable={async () => {
            await updateField(open.field.field_id, { status: 'DISABLED' })
            saved()
          }}
        />
      )
    case 'disableEvent':
      return (
        <DisableDialog
          name={nameOfEvent(open.event)}
          kind="事件"
          usedBy={open.event.used_by_count}
          onClose={close}
          onDisable={async () => {
            await updateEventDefinition(open.event.event_name, { status: 'DISABLED' })
            saved()
          }}
        />
      )
    case 'renameField':
      return (
        <RenameDialog
          code={open.field.key}
          current={nameOfField(open.field)}
          kind={open.field.scope === 'EVENT' ? '屬性' : '欄位'}
          onClose={close}
          onEnable={async (name) => {
            await updateField(open.field.field_id, { status: 'ACTIVE', display_name: name })
            enabled(name)
          }}
        />
      )
    case 'renameEvent':
      return (
        <RenameDialog
          code={open.event.event_name}
          current={nameOfEvent(open.event)}
          kind="事件"
          onClose={close}
          onEnable={async (name) => {
            await updateEventDefinition(open.event.event_name, { status: 'ACTIVE', display_name: name })
            enabled(name)
          }}
        />
      )
  }
}
