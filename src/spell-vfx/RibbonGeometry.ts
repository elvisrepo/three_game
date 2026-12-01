/**
 * Vendored from HandCastAbilityThreeJS
 * (`src/assets/ProceduralGeometry.js` → `createBoltRibbonGeometry`)
 * by mohamedachrefelouafi (MIT). Port to TypeScript: type annotations.
 * A parameter-space `(t, side)` strip; the material places it in world space.
 * Here it carries the frost silks wound about the wake.
 */
import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Sphere, Vector3 } from 'three';

/**
 * @param nodes samples along the strand; the wander detail ceiling
 * @param strands instance capacity (the live count is `instanceCount`)
 */
export function createBoltRibbonGeometry(nodes = 72, strands = 24): InstancedBufferGeometry {
  const steps = Math.max(2, Math.round(nodes));
  const count = Math.max(1, Math.round(strands));

  const positions = new Float32Array(steps * 2 * 3);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const o = i * 6;
    positions[o + 0] = t;
    positions[o + 1] = -1;
    positions[o + 3] = t;
    positions[o + 4] = 1;
  }

  const indices = new Uint16Array((steps - 1) * 6);
  for (let i = 0; i < steps - 1; i++) {
    const a = i * 2;
    const o = i * 6;
    indices[o + 0] = a;
    indices[o + 1] = a + 1;
    indices[o + 2] = a + 2;
    indices[o + 3] = a + 1;
    indices[o + 4] = a + 3;
    indices[o + 5] = a + 2;
  }

  const strandIndex = new Float32Array(count);
  for (let i = 0; i < count; i++) strandIndex[i] = i;

  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aStrand', new InstancedBufferAttribute(strandIndex, 1));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.instanceCount = count;
  // Built in world space in the vertex shader, so the geometry's own bounds
  // are meaningless — the mesh must set `frustumCulled = false`.
  geometry.boundingSphere = new Sphere(new Vector3(), 1e4);
  return geometry;
}
