import { useMemo, type KeyboardEvent } from 'react'
import { sendCatanIntent } from '../net/catan'
import { boardLabels, boardTargets } from '../scene/catan/boardTargets'
import { useCatanStore } from '../scene/catan/catanStore'
import { seatLabel } from '../scene/catan/hudLogic'

/** Moves focus to the board picker, for a build button that was pressed with the keyboard. */
export function focusBoardKeys(): void {
  requestAnimationFrame(() => document.getElementById('board-keys')?.focus())
}

/**
 * The board without a mouse. Out of sight until it has focus; then the arrow
 * keys walk the legal spots, the board shows the current one, and Enter plays it.
 */
export function BoardKeys() {
  const view = useCatanStore((s) => s.view)
  const seat = useCatanStore((s) => s.seat)
  const mode = useCatanStore((s) => s.mode)
  const cursor = useCatanStore((s) => s.cursor)
  const seatNames = useCatanStore((s) => s.seatNames)
  const setCursor = useCatanStore((s) => s.setCursor)
  const targets = useMemo(() => (view === null || seat === null ? [] : boardTargets(view, seat, mode)), [view, seat, mode])
  const labels = useMemo(
    () => (view === null ? [] : boardLabels(view, targets, (s) => (s === seat ? 'you' : seatLabel(seatNames, s)))),
    [view, targets, seat, seatNames],
  )
  if (view === null || targets.length === 0) return null

  const found = targets.findIndex((t) => t.id === cursor)
  const at = Math.max(0, found)
  const target = targets[at]!

  function onKeyDown(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    setCursor(targets[(at + step + targets.length) % targets.length]!.id)
  }
  function place() {
    const s = useCatanStore.getState()
    if (target.kind === 'vertex') s.clickVertex(target.id, sendCatanIntent)
    else if (target.kind === 'edge') s.clickEdge(target.id, sendCatanIntent)
    else {
      const hex = view!.board.hexes.find((h) => `${h.coord.q},${h.coord.r}` === target.id)
      if (hex) s.clickHex(hex.coord, sendCatanIntent)
    }
  }

  return (
    <button type="button" id="board-keys" className="board-keys" onKeyDown={onKeyDown} onFocus={() => setCursor(target.id)} onBlur={() => setCursor(null)} onClick={place}>
      <span aria-live="polite">
        Spot {at + 1} of {targets.length}: {labels[at]}
      </span>
      <small>Arrow keys move, Enter picks</small>
    </button>
  )
}
