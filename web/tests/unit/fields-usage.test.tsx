// @vitest-environment jsdom
/** 「用在」：只有受眾或只有旅程時，和退訂欄位的接法 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { Usage, type OptOut } from '../../src/pages/fields/cells'

afterEach(cleanup)

it.each<[number, number, OptOut | undefined, string]>([
  [1, 0, true, '1 個受眾、退訂欄位'],
  [0, 2, true, '2 個旅程、退訂欄位'],
  [0, 2, 'unknown', '2 個旅程'],
  [0, 0, undefined, '還沒用到'],
  [1, 1, undefined, '1 個受眾、1 個旅程'],
])('受眾 %i、旅程 %i、退訂 %s', (audiences, journeys, optOut, want) => {
  const { container } = render(<Usage used={{ audiences, journeys }} optOut={optOut} />)
  expect(container.textContent).toBe(want)
})
