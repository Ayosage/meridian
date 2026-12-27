import { RESOURCES } from '@meridian/rules'
import { sendCatanIntent } from '../net/catan'
import { discardSelectionTotal, useCatanStore } from '../scene/catan/catanStore'
import { Dialog } from './Dialog'
import { ResourceIcon } from './ResourceIcon'
// Only App.tsx imports hud.css today; this also mounts standalone on the
// /board dev route (BoardPreview), so it owns its own stylesheet dependency
// rather than relying on whichever entry point happens to import it first.
import './hud.css'

/**
 * Forced-discard overlay: server owes `view.turn.pendingDiscards[seat]` cards
 * (see catanStore.deriveMode — mode is 'discard' iff that's > 0). Per-resource
 * steppers are capped at the hand count; submit only enables at exact-N.
 */
export function DiscardModal() {
  const view = useCatanStore((s) => s.view)
  const seat = useCatanStore((s) => s.seat)
  const mode = useCatanStore((s) => s.mode)
  const discardSelection = useCatanStore((s) => s.discardSelection)
  const incrementDiscard = useCatanStore((s) => s.incrementDiscard)
  const decrementDiscard = useCatanStore((s) => s.decrementDiscard)
  const submitDiscard = useCatanStore((s) => s.submitDiscard)

  if (mode.kind !== 'discard' || view === null || seat === null) return null

  const owed = view.turn.pendingDiscards[seat] ?? 0
  const selected = discardSelectionTotal(discardSelection)

  return (
    <Dialog title={`Discard ${owed} ${owed === 1 ? 'card' : 'cards'}`}>
        <p className="modal-total">A seven was rolled and you hold more than seven cards.</p>
        <div className="discard-rows">
          {RESOURCES.map((r) => {
            const have = view.you.resources[r]
            const count = discardSelection[r]
            return (
              <div className="discard-row" key={r}>
                <span className="discard-label"><ResourceIcon r={r} />{r}</span>
                <button
                  type="button"
                  className="stepper-btn"
                  data-testid={`discard-minus-${r}`} aria-label={`One less ${r}`}
                  disabled={count <= 0}
                  onClick={() => decrementDiscard(r)}
                >
                  &minus;
                </button>
                <span className="discard-value">
                  {count} of {have}
                </span>
                <button
                  type="button"
                  className="stepper-btn"
                  data-testid={`discard-plus-${r}`} aria-label={`One more ${r}`}
                  disabled={count >= have}
                  onClick={() => incrementDiscard(r)}
                >
                  +
                </button>
              </div>
            )
          })}
        </div>
        <div className="modal-total" data-testid="discard-count">
          {selected} of {owed} chosen
        </div>
        <button
          type="button"
          className="btn gold"
          data-testid="discard-submit"
          disabled={selected !== owed}
          onClick={() => submitDiscard(sendCatanIntent)}
        >
          Discard
        </button>
    </Dialog>
  )
}
