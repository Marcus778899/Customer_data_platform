// 對話框打開時同時重讀這一份與帳號清單，兩邊都用新的才判斷
import { getExport, listOutboundReaders, type Stay } from '../../api/client'
import type { ExportView, OutboundReader } from '../../api/types'

export async function readBoth(id: string, stay: Stay): Promise<{ view: ExportView; readers: OutboundReader[] }> {
  const [view, list] = await Promise.all([getExport(id, stay), listOutboundReaders()])
  return { view, readers: list.items }
}
