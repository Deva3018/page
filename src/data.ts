export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number }
export const TFS = { '1m': 1, '2m': 2, '3m': 3, '5m': 5, '1h': 60, '1D': 1440 } as const
export type TF = keyof typeof TFS

// Times are kept as IST wall-clock stored in UTC fields.
function parseTime(s: string): number {
  const m = s.match(/^(\d{4})-(\d\d?)-(\d\d?)(?:[ T](\d\d?):(\d\d)(?::(\d\d))?)?/)
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0))
  const d = s.match(/^(\d\d?)[-/](\d\d?)[-/](\d{4})(?:[ T](\d\d?):(\d\d))?/)
  if (d) return Date.UTC(+d[3], +d[2] - 1, +d[1], +(d[4] ?? 0), +(d[5] ?? 0))
  return NaN
}

export function parseCSV(text: string) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(x => x.trim())
  const cells = (l: string) => l.split(',').map(x => x.trim().replace(/^"|"$/g, ''))
  const head = cells(lines[0] ?? '').map(x => x.toLowerCase())
  const col = (n: string) => head.indexOf(n)
  const [o, h, l, c, v, ts, date, time, ep] =
    ['open', 'high', 'low', 'close', 'volume', 'timestamp', 'date', 'time', 'epoch'].map(col)
  if ([o, h, l, c].some(i => i < 0)) throw new Error('Open, High, Low, Close columns venum.')
  if (ts < 0 && date < 0 && ep < 0) throw new Error('Timestamp, Date or Epoch column venum.')
  const map = new Map<number, Candle>()
  let bad = 0
  for (const line of lines.slice(1)) {
    const r = cells(line)
    let t = ts >= 0 ? parseTime(r[ts] ?? '')
      : date >= 0 ? parseTime(`${r[date]} ${time >= 0 ? r[time] : ''}`.trim()) : NaN
    if (isNaN(t) && ep >= 0 && r[ep]) t = (+r[ep] < 1e11 ? +r[ep] * 1000 : +r[ep]) + 19800000
    const n = [o, h, l, c].map(i => (r[i] ? Number(r[i]) : NaN))
    if (isNaN(t) || n.some(x => !isFinite(x)) || n[1] < n[2]) { bad++; continue }
    map.set(t, { t, o: n[0], h: n[1], l: n[2], c: n[3], v: v >= 0 ? +r[v] || 0 : 0 })
  }
  if (!map.size) throw new Error('Valid rows edhuvum illa.')
  return { candles: [...map.values()].sort((a, b) => a.t - b.t), bad }
}

const bucket = (t: number, n: number) => {
  const day = Math.floor(t / 86400000)
  return n === 1440 ? day * 10000 : day * 10000 + Math.floor((t / 60000 - day * 1440 - 555) / n)
}
const merge = (a: Candle, b: Candle): Candle =>
  ({ t: a.t, o: a.o, h: Math.max(a.h, b.h), l: Math.min(a.l, b.l), c: b.c, v: a.v + b.v })

export function aggregate(base: Candle[], n: number) {
  const out: Candle[] = [], start: number[] = [], of: number[] = []
  let last = NaN
  base.forEach((k, i) => {
    const b = bucket(k.t, n)
    if (b !== last) { out.push({ ...k }); start.push(i); last = b }
    else out[out.length - 1] = merge(out[out.length - 1], k)
    of.push(out.length - 1)
  })
  return { out, start, of }
}
// Candles up to base index i, with the last one only partly formed (no look-ahead).
export function visible(base: Candle[], a: ReturnType<typeof aggregate>, i: number) {
  if (!base.length) return []
  const k = a.of[i]
  return [...a.out.slice(0, k), base.slice(a.start[k], i + 1).reduce(merge)]
}
export const fmtTime = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ')
