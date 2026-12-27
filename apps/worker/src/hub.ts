/** Routes the games hub calls from a browser: is the game up, open a room, look a room up. Launching stays Steward's, and a socket upgrade must not be copied. */
const HUB_ROUTE = /^\/(healthz|matches\/open|matches\/[A-Z0-9]{1,12})$/

/**
 * match-core pins every answer to the game's own page. The hub is a second
 * page on another origin, so its calls to those routes get its origin instead.
 * Anyone else, and every other route, keeps the pinned one.
 */
export function allowHub(request: Request, hubOrigin: string | undefined, res: Response): Response {
  if (!hubOrigin || request.headers.get('origin') !== hubOrigin) return res
  if (!HUB_ROUTE.test(new URL(request.url).pathname)) return res
  const headers = new Headers(res.headers)
  headers.set('access-control-allow-origin', hubOrigin)
  return new Response(res.body, { status: res.status, headers })
}

/** Steward reads its own rooms often, all from one address. Its launch token exempts it from the per-address limit. */
export function isLauncher(request: Request, launchToken: string | undefined): boolean {
  return !!launchToken && request.headers.get('authorization') === `Bearer ${launchToken}`
}
