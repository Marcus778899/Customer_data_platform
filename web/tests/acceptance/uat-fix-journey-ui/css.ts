/**
 * uat-fix-journey-ui：讀 app.css、照「分數＋先後」算出某個元素在某個視窗寬度下實際吃到的宣告。
 * jsdom 不算斷點也不解 var()，所以自己算；值保留原文（var(--x)）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const appCss = readFileSync(resolve(__dirname, '../../../src/styles/app.css'), 'utf8').replace(/\r\n/g, '\n')

interface Rule { media: string; selector: string; body: string }

function parse(src: string, media = ''): Rule[] {
  const out: Rule[] = []
  let at = 0
  while (at < src.length) {
    const open = src.indexOf('{', at)
    if (open < 0) break
    let depth = 1
    let end = open + 1
    for (; end < src.length && depth > 0; end++) depth += src[end] === '{' ? 1 : src[end] === '}' ? -1 : 0
    const head = src.slice(at, open).replace(/^[^{}]*;\s*(?=[^"']*$)/, '').trim()
    const body = src.slice(open + 1, end - 1)
    if (head.startsWith('@media')) out.push(...parse(body, `${media} ${head}`))
    else if (!head.startsWith('@')) for (const s of splitTop(head)) out.push({ media, selector: s, body })
    at = end
  }
  return out
}

/** 只在最外層的逗號切開 */
function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i <= s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (i === s.length || (s[i] === ',' && depth === 0)) {
      out.push(s.slice(from, i).trim())
      from = i + 1
    }
  }
  return out.filter(Boolean)
}

export const rules = parse(appCss.replace(/\/\*[\s\S]*?\*\//g, ''))

const applies = (media: string, width: number) =>
  !/prefers-|print/.test(media) &&
  [...media.matchAll(/(min|max)-width:\s*(\d+)px/g)].every(([, k, v]) => (k === 'min' ? width >= Number(v) : width <= Number(v)))

type Score = [number, number, number]
const add = (a: Score, b: Score): Score => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const cmp = (a: Score, b: Score) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

function specificity(sel: string): Score {
  let score: Score = [0, 0, 0]
  let rest = ''
  for (let i = 0; i < sel.length; i++) {
    const m = /^:(not|is|has|where)\(/.exec(sel.slice(i))
    if (!m) {
      rest += sel[i]
      continue
    }
    let depth = 1
    let j = i + m[0].length
    for (; j < sel.length && depth > 0; j++) depth += sel[j] === '(' ? 1 : sel[j] === ')' ? -1 : 0
    const args = splitTop(sel.slice(i + m[0].length, j - 1)).map(specificity).sort(cmp)
    if (m[1] !== 'where' && args.length) score = add(score, args[args.length - 1])
    rest += ' '
    i = j - 1
  }
  const attrs = rest.match(/\[[^\]]*\]/g)?.length ?? 0
  rest = rest.replace(/\[[^\]]*\]/g, ' ')
  const elements = rest.match(/(^|[\s>+~])[a-zA-Z][\w-]*|::[\w-]+/g)?.length ?? 0
  return add(score, [rest.match(/#[\w-]+/g)?.length ?? 0, attrs + (rest.match(/\.[\w-]+|(?<!:):(?!:)[\w-]+/g)?.length ?? 0), elements])
}

/** 簡寫展開成測試要看的長寫 */
function expand(prop: string, value: string): [string, string][] {
  if (prop === 'background' || prop === 'background-color') return [['background', value]]
  if (prop === 'border') {
    const color = /(var\(--color-[\w-]+\)|transparent|#\w+|rgba?\([^)]*\))\s*$/.exec(value)?.[1]
    return color ? [['border-color', color]] : []
  }
  return [[prop, value]]
}

/** jsdom 不認得的選擇器當作不符合 */
function matches(el: Element, sel: string): boolean {
  try {
    return el.matches(sel)
  } catch {
    return false
  }
}

/**
 * @param width 視窗寬
 * @param hover 要假裝成立的互動虛擬類別（例 ['hover']）
 */
export function styleOf(el: Element, width: number, hover: string[] = []): Record<string, string> {
  const hits: { score: Score; order: number; body: string }[] = []
  rules.forEach((r, order) => {
    if (!applies(r.media, width) || r.selector.includes('::')) return
    let sel = r.selector
    for (const state of hover) sel = sel.replace(new RegExp(`(?<!\\()(?<!not\\()\\:${state}\\b`, 'g'), '')
    if (matches(el, sel)) hits.push({ score: specificity(r.selector), order, body: r.body })
  })
  hits.sort((a, b) => cmp(a.score, b.score) || a.order - b.order)
  const out: Record<string, string> = {}
  for (const h of hits) {
    for (const d of h.body.split(';')) {
      const i = d.indexOf(':')
      if (i < 0) continue
      for (const [p, v] of expand(d.slice(0, i).trim(), d.slice(i + 1).trim().replace(/\s+/g, ' '))) out[p] = v
    }
  }
  return out
}

/** 把 html 掛到 body，回傳帶 data-t 的那個元素 */
export function mount(html: string): HTMLElement {
  document.body.innerHTML = html
  const el = document.querySelector<HTMLElement>('[data-t]')
  if (!el) throw new Error(`html 裡沒有 data-t：${html}`)
  return el
}
