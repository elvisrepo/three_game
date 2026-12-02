import {
  Fn,
  float,
  vec2,
  vec3,
  abs,
  acos,
  atan,
  clamp,
  dot,
  max,
  pow,
  select,
  sqrt
} from 'three/tsl';

const toNode = (x) => (typeof x === 'number' ? float(x) : x);

/**
 * WGSL-safe power: clamps base to >= 1e-6 so negative/zero bases never produce NaN.
 * Works polymorphically on float, vec2, vec3, vec4.
 */
export function safePow(x, p) {
  return pow(max(toNode(x), 1e-6), p);
}

/**
 * Exact square `x * x`. Always prefer over `pow(x, 2.0)` for signed values.
 * Works polymorphically on float, vec2, vec3, vec4.
 */
export function sq(x) {
  const nx = toNode(x);
  return nx.mul(nx);
}

const _safeNorm3 = /*@__PURE__*/ Fn(([v, fallback]) => {
  const len2 = dot(v, v);
  return select(len2.greaterThan(1e-8), v.div(sqrt(max(len2, 1e-8))), fallback);
});

/**
 * WGSL-safe 3D normalize: returns `v / length(v)` when `dot(v, v) > 1e-8`, else `fallback`.
 */
export function safeNorm3(v, fallback = vec3(0.0, 1.0, 0.0)) {
  return _safeNorm3(vec3(v), vec3(fallback));
}

const _safeNorm2 = /*@__PURE__*/ Fn(([v, fallback]) => {
  const len2 = dot(v, v);
  return select(len2.greaterThan(1e-8), v.div(sqrt(max(len2, 1e-8))), fallback);
});

/**
 * WGSL-safe 2D normalize: returns `v / length(v)` when `dot(v, v) > 1e-8`, else `fallback`.
 */
export function safeNorm2(v, fallback = vec2(0.0, 1.0)) {
  return _safeNorm2(vec2(v), vec2(fallback));
}

/**
 * WGSL-safe division: guards denominator near zero against division by 0.
 */
export function safeDiv(a, b, eps = 1e-6) {
  const na = toNode(a);
  const nb = toNode(b);
  return na.div(select(abs(nb).lessThan(eps), float(eps), nb));
}

const _safeAtan2 = /*@__PURE__*/ Fn(([y, x]) => {
  return atan(y, select(abs(x).add(abs(y)).lessThan(1e-6), float(1e-6), x));
});

/**
 * WGSL-safe 2-argument atan2(y, x): guards `(0, 0)` where WGSL `atan2` is indeterminate.
 */
export function safeAtan2(y, x) {
  return _safeAtan2(float(y), float(x));
}

/**
 * WGSL-safe acos: clamps input to `[-1, 1]`.
 */
export function safeAcos(x) {
  return acos(clamp(toNode(x), -1.0, 1.0));
}

/**
 * WGSL-safe sqrt: clamps input to `>= 0`.
 */
export function safeSqrt(x) {
  return sqrt(max(toNode(x), 0.0));
}
