import * as THREE from 'three'

const RADIUS = 0.225
const HEIGHT = 0.05
const BODY = new THREE.CylinderGeometry(RADIUS, RADIUS * 1.04, HEIGHT, 32)
const FACE = new THREE.CircleGeometry(RADIUS * 0.96, 40)
const EDGE_MATERIAL = new THREE.MeshStandardMaterial({ color: '#b8996a', roughness: 0.8 })
const FONT = '"Averia Serif Libre"'

/** Draws one chip face: the number, and one pip for each way of rolling it. */
function draw(ctx: CanvasRenderingContext2D, token: number): void {
  const size = ctx.canvas.width
  const c = size / 2
  ctx.fillStyle = '#f8ebcd'
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = token === 6 || token === 8 ? '#b3200f' : '#2a1d12'
  ctx.font = `700 ${size * 0.56}px ${FONT}, Georgia, serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(String(token), c, size * 0.63)
  const pips = 6 - Math.abs(7 - token)
  const gap = size * 0.095
  for (let i = 0; i < pips; i++) {
    ctx.beginPath()
    ctx.arc(c + (i - (pips - 1) / 2) * gap, size * 0.775, size * 0.034, 0, Math.PI * 2)
    ctx.fill()
  }
}

const faces = new Map<number, THREE.MeshBasicMaterial>()

/**
 * Unlit on purpose: a mountain's shadow used to fall across the number, and
 * the number is the one thing on a tile that always has to be readable.
 * Drawn once per number for the life of the page, and again when the face font lands.
 */
function faceMaterial(token: number): THREE.MeshBasicMaterial {
  let mat = faces.get(token)
  if (mat) return mat
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  draw(ctx, token)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  mat = new THREE.MeshBasicMaterial({ map, toneMapped: false })
  faces.set(token, mat)
  void document.fonts?.load(`700 40px ${FONT}`).then(() => {
    draw(ctx, token)
    map.needsUpdate = true
  })
  return mat
}

export function NumberToken({ token, position }: { token: number; position: readonly [number, number, number] }) {
  return (
    <group position={position}>
      <mesh geometry={BODY} material={EDGE_MATERIAL} position={[0, HEIGHT / 2, 0]} castShadow />
      <mesh geometry={FACE} material={faceMaterial(token)} position={[0, HEIGHT + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} />
    </group>
  )
}
