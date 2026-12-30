import { describe, expect, it } from 'vitest'
import { durationKey, durationSeconds, durationWords } from '../../../src/pages/review/duration'

describe('duration', () => {
  it.each([
    ['P7D', 604800, '7 天'], ['PT168H', 604800, '7 天'], ['P1DT12H', 129600, '1 天 12 小時'], ['PT90M', 5400, '1 小時 30 分鐘'],
    ['PT90061S', 90061, '1 天 1 小時 1 分鐘 1 秒'], ['P0D', 0, '0 秒'],
  ])('%s', (iso, seconds, words) => expect([durationSeconds(iso), durationWords(iso)]).toEqual([seconds, words]))
  it.each(['PT1.5S', '-P1D', '+P1D', 'p7d', 'P', 'PT', 'P1DT', 'P1W', ''])('讀不懂的「%s」照原字串比', (v) => {
    expect([durationSeconds(v), durationKey(v)]).toEqual([null, v])
  })
  it('不是字串', () => expect([durationWords(5), durationWords(undefined), durationWords('p7d')]).toEqual(['未設定', '未設定', 'p7d']))
})
