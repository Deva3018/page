import { useEffect, useMemo, useState } from 'react'
import Chart, { ChartType } from './Chart'
import Panels, { Sim } from './Panels'
import { aggregate, Candle, fmtTime, parseCSV, TF, TFS, visible } from './data'
import { Exit, Position } from './trade'
import { load, save } from './store'

export type Workspace = {
  theme: 'light' | 'dark'; tf: TF; type: ChartType; now: number; speed: number
  from: string; to: string; sim: Sim; positions: Position[]; exits: Exit[]
  startingBalance: number
}
const initial: Workspace = {
  theme: 'light', tf: '1m', type: 'Candles', now: 0, speed: 2, from: '', to: '',
  sim: { side: 'CE', strike: 80000, base: 200, sens: 0.5, lots: 1, lot: 20, anchor: 0 },
  positions: [], exits: [], startingBalance: 100000,
}

export default function App() {
  const [ws, setWs] = useState(initial)
  const [data, setData] = useState<Candle[]>([])
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [full, setFull] = useState(false)
  const [msg, setMsg] = useState('')
  const set = (p: Partial<Workspace>) => setWs(w => ({ ...w, ...p }))

  useEffect(() => {
    Promise.all([load<Candle[]>('data'), load<Workspace>('ws')])
      .then(([d, w]) => { if (d) setData(d); if (w) setWs({ ...initial, ...w, startingBalance: w?.startingBalance ?? initial.startingBalance }); setReady(true) })
      .catch(() => setMsg('Saved workspace read panna mudiyala. Autosave off.'))
  }, [])
  useEffect(() => { if (ready) save('ws', ws).catch(() => setMsg('Save fail aachu.')) }, [ws, ready])
  useEffect(() => { document.documentElement.dataset.theme = ws.theme }, [ws.theme])

  const base = useMemo(() => data.filter(k => {
    const d = fmtTime(k.t).slice(0, 10)
    return (!ws.from || d >= ws.from) && (!ws.to || d <= ws.to)
  }), [data, ws.from, ws.to])
  const agg = useMemo(() => aggregate(base, TFS[ws.tf]), [base, ws.tf])
  let i = 0
  for (let lo = 0, hi = base.length - 1; lo <= hi;) {
    const m = (lo + hi) >> 1
    if (base[m].t <= ws.now) { i = m; lo = m + 1 } else hi = m - 1
  }
  const shown = useMemo(() => visible(base, agg, i), [base, agg, i])
  const go = (j: number) => { if (base.length) set({ now: base[Math.max(0, Math.min(base.length - 1, j))].t }) }
  const endOf = (k: number) => (agg.start[k + 1] ?? base.length) - 1
  const next = () => { if (!base.length) return; const k = agg.of[i]; go(i < endOf(k) ? endOf(k) : endOf(Math.min(k + 1, agg.out.length - 1))) }
  const prev = () => { if (!base.length) return; go(agg.start[agg.of[i]] - 1) }

  useEffect(() => {
    if (!playing) return
    if (i >= base.length - 1) { setPlaying(false); return }
    const id = setTimeout(next, 1000 / ws.speed)
    return () => clearTimeout(id)
  }, [playing, i, ws.speed, agg])

  async function upload(file?: File) {
    if (!file) return
    try {
      const { candles, bad } = parseCSV(await file.text())
      setPlaying(false)
      setData(candles)
      await save('data', candles)
      set({ now: candles[0].t, from: '', to: '', positions: [], exits: [], sim: { ...ws.sim, anchor: candles[0].c } })
      setMsg(`${candles.length} candles loaded, ${bad} invalid rows skipped.`)
    } catch (e) { setMsg((e as Error).message) }
  }
  const toggleFull = () => {
    setFull(!full)
    if (!full) document.documentElement.requestFullscreen?.().catch(() => {})
    else if (document.fullscreenElement) document.exitFullscreen()
  }

  return (
    <div className={full ? 'app full' : 'app'}>
      <header>
        {!full && <strong>Index Replay</strong>}
        {!full && <label className="btn">Upload CSV<input type="file" accept=".csv,text/csv,text/comma-separated-values,application/vnd.ms-excel" hidden onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} /></label>}
        <select aria-label="Timeframe" value={ws.tf} onChange={e => set({ tf: e.target.value as TF })}>
          {Object.keys(TFS).map(t => <option key={t}>{t}</option>)}
        </select>
        <select aria-label="Chart type" value={ws.type} onChange={e => set({ type: e.target.value as ChartType })}>
          {['Candles', 'OHLC', 'Line', 'Area'].map(t => <option key={t}>{t}</option>)}
        </select>
        {!full && <label>From <input type="date" value={ws.from} onChange={e => set({ from: e.target.value })} /></label>}
        {!full && <label>To <input type="date" value={ws.to} onChange={e => set({ to: e.target.value })} /></label>}
        <button onClick={() => set({ theme: ws.theme === 'light' ? 'dark' : 'light' })}>{ws.theme === 'light' ? 'Dark' : 'Light'}</button>
        <button onClick={toggleFull}>{full ? 'Exit full screen' : 'Full screen'}</button>
      </header>
      {msg && !full && <p role="status">{msg}</p>}
      {base.length ? <Chart data={shown} type={ws.type} theme={ws.theme} /> : <div className="chart empty">Chart paaka oru CSV upload pannunga.</div>}
      <nav>
        <button onClick={() => go(0)}>First</button>
        <button onClick={prev}>Previous</button>
        <button className="primary" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
        <button onClick={next}>Next</button>
        <button onClick={() => { setPlaying(false); prev() }}>Reverse 1</button>
        <button onClick={() => go(base.length - 1)}>Latest</button>
        <select aria-label="Speed" value={ws.speed} onChange={e => set({ speed: +e.target.value })}>
          {[1, 2, 5, 10].map(s => <option key={s} value={s}>{s}x</option>)}
        </select>
      </nav>
      {!full && base.length > 0 && <Panels
  ws={ws}
  set={set}
  now={base[i].t}
  index={base[i].c}
  cycleStart={base[0].t}
/>}
    </div>
  )
}
