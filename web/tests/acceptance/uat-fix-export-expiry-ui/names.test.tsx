// @vitest-environment jsdom
/** F-13（docs/ui/uat-fix-v0.5.0.md 1.3、2.3）：確認頁與放到出件區的對話框，名字與時間之間有空格。比對整段原文。 */
import { afterEach, describe, expect, it } from 'vitest'
import { loaded, openCreate } from '../export-create-ui/fixtures'
import { WANG, findDialog, exp, open, press, ready, resetAll, screen, share, waitFor } from '../export-records-ui/fixtures'

afterEach(resetAll)

/** 段落的原文（不壓空白） */
const paragraph = (start: string) =>
  waitFor(() => {
    const hit = [...document.querySelectorAll('p')].find((p) => (p.textContent ?? '').startsWith(start))
    expect(hit, `沒有以「${start}」開頭的段落`).toBeTruthy()
    return hit!.textContent
  })

describe('匯出前的確認頁', () => {
  it('第 N 版，名字 時間 修改。', async () => {
    openCreate()
    await loaded()
    expect(await paragraph('第 3 版')).toBe('第 3 版，陳柏翰 今天 14:32 修改。')
  })

  it('沒有名字寫管理金鑰，一樣有空格', async () => {
    openCreate({ seg: { updated_by: null } })
    await loaded()
    expect(await paragraph('第 3 版')).toBe('第 3 版，管理金鑰 今天 14:32 修改。')
  })
})

describe('收回的對話框', () => {
  it.each([
    ['前一天', '2026-12-27T15:58:00Z', '高價值沉睡客戶，王怡婷 12-27 23:58 放的。'],
    ['今天', '2026-12-28T06:52:00Z', '高價值沉睡客戶，王怡婷 今天 14:52 放的。'],
  ])('%s放的：名單，名字 時間 放的。', async (_, at, want) => {
    open({ exports: [exp({ readers: [share('agency_a', 'ACTIVE', { shared_by: WANG, shared_at: at })] })] })
    await ready()
    await waitFor(() => expect(screen.getByRole('button', { name: '收回 agency_a 的這份名單' })).toBeTruthy())
    await press('收回 agency_a 的這份名單')
    await findDialog()
    expect(await paragraph('高價值沉睡客戶，')).toBe(want)
  })
})
