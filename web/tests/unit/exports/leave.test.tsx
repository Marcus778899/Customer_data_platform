// @vitest-environment jsdom
/** ① 還沒做完就離開這一頁或換一份名單：不可以再把沒有遮罩的檔案交給瀏覽器。 */
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { EID2, ONE, advance, exp, json, later, open, press, ready, resetAll, screen } from '../../acceptance/export-records-ui/fixtures'

afterEach(resetAll)

const goto = async (path: string) => {
  await act(async () => {
    window.history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
}

describe.each([
  ['離開到清單', '/exports'],
  ['換另一份名單', `/exports/${EID2}`],
])('%s', (_, to) => {
  it('① 讀得到了也不交出去', async () => {
    const w = open({ exports: [exp(), exp({ export_id: EID2, segment_name: '另一份受眾' })] })
    await ready()
    w.on('GET', ONE, later(5000, () => json({ export: w.get(), suppressed_since: 3 })))
    await press('下載 CSV')
    await goto(to)
    await advance(30_000)
    expect(w.downloads).toHaveLength(0)
    expect(screen.queryByText(/下載開始|開始下載|這次沒有下載/)).toBeNull()
  })
})
