import {
  DataTexture,
  RGBAFormat,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial
} from 'three/webgpu';
import { uniform, uniformArray, texture, texture3D } from 'three/tsl';
import { frame } from '../core/FrameUniforms.js';

let _placeholderTex2D = null;
function getPlaceholderTex2D() {
  if (!_placeholderTex2D) {
    _placeholderTex2D = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, RGBAFormat);
    _placeholderTex2D.needsUpdate = true;
  }
  return _placeholderTex2D;
}

function unwrapSpecValue(raw) {
  if (
    raw !== null &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    !raw.isNode &&
    !raw.isTexture &&
    !raw.isVector2 &&
    !raw.isVector3 &&
    !raw.isVector4 &&
    !raw.isColor &&
    !raw.isMatrix3 &&
    !raw.isMatrix4 &&
    Object.prototype.hasOwnProperty.call(raw, 'value')
  ) {
    return raw.value;
  }
  return raw;
}

function inferArrayElementType(arr) {
  const first = arr[0];
  if (!first) return 'vec4';
  if (first.isVector4) return 'vec4';
  if (first.isVector3) return 'vec3';
  if (first.isVector2) return 'vec2';
  if (first.isColor) return 'color';
  if (first.isMatrix4) return 'mat4';
  if (first.isMatrix3) return 'mat3';
  if (typeof first === 'number') return 'float';
  return 'vec4';
}

/**
 * Converts a plain `{ key: initialValue }` spec (or legacy `{ key: { value } }`)
 * into TSL uniform / texture / uniformArray nodes merged with `frame`.
 */
export function createUniformMap(uniformSpecs = {}) {
  const out = { ...frame };
  if (!uniformSpecs) return out;

  for (const [key, raw] of Object.entries(uniformSpecs)) {
    if (raw && raw.isNode === true) {
      out[key] = raw;
      continue;
    }

    const val = unwrapSpecValue(raw);

    if (val && val.isNode === true) {
      out[key] = val;
    } else if (val === null || val === undefined) {
      out[key] = texture(getPlaceholderTex2D());
    } else if (val.isData3DTexture === true) {
      out[key] = texture3D(val);
    } else if (val.isTexture === true) {
      out[key] = texture(val);
    } else if (Array.isArray(val)) {
      out[key] = uniformArray(val, inferArrayElementType(val));
    } else {
      out[key] = uniform(val);
    }
  }

  return out;
}

/**
 * Builds the `material.uniforms` compatibility map so `material.uniforms.uX.value = v`
 * works identically for scalars, Color, Vector2/3/4, Matrix4, Texture, Data3DTexture,
 * and arrays of Vector4 (where `UniformArrayNode` stores the live JS array on `.array`
 * and reserves `.value` for its internal packed Float32Array upload buffer).
 */
function buildMaterialUniformView(u) {
  const view = {};
  for (const [key, node] of Object.entries(u)) {
    if (node && node.isArrayBufferNode === true) {
      view[key] = {
        get value() {
          return node.array;
        },
        set value(next) {
          node.array = next;
        },
        node,
        element: (idx) => node.element(idx)
      };
    } else {
      view[key] = node;
    }
  }
  return view;
}

function applyMaterialNodes(mat, nodes) {
  if (!nodes || typeof nodes !== 'object') return;
  for (const [key, node] of Object.entries(nodes)) {
    if (node !== undefined && node !== null) {
      mat[key] = node;
    }
  }
}

/**
 * Creates a custom unlit VFX `MeshBasicNodeMaterial` with `toneMapped: false` and `fog: false`
 * by default, preserving `mat.uniforms.uX.value` mutability across ability/UI code.
 *
 * @param {object} opts MeshBasicNodeMaterial options
 * @param {object} uniformSpecs Plain `{ uX: initialValue }` or legacy `{ uX: { value } }` map
 * @param {(u: object) => { positionNode?: any, outputNode?: any, colorNode?: any, opacityNode?: any, vertexNode?: any }} buildNodes
 */
export function createUniformNodeMaterial(opts = {}, uniformSpecs = {}, buildNodes = null) {
  const mat = new MeshBasicNodeMaterial({ toneMapped: false, fog: false, ...opts });
  const u = createUniformMap(uniformSpecs);
  if (typeof buildNodes === 'function') {
    applyMaterialNodes(mat, buildNodes(u));
  }
  mat.uniforms = buildMaterialUniformView(u);
  return mat;
}

/**
 * Creates a lit PBR `MeshStandardNodeMaterial` overlay (for Ground.js, Dummies.js, etc.),
 * preserving `mat.uniforms.uX.value` mutability.
 *
 * @param {object} opts MeshStandardNodeMaterial options
 * @param {object} uniformSpecs Plain `{ uX: initialValue }` or legacy `{ uX: { value } }` map
 * @param {(u: object) => { colorNode?: any, roughnessNode?: any, metalnessNode?: any, emissiveNode?: any, normalNode?: any, positionNode?: any, outputNode?: any }} buildNodes
 */
export function createStandardNodeOverlayMaterial(opts = {}, uniformSpecs = {}, buildNodes = null) {
  const mat = new MeshStandardNodeMaterial({ ...opts });
  const u = createUniformMap(uniformSpecs);
  if (typeof buildNodes === 'function') {
    applyMaterialNodes(mat, buildNodes(u));
  }
  mat.uniforms = buildMaterialUniformView(u);
  return mat;
}
