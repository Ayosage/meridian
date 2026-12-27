import { add, coordKey, DIRECTIONS, neighbors, type Coord } from '../coord'
import { BEGINNER_TERRAIN, BOARD_SIZES, type BoardSize } from './data'
import { shuffle, type Rng } from './rng'
import { spiralCoords, vertexId, type VertexId } from './topology'
import type { Resource, Terrain } from './types'

export interface HexTile {
  coord: Coord
  terrain: Terrain
  /** null for the desert. */
  token: number | null
}

export interface Port {
  kind: 'generic' | Resource
  vertices: readonly [VertexId, VertexId]
}

export interface CatanBoard {
  /** In spiral order (topology.spiralCoords). */
  hexes: readonly HexTile[]
  ports: readonly Port[]
  /** coordKey of the hex the robber occupies. */
  robber: string
}

function assignTokens(coords: readonly Coord[], terrains: readonly Terrain[], tokens: readonly number[]): HexTile[] {
  let t = 0
  return coords.map((coord, i) => ({
    coord,
    terrain: terrains[i]!,
    token: terrains[i] === 'desert' ? null : tokens[t++]!,
  }))
}

/** Returns a problem description, or null when the board is valid. */
export function validateBoard(hexes: readonly HexTile[], size: BoardSize = BOARD_SIZES[2]): string | null {
  const byKey = new Map(hexes.map((h) => [coordKey(h.coord), h]))
  const counts = new Map<Terrain, number>()
  const tokens: number[] = []
  for (const h of hexes) {
    counts.set(h.terrain, (counts.get(h.terrain) ?? 0) + 1)
    if (h.terrain === 'desert') {
      if (h.token !== null) return 'desert must not carry a token'
    } else {
      if (h.token === null) return `missing token at ${coordKey(h.coord)}`
      tokens.push(h.token)
    }
    if (h.token === 6 || h.token === 8) {
      for (const n of neighbors(h.coord)) {
        const nh = byKey.get(coordKey(n))
        if (nh && (nh.token === 6 || nh.token === 8))
          return `adjacent red tokens at ${coordKey(h.coord)} and ${coordKey(n)}`
      }
    }
  }
  for (const t of new Set(size.terrainPool)) {
    const expected = size.terrainPool.filter((x) => x === t).length
    if ((counts.get(t) ?? 0) !== expected) return `terrain count mismatch for ${t}`
  }
  const sorted = [...tokens].sort((a, b) => a - b)
  const expected = [...size.tokenPool].sort((a, b) => a - b)
  if (sorted.length !== expected.length || sorted.some((v, i) => v !== expected[i]))
    return 'token multiset mismatch'
  return null
}

function resolvePorts(coords: readonly Coord[], size: BoardSize): Port[] {
  const land = new Set(coords.map(coordKey))
  const outer = coords.slice(0, 6 * size.radius)
  return size.portSpecs.map((spec) => {
    const hex = outer[spec.outerIndex]!
    const seaDirs = [0, 1, 2, 3, 4, 5].filter((d) => !land.has(coordKey(add(hex, DIRECTIONS[d]!))))
    const d = seaDirs[spec.seaEdgeOffset % seaDirs.length]!
    // edge toward DIRECTIONS[d] runs between corners (d+5)%6 and d
    return { kind: spec.kind, vertices: [vertexId(hex, (d + 5) % 6), vertexId(hex, d)] as const }
  })
}

const isRed = (token: number) => token === 6 || token === 8

/**
 * Tokens for a board that does not follow the spiral. The 6s and 8s go down
 * first, each closing off its neighbours, so no two can touch. Shuffling all
 * the tokens and hoping missed a thousand times in a row about once in 120
 * boards. Null when the reds painted themselves into a corner: try again.
 */
function scatterTokens(rng: Rng, coords: readonly Coord[], terrains: readonly Terrain[], pool: readonly number[]): number[] | null {
  const reds = shuffle(rng, pool.filter(isRed))
  const rest = shuffle(rng, pool.filter((t) => !isRed(t)))
  const closed = new Set<string>()
  const redAt = new Map<number, number>()
  for (const i of shuffle(rng, coords.map((_, i) => i))) {
    const token = reds[redAt.size]
    if (token === undefined) break
    const c = coords[i]!
    if (terrains[i] === 'desert' || closed.has(coordKey(c))) continue
    redAt.set(i, token)
    closed.add(coordKey(c))
    for (const n of neighbors(c)) closed.add(coordKey(n))
  }
  if (redAt.size < reds.length) return null
  let r = 0
  return coords.flatMap((_, i) => (terrains[i] === 'desert' ? [] : [redAt.get(i) ?? rest[r++]!]))
}

const MAX_RANDOM_ATTEMPTS = 1000

export function generateBoard(rng: Rng, layout: 'beginner' | 'random' = 'random', radius: 2 | 3 = 2): CatanBoard {
  const size = BOARD_SIZES[radius]
  const coords = spiralCoords(radius)
  let hexes: HexTile[]
  if (layout === 'beginner') {
    if (radius !== 2) throw new Error('beginner layout exists only for the radius-2 board')
    hexes = assignTokens(coords, BEGINNER_TERRAIN, size.tokenPool)
    const err = validateBoard(hexes, size)
    if (err) throw new Error(`beginner layout invalid: ${err}`)
  } else {
    let attempt = 0
    do {
      if (++attempt > MAX_RANDOM_ATTEMPTS) throw new Error('could not generate a valid random board')
      const terrains = shuffle(rng, size.terrainPool)
      const tokens = size.spiralTokens ? size.tokenPool : scatterTokens(rng, coords, terrains, size.tokenPool)
      hexes = tokens ? assignTokens(coords, terrains, tokens) : []
    } while (hexes.length === 0 || validateBoard(hexes, size) !== null)
  }
  const desert = hexes.find((h) => h.terrain === 'desert')!
  return { hexes, ports: resolvePorts(coords, size), robber: coordKey(desert.coord) }
}
