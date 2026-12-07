// Adapts the authored unlit GLSL passes to the shared Three.js node renderer.
// The shader input comes only from the effects bundled with Floodgate.
import { DataTexture, DynamicDrawUsage, InterleavedBufferAttribute, MeshBasicNodeMaterial, Node } from 'three/webgpu'
import * as TSL from 'three/tsl'
import { LAYER } from '../gen2-vol2-vfx/core/Layers.js'

const attributes = /\battribute\s+(\w+)\s+(\w+)\s*;/g
const varying = /\bvarying\s+(\w+)\s+(\w+)\s*;/g
const uniforms = /\buniform\s+(\w+)\s+(\w+)(?:\s*\[\s*\w+\s*\])?\s*;/g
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
  return TSL.reference('value', type, entry)
}

function adaptMaterial(source, mesh, sceneFrame) {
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
  for (const [, type, name] of source.vertexShader.matchAll(attributes)) vertexInputs[name] = TSL.attribute(name, type)
  const both = source.vertexShader + '\n' + source.fragmentShader
  const sharedInputs = { cameraPosition: TSL.cameraPosition, viewMatrix: TSL.cameraViewMatrix }
  for (const [, type, name] of both.matchAll(varying)) sharedInputs[name] ??= TSL.varying(TSL[type]())
  for (const [, type, name] of both.matchAll(uniforms)) {
    sharedInputs[name] ??= uniformBinding(name, type, source.uniforms[name], sceneFrame)
  }
  Object.assign(vertexInputs, sharedInputs)
  const fragmentInputs = { ...sharedInputs }
  const defines = { ...source.defines }
  if (mesh.isInstancedMesh) defines.USE_INSTANCING = 1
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
  material.vertexNode = new NativeGLSLPass(vertex, vertexInputs, 'gl_Position', defines)
  material.fragmentNode = new NativeGLSLPass(fragment, fragmentInputs, 'gl_FragColor', defines)
  return material
}

export class AuthoredShaderPasses {
  constructor(sceneFrame) {
    this.frame = sceneFrame
    this.meshes = new WeakMap()
    this.materials = new Set()
  }

  draw(stage, draw, shapedLayer) {
    const swaps = []
    try {
      stage.traverseVisible(mesh => {
        if (!mesh.isMesh || (mesh.isInstancedMesh && !mesh.count)) return
        const shaped = shapedLayer !== undefined && mesh.layers.isEnabled(shapedLayer)
        if (!mesh.material?.isShaderMaterial) {
          if (shaped) {
            swaps.push([mesh, mesh.material, mesh.layers.mask, mesh.castShadow])
            mesh.layers.set(LAYER.VFX)
          }
          return
        }
        let entry = this.meshes.get(mesh)
        if (entry?.source !== mesh.material) {
          const material = adaptMaterial(mesh.material, mesh, this.frame)
          if (entry) {
            entry.material.dispose()
            this.materials.delete(entry.material)
          }
          entry = { source: mesh.material, material }
          this.meshes.set(mesh, entry)
          this.materials.add(material)
        }
        swaps.push([mesh, mesh.material, mesh.layers.mask, mesh.castShadow])
        mesh.material = entry.material
        // The shared opaque depth override does not read authored vertex
        // attributes. The normal VFX pass still depth-tests and writes depth.
        if (shaped || mesh.layers.isEnabled(LAYER.WORLD)) mesh.layers.set(LAYER.VFX)
        mesh.castShadow = false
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
