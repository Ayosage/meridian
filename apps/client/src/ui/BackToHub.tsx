import type { MouseEvent } from 'react'

/** Back to brandon.party. `leave` gives up the seat first, so a room is not left waiting for it; opening a new tab does not. */
export function BackToHub({ leave }: { leave?: () => void }) {
  const onClick = (e: MouseEvent) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) leave?.()
  }
  return (
    <a className="back-to-hub" href="https://brandon.party/" onClick={onClick}>
      {/* Phosphor, arrow-left bold */}
      <svg viewBox="0 0 256 256" aria-hidden="true"><path d="M228,128a12,12,0,0,1-12,12H69l51.52,51.51a12,12,0,0,1-17,17l-72-72a12,12,0,0,1,0-17l72-72a12,12,0,0,1,17,17L69,116H216A12,12,0,0,1,228,128Z" /></svg>
      All games
    </a>
  )
}
