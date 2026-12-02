import {
  Fn,
  If,
  Loop,
  float,
  vec2,
  vec3,
  vec4,
  abs,
  cross,
  dot,
  floor,
  fract,
  max,
  min,
  select,
  step
} from 'three/tsl';
import { safeNorm3, safeSqrt } from './safe.js';

const mod289v2 = /*@__PURE__*/ Fn(([x]) => {
  return x.sub(floor(x.mul(1.0 / 289.0)).mul(289.0));
});

const mod289v3 = /*@__PURE__*/ Fn(([x]) => {
  return x.sub(floor(x.mul(1.0 / 289.0)).mul(289.0));
});

const mod289v4 = /*@__PURE__*/ Fn(([x]) => {
  return x.sub(floor(x.mul(1.0 / 289.0)).mul(289.0));
});

const permute289v3 = /*@__PURE__*/ Fn(([x]) => {
  return mod289v3(x.mul(34.0).add(1.0).mul(x));
});

const permute289v4 = /*@__PURE__*/ Fn(([x]) => {
  return mod289v4(x.mul(34.0).add(1.0).mul(x));
});

const taylorInvSqrt4 = /*@__PURE__*/ Fn(([r]) => {
  return float(1.79284291400159).sub(float(0.85373472095314).mul(r));
});

/* ---- Dave Hoskins hashes (exact constants from noise.glsl.js / GradeShader.js) ---- */

export const hash11 = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = fract(float(p_immutable).mul(0.1031)).toVar();
  p.mulAssign(p.add(33.33));
  p.mulAssign(p.add(p));
  return fract(p);
});

export const hash12 = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = vec2(p_immutable);
  const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar();
  p3.addAssign(dot(p3, p3.yzx.add(33.33)));
  return fract(p3.x.add(p3.y).mul(p3.z));
});

export const hash21 = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p3 = fract(vec3(float(p_immutable)).mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  p3.addAssign(dot(p3, p3.yzx.add(33.33)));
  return fract(p3.xx.add(p3.yz).mul(p3.zy));
});

export const hash13 = /*@__PURE__*/ Fn(([p3_immutable]) => {
  const p3 = fract(vec3(p3_immutable).mul(0.1031)).toVar();
  p3.addAssign(dot(p3, p3.zyx.add(31.32)));
  return fract(p3.x.add(p3.y).mul(p3.z));
});

export const hash22 = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = vec2(p_immutable);
  const p3 = fract(vec3(p.x, p.y, p.x).mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  p3.addAssign(dot(p3, p3.yzx.add(33.33)));
  return fract(p3.xx.add(p3.yz).mul(p3.zy));
});

export const hash33 = /*@__PURE__*/ Fn(([p3_immutable]) => {
  const p3 = fract(vec3(p3_immutable).mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  p3.addAssign(dot(p3, p3.yxz.add(33.33)));
  return fract(p3.xxy.add(p3.yxx).mul(p3.zyx));
});

/* ---- Ashima / Stefan Gustavson 2D & 3D simplex noise ---- */

export const snoise2 = /*@__PURE__*/ Fn(([v_immutable]) => {
  const v = vec2(v_immutable);
  const C = vec4(
    0.211324865405187,
    0.366025403784439,
    -0.577350269189626,
    0.024390243902439
  );

  const i = floor(v.add(dot(v, C.yy)));
  const x0 = v.sub(i).add(dot(i, C.xx));

  const i1 = select(x0.x.greaterThan(x0.y), vec2(1.0, 0.0), vec2(0.0, 1.0));
  const x12 = x0.xyxy.add(C.xxzz).toVar();
  x12.xy.subAssign(i1);

  const im = mod289v2(i);
  const p = permute289v3(
    permute289v3(im.y.add(vec3(0.0, i1.y, 1.0)))
      .add(im.x)
      .add(vec3(0.0, i1.x, 1.0))
  );

  const m = max(
    float(0.5).sub(vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw))),
    0.0
  ).toVar();
  m.mulAssign(m);
  m.mulAssign(m);

  const x = fract(p.mul(C.www)).mul(2.0).sub(1.0);
  const h = abs(x).sub(0.5);
  const ox = floor(x.add(0.5));
  const a0 = x.sub(ox);

  m.mulAssign(
    float(1.79284291400159).sub(
      float(0.85373472095314).mul(a0.mul(a0).add(h.mul(h)))
    )
  );

  const gx = a0.x.mul(x0.x).add(h.x.mul(x0.y));
  const gyz = a0.yz.mul(x12.xz).add(h.yz.mul(x12.yw));
  return float(130.0).mul(dot(m, vec3(gx, gyz)));
});

export const snoise3 = /*@__PURE__*/ Fn(([v_immutable]) => {
  const v = vec3(v_immutable);
  const C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const D = vec4(0.0, 0.5, 1.0, 2.0);

  const i = floor(v.add(dot(v, C.yyy)));
  const x0 = v.sub(i).add(dot(i, C.xxx));

  const g = step(x0.yzx, x0.xyz);
  const l = float(1.0).sub(g);
  const i1 = min(g.xyz, l.zxy);
  const i2 = max(g.xyz, l.zxy);

  const x1 = x0.sub(i1).add(C.xxx);
  const x2 = x0.sub(i2).add(C.yyy);
  const x3 = x0.sub(D.yyy);

  const im = mod289v3(i);
  const p = permute289v4(
    permute289v4(
      permute289v4(im.z.add(vec4(0.0, i1.z, i2.z, 1.0)))
        .add(im.y)
        .add(vec4(0.0, i1.y, i2.y, 1.0))
    )
      .add(im.x)
      .add(vec4(0.0, i1.x, i2.x, 1.0))
  );

  const n_ = float(0.142857142857);
  const ns = n_.mul(D.wyz).sub(D.xzx);

  const j = p.sub(float(49.0).mul(floor(p.mul(ns.z).mul(ns.z))));

  const x_ = floor(j.mul(ns.z));
  const y_ = floor(j.sub(float(7.0).mul(x_)));

  const x = x_.mul(ns.x).add(ns.yyyy);
  const y = y_.mul(ns.x).add(ns.yyyy);
  const h = float(1.0).sub(abs(x)).sub(abs(y));

  const b0 = vec4(x.xy, y.xy);
  const b1 = vec4(x.zw, y.zw);

  const s0 = floor(b0).mul(2.0).add(1.0);
  const s1 = floor(b1).mul(2.0).add(1.0);
  const sh = step(h, vec4(0.0)).negate();

  const a0 = b0.xzyw.add(s0.xzyw.mul(sh.xxyy));
  const a1 = b1.xzyw.add(s1.xzyw.mul(sh.zzww));

  const p0 = vec3(a0.xy, h.x).toVar();
  const p1 = vec3(a0.zw, h.y).toVar();
  const p2 = vec3(a1.xy, h.z).toVar();
  const p3 = vec3(a1.zw, h.w).toVar();

  const norm = taylorInvSqrt4(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0.mulAssign(norm.x);
  p1.mulAssign(norm.y);
  p2.mulAssign(norm.z);
  p3.mulAssign(norm.w);

  const m = max(
    float(0.6).sub(vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3))),
    0.0
  ).toVar();
  m.assign(m.mul(m));
  return float(42.0).mul(
    dot(m.mul(m), vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)))
  );
});

/** snoise3 remapped to 0..1 */
export const snoise01 = /*@__PURE__*/ Fn(([p]) => {
  return snoise3(p).mul(0.5).add(0.5);
});

/* ---- Fractal Brownian Motion & Ridged Multifractal ---- */

export const fbm2 = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = vec2(p_immutable).toVar();
  const v = float(0.0).toVar();
  v.addAssign(snoise2(p).mul(0.5));
  p.mulAssign(2.02);
  v.addAssign(snoise2(p).mul(0.25));
  return v;
});

export const fbm3 = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = vec3(p_immutable).toVar();
  const v = float(0.0).toVar();
  const a = float(0.5).toVar();
  Loop(3, () => {
    v.addAssign(a.mul(snoise3(p)));
    p.mulAssign(2.02);
    a.mulAssign(0.5);
  });
  return v;
});

export const fbm4 = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = vec3(p_immutable).toVar();
  const v = float(0.0).toVar();
  const a = float(0.5).toVar();
  Loop(4, () => {
    v.addAssign(a.mul(snoise3(p)));
    p.assign(p.mul(2.03).add(vec3(17.3, 5.1, 9.7)));
    a.mulAssign(0.5);
  });
  return v;
});

const _ridgedCache = new Map();

/**
 * Ridged multifractal — sharp filaments, ideal for flames and cracks.
 * Note: old noise.glsl.js hardcoded 4 octaves regardless of the 2nd arg; pass `4`
 * for exact 1:1 parity with GLSL callers.
 */
export function ridged(p, octaves = 3) {
  const count = Math.max(1, Math.floor(octaves));
  let fn = _ridgedCache.get(count);
  if (!fn) {
    fn = Fn(([p_immutable]) => {
      const pos = vec3(p_immutable).toVar();
      const v = float(0.0).toVar();
      const a = float(0.5).toVar();
      Loop(count, () => {
        v.addAssign(a.mul(float(1.0).sub(abs(snoise3(pos)))));
        pos.mulAssign(2.06);
        a.mulAssign(0.5);
      });
      return v;
    });
    _ridgedCache.set(count, fn);
  }
  return fn(vec3(p));
}

/* ---- Voronoi ---- */

/** Cheap 2D Voronoi. Returns vec2(dist, cellId) matching noise.glsl.js. */
export const voronoi2 = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = vec2(p_immutable);
  const n = floor(p);
  const f = fract(p);
  const minDist = float(8.0).toVar();
  const id = float(0.0).toVar();

  Loop(
    { start: -1, end: 2, type: 'int', condition: '<', name: 'j' },
    { start: -1, end: 2, type: 'int', condition: '<', name: 'i' },
    ({ i, j }) => {
      const g = vec2(float(i), float(j));
      const ng = n.add(g);
      const o = hash21(dot(ng, vec2(7.13, 113.17)));
      const r = g.add(o).sub(f);
      const d = dot(r, r);
      If(d.lessThan(minDist), () => {
        minDist.assign(d);
        id.assign(hash11(dot(ng, vec2(31.7, 57.1))));
      });
    }
  );

  return vec2(safeSqrt(minDist), id);
});

/**
 * 2D Voronoi border distance (F2 - F1), matching Djinn/Orbital GLSL `voronoiEdge(...).x`.
 */
export const voronoiEdge = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = vec2(p_immutable);
  const n = floor(p);
  const f = fract(p);
  const d1 = float(8.0).toVar();
  const d2 = float(8.0).toVar();

  Loop(
    { start: -1, end: 2, type: 'int', condition: '<', name: 'j' },
    { start: -1, end: 2, type: 'int', condition: '<', name: 'i' },
    ({ i, j }) => {
      const g = vec2(float(i), float(j));
      const o = hash21(dot(n.add(g), vec2(17.13, 113.17)));
      const r = g.add(o).sub(f);
      const d = dot(r, r);
      If(d.lessThan(d1), () => {
        d2.assign(d1);
        d1.assign(d);
      }).ElseIf(d.lessThan(d2), () => {
        d2.assign(d);
      });
    }
  );

  return safeSqrt(d2).sub(safeSqrt(d1));
});

/* ---- Curl Noise ---- */

/** Divergence-free curl noise — exact constants from noise.glsl.js. */
export const curlNoise = /*@__PURE__*/ Fn(([p_immutable]) => {
  const p = vec3(p_immutable);
  const e = 0.12;
  const dx = vec3(e, 0.0, 0.0);
  const dy = vec3(0.0, e, 0.0);
  const dz = vec3(0.0, 0.0, e);

  const x0 = snoise3(p.sub(dx));
  const x1 = snoise3(p.add(dx));
  const y0 = snoise3(p.sub(dy));
  const y1 = snoise3(p.add(dy));
  const z0 = snoise3(p.sub(dz));
  const z1 = snoise3(p.add(dz));

  const pb = p.add(vec3(31.416, 47.853, 12.793));
  const bx0 = snoise3(pb.sub(dx));
  const bx1 = snoise3(pb.add(dx));
  const by0 = snoise3(pb.sub(dy));
  const by1 = snoise3(pb.add(dy));
  const bz0 = snoise3(pb.sub(dz));
  const bz1 = snoise3(pb.add(dz));

  const inv = 1.0 / (2.0 * e);
  const grad1 = vec3(x1.sub(x0), y1.sub(y0), z1.sub(z0)).mul(inv);
  const grad2 = vec3(bx1.sub(bx0), by1.sub(by0), bz1.sub(bz0)).mul(inv);
  return safeNorm3(cross(grad1, grad2).add(1e-5));
});
