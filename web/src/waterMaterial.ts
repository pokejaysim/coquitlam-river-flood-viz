import * as THREE from 'three'

const vertex = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uDepth;
uniform float uLayer;
uniform float uMaxLayer;
uniform float uDepthMin;
uniform float uDepthScale;
attribute vec2 aCell;
varying float vDepth;
varying vec3 vWorld;
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>

float depthAt(float layer) {
  return texelFetch(uDepth, ivec3(int(aCell.x), int(aCell.y), int(layer)), 0).r * 255.0 * uDepthScale + uDepthMin;
}

void main() {
  float l0 = floor(uLayer);
  float l1 = min(l0 + 1.0, uMaxLayer);
  float d = mix(depthAt(l0), depthAt(l1), uLayer - l0);
  vDepth = d;
  vec3 p = position;
  p.y += d;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`

const fragment = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform float uOpacity;
varying float vDepth;
varying vec3 vWorld;
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float waves(vec2 p) {
  float t = uTime;
  float h = 0.0;
  h += vnoise(p * 0.030 + vec2(0.0, t * 0.05)) * 1.0;
  h += vnoise(p * 0.071 + vec2(t * 0.04, -t * 0.06)) * 0.5;
  h += vnoise(p * 0.163 + vec2(-t * 0.09, t * 0.03)) * 0.25;
  return h;
}

void main() {
  #include <logdepthbuf_fragment>
  if (vDepth <= 0.0) discard;

  vec3 V = normalize(cameraPosition - vWorld);
  float dist = length(cameraPosition - vWorld);
  float e = 1.5;
  vec2 p = vWorld.xz;
  float h0 = waves(p);
  float strength = 2.2 * clamp(1.0 - dist / 14000.0, 0.15, 1.0);
  vec3 N = normalize(vec3(-(waves(p + vec2(e, 0.0)) - h0) * strength, e, -(waves(p + vec2(0.0, e)) - h0) * strength));

  // depth colour ramp: shallow translucent cyan -> deep navy
  vec3 shallow = vec3(0.30, 0.82, 0.95);
  vec3 mid = vec3(0.04, 0.36, 0.66);
  vec3 deep = vec3(0.01, 0.06, 0.22);
  float d = vDepth;
  vec3 base = mix(shallow, mid, smoothstep(0.0, 1.5, d));
  base = mix(base, deep, smoothstep(1.5, 6.0, d));

  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uSkyHorizon, uSkyTop, clamp(R.y, 0.0, 1.0));
  vec3 col = mix(base, sky, fres * 0.85);
  float spec = pow(max(dot(R, uSunDir), 0.0), 220.0);
  col += vec3(1.0, 0.92, 0.8) * spec * 1.6;

  // soft shoreline foam
  float foamN = vnoise(p * 0.25 + uTime * 0.3);
  float foam = smoothstep(0.45, 0.0, d) * (0.55 + 0.45 * foamN);
  col = mix(col, vec3(0.88, 0.97, 1.0), foam * 0.75);

  float alpha = mix(0.5, 0.93, smoothstep(0.0, 2.0, d));
  alpha = max(alpha, foam * 0.8) * smoothstep(0.0, 0.06, d) * uOpacity;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function createWaterMaterial(tex: THREE.DataArrayTexture, layers: number, dMin: number, dScale: number) {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uDepth: { value: tex },
      uLayer: { value: 0 },
      uMaxLayer: { value: layers - 1 },
      uDepthMin: { value: dMin },
      uDepthScale: { value: dScale },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uSunDir: { value: new THREE.Vector3(-0.5, 0.45, 0.6).normalize() },
      uSkyTop: { value: new THREE.Color('#1a2a44') },
      uSkyHorizon: { value: new THREE.Color('#6f8aa8') },
    },
  })
}
