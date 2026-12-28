// 「加入 1,200 個 email」的單位詞
import type { IdentifierType } from '../../api/types'

const NOUN: Record<IdentifierType, string> = {
  EMAIL: '個 email',
  PHONE: '個手機號碼',
  MEMBER_ID: '個會員編號',
  LINE_USER_ID: '個 LINE 使用者 ID',
  DEVICE_ID: '個裝置 ID',
}
export const nounOf = (type: IdentifierType) => NOUN[type]
