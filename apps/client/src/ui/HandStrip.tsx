import { useRef } from 'react'
import { RESOURCES, type CatanClientState, type Resource } from '@meridian/rules'
import { ResourceIcon } from './ResourceIcon'

/** One resource as a card. A card that arrives slides up into the stack. */
function HandCard({ r, count, bank }: { r: Resource; count: number; bank: number | null }) {
  const last = useRef({ count, arrivals: 0 })
  if (last.current.count !== count) {
    last.current = { count, arrivals: last.current.arrivals + (count > last.current.count ? 1 : 0) }
  }
  return (
    <div className={count === 0 ? 'hand-count none' : 'hand-count'} key={r} data-testid={`hand-${r}`}>
      <div className={`hand-card ${r}`}>
        <span className="hand-value" data-testid={`hand-value-${r}`}>{count}</span>
        <ResourceIcon r={r} />
        <span className="hand-label">{r}</span>
      </div>
      {last.current.arrivals > 0 && (
        <div className={`hand-card arriving ${r}`} key={last.current.arrivals} aria-hidden="true">
          <span />
          <ResourceIcon r={r} />
          <span className="hand-label">{r}</span>
        </div>
      )}
      {bank !== null && <span className="bank-value" data-testid={`bank-${r}`}>bank {bank}</span>}
    </div>
  )
}

/**
 * Your hand as five cards. The bank's stock joins it while you trade: that is
 * when it matters, and the shortage rule is unknowable at the table without it.
 */
export function HandStrip({ view, showBank = true }: { view: CatanClientState; showBank?: boolean }) {
  return (
    <div className="hand-strip" role="group" aria-label="Your hand">
      {RESOURCES.map((r) => (
        <HandCard key={r} r={r} count={view.you.resources[r]} bank={showBank ? view.bank[r] : null} />
      ))}
    </div>
  )
}
