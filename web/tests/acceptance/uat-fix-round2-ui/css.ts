/**
 * uat-fix-round2-ui：照 app.css＋行內 style 算出元素在某個視窗寬度下吃到的值（jsdom 不算版面、不解 var()）。
 * 只算「寫了什麼」，不量版面；margin／padding／inset 的簡寫會展開，哪一種寫法都看得到。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { rules } from '../uat-fix-journey-ui/css'

const tokensCss = readFileSync(resolve(__dirname, '../../../src/styles/tokens.css'), 'utf8')
const tokens = new Map([...tokensCss.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))

/** var() 換成 tokens.css 的值 */
export function value(v: string | undefined): string | undefined {
  if (v === undefined) return undefined
  let out = v
  for (let i = 0; i < 5 && out.includes('var('); i++) out = out.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, k, d) => tokens.get(k) ?? d ?? '')
  return out.trim().toLowerCase()
}

const applies = (media: string, width: number) =>
  !/prefers-|print/.test(media) &&
  [...media.matchAll(/(min|max)-width:\s*(\d+)px/g)].every(([, k, v]) => (k === 'min' ? width >= Number(v) : width <= Number(v)))

type Score = [number, number, number]
const add = (a: Score, b: Score): Score => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const cmp = (a: Score, b: Score) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

function splitTop(s: string, sep = ','): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i <= s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (i === s.length || (depth === 0 && (sep === ' ' ? /\s/.test(s[i]) : s[i] === sep))) {
      out.push(s.slice(from, i).trim())
      from = i + 1
    }
  }
  return out.filter(Boolean)
}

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

const SIDES = ['top', 'right', 'bottom', 'left']
function expand(prop: string, v: string): [string, string][] {
  const four = (names: string[]): [string, string][] => {
    const p = splitTop(v, ' ')
    const [t, r = t, b = t, l = r] = p
    return [t, r, b, l].map((x, i) => [names[i], x])
  }
  if (prop === 'margin' || prop === 'padding') return four(SIDES.map((s) => `${prop}-${s}`))
  if (prop === 'inset') return four(SIDES)
  if (prop === 'margin-block' || prop === 'padding-block') {
    const [a, b = a] = splitTop(v, ' ')
    const base = prop.split('-')[0]
    return [[`${base}-top`, a], [`${base}-bottom`, b]]
  }
  if (prop === 'background' || prop === 'background-color') return [['background', v]]
  if (prop === 'border') {
    const color = /(var\(--color-[\w-]+\)|transparent|#\w+|rgba?\([^)]*\))\s*$/.exec(v)?.[1]
    return color ? [['border-color', color]] : []
  }
  return [[prop, v]]
}

function declarations(body: string, into: Record<string, string>) {
  for (const d of body.split(';')) {
    const i = d.indexOf(':')
    if (i < 0) continue
    const v = d.slice(i + 1).replace('!important', '').trim().replace(/\s+/g, ' ')
    for (const [p, x] of expand(d.slice(0, i).trim(), v)) into[p] = x
  }
}

/** @param hover 假裝滑鼠移在上面 */
export function cascaded(el: Element, width: number, hover = false): Record<string, string> {
  const hits: { score: Score; order: number; body: string }[] = []
  rules.forEach((r, order) => {
    if (!applies(r.media, width) || r.selector.includes('::')) return
    const sel = hover ? r.selector.replace(/(?<!not\():hover\b/g, '') : r.selector
    let ok: boolean
    try {
      ok = el.matches(sel || '*')
    } catch {
      ok = false
    }
    if (ok) hits.push({ score: specificity(r.selector), order, body: r.body })
  })
  hits.sort((a, b) => cmp(a.score, b.score) || a.order - b.order)
  const out: Record<string, string> = {}
  for (const h of hits) declarations(h.body, out)
  declarations(el.getAttribute('style') ?? '', out)
  return out
}

/** 會繼承的屬性：往上找第一個有寫的（CSS 沒寫才看 SVG 屬性） */
export function inherited(el: Element | null, prop: string, width: number): string | undefined {
  for (let n = el; n; n = n.parentElement) {
    const v = cascaded(n, width)[prop] ?? (n.namespaceURI?.includes('svg') ? n.getAttribute(prop) : null)
    if (v && v !== 'inherit') return v
  }
  return undefined
}
