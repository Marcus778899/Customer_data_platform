// 欄位下拉的選項：欄位、事件屬性、彙總、期間錨點共用同一套停用與權限標示
import type { FieldDefinition } from '../api/types'
import { fieldName } from './say'

/** 停用的只留目前選著的；高度敏感欄位非管理員看得到、不能選（fields.md §2、§3） */
export function fieldOptions(fields: FieldDefinition[], current: string, isAdmin: boolean) {
  const options = fields
    .filter((f) => f.status === 'ACTIVE' || f.ref === current)
    .map((f) => {
      const locked = f.sensitivity === 'RESTRICTED' && !isAdmin
      const note = f.status === 'DISABLED' ? '（已停用）' : locked ? '（只有管理員能用）' : ''
      return { value: f.ref, label: `${fieldName(f)}${note}`, disabled: locked && f.ref !== current }
    })
  if (current && !fields.some((f) => f.ref === current)) options.push({ value: current, label: '原本選的欄位', disabled: false })
  return options
}
