// 依 id 取受眾名稱、條件與被哪些旅程固定版本；取不到的就沒有，畫面用替代句
import { useMemo } from 'react'
import { getAudience } from '../../api/client'
import type { Audience } from '../../api/types'
import { useFetch } from '../../useFetch'

export function useAudienceInfo(ids: readonly string[]): ReadonlyMap<string, Audience> {
  const key = [...new Set(ids)].sort().join(',')
  const load = useMemo(
    () =>
      key
        ? async () => {
            const found = await Promise.all(key.split(',').map((id) => getAudience(id).then((a) => [id, a] as const, () => null)))
            return new Map(found.filter((x) => x !== null && !!x[1]?.name) as (readonly [string, Audience])[])
          }
        : null,
    [key],
  )
  return useFetch(load).data ?? EMPTY
}
const EMPTY: ReadonlyMap<string, Audience> = new Map()
