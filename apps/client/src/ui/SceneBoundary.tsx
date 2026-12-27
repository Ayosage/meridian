import { Component, type ReactNode } from 'react'

/** WebGL can fail (no GPU, blocked or lost context): show something in the board's place. */
export class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export function BoardFailed() {
  return (
    <div className="board-failed" role="alert">
      <p>The board could not be drawn. Your seat is safe: reload the page to come back to it.</p>
      <button type="button" className="btn gold" onClick={() => window.location.reload()}>Reload</button>
      <p>If it happens again, turn on hardware acceleration in your browser's settings.</p>
    </div>
  )
}
