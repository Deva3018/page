
export type Side = 'CE' | 'PE'

export type Pricing = {
  base: number
  sens: number
  anchor: number
}

export type Position = Pricing & {
  id: number
  side: Side
  strike: number
  lot: number
  lots: number
  t: number
  seq?: number

  // Original entry premium is stored in base.
  // quoteBase is the weekly starting premium.
  quoteBase?: number

  // Weekly expiry timestamp.
  expiryAt?: number
}

export type Exit = {
  pos: number
  lots: number
  premium: number
  t: number
  seq?: number
}

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000
export const EXPIRY_DECAY_MS = 24 * 60 * 60 * 1000
export const MIN_PREMIUM = 0.05

const MIN_FACTOR = 0.5
const MAX_FACTOR = 2

/**
 * Calculate option premium for the current weekly cycle.
 *
 * base       = weekly starting premium
 * index      = current underlying price
 * cycleStart = beginning of current 7-day cycle
 * cycleAnchor = first underlying price in this cycle
 */
export function premium(
  p: Pricing & { side: Side },
  index: number,
  now: number,
  cycleStart: number,
  cycleAnchor: number,
  expiryAt?: number
): number {
  const base = Math.max(MIN_PREMIUM, p.base)

  const expiry = expiryAt ?? cycleStart + WEEK_MS

  // An expired contract stays at ₹0.05.
  if (now >= expiry) {
    return MIN_PREMIUM
  }

  const elapsed = Math.max(0, now - cycleStart)

  const weekTime = Math.min(
    WEEK_MS,
    elapsed
  )

  // CE rises with the underlying.
  // PE rises when the underlying falls.
  const direction = p.side === 'CE' ? 1 : -1

  const movement =
    direction * (index - cycleAnchor) * p.sens

  const rawPremium = base + movement

  // Normal weekly premium range.
  const minPrice = Math.max(
    MIN_PREMIUM,
    base * MIN_FACTOR
  )

  const maxPrice = base * MAX_FACTOR

  const boundedPremium = Math.min(
    maxPrice,
    Math.max(minPrice, rawPremium)
  )

  // Last 24 hours: gradually decay to ₹0.05.
  const expiryStart = WEEK_MS - EXPIRY_DECAY_MS

  if (weekTime >= expiryStart) {
    const progress = Math.min(
      1,
      (weekTime - expiryStart) / EXPIRY_DECAY_MS
    )

    const decayed =
      boundedPremium +
      (MIN_PREMIUM - boundedPremium) * progress

    return Math.max(MIN_PREMIUM, decayed)
  }

  return boundedPremium
}

/**
 * Calculate all positions as they existed at replay time.
 */
export function book(
  positions: Position[],
  exits: Exit[],
  now: number,
  index: number,
  cycleStart: number,
  cycleAnchor: number
) {
  return positions
    .filter(p => p.t <= now)
    .map(p => {
      const done = exits.filter(
        e => e.pos === p.id && e.t <= now
      )

      const exitedLots = done.reduce(
        (sum, e) => sum + e.lots,
        0
      )

      const left = Math.max(
        0,
        p.lots - exitedLots
      )

      // Older saved positions may not have expiryAt.
      const expiryAt =
        p.expiryAt ??
        (p.t < cycleStart
          ? p.t
          : cycleStart + WEEK_MS)

      const currentPremium = premium(
        {
          base: p.quoteBase ?? p.base,
          sens: p.sens,
          anchor: p.anchor,
          side: p.side,
        },
        index,
        now,
        cycleStart,
        p.anchor ?? cycleAnchor,
        expiryAt
      )

      const realized = done.reduce(
        (sum, e) =>
          sum +
          (e.premium - p.base) *
          e.lots *
          p.lot,
        0
      )

      const unrealized =
        (currentPremium - p.base) *
        left *
        p.lot

      return {
        ...p,
        done,
        left,
        cur: currentPremium,
        realized,
        unrealized,
        status:
          left === 0
            ? 'Closed'
            : done.length
              ? 'Partially closed'
              : 'Open',
      }
    })
}
