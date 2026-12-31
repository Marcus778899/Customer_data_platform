// 依 id 取受眾名稱、條件與被哪些旅程固定版本。404 與沒有名稱的就沒有；其他失敗另外記在 failed
import { useMemo } from 'react'
import { ApiError, getAudience } from '../../api/client'
import type { Audience } from '../../api/types'
import { useFetch } from '../../useFetch'

interface Found {
  info: ReadonlyMap<string, Audience>
  failed: ReadonlySet<string>
}

export function useAudienceInfo(ids: readonly string[]) {
  const key = [...new Set(ids)].sort().join(',')
  const load = useMemo(
    () =>
      key
        ? async (): Promise<Found> => {
            const info = new Map<string, Audience>()
            const failed = new Set<string>()
            await Promise.all(
              key.split(',').map((id) =>
                getAudience(id).then(
                  (a) => {
                    if (a?.name) info.set(id, a)
                  },
                  (e: unknown) => {
                    if (!(e instanceof ApiError && e.status === 404)) failed.add(id)
                  },
                ),
              ),
            )
            return { info, failed }
          }
        : null,
    [key],
  )
  const { data, loading, reload } = useFetch(load)
  return { ...(data ?? NONE), loading, reload }
}
const NONE: Found = { info: new Map(), failed: new Set() }
