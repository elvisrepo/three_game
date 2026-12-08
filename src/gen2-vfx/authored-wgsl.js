import { init, parseGlsl, validate, writeWgsl } from 'naga-wasm'

export async function createAuthoredWGSL() {
  await init()
  const cache = new Map()
  return (source, inputs, output, defines, vertex) => {
    const key = JSON.stringify([source, inputs, output, defines, vertex])
    let shader = cache.get(key)
    if (!shader) {
      shader = translate(source, inputs, output, defines, vertex)
      cache.set(key, shader)
    }
    return shader
  }
}

function translate(source, inputs, output, defines, vertex) {
  const declarations = []
  const values = []
  const textures = []
  const varyingOutputs = []
  const macros = Object.entries(defines).map(([name, value]) => `#define ${name} ${value ?? ''}`)
  for (const [name, { type, count, varying }] of Object.entries(inputs)) {
    if (!new RegExp(`\\b${name}\\b`).test(source)) continue
    const global = `fg_${name}_value`
    macros.push(`#define ${name} ${global}`)
    if (type === 'sampler2D' || type === 'samplerCube') {
      const index = textures.length * 2
      declarations.push(`layout(set=0,binding=${index}) uniform ${type.replace('sampler', 'texture')} ${global};`)
      declarations.push(`layout(set=0,binding=${index + 1}) uniform sampler ${global}_sampler;`)
      textures.push({ name, global })
    } else {
      declarations.push(`${type} ${global}${count ? `[${count}]` : ''};`)
      if (vertex && varying) varyingOutputs.push({ name, global })
      else values.push({ name, global, count })
    }
  }
  for (const [, type, name] of source.matchAll(/\b(sampler2D|samplerCube)\s+(\w+)\s*(?=[,)])/g)) {
    source = source.replace(new RegExp(`\\b${type}\\s+${name}\\b`), `${type.replace('sampler', 'texture')} ${name}, sampler ${name}_sampler`)
  }
  source = source.replace(/\b(softFade|triColor|triNormal)\s*\(\s*(\w+)\s*,/g, '$1($2, $2_sampler,')
    .replace(/\b(texture2D|textureCube)\s*\(\s*(\w+)\s*,/g, (_, method, name) => {
      const type = method === 'texture2D' ? 'sampler2D' : 'samplerCube'
      return `texture(${type}(${name}, ${name}_sampler),`
    })
  for (const { name, global } of textures) macros.push(`#define ${name}_sampler ${global}_sampler`)
  const glsl = [
    '#version 450', ...macros, ...declarations, 'vec4 fg_result;',
    source.replace(new RegExp(`\\b${output}\\b`, 'g'), 'fg_result'),
  ].join('\n')
  try {
    // The standalone entry has no stage inputs or outputs. The Three.js
    // wrapper supplies them and runs the translated function in its stage.
    using module = parseGlsl(glsl, { stage: 'fragment' })
    using info = validate(module)
    const wgsl = writeWgsl(module, info)
    const wrapper = wgsl.lastIndexOf('@fragment')
    const entry = /\{\s*(\w+)\(\);/.exec(wgsl.slice(wrapper))?.[1]
    if (!entry) throw new Error('The translated shader has no callable stage body.')
    return {
      code: wgsl.slice(0, wrapper).replace(/@group\(0\) @binding\(\d+\)\s+var \w+:[^;]+;/g, '')
        .replace(new RegExp(`\\b${entry}\\b`, 'g'), 'fg_applyPass'),
      values, textures, varyingOutputs,
    }
  } catch (error) {
    throw new Error(error.formatted ?? error.message, { cause: error })
  }
}
