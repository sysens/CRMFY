import { Effect } from 'postprocessing'
import * as THREE from 'three'

export const createLiquidEffect = (
  texture: THREE.Texture,
  opts?: { strength?: number; freq?: number }
) =>
  new Effect(
    'LiquidEffect',
    `
uniform sampler2D uTexture;
uniform float uStrength;
uniform float uTime;
uniform float uFreq;

void mainUv(inout vec2 uv) {
  vec4 tex = texture2D(uTexture, uv);
  float vx = tex.r * 2.0 - 1.0;
  float vy = tex.g * 2.0 - 1.0;
  float intensity = tex.b;
  float wave = 0.5 + 0.5 * sin(uTime * uFreq + intensity * 6.2831853);
  uv += vec2(vx, vy) * uStrength * intensity * wave;
}
`,
    {
      uniforms: new Map<string, THREE.Uniform>([
        ['uTexture', new THREE.Uniform(texture)],
        ['uStrength', new THREE.Uniform(opts?.strength ?? 0.025)],
        ['uTime', new THREE.Uniform(0)],
        ['uFreq', new THREE.Uniform(opts?.freq ?? 4.5)],
      ]),
    }
  )

export const createNoiseEffect = (noiseAmount: number) =>
  new Effect(
    'NoiseEffect',
    `
uniform float uTime;
uniform float uAmount;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453);
}

void mainUv(inout vec2 uv) {}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  float n = hash(floor(uv * vec2(1920.0,1080.0)) + floor(uTime * 60.0));
  outputColor = inputColor + vec4(vec3((n - 0.5) * uAmount), 0.0);
}
`,
    {
      uniforms: new Map<string, THREE.Uniform>([
        ['uTime', new THREE.Uniform(0)],
        ['uAmount', new THREE.Uniform(noiseAmount)],
      ]),
    }
  )
