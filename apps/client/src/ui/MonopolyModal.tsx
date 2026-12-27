import { RESOURCES } from '@meridian/rules'
import { sendCatanIntent } from '../net/catan'
import { useCatanStore } from '../scene/catan/catanStore'
import { Dialog } from './Dialog'
import { ResourceIcon } from './ResourceIcon'
import './hud.css'

/** Name-a-resource picker (design spec §3): click = play. */
export function MonopolyModal() {
  const devModal = useCatanStore((s) => s.devModal)
  const submitMonopoly = useCatanStore((s) => s.submitMonopoly)
  const closeDevModal = useCatanStore((s) => s.closeDevModal)

  if (devModal !== 'monopoly') return null

  return (
    <Dialog title="Monopoly" onClose={closeDevModal}>
        <p className="modal-total">Name a resource. Every player gives you all of theirs.</p>
        <div className="steal-victims">
          {RESOURCES.map((r) => (
            <button type="button" className="btn choice" key={r} data-testid={`monopoly-pick-${r}`} onClick={() => submitMonopoly(r, sendCatanIntent)}>
              <ResourceIcon r={r} /> {r}
            </button>
          ))}
        </div>
        <button type="button" className="btn quiet" data-testid="monopoly-cancel" onClick={closeDevModal}>Cancel</button>
    </Dialog>
  )
}
