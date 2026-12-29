
import { useEffect, useRef, useState } from 'react'
import { Candle, fmtTime } from './data'
import { load, save } from './store'

export type ChartType = 'Candles' | 'OHLC' | 'Line' | 'Area'

const AXIS = 66, TIME = 22

type Kind = 'H' | 'V' | 'T' | 'R' | 'L' | 'S'
type Pt = { t: number; p: number }
type Draw = { id: number; k: Kind; pts: Pt[]; color: string; width: number }
type Geo = {
  X: (t: number) => number
  Y: (p: number) => number
  FI: (t: number) => number
  T: (fi: number) => number
  atX: (x: number) => number
  P: (y: number) => number
}

const TOOLS: [Kind, string][] = [
  ['H', 'H-Line'],
  ['R', 'Rectangle'],
  ['L', 'Long R:R'],
  ['S', 'Short R:R'],
  ['T', 'Trend'],
  ['V', 'V-Line'],
]

const handles = (d: Draw, g: Geo, pw: number) => {
  const [a, b, c] = d.pts

  if (d.k === 'H') return [{ x: pw / 2, y: g.Y(a.p) }]
  if (d.k === 'V') return [{ x: g.X(a.t), y: 60 }]

  if (d.k === 'T' || d.k === 'R') {
    return [a, b].map(q => ({ x: g.X(q.t), y: g.Y(q.p) }))
  }

  return [
    { x: g.X(a.t), y: g.Y(a.p) },
    { x: g.X(a.t), y: g.Y(b.p) },
    { x: g.X(a.t), y: g.Y(c.p) },
    { x: g.X(b.t), y: g.Y(a.p) },
  ]
}

const hitBody = (d: Draw, g: Geo, x: number, y: number) => {
  const [a, b, c] = d.pts

  if (d.k === 'H') return Math.abs(y - g.Y(a.p)) < 12
  if (d.k === 'V') return Math.abs(x - g.X(a.t)) < 12

  const x1 = g.X(a.t), x2 = g.X(b.t)
  const y1 = g.Y(a.p), y2 = g.Y(b.p)

  if (d.k === 'T') {
    const dx = x2 - x1, dy = y2 - y1
    const u = Math.max(
      0,
      Math.min(
        1,
        ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)
      )
    )

    return Math.hypot(x - x1 - u * dx, y - y1 - u * dy) < 12
  }

  const ys = d.k === 'R' ? [y1, y2] : [y2, g.Y(c.p)]

  return (
    x >= Math.min(x1, x2) &&
    x <= Math.max(x1, x2) &&
    y >= Math.min(...ys) &&
    y <= Math.max(...ys)
  )
}

export default function Chart({
  data,
  type,
  theme,
  onDeleteChart,
}: {
  data: Candle[]
  type: ChartType
  theme: string
  onDeleteChart?: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  const [view, setView] = useState({ w: 8, off: -6, z: 1, y: 0 })
  const [cross, setCross] = useState<{ x: number; y: number } | null>(null)
  const [size, setSize] = useState({ W: 300, H: 300 })
  const [draws, setDraws] = useState<Draw[]>([])
  const [tool, setTool] = useState<Kind | null>(null)
  const [sel, setSel] = useState<number | null>(null)

  const loaded = useRef(false)
  const geo = useRef<Geo | null>(null)
  const drag = useRef<{ d: Draw; h: number; fi: number; p: number } | null>(null)
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const zone = useRef('plot')

  const clampW = (w: number) => Math.min(60, Math.max(1, w))
  const current = draws.find(d => d.id === sel)

  const patch = (id: number, p: Partial<Draw>) =>
    setDraws(a => a.map(d => (d.id === id ? { ...d, ...p } : d)))

  useEffect(() => {
    load<Draw[]>('drawings')
      .then(a => {
        if (a) setDraws(a)
        loaded.current = true
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (loaded.current) save('drawings', draws).catch(() => {})
  }, [draws])

  useEffect(() => {
    const el = ref.current!
    const ro = new ResizeObserver(() =>
      setSize({ W: el.clientWidth, H: el.clientHeight })
    )

    ro.observe(el)

    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      setView(v => ({
        ...v,
        w: clampW(v.w * (e.deltaY > 0 ? 0.9 : 1.1)),
      }))
    }

    el.addEventListener('wheel', wheel, { passive: false })

    return () => {
      ro.disconnect()
      el.removeEventListener('wheel', wheel)
    }
  }, [])

  useEffect(() => {
    const el = ref.current!
    const g = el.getContext('2d')!
    const dpr = devicePixelRatio || 1

    const { W, H } = size

    el.width = W * dpr
    el.height = H * dpr
    g.scale(dpr, dpr)

    const css = (n: string) => getComputedStyle(el).getPropertyValue(n)

    const [ink, grid, up, down, accent] = [
      '--ink',
      '--line',
      '--up',
      '--down',
      '--accent',
    ].map(css)

    g.font = '11px system-ui'

    const pw = W - AXIS
    const ph = H - TIME
    const vh = ph * 0.18
    const n = data.length

    const end = n - Math.round(view.off)
    const from = Math.max(0, end - Math.ceil(pw / view.w))
    const shown = data.slice(from, Math.max(from, end))

    if (!shown.length) return

    const hi = Math.max(...shown.map(k => k.h))
    const lo = Math.min(...shown.map(k => k.l))

    const range = ((hi - lo || 1) * 1.15) / view.z
    const mid = (hi + lo) / 2 + view.y * range

    const y = (p: number) =>
      ((mid + range / 2 - p) / range) * (ph - vh)

    const X = (fi: number) => pw - (end - fi - 0.5) * view.w
    const x = (i: number) => X(from + i)

    const line = (a: number, b: number, c: number, d: number) => {
      g.beginPath()
      g.moveTo(a, b)
      g.lineTo(c, d)
      g.stroke()
    }

    let step = 60000

    const gaps = data
      .slice(-30)
      .map((k, i, a) => (i ? k.t - a[i - 1].t : 0))
      .filter(v => v > 0)

    if (gaps.length) step = Math.min(...gaps)

    const FI = (t: number) => {
      if (t >= data[n - 1].t) {
        return n - 1 + (t - data[n - 1].t) / step
      }

      let a = 0, b = n - 1

      while (a < b) {
        const m = (a + b + 1) >> 1
        if (data[m].t <= t) a = m
        else b = m - 1
      }

      return a
    }

    const T = (fi: number) =>
      fi > n - 1
        ? data[n - 1].t + Math.round(fi - n + 1) * step
        : data[Math.max(0, Math.round(fi))].t

    const gm: Geo = {
      X: t => X(FI(t)),
      Y: y,
      FI,
      T,
      atX: px => end - 0.5 - (pw - px) / view.w,
      P: py => mid + range / 2 - (py / (ph - vh)) * range,
    }

    geo.current = gm

    for (let i = 0; i <= 5; i++) {
      const p = mid + range / 2 - (range * i) / 5
      g.strokeStyle = grid
      line(0, y(p), pw, y(p))
      g.fillStyle = ink
      g.fillText(p.toFixed(2), pw + 6, y(p) + 4)
    }

    const gapN = Math.max(1, Math.ceil(120 / view.w))

    for (let i = shown.length - 1; i >= 0; i -= gapN) {
      g.fillText(fmtTime(shown[i].t).slice(5), x(i) - 30, H - 7)
    }

    const mv = Math.max(...shown.map(k => k.v), 1)

    g.save()
    g.beginPath()
    g.rect(0, 0, pw, ph)
    g.clip()

    shown.forEach((k, i) => {
      const col = k.c >= k.o ? up : down
      const bw = Math.max(1, view.w * 0.7)

      g.fillStyle = g.strokeStyle = col
      g.globalAlpha = 0.35
      g.fillRect(
        x(i) - bw / 2,
        ph - (k.v / mv) * vh,
        bw,
        (k.v / mv) * vh
      )
      g.globalAlpha = 1

      if (type === 'Candles') {
        line(x(i), y(k.h), x(i), y(k.l))
        g.fillRect(
          x(i) - bw / 2,
          Math.min(y(k.o), y(k.c)),
          bw,
          Math.max(1, Math.abs(y(k.o) - y(k.c)))
        )
      } else if (type === 'OHLC') {
        line(x(i), y(k.h), x(i), y(k.l))
        line(x(i) - bw / 2, y(k.o), x(i), y(k.o))
        line(x(i), y(k.c), x(i) + bw / 2, y(k.c))
      }
    })

    if (type === 'Line' || type === 'Area') {
      g.strokeStyle = g.fillStyle = accent
      g.beginPath()

      shown.forEach((k, i) =>
        i ? g.lineTo(x(i), y(k.c)) : g.moveTo(x(i), y(k.c))
      )

      g.stroke()

      if (type === 'Area') {
        g.lineTo(x(shown.length - 1), ph)
        g.lineTo(x(0), ph)
        g.globalAlpha = 0.18
        g.fill()
        g.globalAlpha = 1
      }
    }

    for (const d of draws) {
      const [a, b, c] = d.pts

      g.strokeStyle = g.fillStyle = d.color
      g.lineWidth = d.width

      if (d.k === 'H') {
        const yy = Math.round(y(a.p)) + 0.5
        line(0, yy, pw, yy)
        g.fillText(a.p.toFixed(2), pw - 60, yy - 4)
      } else if (d.k === 'V') {
        const xx = Math.round(gm.X(a.t)) + 0.5
        line(xx, 0, xx, ph)
      } else if (d.k === 'T') {
        line(gm.X(a.t), y(a.p), gm.X(b.t), y(b.p))
      } else {
        const x1 = gm.X(a.t)
        const wd = gm.X(b.t) - x1

        if (d.k === 'R') {
          g.globalAlpha = 0.15
          g.fillRect(x1, y(a.p), wd, y(b.p) - y(a.p))
          g.globalAlpha = 1
          g.strokeRect(x1, y(a.p), wd, y(b.p) - y(a.p))
        } else {
          for (const [q, col] of [[b.p, up], [c.p, down]] as const) {
            g.fillStyle = col
            g.globalAlpha = 0.2
            g.fillRect(x1, y(a.p), wd, y(q) - y(a.p))
            g.globalAlpha = 1
          }

          line(x1, y(a.p), x1 + wd, y(a.p))

          const reward = Math.abs(b.p - a.p)
          const risk = Math.abs(a.p - c.p) || 0.05

          g.fillStyle = ink
          g.fillText(
            `Target ${b.p.toFixed(2)} (+${reward.toFixed(2)})`,
            x1 + 4,
            y(b.p) + (d.k === 'L' ? 12 : -4)
          )
          g.fillText(
            `SL ${c.p.toFixed(2)} (-${risk.toFixed(2)})`,
            x1 + 4,
            y(c.p) + (d.k === 'L' ? -4 : 12)
          )
          g.fillText(
            `R:R 1:${(reward / risk).toFixed(2)}`,
            x1 + 4,
            y(a.p) - 4
          )
        }
      }

      if (d.id === sel) {
        for (const h of handles(d, gm, pw)) {
          g.fillStyle = d.color
          g.beginPath()
          g.arc(h.x, h.y, 6, 0, 7)
          g.fill()
        }
      }

      g.lineWidth = 1
    }

    const last = shown[shown.length - 1]

    g.strokeStyle = accent
    g.setLineDash([4, 4])
    line(0, y(last.c), pw, y(last.c))

    let info = last

    if (cross && cross.x < pw) {
      const i = Math.min(
        shown.length - 1,
        Math.max(0, Math.floor((cross.x - x(0)) / view.w + 0.5))
      )

      info = shown[i]
      g.strokeStyle = ink
      line(x(i), 0, x(i), ph)
      line(0, cross.y, pw, cross.y)
    }

    g.restore()

    g.fillStyle = accent
    g.fillText(last.c.toFixed(2), pw + 6, y(last.c) + 4)

    g.fillStyle = ink
    g.fillText(
      `${fmtTime(info.t)}  O ${info.o}  H ${info.h}  L ${info.l}  C ${info.c}`,
      8,
      14
    )
  }, [data, type, theme, view, cross, size, draws, sel])

  const pos = (e: React.PointerEvent) => ({
    x: e.nativeEvent.offsetX,
    y: e.nativeEvent.offsetY,
  })

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    const p = pos(e)
    const g = geo.current
    const pw = size.W - AXIS

    pts.current.set(e.pointerId, p)
    e.currentTarget.setPointerCapture(e.pointerId)

    zone.current =
      p.x > pw ? 'price' : p.y > size.H - TIME ? 'time' : 'plot'

    drag.current = null

    if (!g || zone.current !== 'plot' || pts.current.size > 1) return

    const fi = g.atX(p.x)
    const price = g.P(p.y)

    if (tool) {
      const a = { t: g.T(fi), p: price }
      const far = g.T(fi + Math.max(10, 90 / view.w))
      const dir = tool === 'S' ? -1 : 1
      const unit = price - g.P(p.y - 40)

      const points =
        tool === 'H' || tool === 'V'
          ? [a]
          : tool === 'T' || tool === 'R'
            ? [a, { t: far, p: g.P(p.y - 60) }]
            : [
                a,
                { t: far, p: price + 2 * unit * dir },
                { t: a.t, p: price - unit * dir },
              ]

      const d: Draw = {
        id: Date.now(),
        k: tool,
        pts: points,
        color: '#2457d6',
        width: 1,
      }

      setDraws(list => [...list, d])
      setSel(d.id)
      setTool(null)
      return
    }

    const picked =
      current &&
      handles(current, g, pw).findIndex(
        h => Math.hypot(h.x - p.x, h.y - p.y) < 20
      )

    if (current && picked !== undefined && picked >= 0) {
      drag.current = { d: current, h: picked, fi, p: price }
      return
    }

    const found = [...draws]
      .reverse()
      .find(d => hitBody(d, g, p.x, p.y))

    setSel(found?.id ?? null)

    if (found) {
      drag.current = { d: found, h: -1, fi, p: price }
    } else {
      setCross(p)
    }
  }

  function move(e: React.PointerEvent) {
    const p = pos(e)
    const prev = pts.current.get(e.pointerId)
    const g = geo.current
    const s = drag.current

    if (!prev) {
      setCross(p)
      return
    }

    const other = [...pts.current].find(([id]) => id !== e.pointerId)?.[1]

    pts.current.set(e.pointerId, p)

    if (s && g && !other) {
      const fi = g.atX(p.x)
      const price = g.P(p.y)
      const { d, h } = s

      let next = d.pts.map(q => ({ ...q }))

      if (h < 0) {
        next = next.map(q => ({
          t: g.T(g.FI(q.t) + fi - s.fi),
          p: q.p + price - s.p,
        }))
      } else if (d.k === 'L' || d.k === 'S') {
        const [a, b, c] = next
        const dir = d.k === 'L' ? 1 : -1

        const clip = (v: number, side: number) =>
          side > 0 ? Math.max(v, a.p) : Math.min(v, a.p)

        if (h === 0) {
          a.p =
            dir > 0
              ? Math.min(b.p, Math.max(c.p, price))
              : Math.max(b.p, Math.min(c.p, price))

          a.t = c.t = g.T(fi)
        }

        if (h === 1) b.p = clip(price, dir)
        if (h === 2) c.p = clip(price, -dir)
        if (h === 3) b.t = g.T(fi)
      } else {
        next[h] = { t: g.T(fi), p: price }
      }

      patch(d.id, { pts: next })
      return
    }

    setCross(p)

    const dx = p.x - prev.x
    const dy = p.y - prev.y

    setView(v => {
      if (other) {
        const was = Math.hypot(prev.x - other.x, prev.y - other.y) || 1

        return {
          ...v,
          w: clampW(
            v.w * Math.hypot(p.x - other.x, p.y - other.y) / was
          ),
        }
      }

      if (zone.current === 'price') {
        return {
          ...v,
          z: Math.min(20, Math.max(0.1, v.z * Math.exp(-dy / 150))),
        }
      }

      if (zone.current === 'time') {
        return {
          ...v,
          w: clampW(v.w * Math.exp(dx / 150)),
        }
      }

      return {
        ...v,
        off: Math.min(
          Math.max(0, data.length - 2),
          Math.max(-40, v.off + dx / v.w)
        ),
        y: v.y + dy / size.H,
      }
    })
  }

  const up = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId)
    drag.current = null
  }

  const setPrice = (i: number, v: string) => {
    if (current && v !== '' && isFinite(+v)) {
      patch(current.id, {
        pts: current.pts.map((q, j) =>
          j === i ? { ...q, p: +v } : q
        ),
      })
    }
  }

  const bar = {
    display: 'flex',
    gap: 6,
    padding: 4,
    overflowX: 'auto',
    flex: 'none',
    whiteSpace: 'nowrap',
    alignItems: 'center',
  } as const

  return (
    <div className="chart" style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={bar}>
        {TOOLS.map(([k, label]) => (
          <button
            key={k}
            className={tool === k ? 'primary' : ''}
            onClick={() => {
              setTool(tool === k ? null : k)
              setSel(null)
            }}
          >
            {label}
          </button>
        ))}

        {draws.length > 0 && (
          <button
            onClick={() =>
              confirm('Ella drawings-um delete pannava?') && setDraws([])
            }
          >
            Clear all
          </button>
        )}

        {/* Delete Chart button */}
        {onDeleteChart && (
          <button
            onClick={() => {
              if (confirm('Are you sure you want to delete this chart?')) {
                onDeleteChart()
              }
            }}
            style={{
              color: '#ef4444',
              border: '1px solid #ef4444',
            }}
          >
            Delete Chart
          </button>
        )}
      </div>

      {current && (
        <div style={bar}>
          <input
            type="color"
            aria-label="Color"
            value={current.color}
            onChange={e =>
              patch(current.id, { color: e.target.value })
            }
          />

          <select
            aria-label="Thickness"
            value={current.width}
            onChange={e =>
              patch(current.id, { width: +e.target.value })
            }
          >
            {[1, 2, 3, 4].map(n => (
              <option key={n} value={n}>
                {n}px
              </option>
            ))}
          </select>

          {(current.k === 'H'
            ? ['Price']
            : current.k === 'L' || current.k === 'S'
              ? ['Entry', 'Target', 'SL']
              : []
          ).map((label, i) => (
            <label key={label}>
              {label}{' '}
              <input
                type="number"
                step="0.05"
                style={{ width: 90 }}
                value={+current.pts[i].p.toFixed(2)}
                onChange={e => setPrice(i, e.target.value)}
              />
            </label>
          ))}

          <button
            onClick={() => {
              setDraws(a => a.filter(d => d.id !== current.id))
              setSel(null)
            }}
          >
            Delete
          </button>
        </div>
      )}

      <canvas
        ref={ref}
        style={{ flex: 1, height: 0, minHeight: 0 }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={() => setCross(null)}
      />

      <button
        className="reset"
        onClick={() => setView({ w: 8, off: -6, z: 1, y: 0 })}
      >
        Reset view
      </button>
    </div>
  )
}
