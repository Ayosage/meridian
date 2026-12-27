import { sendCatanIntent } from '../net/catan'
import { useCatanStore } from '../scene/catan/catanStore'
import { seatLabel } from '../scene/catan/hudLogic'
import { Dialog } from './Dialog'
import { seatColor } from '../scene/catan/palette'
// Only App.tsx imports hud.css today; this also mounts standalone on the
// /board dev route (BoardPreview), so it owns its own stylesheet dependency
// rather than relying on whichever entry point happens to import it first.
import './hud.css'

/**
 * Robber steal overlay: entered by catanStore.clickHex when a robbed hex has
 * eligible victims (see resolveHexClick). Lists each victim seat; clicking one
 * sends moveRobber with that seat as stealFrom — hex is carried in the mode.
 */
export function StealChooser() {
  const mode = useCatanStore((s) => s.mode)
  const view = useCatanStore((s) => s.view)
  const clickStealVictim = useCatanStore((s) => s.clickStealVictim)
  const cancelSteal = useCatanStore((s) => s.cancelSteal)
  const seatNames = useCatanStore((s) => s.seatNames)

  if (mode.kind !== 'steal' || view === null) return null

  return (
    <Dialog title="Steal a card from" onClose={cancelSteal}>
        <div className="steal-victims">
          {mode.victims.map((victim) => (
            <button
              key={victim}
              type="button"
              className="btn choice"
              data-testid={`steal-victim-${victim}`}
              onClick={() => clickStealVictim(victim, sendCatanIntent)}
            >
              <span className="dot" style={{ background: seatColor(victim) }} aria-hidden="true" />
              <span className="seat-name" dir="auto">{seatLabel(seatNames, victim)}</span>
              <span>{view.players[victim]?.resourceCount ?? 0} cards</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn quiet" data-testid="steal-back" onClick={cancelSteal}>Choose another tile</button>
    </Dialog>
  )
}
