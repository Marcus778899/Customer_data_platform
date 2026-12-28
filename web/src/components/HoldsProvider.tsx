import { useMemo, useState, type ReactNode } from 'react'
import { listEntryHolds } from '../api/client'
import { useAuth } from '../auth'
import { useFetch } from '../useFetch'
import { HoldsContext, type Holds } from './holds'

export function HoldsProvider({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { user } = useAuth()
  const isAdmin = user.role === 'ADMIN'
  const [unsureSends] = useState(() => new Set<string>())
  // 換頁就重查一次
  const load = useMemo(() => (isAdmin && pathname ? () => listEntryHolds({ limit: 100 }) : null), [isAdmin, pathname])
  const { data, loading, last, reload } = useFetch(load)
  const shown = data ?? (loading ? last : undefined)
  const value = useMemo<Holds>(
    () => ({
      openCount: shown?.open_count ?? null,
      items: shown?.items ?? [],
      complete: !shown?.next_cursor,
      refresh: reload,
      unsureSends,
    }),
    [shown, reload, unsureSends],
  )
  return <HoldsContext.Provider value={value}>{children}</HoldsContext.Provider>
}
