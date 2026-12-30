// @vitest-environment jsdom
/**
 * F-10（docs/ui/uat-fix-v0.5.0.md 1.2、2.1 A-1、A-4～A-8、A-14、A-15）：按不了的按鈕全站同一種樣子。
 * 矩陣：按鈕種類 × 能按／不能按（disabled、aria-disabled）／送出中 × 一般頁、對話框、錯誤框。
 */
import { describe, expect, it } from 'vitest'
import { appCss, mount, styleOf } from './css'

const KINDS = {
  主要按鈕: 'btn',
  次要按鈕: 'btn secondary',
  危險按鈕: 'btn danger',
  實心危險按鈕: 'btn danger-solid',
  中性按鈕: 'btn ghost-dark',
  導覽中性按鈕: 'btn ghost',
  小按鈕: 'btn secondary sm',
  連結按鈕: 'btn link',
} as const

const PLACES: Record<string, (b: string) => string> = {
  一般頁: (b) => `<main><div>${b}</div></main>`,
  對話框: (b) => `<div class="dlg" role="dialog"><div class="acts">${b}</div></div>`,
  錯誤框: (b) => `<div class="msg error"><div class="acts">${b}</div></div>`,
  錯誤提示條: (b) => `<div class="msg error banner"><div class="acts">${b}</div></div>`,
  登入表單: (b) => `<form class="login-form">${b}</form>`,
  改密碼表單: (b) => `<form class="pw-form">${b}</form>`,
  旅程頁動作列: (b) => `<div class="jh-acts">${b}</div>`,
  編輯頁標頭: (b) => `<div class="eh"><div class="acts2">${b}</div></div>`,
  大搜尋列: (b) => `<div class="search-big">${b}</div>`,
}
const WIDTHS = [375, 1440]

const PROPS = ['background', 'color', 'border-color', 'opacity', 'cursor', 'filter'] as const
const look = (cls: string, attrs: string, place: (b: string) => string, width: number, states: string[] = []) => {
  const s = styleOf(mount(place(`<button type="button" class="${cls}" ${attrs} data-t>儲存</button>`)), width, states)
  return Object.fromEntries(PROPS.map((p) => [p, s[p]])) as Record<(typeof PROPS)[number], string | undefined>
}

const GREY = {
  background: 'var(--color-neutral-bg)',
  color: 'var(--color-text-muted)',
  'border-color': 'var(--color-border)',
  cursor: 'not-allowed',
  opacity: '1',
}
const GREY_LINK = { ...GREY, background: 'transparent', 'border-color': 'transparent' }
/**
 * 原生 disabled 只驗程式裡真的有的組合。規格指定的 CSS 蓋不到、目前也沒有這種按鈕的不列：
 * 實心危險、連結，以及錯誤框裡的次要按鈕（它們只用 aria-disabled）。
 */
const offAttrs = (place: string, cls: string) => [
  ...(cls.includes('danger-solid') || cls.includes('link') || (place.startsWith('錯誤') && cls.includes('secondary')) ? [] : ['disabled']),
  'aria-disabled="true"',
]

describe.each(Object.entries(PLACES))('放在%s', (placeName, place) => {
  describe.each(Object.entries(KINDS))('%s', (_kind, cls) => {
    const OFF_ATTRS = offAttrs(placeName, cls)
    const grey = cls.includes('link') ? GREY_LINK : GREY

    it.each(OFF_ATTRS)('不能按（%s）：灰底、灰字、淺灰框、not-allowed、不變淡', (attr) => {
      for (const w of WIDTHS) expect(look(cls, attr, place, w), `${w}`).toMatchObject(grey)
    })

    it.each(OFF_ATTRS)('不能按（%s）：滑鼠移上去、按下去也不變色', (attr) => {
      for (const w of WIDTHS) {
        const s = look(cls, attr, place, w, ['hover', 'active'])
        expect(s, `${w}`).toMatchObject(grey)
        expect([undefined, 'none'], `${w} filter=${s.filter}`).toContain(s.filter)
      }
    })

    it('能按：不是灰的、不變淡、pointer', () => {
      const s = look(cls, '', place, 1440)
      expect(s.cursor).toBe('pointer')
      expect(s.opacity).toBeUndefined()
      expect(s.background).not.toBe(GREY.background)
    })

    it('送出中（btn-busy）：顏色跟能按時一樣、變淡、progress', () => {
      for (const w of WIDTHS) {
        const on = look(cls, '', place, w)
        const busy = look(`${cls} btn-busy`, 'aria-disabled="true"', place, w)
        expect([busy.background, busy.color, busy['border-color']], `${w}`).toEqual([on.background, on.color, on['border-color']])
        expect(busy.cursor).toBe('progress')
        expect(Number(busy.opacity)).toBeGreaterThan(0)
        expect(Number(busy.opacity)).toBeLessThan(1)
      }
    })
  })
})

describe('同時有 off', () => {
  const place = PLACES.一般頁
  it('off、沒有 btn-busy：跟其他不能按的一樣', () => {
    for (const cls of ['btn off', 'btn secondary off']) expect(look(cls, 'aria-disabled="true"', place, 1440), cls).toMatchObject(GREY)
  })
  it('off ＋ btn-busy（下載 CSV、查結果）：照送出中', () => {
    for (const cls of ['btn', 'btn secondary']) {
      const on = look(cls, '', place, 1440)
      const busy = look(`${cls} off btn-busy`, 'aria-disabled="true"', place, 1440)
      expect([busy.background, busy.color, busy['border-color'], busy.cursor], cls).toEqual([on.background, on.color, on['border-color'], 'progress'])
    }
  })
})

describe('選中的分段按鈕', () => {
  const seg = (attrs: string, pressed = true) =>
    styleOf(mount(`<div class="seg" role="group"><button type="button" class="btn secondary sm" aria-pressed="${pressed}" ${attrs} data-t>全部符合</button></div>`), 1440)
  it('停用（disabled）：深灰底白字', () => {
    expect(seg('disabled')).toMatchObject({
      background: 'var(--color-neutral-fg)',
      'border-color': 'var(--color-neutral-fg)',
      color: 'var(--color-primary-text)',
      cursor: 'not-allowed',
      opacity: '1',
    })
  })
  it('能按：照舊是主色底白字', () => {
    expect(seg('')).toMatchObject({ background: 'var(--color-primary)', color: 'var(--color-primary-text)' })
  })
  it('沒選中的那顆停用：一般的灰', () => {
    expect(seg('disabled', false)).toMatchObject(GREY)
  })
})

it('舊的「變淡」寫法不留：.btn 的停用規則沒有 0.6', () => {
  expect(appCss).not.toMatch(/\.btn[^{}]*\[aria-disabled="true"\][^{}]*\{[^}]*opacity:\s*0?\.6\b/)
})
