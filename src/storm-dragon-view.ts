import * as THREE from 'three'
import type { Game } from './game'
import type { Point } from './navigation'
import { stormSkills, type StormCast } from './storm-dragon'
import { stormLookDefaults, type StormLook, type StormLooks } from './storm-vfx-tuning'

type RenderCast = Pick<StormCast, 'center' | 'origin' | 'elapsed' | 'radius'>
export type StormVisualFrame = {
  beam?: RenderCast
  well?: RenderCast
  star?: RenderCast
  flight?: { origin: Point; position: Point; elapsed: number }
}

const quad = new THREE.PlaneGeometry(1, 1)
const blue = new THREE.Color(0x58c4ff)
const violet = new THREE.Color(0xa879ff)
const gold = new THREE.Color(0xffba65)
const white = new THREE.Color(0xffffff)

const noise = /* glsl */ `
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + 1.0), f.x), f.y);
  }
  float band(float v, float center, float width) {
    return 1.0 - smoothstep(0.0, width, abs(v - center));
  }
  float stars(vec2 p, float t) {
    vec2 cell = floor(p);
    vec2 seed = vec2(hash(cell), hash(cell + 31.2));
    vec2 d = abs(fract(p) - (seed * .7 + .15));
    float spark = exp(-length(d) * 35.0) + exp(-d.x * 80.0 - d.y * 17.0);
    return spark * (.48 + .52 * sin(t * 7.0 + seed.x * 30.0) * sin(t * 7.0 + seed.x * 30.0));
  }
`

function sheet(fragment: string, color: THREE.Color, additive = true,
  details: Record<string, number | THREE.Color> = {}) {
  const detailUniforms = Object.fromEntries(Object.entries(details).map(([name, value]) => [name, { value }]))
  const declarations = Object.entries(details).map(([name, value]) =>
    `uniform ${typeof value === 'number' ? 'float' : 'vec3'} ${name};`).join('\n')
  const material = new THREE.ShaderMaterial({
    uniforms: { hue: { value: color.clone() }, t: { value: 0 }, phase: { value: 0 }, energy: { value: 0 }, particles: { value: 1 }, ...detailUniforms },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */ `
      varying vec2 uv0;
      void main() {
        uv0 = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 hue;
      uniform float t, phase, energy, particles;
      ${declarations}
      varying vec2 uv0;
      ${noise}
      void main() {
        ${fragment}
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(quad, material)
  mesh.visible = false
  return mesh
}

const beamFragment = /* glsl */ `
  float x = uv0.x, y = uv0.y * 2.0 - 1.0;
  float sheath = exp(-y*y*9.0/(sheathWidth*sheathWidth));
  float pinch = .68 + .32 * sin(x * 21.0 - t * 22.0);
  float fork = arcSpread * (.28 * sin(x * 22.0 - t*17.0*arcSpeed) + .08 * sin(x*77.0+t*9.0*arcSpeed));
  float arc = band(y, fork, .085) + .65 * band(y, -fork*1.45, .064);
  float core = exp(-y*y*120.0*pinch/(coreWidth*coreWidth));
  float flow = noise(vec2(x*36.0-t*32.0,y*9.0));
  float grains = stars(vec2(x*38.0-t*21.0,y*6.0),t)*sheath;
  float fade = smoothstep(0.0,.05,x) * (1.0-smoothstep(.88,1.0,x));
  vec3 rgb = hue * (.38 + sheath*.5) + vec3(.7,.79,1.0) * coreTint * core*.86;
  gl_FragColor = vec4(rgb, clamp((sheath*.42*sheathGlow + core*.83 + arc*.36*arcGlow + grains*.8*particles) * fade * energy * (.72+.28*flow),0.0,1.0));
`

const gravityFragment = /* glsl */ `
  vec2 p = (uv0 - .5) * 2.0;
  float r = length(p), a = atan(p.y, p.x);
  float spiral = sin(5.0*a + 15.0*r - t * 5.0 * swirlSpeed);
  float fog = noise(p*4.0 + vec2(t*.2,-t*.18));
  float streams = pow(.5+.5*spiral, 5.0) * smoothstep(.12,.35,r) * (1.0-smoothstep(.78,.98,r));
  float ash = stars(vec2(a*3.82, r*11.0+t*2.6),t) * smoothstep(.16,.54,r);
  float rim = (band(r,.89,.017*boundaryWidth) + .7*band(r,.94,.011*boundaryWidth)) * boundaryGlow;
  float ticks = pow(.5+.5*cos(48.0*a+t*.45),13.0)*band(r,.915,.036);
  float hole = 1.0 - smoothstep(.06,.24,r/centerSize);
  float lens = band(r,.24*centerSize,.055) * (.64+.36*sin(3.0*a+t*4.0));
  float mask = 1.0-smoothstep(.93,1.0,r);
  vec3 nebula = hue * (.08+.93*streams*swirlGlow+.9*ash*particles+.22*fog) + hue * boundaryTint * .83 * rim
    + vec3(.53,.35,1.0)*centerTint*lens;
  vec3 rgb = mix(nebula, vec3(.012,.005,.042), hole*.94);
  float ink = mask * (.29 + .22*fog + .38*streams*swirlGlow + .55*rim + .34*ticks + .22*ash*particles + .43*hole);
  gl_FragColor = vec4(rgb, min(1.0, ink*energy));
`

const impactFragment = /* glsl */ `
  vec2 p = (uv0-.5)*2.0;
  float r = length(p), a = atan(p.y,p.x);
  float mark = band(r,.88,.025) + band(r,.93,.013);
  float teeth = pow(.5+.5*cos(a*42.0),10.0)*band(r,.86,.075);
  float burst = smoothstep(0.0,.32,phase*waveSpeed);
  float wave = band(r,.12+burst*.86,.045+.04*(1.0-burst));
  float craters = noise(p*12.0);
  float rays = pow(.5+.5*sin(a*19.0 + craters*2.2),9.0) * (1.0-r);
  float flash = exp(-r*7.0) * (1.0-burst);
  float core = phase < 0.0 ? band(r,.10,.018) : flash*2.2*flashGlow+wave*1.7+rays*.6;
  float lit = mark*.68 + teeth*.55 + core + stars(p*9.0,t)*.6*particles;
  vec3 rgb = mix(hue, vec3(.76,.57,1.0), smoothstep(.34,1.0,r)) * mix(vec3(1.0), waveTint, clamp(wave,0.0,1.0));
  gl_FragColor = vec4(rgb*(.65+.35*craters), clamp(lit*energy*(1.0-smoothstep(.96,1.0,r)),0.0,1.0));
`

const haloFragment = /* glsl */ `
  vec2 p = (uv0-.5)*2.0;
  float r = length(p), a = atan(p.y,p.x) + t*.4;
  float rays = pow(abs(cos(a*2.0)),22.0) + .55*pow(abs(sin(a*3.0)),24.0);
  float light = exp(-r*5.5) * (.9 + 1.9*rays) + exp(-r*r*50.0);
  gl_FragColor = vec4(mix(hue,vec3(1.0),exp(-r*7.0))*haloTint, light*energy*(1.0-smoothstep(.70,1.0,r)));
`

function beamSheet(color: THREE.Color) {
  return sheet(beamFragment, color, true, {
    coreWidth: 1, sheathWidth: 1, sheathGlow: 1,
    arcSpeed: 1, arcSpread: 1, arcGlow: 1, coreTint: white.clone(),
  })
}

export function stormFlightLift(progress: number) {
  return 1.7 * Math.sin(Math.PI * Math.min(1, progress))
}

export class StormDragonView {
  readonly group = new THREE.Group()
  private beam = beamSheet(blue)
  private beamCross = beamSheet(violet)
  private mouth = sheet(haloFragment, blue, true, { haloTint: white.clone() })
  private well = sheet(gravityFragment, violet, false, {
    swirlSpeed: 1, swirlGlow: 1, boundaryWidth: 1, boundaryGlow: 1, centerSize: 1,
    boundaryTint: white.clone(), centerTint: white.clone(),
  })
  private fallingCircle = sheet(impactFragment, gold, true, { waveSpeed: 1, flashGlow: 1, waveTint: white.clone() })
  private nova = sheet(haloFragment, gold, true, { haloTint: white.clone() })
  private wake = beamSheet(blue)
  private moteTint = new THREE.Color()
  private sparkleAccent = new THREE.Color()
  private star = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 }, tint: { value: new THREE.Color(0xffffff) } },
    vertexShader: /* glsl */ `
      varying vec3 vPos, vNormal, vView;
      void main() {
        vPos = position;
        vNormal = normalize(normalMatrix*normal);
        vec4 view = modelViewMatrix*vec4(position,1.0);
        vView = -view.xyz;
        gl_Position = projectionMatrix*view;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float t;
      uniform vec3 tint;
      varying vec3 vPos, vNormal, vView;
      ${noise}
      void main() {
        vec2 p = vec2(atan(vPos.z,vPos.x),vPos.y)*6.0;
        float roil = noise(p + vec2(t*2.3,t*.6))*.65 + noise(p*2.0-t)*.35;
        float veins = exp(-abs(roil-.50)*15.0);
        float rim = pow(1.0-abs(dot(normalize(vNormal),normalize(vView))),2.0);
        vec3 crust = mix(vec3(.77,.13,.14),vec3(1.0,.62,.23),roil);
        gl_FragColor = vec4(mix(crust,vec3(1.0,.94,.74),max(veins*.89,rim))*tint,1.0);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  }))
  private light = new THREE.PointLight(0xffbd68, 0, 11)
  private sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }), 96)
  private sparkPose = new THREE.Object3D()
  private sparkCount = 0

  constructor() {
    this.group.name = 'Storm Dragon spells'
    this.star.visible = false
    this.sparks.count = 0
    this.sparks.frustumCulled = false
    this.sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.group.add(this.well, this.fallingCircle, this.beam, this.beamCross, this.mouth, this.wake, this.star, this.nova, this.light, this.sparks)
    this.well.renderOrder = 2
    this.fallingCircle.renderOrder = 3
    this.mouth.renderOrder = this.nova.renderOrder = 5
  }

  update(game: Game, camera: THREE.Camera, time: number) {
    const action = game.playerAction
    this.draw({
      flight: action?.kind === 'storm-flight' ? { origin: action.origin, position: game.player.position, elapsed: action.elapsed } : undefined,
      beam: game.stormCasts.find(cast => cast.skill === 'q'),
      well: game.stormCasts.find(cast => cast.skill === 'e'),
      star: game.stormCasts.find(cast => cast.skill === 'r'),
    }, camera, time)
  }

  draw({ beam, well, star, flight }: StormVisualFrame, camera: THREE.Camera, time: number,
    looks: Readonly<StormLooks> = stormLookDefaults) {
    this.light.intensity = 0
    this.sparkCount = 0
    for (const mesh of [this.well, this.fallingCircle, this.beam, this.beamCross, this.mouth, this.wake, this.star, this.nova]) mesh.visible = false
    if (beam) {
      const look = looks.q
      this.paint(this.beam, look)
      const { detail } = look
      this.paint(this.beamCross, look, violet, stormLookDefaults.q.color)
      if (detail.arcColor !== stormLookDefaults.q.detail.arcColor) this.beamCross.material.uniforms.hue.value.set(detail.arcColor)
      const beamDetails = {
        coreWidth: detail.coreWidth, sheathWidth: detail.sheathWidth, sheathGlow: detail.sheathGlow,
        arcSpeed: detail.arcSpeed, arcSpread: detail.arcSpread, arcGlow: detail.arcGlow, coreTint: detail.coreTint,
      }
      this.tune(this.beam, beamDetails)
      this.tune(this.beamCross, beamDetails)
      this.paint(this.mouth, look)
      this.tune(this.mouth, { haloTint: detail.muzzleTint })
      const charging = Math.min(1, beam.elapsed / stormSkills.q.windup)
      const fade = Math.min(1, (stormSkills.q.duration - beam.elapsed) / 0.18)
      const dx = beam.center.x - beam.origin.x, dz = beam.center.z - beam.origin.z
      const length = Math.hypot(dx, dz)
      const angle = Math.atan2(dz, dx)
      const muzzle = Math.min(length * 0.27, 0.98)
      const startX = beam.origin.x + Math.cos(angle) * muzzle
      const startZ = beam.origin.z + Math.sin(angle) * muzzle
      this.billboard(this.mouth, camera, startX, 1.16, startZ, 2.35 * look.scale * detail.muzzleSize, time, (.48 + charging * .52) * fade * look.glow * detail.muzzleGlow)
      if (charging === 1) {
        const x = (startX + beam.center.x) * .5, z = (startZ + beam.center.z) * .5
        this.ribbon(this.beam, x, 1.16, z, length - muzzle, 2.4 * look.scale, angle, time, fade * look.glow)
        this.ribbon(this.beamCross, x, 1.16, z, length - muzzle, 1.3 * look.scale, angle, time + 0.16, fade * .71 * look.glow, true)
      }
    }
    if (well) {
      const look = looks.e
      const { detail } = look
      this.paint(this.well, look)
      this.tune(this.well, {
        swirlSpeed: detail.swirlSpeed, swirlGlow: detail.swirlGlow, boundaryWidth: detail.boundaryWidth,
        boundaryGlow: detail.boundaryGlow, centerSize: detail.centerSize,
        boundaryTint: detail.boundaryTint, centerTint: detail.centerTint,
      })
      const fade = Math.min(1, well.elapsed / .22, (stormSkills.e.duration - well.elapsed) / .31)
      const color = this.moteTint.set(detail.moteTint).multiply(this.well.material.uniforms.hue.value)
      this.floor(this.well, well.center.x, well.center.z, well.radius * 2 * look.scale, time, fade * look.glow)
      for (let i = 0; i < 28; i++) {
        const inward = (well.elapsed * .58 * detail.moteSpeed + i * .618034) % 1
        const angle = i * 2.399963 + inward * 2.45
        const r = well.radius * look.scale * (.91 - .76 * inward)
        this.spark(well.center.x + Math.cos(angle)*r, .13 + Math.sin(inward*Math.PI)*.7,
          well.center.z + Math.sin(angle)*r, color, (.028 + (i%3)*.014)*Math.sin(inward*Math.PI)*fade*look.particles*detail.moteSize, .65, angle)
      }
    }
    if (flight) {
      const look = looks.w
      const { detail } = look
      this.paint(this.wake, look)
      this.tune(this.wake, { coreWidth: detail.coreWidth, sheathWidth: detail.sheathWidth, coreTint: detail.coreTint })
      const color = this.wake.material.uniforms.hue.value as THREE.Color
      const dx = flight.position.x - flight.origin.x, dz = flight.position.z - flight.origin.z
      const length = Math.hypot(dx, dz)
      const progress = flight.elapsed / stormSkills.w.duration
      if (length > 0.04) this.ribbon(this.wake, flight.origin.x + dx*.5, .42 + stormFlightLift(progress)*.38,
        flight.origin.z + dz*.5, length, 1.8 * look.scale, Math.atan2(dz, dx), time*detail.flowSpeed, Math.sin(progress*Math.PI)*.86*look.glow*detail.trailGlow)
      const accent = this.sparkleAccent.set(detail.sparkAccent)
      for (let i = 0; i < 18; i++) {
        const fraction = (i + .5) / 18
        const curl = time*6*detail.curlSpeed + i*2.399963
        const y = .24 + stormFlightLift(progress*fraction)
        this.spark(flight.origin.x + dx*fraction + .24*detail.sparkSpread*Math.cos(curl), y, flight.origin.z + dz*fraction + .24*detail.sparkSpread*Math.sin(curl),
          i%3 ? color : accent, .042*Math.sin(progress*Math.PI)*(.42+fraction)*look.particles*detail.sparkSize, .75, curl)
      }
    }
    if (star) {
      const look = looks.r
      const { detail } = look
      this.paint(this.fallingCircle, look)
      this.tune(this.fallingCircle, { waveSpeed: detail.waveSpeed, flashGlow: detail.flashGlow, waveTint: detail.waveTint })
      this.paint(this.nova, look)
      const color = this.nova.material.uniforms.hue.value as THREE.Color
      const phase = star.elapsed - stormSkills.r.impact
      const progress = Math.min(1, star.elapsed / stormSkills.r.impact)
      const { x, z } = star.center
      const energy = phase < 0 ? .72 + progress*.47 : Math.max(0, 1.28 - phase*1.13)
      this.floor(this.fallingCircle, x, z, star.radius*2.07*look.scale*detail.ringSize, time, energy*look.glow, phase)
      const y = .47 + (1-progress*progress)*(6.4 + star.radius*.95)*detail.descentHeight
      if (phase < .10) {
        this.star.visible = true
        this.star.material.uniforms.t.value = time
        this.star.material.uniforms.tint.value.copy(color).lerp(white, look.color === stormLookDefaults.r.color ? 1 : .38)
          .multiply(this.moteTint.set(detail.starTint))
        this.star.position.set(x, y, z)
        this.star.scale.setScalar(star.radius*look.scale*detail.starSize*(.27 + progress*.07))
        this.star.rotation.set(time*1.1*detail.starSpin,time*1.34*detail.starSpin,time*.55*detail.starSpin)
        this.billboard(this.nova, camera, x, y, z, star.radius*2.7*look.scale*detail.flashSize, time, (.74+progress*.7)*look.glow*detail.flashGlow)
      } else this.billboard(this.nova, camera, x, .6+phase*1.9, z, star.radius*look.scale*detail.flashSize*(1.8+phase*3.2), time, Math.max(0,1.5-phase*1.7)*look.glow*detail.flashGlow)
      this.light.position.set(x,y,z)
      this.light.color.set(look.color === stormLookDefaults.r.color ? 0xffbd68 : look.color)
      this.light.intensity = 39*energy*look.glow*detail.lightStrength
      this.light.distance = 11*detail.lightRadius
      const accent = this.sparkleAccent.set(detail.debrisAccent)
      for (let i = 0; i < 40; i++) {
        const angle = i*2.399963
        const speed = .30 + (i*17%23)*.027
        const travel = Math.max(0, phase)*3.1*detail.debrisSpeed
        const spread = star.radius * look.scale * detail.debrisSpread * (phase < 0 ? .13 + (i%9)*.018 : speed * (1-Math.exp(-travel)) + .15)
        const height = phase < 0 ? y + (i%13)*.16 : .10 + (1 + speed)*Math.sin(Math.min(1,travel*.50)*Math.PI)
        this.spark(x + spread*Math.cos(angle), height, z + spread*Math.sin(angle),
          i%5 ? color : accent, (.026 + (i%4)*.013)*Math.min(1,energy)*look.particles*detail.debrisSize, phase < 0 ? 2.7 : .8, angle)
      }
    }
    this.sparks.count = this.sparkCount
    if (this.sparkCount) {
      this.sparks.instanceMatrix.needsUpdate = true
      if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true
    }
  }

  private spark(x: number, y: number, z: number, color: THREE.Color, size: number, elongation: number, angle: number) {
    if (size <= 0) return
    const pose = this.sparkPose
    pose.position.set(x,y,z)
    pose.scale.set(size,size*elongation,size)
    pose.rotation.set(angle*.2,angle,angle*.4)
    pose.updateMatrix()
    this.sparks.setMatrixAt(this.sparkCount, pose.matrix)
    this.sparks.setColorAt(this.sparkCount++, color)
  }

  private paint(mesh: typeof this.beam, look: Readonly<StormLook>, original?: THREE.Color, originalHex?: string) {
    const uniforms = mesh.material.uniforms
    if (original && look.color === originalHex) uniforms.hue.value.copy(original)
    else uniforms.hue.value.set(look.color)
    uniforms.particles.value = look.particles
  }

  private tune(mesh: typeof this.beam, details: Record<string, number | string>) {
    for (const [name, value] of Object.entries(details)) {
      const uniform = mesh.material.uniforms[name]
      if (typeof value === 'number') uniform.value = value
      else uniform.value.set(value)
    }
  }

  private uniforms(mesh: typeof this.beam, time: number, energy: number, phase = 0) {
    mesh.visible = energy > 0
    mesh.material.uniforms.t.value = time
    mesh.material.uniforms.energy.value = energy
    mesh.material.uniforms.phase.value = phase
  }

  private floor(mesh: typeof this.beam, x: number, z: number, size: number, time: number, energy: number, phase = 0) {
    mesh.position.set(x, .052, z)
    mesh.rotation.set(-Math.PI/2,0,0)
    mesh.scale.set(size,size,1)
    this.uniforms(mesh,time,energy,phase)
  }

  private billboard(mesh: typeof this.beam, camera: THREE.Camera, x: number, y: number, z: number, size: number, time: number, energy: number) {
    mesh.position.set(x,y,z)
    mesh.quaternion.copy(camera.quaternion)
    mesh.scale.set(size,size,1)
    this.uniforms(mesh,time,energy)
  }

  private ribbon(mesh: typeof this.beam, x: number, y: number, z: number, length: number, width: number, angle: number,
    time: number, energy: number, vertical = false) {
    mesh.position.set(x,y,z)
    mesh.rotation.set(vertical ? 0 : -Math.PI/2, -angle, 0, 'YXZ')
    mesh.scale.set(length,width,1)
    this.uniforms(mesh,time,energy)
  }
}
