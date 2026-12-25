import { friendlyTime } from '../../canvas/Banners'
import type { FieldDefinition } from '../../api/types'
import { TYPE_LABEL } from './model'
import type { PendingItem } from './PendingSection'
import type { Actions } from './useActions'

export function pendingFields(fields: FieldDefinition[], actions: Actions): PendingItem[] {
  return fields
    .filter((f) => f.status === 'PENDING')
    .map((f) => ({
      id: f.field_id,
      code: f.key,
      note: `${f.first_seen_at ? `${friendlyTime(f.first_seen_at)} 第一次收到。` : ''}看起來是${
        f.data_type === 'BOOLEAN' ? `「${TYPE_LABEL.BOOLEAN}」` : TYPE_LABEL[f.data_type]
      }。`,
      onIgnore: () => actions.ignoreField(f),
      onConfirm: () => actions.setOpen({ kind: 'field', target: { mode: 'confirm', field: f } }),
    }))
}
