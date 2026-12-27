import { RESOURCES } from '@meridian/rules'
import { sendCatanIntent } from '../net/catan'
import { useCatanStore } from '../scene/catan/catanStore'
import { selectionTotal } from '../scene/catan/tradeLogic'
import { Dialog } from './Dialog'
import { ResourceIcon } from './ResourceIcon'
import './hud.css'

/** Take-two-from-the-bank picker (design spec §3), DiscardModal pattern. */
export function YearOfPlentyModal() {
  const view = useCatanStore((s) => s.view)
  const devModal = useCatanStore((s) => s.devModal)
  const plentySelection = useCatanStore((s) => s.plentySelection)
  const incPlenty = useCatanStore((s) => s.incPlenty)
  const decPlenty = useCatanStore((s) => s.decPlenty)
  const submitPlenty = useCatanStore((s) => s.submitPlenty)
  const closeDevModal = useCatanStore((s) => s.closeDevModal)

  if (devModal !== 'yearOfPlenty' || view === null) return null
  const selected = selectionTotal(plentySelection)

  return (
    <Dialog title="Year of Plenty" onClose={closeDevModal}>
        <p className="modal-total">Take any two resources from the bank.</p>
        <div className="discard-rows">
          {RESOURCES.map((r) => (
            <div className="discard-row" key={r}>
              <span className="discard-label"><ResourceIcon r={r} />{r}</span>
              <button type="button" className="stepper-btn" data-testid={`plenty-minus-${r}`} aria-label={`One less ${r}`} disabled={plentySelection[r] <= 0} onClick={() => decPlenty(r)}>&minus;</button>
              <span className="discard-value">{plentySelection[r]}</span>
              <button type="button" className="stepper-btn" data-testid={`plenty-plus-${r}`} aria-label={`One more ${r}`} disabled={selected >= 2 || plentySelection[r] >= view.bank[r]} onClick={() => incPlenty(r)}>+</button>
            </div>
          ))}
        </div>
        <div className="modal-total" data-testid="plenty-count">{selected} of 2 chosen</div>
        <button type="button" className="btn gold" data-testid="plenty-submit" disabled={selected !== 2} onClick={() => submitPlenty(sendCatanIntent)}>
          Take resources
        </button>
        <button type="button" className="btn quiet" data-testid="plenty-cancel" onClick={closeDevModal}>Cancel</button>
    </Dialog>
  )
}
