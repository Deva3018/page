export type Side = 'CE' | 'PE'
export type Pricing = { base: number; sens: number; anchor: number }
export type Position = Pricing & { id: number; side: Side; strike: number; lot: number; lots: number; t: number; seq?: number }
export type Exit = { pos: number; lots: number; premium: number; t: number; seq?: number }

export const premium = (p: Pricing & { side: Side }, index: number) =>
  Math.max(0.05, p.base + (p.side === 'CE' ? 1 : -1) * (index - p.anchor) * p.sens)

// State as of replay time `now`; later trades stay hidden.
export function book(positions: Position[], exits: Exit[], now: number, index: number) {
  return positions.filter(p => p.t <= now).map(p => {
    const done = exits.filter(e => e.pos === p.id && e.t <= now)
    const left = p.lots - done.reduce((s, e) => s + e.lots, 0)
    const cur = premium(p, index)
    return {
      ...p, done, left, cur,
      realized: done.reduce((s, e) => s + (e.premium - p.base) * e.lots * p.lot, 0),
      unrealized: (cur - p.base) * left * p.lot,
      status: left === 0 ? 'Closed' : done.length ? 'Partially closed' : 'Open',
    }
  })
}
