
import { useMemo, useState } from 'react'
import type { Workspace } from './App'
import { fmtTime } from './data'
import {
  book,
  Pricing,
  premium,
  Side,
  WEEK_MS,
} from './trade'

export type Sim = Pricing & {
  side: Side
  strike: number
  lots: number
  lot: number
}

const money = (n: number) =>
  n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

type Tx = {
  key: string
  t: number
  instrument: string
  side: Side
  action: 'BUY' | 'EXIT'
  lots: number
  premium: number
  debit: number
  credit: number
  balance: number
  order: number
}

type Props = {
  ws: Workspace
  set: (p: Partial<Workspace>) => void
  now: number
  index: number
  cycleStart: number
  cycleAnchor: number
}

export default function Panels({
  ws,
  set,
  now,
  index,
  cycleStart,
  cycleAnchor,
}: Props) {
  const s = ws.sim

  const [qty, setQty] = useState<Record<number, number>>({})
  const [editingBalance, setEditingBalance] = useState(false)
  const [balanceDraft, setBalanceDraft] = useState(
    String(ws.startingBalance)
  )
  const [notice, setNotice] = useState('')

  const rows = book(
    ws.positions,
    ws.exits,
    now,
    index,
    cycleStart,
    cycleAnchor
  )

  const future =
    ws.positions.some(p => p.t > now) ||
    ws.exits.some(e => e.t > now)

  // Current week's option premium.
  const cur = premium(
    s,
    index,
    now,
    cycleStart,
    cycleAnchor,
    cycleStart + WEEK_MS
  )

  const edit = (p: Partial<Sim>) =>
    set({
      sim: {
        ...s,
        ...p,
      },
    })

  const field = (
    label: string,
    key: 'strike' | 'base' | 'sens' | 'lots' | 'lot'
  ) => (
    <label>
      {label}
      <input
        type="number"
        min="0"
        value={s[key]}
        onChange={e =>
          edit({
            [key]: +e.target.value,
            ...(key === 'base' || key === 'strike'
              ? { anchor: cycleAnchor }
              : {}),
          })
        }
      />
    </label>
  )

  // Build transaction history deterministically from trade events.
  const ledger = useMemo(() => {
    const events: (
      Omit<Tx, 'balance'> & { seq: number }
    )[] = []

    let order = 0

    for (const p of ws.positions) {
      if (p.t <= now) {
        const seq = p.seq ?? order

        events.push({
          key: `buy-${p.id}`,
          t: p.t,
          instrument: String(p.strike),
          side: p.side,
          action: 'BUY',
          lots: p.lots,
          premium: p.base,
          debit: p.base * p.lot * p.lots,
          credit: 0,
          order: order++,
          seq,
        })
      }
    }

    for (const e of ws.exits) {
      if (e.t > now) continue

      const p = ws.positions.find(
        x => x.id === e.pos && x.t <= now
      )

      if (!p) continue

      const seq = e.seq ?? order

      events.push({
        key: `exit-${e.pos}-${e.t}-${order}`,
        t: e.t,
        instrument: String(p.strike),
        side: p.side,
        action: 'EXIT',
        lots: e.lots,
        premium: e.premium,
        debit: 0,
        credit: e.premium * p.lot * e.lots,
        order: order++,
        seq,
      })
    }

    events.sort(
      (a, b) =>
        a.t - b.t ||
        a.seq - b.seq ||
        a.order - b.order
    )

    let balance = ws.startingBalance

    return events.map(event => {
      balance += event.credit - event.debit

      return {
        ...event,
        balance,
      }
    })
  }, [
    ws.positions,
    ws.exits,
    ws.startingBalance,
    now,
  ])

  const available = ledger.length
    ? ledger[ledger.length - 1].balance
    : ws.startingBalance

  const invested = rows.reduce(
    (sum, r) =>
      sum + r.base * r.left * r.lot,
    0
  )

  const openValue = rows.reduce(
    (sum, r) =>
      sum + r.cur * r.left * r.lot,
    0
  )

  const realized = rows.reduce(
    (sum, r) => sum + r.realized,
    0
  )

  const unrealized = rows.reduce(
    (sum, r) => sum + r.unrealized,
    0
  )

  const equity = available + openValue
  const total = realized + unrealized

  const buyAmount = cur * s.lot * s.lots

  const buy = () => {
    setNotice('')

    if (future) {
      setNotice(
        'Move replay to Latest before placing a new trade.'
      )
      return
    }

    if (
      !Number.isInteger(s.lots) ||
      s.lots < 1 ||
      !Number.isInteger(s.lot) ||
      s.lot < 1 ||
      !Number.isFinite(cur) ||
      cur <= 0 ||
      !Number.isFinite(s.sens) ||
      s.sens < 0
    ) {
      setNotice(
        'Enter a valid premium, sensitivity, lot size and number of lots.'
      )
      return
    }

    if (buyAmount > available) {
      setNotice(
        'Insufficient available balance for this BUY.'
      )
      return
    }

    const nextId = Math.max(
      Date.now(),
      ...ws.positions.map(p => p.id + 1),
      1
    )

    const nextSeq =
      Math.max(
        -1,
        ...ws.positions.map(p => p.seq ?? -1),
        ...ws.exits.map(e => e.seq ?? -1)
      ) + 1

    set({
      positions: [
        ...ws.positions,
        {
          id: nextId,
          seq: nextSeq,
          side: s.side,
          strike: s.strike,
          lot: s.lot,
          lots: s.lots,

          // Entry premium used for P&L.
          base: cur,

          // Weekly starting premium.
          quoteBase: s.base,

          sens: s.sens,

          // Store the current week's underlying reference.
          anchor: cycleAnchor,

          t: now,

          // This contract expires at this week's boundary.
          expiryAt: cycleStart + WEEK_MS,
        },
      ],
    })
  }

  const exit = (
    list: {
      id: number
      left: number
      cur: number
    }[],
    lots?: number
  ) => {
    setNotice('')

    if (future) {
      setNotice(
        'Move replay to Latest before exiting.'
      )
      return
    }

    let nextSeq =
      Math.max(
        -1,
        ...ws.positions.map(p => p.seq ?? -1),
        ...ws.exits.map(e => e.seq ?? -1)
      ) + 1

    const add = list
      .map(p => {
        const requested = lots ?? p.left

        return {
          pos: p.id,
          lots: Math.min(p.left, requested),
          premium: p.cur,
          t: now,
          seq: nextSeq++,
        }
      })
      .filter(
        e =>
          Number.isInteger(e.lots) &&
          e.lots > 0
      )

    if (!add.length) {
      setNotice(
        'Enter a valid number of lots to exit.'
      )
      return
    }

    set({
      exits: [...ws.exits, ...add],
    })
  }

  const open = rows.filter(r => r.left > 0)

  return (
    <section>
      <div className="balance-panel">
        <div>
          <small>STARTING BALANCE</small>
          <h2>₹{money(ws.startingBalance)}</h2>
        </div>

        <div>
          <small>AVAILABLE BALANCE</small>
          <h2>₹{money(available)}</h2>
        </div>

        <div>
          <small>TOTAL INVESTED AMOUNT</small>
          <h2>₹{money(invested)}</h2>
        </div>

        <div>
          <small>CURRENT OPEN POSITION VALUE</small>
          <h2>₹{money(openValue)}</h2>
        </div>

        <div>
          <small>REALIZED P&amp;L</small>
          <h2 className={realized >= 0 ? 'up' : 'down'}>
            ₹{money(realized)}
          </h2>
        </div>

        <div>
          <small>UNREALIZED P&amp;L</small>
          <h2 className={unrealized >= 0 ? 'up' : 'down'}>
            ₹{money(unrealized)}
          </h2>
        </div>

        <div>
          <small>TOTAL EQUITY</small>
          <h2>₹{money(equity)}</h2>
        </div>

        <div className="balance-edit">
          {editingBalance ? (
            <>
              <label>
                Starting balance ₹
                <input
                  type="number"
                  min="0"
                  value={balanceDraft}
                  onChange={e =>
                    setBalanceDraft(e.target.value)
                  }
                />
              </label>

              <button
                onClick={() => {
                  const n = Number(balanceDraft)

                  if (
                    Number.isFinite(n) &&
                    n >= 0
                  ) {
                    set({ startingBalance: n })
                    setEditingBalance(false)
                  }
                }}
              >
                Save balance
              </button>

              <button
                onClick={() =>
                  setEditingBalance(false)
                }
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              onClick={() => {
                setBalanceDraft(
                  String(ws.startingBalance)
                )
                setEditingBalance(true)
              }}
            >
              ✎ Edit starting balance
            </button>
          )}
        </div>
      </div>

      <div className="row">
        <label>
          Type
          <select
            value={s.side}
            onChange={e =>
              edit({
                side: e.target.value as Side,
                anchor: cycleAnchor,
              })
            }
          >
            <option>CE</option>
            <option>PE</option>
          </select>
        </label>

        {field('Strike', 'strike')}
        {field('Base premium', 'base')}
        {field('Sensitivity', 'sens')}
        {field('Lots', 'lots')}
        {field('Lot size', 'lot')}

        <output>
          Premium ₹{money(cur)} (
          {money(cur - s.base)}, 
          {money(
            s.base
              ? (cur / s.base - 1) * 100
              : 0
          )}%)
        </output>

        <output>
          BUY cost ₹{money(buyAmount)}
        </output>

        <button
          className="primary"
          disabled={future}
          onClick={buy}
        >
          Buy
        </button>
      </div>

      {notice && (
        <p role="alert">{notice}</p>
      )}

      {future && (
        <p>
          Indha time-ku apparam trades irukku.
          Trade panna Latest pakkam poonga.
        </p>
      )}

      <h2>
        Open positions{' '}
        <small>Total P&amp;L ₹{money(total)}</small>
      </h2>

      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                'Option',
                'Entry',
                'Current',
                'Change',
                'Left / bought',
                'Unrealized',
                'Realized',
                'Exit lots',
                '',
              ].map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>

          <tbody>
            {open.map(r => (
              <tr key={r.id}>
                <td>{r.strike} {r.side}</td>
                <td>{money(r.base)}</td>
                <td>{money(r.cur)}</td>

                <td className={r.cur >= r.base ? 'up' : 'down'}>
                  {money(r.cur - r.base)} (
                  {money(
                    (r.cur / r.base - 1) * 100
                  )}%)
                </td>

                <td>{r.left} / {r.lots}</td>
                <td>{money(r.unrealized)}</td>
                <td>{money(r.realized)}</td>

                <td>
                  <input
                    type="number"
                    min="1"
                    max={r.left}
                    value={qty[r.id] ?? 1}
                    onChange={e =>
                      setQty({
                        ...qty,
                        [r.id]: +e.target.value,
                      })
                    }
                  />
                </td>

                <td>
                  <button
                    disabled={future}
                    onClick={() =>
                      exit([r], qty[r.id] ?? 1)
                    }
                  >
                    Exit
                  </button>
                </td>
              </tr>
            ))}

            {!open.length && (
              <tr>
                <td colSpan={9}>
                  No open positions at this replay time.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <button
        disabled={future || !open.length}
        onClick={() => exit(open)}
      >
        Exit all
      </button>

      <h2>
        Transaction history{' '}
        <small>{ledger.length} transactions</small>
      </h2>

      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                'Transaction Time',
                'Option Instrument',
                'CE / PE',
                'BUY / EXIT',
                'Lots',
                'Premium',
                'Debit Amount',
                'Credit Amount',
                'Balance After Transaction',
              ].map(h => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>

          <tbody>
            {ledger.map(tx => (
              <tr key={tx.key}>
                <td>{fmtTime(tx.t)}</td>
                <td>{tx.instrument}</td>
                <td>{tx.side}</td>

                <td className={
                  tx.action === 'BUY' ? 'down' : 'up'
                }>
                  {tx.action}
                </td>

                <td>{tx.lots}</td>
                <td>₹{money(tx.premium)}</td>

                <td className={tx.debit ? 'down' : ''}>
                  {tx.debit
                    ? `−₹${money(tx.debit)}`
                    : '-'}
                </td>

                <td className={tx.credit ? 'up' : ''}>
                  {tx.credit
                    ? `+₹${money(tx.credit)}`
                    : '-'}
                </td>

                <td>₹{money(tx.balance)}</td>
              </tr>
            ))}

            {!ledger.length && (
              <tr>
                <td colSpan={9}>
                  No transactions yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <h2>Trade history</h2>

      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                'Option',
                'Status',
                'Entry time',
                'Entry',
                'Lots',
                'Exit time',
                'Exit',
                'Exited',
                'Remaining',
                'Realized',
                'Unrealized',
              ].map(h => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>

          <tbody>
            {rows.flatMap(r =>
              (r.done.length ? r.done : [null]).map(
                (e, i) => {
                  const left =
                    r.lots -
                    r.done
                      .slice(0, i + 1)
                      .reduce(
                        (a, d) => a + d.lots,
                        0
                      )

                  return (
                    <tr key={`${r.id}-${i}`}>
                      <td>{r.strike} {r.side}</td>
                      <td>{r.status}</td>
                      <td>{fmtTime(r.t)}</td>
                      <td>{money(r.base)}</td>
                      <td>{r.lots}</td>
                      <td>{e ? fmtTime(e.t) : '-'}</td>
                      <td>{e ? money(e.premium) : '-'}</td>
                      <td>{e?.lots ?? 0}</td>
                      <td>{e ? left : r.left}</td>

                      <td>
                        {money(
                          e
                            ? (e.premium - r.base) *
                                e.lots *
                                r.lot
                            : 0
                        )}
                      </td>

                      <td>{money(r.unrealized)}</td>
                    </tr>
                  )
                }
              )
            )}
          </tbody>
        </table>
      </div>

      <button
        onClick={() =>
          confirm('Ella trades-um delete pannava?') &&
          set({
            positions: [],
            exits: [],
          })
        }
      >
        Reset trades
      </button>
    </section>
  )
}
