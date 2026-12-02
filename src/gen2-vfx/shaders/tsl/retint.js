import {
  Fn,
  If,
  float,
  vec3,
  vec4,
  abs,
  clamp,
  fract,
  max,
  min,
  mix,
  step
} from 'three/tsl';

const rtRgb2Hsv = /*@__PURE__*/ Fn(([c_immutable]) => {
  const c = vec3(c_immutable);
  const K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  const p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  const q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  const d = q.x.sub(min(q.w, q.y));
  const e = float(1.0e-10);
  return vec3(
    abs(q.z.add(q.w.sub(q.y).div(d.mul(6.0).add(e)))),
    d.div(q.x.add(e)),
    q.x
  );
});

const rtHsv2Rgb = /*@__PURE__*/ Fn(([c_immutable]) => {
  const c = vec3(c_immutable);
  const p = abs(fract(c.xxx.add(vec3(1.0, 2.0 / 3.0, 1.0 / 3.0))).mul(6.0).sub(3.0));
  return c.z.mul(mix(vec3(1.0), clamp(p.sub(1.0), 0.0, 1.0), c.y));
});

/**
 * HSV-space colour retinting for authored spell palettes.
 * `params = vec3(hueShiftInTurns, satScale, valScale)` matching `retintParams()`.
 * `(0, 1, 1)` is exact identity.
 */
export const retint = /*@__PURE__*/ Fn(([rgb_immutable, params_immutable]) => {
  const col = vec3(rgb_immutable);
  const k = vec3(params_immutable);
  const out = col.toVar();

  const isIdentity = k.x.equal(0.0).and(k.y.equal(1.0)).and(k.z.equal(1.0));
  If(isIdentity.not(), () => {
    const h = rtRgb2Hsv(max(col, vec3(0.0))).toVar();
    h.x.assign(fract(h.x.add(k.x)));
    h.y.assign(clamp(h.y.mul(k.y), 0.0, 1.0));
    h.z.mulAssign(k.z);
    out.assign(rtHsv2Rgb(h));
  });

  return out;
});
