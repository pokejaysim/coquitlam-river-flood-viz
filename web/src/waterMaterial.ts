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
  vec3 shallow = vec3(0.06, 0.50, 0.66);
  vec3 mid = vec3(0.02, 0.27, 0.56);
  vec3 deep = vec3(0.008, 0.05, 0.19);
  float d = vDepth;
  vec3 base = mix(shallow, mid, smoothstep(0.05, 1.2, d));
  base = mix(base, deep, smoothstep(1.2, 5.5, d));

  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uSkyHorizon, uSkyTop, clamp(R.y, 0.0, 1.0));
  vec3 col = mix(base, sky, fres * 0.55);
  float spec = pow(max(dot(R, uSunDir), 0.0), 260.0);
  col += vec3(1.0, 0.93, 0.82) * spec * 1.4;
  // gentle caustic shimmer in shallow water
  col += vec3(0.25, 0.55, 0.6) * (h0 - 0.9) * 0.18 * (1.0 - smoothstep(0.2, 2.0, d));

  // thin, soft shoreline foam line
  float foamN = vnoise(p * 0.22 + uTime * 0.25);
  float foam = (1.0 - smoothstep(0.0, 0.14, d)) * smoothstep(0.35, 0.75, foamN);
  col = mix(col, vec3(0.86, 0.96, 1.0), foam * 0.45);

  float alpha = mix(0.58, 0.93, smoothstep(0.05, 1.8, d));
  alpha = max(alpha, foam * 0.75) * smoothstep(0.0, 0.04, d) * uOpacity;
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
      uSkyTop: { value: new THREE.Color('#163056') },
      uSkyHorizon: { value: new THREE.Color('#3f6f9a') },
    },
  })
}
