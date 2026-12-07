import { createSharedRockMaterial } from '../rock-material.js';
import { settings } from '../../path-casting-vfx/config/settings.js';
import { getColor } from '../../path-casting-vfx/utils/color.js';

export function createRockMaterial(_environment, mossAmount = 1) {
  const material = createSharedRockMaterial({ name: 'PathCastingRock (TSL)', palette: settings.earth, getColor, mossAmount });
  const uniforms = material.userData.uniforms;
  material.userData.sync = (glow = 0) => {
    uniforms.uColorRock.value.copy(getColor(settings.earth.colorRock));
    uniforms.uColorDark.value.copy(getColor(settings.earth.colorRockDark));
    uniforms.uColorMoss.value.copy(getColor(settings.earth.colorMoss));
    uniforms.uGlowColor.value.copy(getColor(settings.earth.lightColor));
    uniforms.uGlow.value = glow * settings.earth.glow * settings.global.glow;
  };

  return material;
}
