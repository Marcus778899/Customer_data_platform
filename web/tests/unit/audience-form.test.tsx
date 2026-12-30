// @vitest-environment jsdom
/** 算不出來時的兩個邊界：受眾被別人刪掉後不再指向受眾頁；受眾頁（不是編輯頁）的樣本照舊給重試 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from '../../src/api/client'
import { CountCard } from '../../src/audience/CountCard'
import { SamplePanel } from '../../src/audience/SamplePanel'

afterEach(cleanup)

const invalid = new ApiError(400, 'VALIDATION_FAILED', null)
const nothing = () => undefined
const names = { field: nothing, event: nothing, audience: nothing, zone: undefined }
const panel = (props: { editing?: boolean; locked?: boolean }) =>
  render(
    <SamplePanel
      sample={undefined}
      definition={undefined}
      names={names}
      error={invalid}
      total={undefined}
      onRetry={nothing}
      onShuffle={nothing}
      {...props}
    />,
  )
const card = (locked: { savedId?: string }) =>
  render(<CountCard estimate={undefined} error={invalid} busy={false} excluding={false} onRetry={nothing} locked={locked} />)

describe('算不出來時', () => {
  it('沒有可以看的受眾頁（還沒存過、已被刪除）：只寫第一句、沒有連結', () => {
    card({})
    expect(screen.getByRole('alert').textContent).toBe('這個受眾用到只有管理員能用的欄位，這一頁算不出人數。')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('受眾編號含特殊字元：連結要編碼', () => {
    card({ savedId: 'a/b c' })
    expect(screen.getByRole('link', { name: '受眾頁' }).getAttribute('href')).toBe('/audience/a%2Fb%20c')
  })

  it('不是編輯頁：400 照舊是載入失敗＋重試', () => {
    panel({})
    expect(screen.getByRole('alert').textContent).toBe('樣本載入失敗，人數不受影響。')
    expect(screen.getByRole('button', { name: '重試' })).toBeTruthy()
  })

  it('編輯頁：400 不給重試', () => {
    panel({ editing: true })
    expect(screen.getByRole('alert').textContent).toBe('條件改好後，這裡會出現樣本。')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
