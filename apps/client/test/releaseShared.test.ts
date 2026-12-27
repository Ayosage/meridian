import { BoxGeometry, Mesh, MeshBasicMaterial, Scene, Texture } from 'three'
import { describe, expect, it } from 'vitest'
import { collectPasses, collectShared } from '../src/scene/ReleaseShared'

/** What a renderer does to anything it draws: hang a listener on it that holds the renderer. */
const draw = (o: { addEventListener(t: 'dispose', f: () => void): void }) => {
  const held = { count: 1 }
  o.addEventListener('dispose', () => void (held.count = 0))
  return held
}

describe('closing a scene', () => {
  it('lets go of shared shapes, materials and textures', () => {
    const map = new Texture()
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map }))
    const held = [draw(mesh.geometry), draw(mesh.material as never), draw(map)]
    const seen = collectShared(new Scene().add(mesh), new Set())
    seen.forEach((d) => d.dispose())
    expect(held.map((h) => h.count)).toEqual([0, 0, 0])
  })
  it('and of the full-screen shapes the effect passes share', () => {
    const shared = new BoxGeometry()
    const held = draw(shared)
    const seen = new Set<{ dispose(): void }>()
    collectPasses({ quad: { _mesh: new Mesh(shared, new MeshBasicMaterial()) } }, seen)
    seen.forEach((d) => d.dispose())
    expect(held.count).toBe(0)
  })
})
