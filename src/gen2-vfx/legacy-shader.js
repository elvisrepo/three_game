// Adapts the authored unlit GLSL passes to the shared Three.js node renderer.
// The shader input comes only from the effects bundled with Floodgate.
import { DataTexture, DynamicDrawUsage, InterleavedBufferAttribute, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Node } from 'three/webgpu'
import * as TSL from 'three/tsl'
import { LAYER } from '../gen2-vol2-vfx/core/Layers.js'
import { cinematicSurface } from './cinematic-surfaces.js'

const attributes = /\battribute\s+(\w+)\s+(\w+)\s*;/g
const varying = /\bvarying\s+(\w+)\s+(\w+)\s*;/g
const uniforms = /\buniform\s+(\w+)\s+(\w+)(?:\s*\[\s*(\w+)\s*\])?\s*;/g
const emptyTexture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
emptyTexture.needsUpdate = true

function returningMain(source, output, entry) {
  const main = /\bvoid\s+main\s*\(\s*\)\s*\{/.exec(source)
  if (!main) throw new Error('Authored shader has no main function.')
  const end = source.lastIndexOf('}')
  const body = source.slice(main.index + main[0].length, end)
    .replace(new RegExp(`\\b${output}\\b`, 'g'), 'floodgateResult')
    .replace(/\breturn\s*;/g, 'return floodgateResult;')
  return source.slice(0, main.index) + `vec4 ${entry}() {\nvec4 floodgateResult = vec4(0.0);` +
    body + 'return floodgateResult;\n' + source.slice(end)
}

// On the WebGL backend, use the original shader bodies directly. The node
// builder supplies resource bindings, attributes, and interpolants for both.
class NativeGLSLPass extends Node {
  constructor(source, bindings, output, defines) {
    super('vec4')
    this.source = source
    this.bindings = bindings
    this.output = output
    this.defines = defines
  }

  generate(builder) {
    const stage = this.source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
      .replace(attributes, '').replace(varying, '').replace(uniforms, '')
      .replace(/\btexture2D\s*\(/g, 'texture(')
    const source = returningMain(stage, this.output, 'floodgateAuthoredPass')
    const declarations = [...Object.entries(this.defines)]
    for (const [name, node] of Object.entries(this.bindings)) {
      if (!new RegExp(`\\b${name}\\b`).test(source)) continue
      const value = node.build(builder, node.isTextureNode || node.isReferenceNode ? 'property' : undefined)
      if (value !== name) declarations.push([name, value])
    }
    const code = builder.getCodeFromNode(this, 'vec4')
    code.code = declarations.map(([name, value]) => `#define ${name} ${value ?? ''}`).join('\n') +
      '\n' + source +
      '\n' + declarations.map(([name]) => `#undef ${name}`).join('\n')
    return 'floodgateAuthoredPass()'
  }
}

function instanceMatrix(mesh) {
  const matrix = mesh.instanceMatrix
  const attribute = matrix.usage === DynamicDrawUsage ? TSL.instancedDynamicBufferAttribute : TSL.instancedBufferAttribute
  return TSL.mat4(...[0, 4, 8, 12].map(offset => attribute(new InterleavedBufferAttribute(matrix, 4, offset))))
}

function depthUniformSource(source) {
  // The shared prepass stores positive linear view depth in the red channel.
  return source.replace(/#include <packing>/g, '')
    .replace(/unpackRGBAToDepth\(texture2D\((\w+), ([^;]+)\)\)/g,
      'texture2D($1, vec2(($2).x, 1.0 - ($2).y)).r')
    .replace(/orthographicDepthToViewZ\((\w+), \w+, \w+\)/g, '-$1')
}

function uniformBinding(name, type, entry, sceneFrame) {
  if (name === 'uSceneDepth' || name === 'uEnvMap') return sceneFrame[name]
  // Legacy WebGL leaves declared uniforms with no supplied value at zero.
  if (!entry) return TSL[type](0)
  if (type === 'sampler2D') return TSL.texture(entry.value ?? emptyTexture).onRenderUpdate(() => entry.value ?? emptyTexture)
  if (type === 'samplerCube') return TSL.reference('value', 'cubeTexture', entry)
  // Color uniforms are packed from r/g/b. A vec3 binding reads x/y/z.
  return TSL.reference('value', entry.value?.isColor ? 'color' : type, entry)
}

class AuthoredWGSLPass extends Node {
  constructor(shader, bindings) {
    super('vec4')
    this.shader = shader
    this.bindings = bindings
  }

  generate(builder) {
    const { values, textures, varyingOutputs } = this.shader
    let code = this.shader.code
    let needsNearestSample = false
    for (const { name, global } of textures) {
      const node = this.bindings[name]
      const texture = node.build(builder, 'property')
      if (builder.isUnfilterable(node.value)) {
        const before = code
        code = code.replace(new RegExp(`textureSample\\(${global}, ${global}_sampler,`, 'g'), `fg_loadNearest(${global},`)
        if (name === 'uSceneDepth') {
          code = code.replace(/textureSample\(sceneDepth, sceneDepth_sampler,/g, 'fg_loadNearest(sceneDepth,')
            .replace(/\bfg_uSceneDepth_value, fg_uSceneDepth_value_sampler(?=[,)])/g, global)
            .replace(/, sceneDepth_sampler: sampler/g, '')
        }
        needsNearestSample ||= code !== before
      }
      code = code.replace(new RegExp(`\\b${global}(_sampler)?\\b`, 'g'), (_, sampler) => texture + (sampler ?? ''))
    }
    if (needsNearestSample) code += '\nfn fg_loadNearest(tex: texture_2d<f32>, uv: vec2f) -> vec4f {\n' +
      '  let size = vec2i(textureDimensions(tex));\n' +
      '  return textureLoad(tex, clamp(vec2i(uv * vec2f(size)), vec2i(0), size - vec2i(1)), 0);\n}\n'
    const entry = builder.getCodeFromNode(this, 'vec4')
    entry.code = code
    for (const { name, global, count } of values) {
      const node = this.bindings[name]
      if (count) {
        for (let index = 0; index < count; index++) {
          builder.addLineFlowCode(`${global}[${index}] = ${node.element(index).build(builder)}`, this)
        }
      } else {
        builder.addLineFlowCode(`${global} = ${node.build(builder)}`, this)
      }
    }
    builder.addLineFlowCode('fg_applyPass()', this)
    for (const { name, global } of varyingOutputs) {
      const varying = this.bindings[name].build(builder, 'property')
      builder.addLineFlowCode(`${varying} = ${global}`, this)
    }
    return 'fg_result'
  }
}

function shaderPass(source, bindings, output, defines, inputs, compiler) {
  if (!compiler) return new NativeGLSLPass(source, bindings, output, defines)
  const clean = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    .replace(attributes, '').replace(varying, '').replace(uniforms, '')
  return new AuthoredWGSLPass(compiler(clean, inputs, output, defines, output === 'gl_Position'), bindings)
}

function adaptMaterial(source, mesh, sceneFrame, compiler) {
  const vertexInputs = {
    position: TSL.attribute('position', 'vec3'),
    normal: TSL.attribute('normal', 'vec3'),
    uv: TSL.uv(),
    modelMatrix: TSL.modelWorldMatrix,
    modelViewMatrix: TSL.modelViewMatrix,
    projectionMatrix: TSL.cameraProjectionMatrix,
    viewMatrix: TSL.cameraViewMatrix,
    cameraPosition: TSL.cameraPosition,
    normalMatrix: TSL.highpModelNormalViewMatrix,
  }
  if (mesh.isInstancedMesh) vertexInputs.instanceMatrix = instanceMatrix(mesh)
  let vertex = source.vertexShader
  if (vertex.includes('#include <skinning_pars_vertex>')) {
    vertexInputs.authoredPosition = TSL.positionLocal
    vertexInputs.authoredNormal = TSL.normalLocal
    vertex = vertex
      .replace(/#include <(?:common|skinning_pars_vertex|skinbase_vertex|skinnormal_vertex|skinning_vertex)>/g, '')
      .replace('#include <begin_vertex>', 'vec3 transformed = authoredPosition;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = authoredNormal;')
  }
  const vertexTypes = {
    position: 'vec3', normal: 'vec3', uv: 'vec2', modelMatrix: 'mat4', modelViewMatrix: 'mat4',
    projectionMatrix: 'mat4', normalMatrix: 'mat3', instanceMatrix: 'mat4', authoredPosition: 'vec3', authoredNormal: 'vec3',
  }
  for (const [, type, name] of source.vertexShader.matchAll(attributes)) {
    vertexInputs[name] = TSL.attribute(name, type)
    vertexTypes[name] = type
  }
  const vertexMetadata = Object.fromEntries(Object.entries(vertexTypes).map(([name, type]) => [name, { type }]))
  const both = source.vertexShader + '\n' + source.fragmentShader
  const sharedInputs = { cameraPosition: TSL.cameraPosition, viewMatrix: TSL.cameraViewMatrix }
  const sharedMetadata = { cameraPosition: { type: 'vec3' }, viewMatrix: { type: 'mat4' } }
  for (const [, type, name] of both.matchAll(varying)) {
    sharedInputs[name] ??= TSL.varying(TSL[type]())
    sharedMetadata[name] = { type, varying: true }
  }
  for (const [, type, name, length] of both.matchAll(uniforms)) {
    const entry = source.uniforms[name]
    const count = length && entry?.value?.length
    sharedInputs[name] ??= count ? TSL.uniformArray(entry.value, type) : uniformBinding(name, type, entry, sceneFrame)
    sharedMetadata[name] = { type, count }
  }
  Object.assign(vertexInputs, sharedInputs)
  const fragmentInputs = { ...sharedInputs }
  const defines = { ...source.defines }
  if (mesh.isInstancedMesh) defines.USE_INSTANCING = 1
  const fragmentMetadata = { ...sharedMetadata }
  if (compiler) {
    fragmentInputs.gl_FragCoord = TSL.vec4(TSL.screenCoordinate.x, TSL.screenSize.y.sub(TSL.screenCoordinate.y), 0, 1)
    fragmentInputs.gl_FrontFacing = TSL.frontFacing
    fragmentMetadata.gl_FragCoord = { type: 'vec4' }
    fragmentMetadata.gl_FrontFacing = { type: 'bool' }
  }
  const fragment = depthUniformSource(source.fragmentShader)
  const material = new MeshBasicNodeMaterial({
    side: source.side, transparent: source.transparent, blending: source.blending,
    blendSrc: source.blendSrc, blendDst: source.blendDst, blendEquation: source.blendEquation,
    blendSrcAlpha: source.blendSrcAlpha, blendDstAlpha: source.blendDstAlpha, blendEquationAlpha: source.blendEquationAlpha,
    depthTest: source.depthTest, depthWrite: source.depthWrite, toneMapped: source.toneMapped,
    depthFunc: source.depthFunc, colorWrite: source.colorWrite, premultipliedAlpha: source.premultipliedAlpha,
    forceSinglePass: source.forceSinglePass, polygonOffset: source.polygonOffset,
    polygonOffsetFactor: source.polygonOffsetFactor, polygonOffsetUnits: source.polygonOffsetUnits,
  })
  material.name = source.name || 'Authored effect (shared)'
  material.vertexNode = shaderPass(vertex, vertexInputs, 'gl_Position', defines, { ...vertexMetadata, ...sharedMetadata }, compiler)
  material.fragmentNode = shaderPass(fragment, fragmentInputs, 'gl_FragColor', defines, fragmentMetadata, compiler)
  return material
}

function adaptReliquaryPlacement(source, sceneFrame, compiler) {
  const { source: body, place } = source.userData.sharedPlacement
  const code = `${body}\n varying vec3 vPlacedNormal;
    void main() {
      vec3 point; vec3 surfaceNormal;
      ${place}(point, surfaceNormal);
      vPlacedNormal = surfaceNormal;
      gl_Position = vec4(point, 1.0);
    }`
  const inputs = { position: { type: 'vec3' } }
  const bindings = { position: TSL.attribute('position', 'vec3') }
  for (const [, type, name] of code.matchAll(attributes)) {
    inputs[name] = { type }
    bindings[name] = TSL.attribute(name, type)
  }
  for (const [, type, name] of code.matchAll(varying)) {
    inputs[name] = { type, varying: true }
    bindings[name] = TSL.varying(TSL[type]())
  }
  const uniformsSource = source.userData.uniforms
  const ref = (name, type) => uniformBinding(name, type, uniformsSource[name], sceneFrame)
  for (const [, type, name, length] of code.matchAll(uniforms)) {
    const entry = uniformsSource[name]
    const count = length && entry?.value?.length
    inputs[name] = { type, count }
    bindings[name] = count ? TSL.uniformArray(entry.value, type) : uniformBinding(name, type, entry, sceneFrame)
  }
  const material = new MeshStandardNodeMaterial({ name: source.name, roughness: source.roughness, side: source.side })
  material.positionNode = shaderPass(code, bindings, 'gl_Position', {}, inputs, compiler).xyz
  material.normalNode = TSL.transformNormalToView(bindings.vPlacedNormal).normalize().mul(TSL.faceDirection)
  if (place === 'rootPlace') {
    const root = bindings.vRoot
    const state = bindings.vRoot2
    const grain = root.x.mul(7).add(root.y.sin().mul(2)).add(state.x).sin().mul(0.5).add(0.5)
    const bark = TSL.mix(ref('uBarkDark', 'vec3'), ref('uBarkLight', 'vec3'), grain)
    const moss = TSL.smoothstep(0.25, 0.85, bindings.vRootUp).mul(ref('uMossAmount', 'float')).mul(0.65)
    material.colorNode = TSL.mix(TSL.mix(bark, ref('uMoss', 'vec3'), moss), ref('uDry', 'vec3'), state.z)
    const tip = root.z.max(0).mul(-5).exp().mul(state.y).mul(ref('uTipGlow', 'float'))
    material.emissiveNode = ref('uVein', 'vec3').mul(state.w.mul(grain)).add(ref('uTip', 'vec3').mul(tip))
      .mul(TSL.oneMinus(state.z)).mul(ref('uGlobalGlow', 'float'))
  } else {
    const leaf = bindings.vLeaf
    const pigment = leaf.x.mul(0.7).add(leaf.z.mul(0.5)).add(leaf.y.abs().mul(0.2)).clamp()
    const color = TSL.mix(ref('uLeafDark', 'vec3'), ref('uLeafLight', 'vec3'), pigment)
    material.colorNode = TSL.mix(color, ref('uDry', 'vec3'), leaf.w.clamp())
    material.emissiveNode = ref('uLeafEdge', 'vec3').mul(TSL.smoothstep(0.75, 1, leaf.x)).mul(0.21)
      .mul(TSL.oneMinus(leaf.w.clamp())).mul(ref('uGlobalGlow', 'float'))
  }
  return material
}

export class AuthoredShaderPasses {
  constructor(sceneFrame, compiler) {
    this.frame = sceneFrame
    this.compiler = compiler
    this.meshes = new WeakMap()
    this.materials = new Set()
  }

  draw(stage, draw, shapedLayer) {
    const swaps = []
    try {
      stage.traverseVisible(mesh => {
        if (!mesh.isMesh || (mesh.isInstancedMesh && !mesh.count)) return
        const shaped = shapedLayer !== undefined && mesh.layers.isEnabled(shapedLayer)
        const procedural = mesh.material?.userData?.sharedPlacement
        const surface = mesh.material?.userData?.sharedSurface
        const authored = mesh.material?.isShaderMaterial
        if (!authored && !procedural && !surface) {
          if (shaped) {
            swaps.push([mesh, mesh.material, mesh.layers.mask, mesh.castShadow])
            mesh.layers.set(LAYER.VFX)
          }
          return
        }
        let entry = this.meshes.get(mesh)
        if (entry?.source !== mesh.material) {
          const material = procedural ? adaptReliquaryPlacement(mesh.material, this.frame, this.compiler)
            : surface ? cinematicSurface(mesh.material) : adaptMaterial(mesh.material, mesh, this.frame, this.compiler)
          if (entry) {
            entry.material.dispose()
            this.materials.delete(entry.material)
          }
          entry = { source: mesh.material, material }
          this.meshes.set(mesh, entry)
          this.materials.add(material)
        }
        swaps.push([mesh, mesh.material, mesh.layers.mask, mesh.castShadow])
        if (procedural || surface) entry.material.envMapIntensity = mesh.material.envMapIntensity
        if (surface) {
          entry.material.roughness = mesh.material.roughness
          entry.material.metalness = mesh.material.metalness
          entry.material.opacity = mesh.material.opacity
        }
        mesh.material = entry.material
        // The shared opaque depth override does not read authored vertex
        // attributes. The normal VFX pass still depth-tests and writes depth.
        if (shaped || (authored || entry.material.maskNode) && mesh.layers.isEnabled(LAYER.WORLD)) mesh.layers.set(LAYER.VFX)
        if (authored) mesh.castShadow = false
      })
      draw()
    } finally {
      for (const [mesh, source, layer, castShadow] of swaps) {
        mesh.material = source
        mesh.layers.mask = layer
        mesh.castShadow = castShadow
      }
    }
  }

  dispose() {
    for (const material of this.materials) material.dispose()
    this.materials.clear()
  }
}
