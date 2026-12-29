
export type Side = 'CE' | 'PE'
export type Pricing = { base: number; sens: number; anchor: number }

export type Position = Pricing & {
  id: number
  side: Side
  strike: number
  lot: number
  lots: number
  t: number
  seq?: number
}

export type Exit = {
  pos: number
  lots: number
  premium: number
  t: number
  seq?: number
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const EXPIRY_DECAY_MS = 24 * 60 * 60 * 1000
const MIN_PREMIUM = 0.05
const MIN_FACTOR = 0.5
const MAX_FACTOR = 2

export function premium(
  p: Pricing & { side: Side },
  index: number,
  now: number,
  cycleStart: number
): number {
  const base = Math.max(MIN_PREMIUM, p.base)

  // Seven-day repeating expiry cycle
  const elapsed = Math.max(0, now - cycleStart)
  const weekTime = elapsed % WEEK_MS

  // CE and PE price movement
  const direction = p.side === 'CE' ? 1 : -1

  const rawPremium =
    base + direction * (index - p.anchor) * p.sens

  // Keep normal weekly premium within a fixed range
  const minPrice = Math.max(MIN_PREMIUM, base * MIN_FACTOR)
  const maxPrice = base * MAX_FACTOR

  const boundedPremium = Math.min(
    maxPrice,
    Math.max(minPrice, rawPremium)
  )

  // Last 24 hours: decay towards ₹0.05
  const expiryStart = WEEK_MS - EXPIRY_DECAY_MS

  if (weekTime >= expiryStart) {
    const progress =
      (weekTime - expiryStart) / EXPIRY_DECAY_MS

    return Math.max(
      MIN_PREMIUM,
      boundedPremium +
        (MIN_PREMIUM - boundedPremium) * progress
    )
  }

  // Next week automatically restarts from base premium
  return boundedPremium
}

// State as of replay time
export function book(
  positions: Position[],
  exits: Exit[],
  now: number,
  index: number,
  cycleStart: number
) {
  return positions
    .filter(p => p.t <= now)
    .map(p => {
      const done = exits.filter(
        e => e.pos === p.id && e.t <= now
      )

      const left =
        p.lots -
        done.reduce((sum, e) => sum + e.lots, 0)

      const cur = premium(p, index, now, cycleStart)

      return {
        ...p,
        done,
        left,
        cur,

        realized: done.reduce(
          (sum, e) =>
            sum + (e.premium - p.base) * e.lots * p.lot,
          0
        ),

        unrealized:
          (cur - p.base) * left * p.lot,

        status:
          left === 0
            ? 'Closed'
            : done.length
              ? 'Partially closed'
              : 'Open',
      }
    })
}
