// 對話框打開時重讀這一份（放與重新放加帳號清單），成敗各自帶回來判斷
import { useEffect, useRef, useState } from 'react'
import { getExport, listOutboundReaders, type Stay } from '../../api/client'
import type { ExportView } from '../../api/types'
import { asApiError } from '../suppressions/model'
import type { DialogRead, Read } from './model'

export const settle = <T>(p: Promise<T>): Promise<Read<T>> =>
  p.then(
    (ok) => ({ ok }),
    (e: unknown) => ({ error: asApiError(e) }),
  )

export function useDialogRead({
  id,
  withReaders,
  sent,
  ticket,
  onFresh,
}: {
  id: string
  withReaders: boolean
  /** 這個對話框送過東西了：401 留在原頁 */
  sent: () => boolean
  ticket: () => number
  onFresh: (view: ExportView, at: number) => void
}) {
  const [read, setRead] = useState<DialogRead | null>(null)
  const latest = useRef(0)

  async function load() {
    const at = ticket()
    latest.current = at
    setRead(null)
    const stay: Stay = { pageOn403: false, redirectOn401: !sent() }
    const [view, list] = await Promise.all([
      settle(getExport(id, stay)),
      withReaders ? settle(listOutboundReaders(stay).then((r) => r.items)) : undefined,
    ])
    if (view.ok) onFresh(view.ok, at)
    if (latest.current === at) setRead({ view, readers: list })
  }

  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    void load()
  })

  return { read, load }
}
