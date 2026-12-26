// 平台時區換算（audience.md §3.1）：畫面選的日期、時間一律以平台時區解讀，不用瀏覽器時區

const pad = (n: number) => String(n).padStart(2, '0')

/** `Date.UTC` 會把 0–99 年當成 1900 年代；日期欄逐字打年份時會先送出 0002、0020 */
function utc(year: number, month: number, day: number, hour: number, minute: number, second: number): number {
  const at = new Date(Date.UTC(2000, month - 1, day, hour, minute, second))
  at.setUTCFullYear(year, month - 1, day)
  return at.getTime()
}

/** 某個瞬間在該時區相對 UTC 的分鐘數 */
function offsetMinutes(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    era: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(at))
  const text = (type: string) => parts.find((p) => p.type === type)?.value
  const get = (type: string) => Number(text(type))
  // 西元 1 年 1 月 1 日往西的時區會落到西元前
  const year = text('era') === 'BC' ? 1 - get('year') : get('year')
  const local = utc(year, get('month'), get('day'), get('hour'), get('minute'), get('second'))
  return Math.round((local - Math.floor(at / 1000) * 1000) / 60_000)
}

function offsetText(minutes: number): string {
  const abs = Math.abs(minutes)
  return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

/** `YYYY-MM-DD` 或 `YYYY-MM-DDTHH:mm[:ss]`（平台時區）→ 帶偏移的 ISO-8601；格式不對回空字串 */
export function toIso(local: string, zone: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?$/.exec(local)
  if (!m) return ''
  const [, y, mo, d, h = '00', mi = '00', s = '00'] = m
  const wall = utc(Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s))
  // 兩次逼近：跨日光節約切換時以實際時刻的偏移為準
  let offset = offsetMinutes(wall, zone)
  offset = offsetMinutes(wall - offset * 60_000, zone)
  return `${y}-${mo}-${d}T${h}:${mi}:${s}${offsetText(offset)}`
}

/** ISO-8601 → 平台時區的 `YYYY-MM-DDTHH:mm[:ss]`（秒為 0 時省略） */
export function toLocal(iso: string, zone: string): string {
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return ''
  const shifted = new Date(at + offsetMinutes(at, zone) * 60_000).toISOString()
  return shifted.slice(17, 19) === '00' ? shifted.slice(0, 16) : shifted.slice(0, 19)
}

export function addDays(date: string, days: number): string {
  const at = Date.parse(`${date}T00:00:00Z`)
  return Number.isNaN(at) ? '' : new Date(at + days * 86_400_000).toISOString().slice(0, 10)
}

/** 「Asia/Taipei，GMT+8」 */
export function zoneLabel(zone: string, now = Date.now()): string {
  const minutes = offsetMinutes(now, zone)
  const abs = Math.abs(minutes)
  const rest = abs % 60 ? `:${pad(abs % 60)}` : ''
  return `${zone}，GMT${minutes < 0 ? '-' : '+'}${Math.floor(abs / 60)}${rest}`
}
