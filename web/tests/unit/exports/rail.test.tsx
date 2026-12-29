// @vitest-environment jsdom
/** 第 2 輪第 2、5 項：右欄自己的判斷（人數在不在路上、按了送不送得到頁面）。 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef, type ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../src/api/client'
import { judgeRail } from '../../../src/pages/exports/create'
import { Rail } from '../../../src/pages/exports/Rail'

afterEach(cleanup)

const counts = { members: 9, suppressed: 0, no_identifier: 0, exported: 9, consent_unknown: 0, identifiers: [] }
function rail(over: Partial<ComponentProps<typeof Rail>>) {
  const onExport = vi.fn()
  render(
    <Rail
      segmentId="s"
      heading={createRef()}
      verdict={judgeRail({ rereadFailed: false, waiting: false, checked: true, counts })}
      data={{ segment_version: 1, counts, as_of: '' }}
      dataIdentifiers={['EMAIL']}
      error={undefined}
      checked
      computing={false}
      consent="none"
      columns={[]}
      unconfirmed={false}
      unconfirmedBox={null}
      onExport={onExport}
      onRecount={() => {}}
      onLogin={async () => 'in'}
      {...over}
    />,
  )
  return onExport
}

describe('右欄', () => {
  it('換版重讀失敗、人數還在路上：舊數字標「重新計算中」', () => {
    rail({ verdict: judgeRail({ rereadFailed: true, waiting: true, checked: true, counts }), computing: true })
    expect(screen.getByText('重新計算中')).toBeTruthy()
  })
  it('重讀失敗但人數已經回來：不寫計算中', () => {
    rail({ verdict: judgeRail({ rereadFailed: true, waiting: false, checked: true, counts }) })
    expect(screen.queryByText('重新計算中')).toBeNull()
  })
  const slow = judgeRail({
    previewError: new ApiError(503, 'AUDIENCE_QUERY_TIMEOUT', null),
    rereadFailed: false,
    waiting: false,
    checked: false,
  })
  it.each([
    [false, 1],
    [true, 0],
  ])('算太久、沒勾（有未確認：%s）：按下去交給頁面 %s 次', (unconfirmed, times) => {
    const onExport = rail({ verdict: slow, data: undefined, checked: false, unconfirmed, error: new ApiError(503, 'AUDIENCE_QUERY_TIMEOUT', null) })
    fireEvent.click(screen.getByRole('button', { name: '不等人數，直接做…' }))
    expect(onExport).toHaveBeenCalledTimes(times)
  })
  it('有未確認時不寫「按下去會再請你確認」，也不指向不存在的說明', () => {
    rail({ unconfirmed: true })
    expect(screen.getByRole('button', { name: /匯出 9 人/ }).getAttribute('aria-describedby')).toBeNull()
  })

  describe('人數回不是角色問題的 403', () => {
    const refused = () => {
      const error = new ApiError(403, 'CSRF_INVALID', 'req-403')
      rail({ verdict: judgeRail({ previewError: error, rereadFailed: false, waiting: false, checked: true }), data: undefined, error })
    }
    it('標題是「暫時算不出人數」', () => {
      refused()
      expect(screen.getByText('暫時算不出人數')).toBeTruthy()
    })
    it('下面寫伺服器暫時無法回應與請求編號', () => {
      refused()
      const note = screen.getByRole('alert').textContent
      expect(note).toContain('伺服器暫時無法回應。')
      expect(note).toContain('請求編號：req-403')
    })
  })

  it.each([
    [false, '至少勾一種聯絡方式才能做。'],
    [true, null],
  ])('「不等人數，直接做…」（有勾：%s）的說明指向下面那一句', (checked, text) => {
    const error = new ApiError(503, 'AUDIENCE_QUERY_TIMEOUT', null)
    rail({ verdict: judgeRail({ previewError: error, rereadFailed: false, waiting: false, checked }), data: undefined, checked, error })
    const id = screen.getByRole('button', { name: '不等人數，直接做…' }).getAttribute('aria-describedby')
    expect(id ? document.getElementById(id)?.textContent : null).toBe(text)
  })
})
