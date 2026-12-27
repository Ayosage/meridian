import { leaveCatanMatch } from '../net/catan'

/** A reload in the middle of a match, before the server has answered. */
export function Returning() {
  return (
    <main className="lobby">
      <div className="lobby-panel">
        <h1 className="lobby-title">Meridian</h1>
        <p className="lobby-tagline" role="status">Getting you back to your match.</p>
        <button type="button" className="btn quiet" onClick={leaveCatanMatch}>Leave match</button>
      </div>
    </main>
  )
}
