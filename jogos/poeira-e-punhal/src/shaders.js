import * as THREE from 'three';
import { noise2, rng } from './util.js';
export const SUN = new THREE.Vector3(.42, .30, .86).normalize();
const v = SUN.toArray().map(n => n.toFixed(5)).join(',');

function noiseTexture() {
  const N = 256, d = new Uint8Array(N * N * 4), r = rng(7);
  const tile = (x, y, f, o) => { // valor em toro: mistura bilinear nas bordas
    let s = 0, a = .5, n = 0;
    for (let i = 0; i < o; i++) {
      const X = x * f, Y = y * f, g = (p, q) => noise2(((p % f) + f) % f + i * 91, ((q % f) + f) % f + i * 53);
      const i0 = Math.floor(X), j0 = Math.floor(Y); let u = X - i0, w = Y - j0; u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w);
      s += a * ((g(i0, j0) * (1 - u) + g(i0 + 1, j0) * u) * (1 - w) + (g(i0, j0 + 1) * (1 - u) + g(i0 + 1, j0 + 1) * u) * w);
      n += a; a *= .5; f *= 2;
    } return s / n;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = (y * N + x) * 4, a = x / N, b = y / N;
    d[k] = tile(a, b, 4, 5) * 255; d[k + 1] = tile(a, b, 16, 4) * 255; d[k + 2] = tile(a, b, 8, 1) * 255; d[k + 3] = r() * 255;
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
/** Uniforms globais, compartilhados por referência entre todos os materiais. */
export const G = {
  uTime: { value: 0 }, uWind: { value: new THREE.Vector4(.6, .8, .5, 0) }, uNoise: { value: null },
  uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 },
  uH: { value: null }, uSplat: { value: null }, uSplat2: { value: null }, uTrample: { value: null }, uFocus: { value: new THREE.Vector3() },
  uGrassFar: { value: 130 }, uGrassDens: { value: 1 },
};
export const initNoise = () => { G.uNoise.value = noiseTexture(); };

export const COMMON = /* glsl */`
#ifndef PP_COMMON
#define PP_COMMON
uniform float uTime; uniform vec4 uWind; uniform sampler2D uNoise;
const vec3 SUN = vec3(${v});
float cloudSh(vec2 p){ float n = texture2D(uNoise, p*.0013 - uWind.xy*uTime*.0012).r; return mix(.30, 1., smoothstep(.36,.56,n)); }
float gust(vec2 p){ vec2 q = p - uWind.xy*uWind.w; float a = texture2D(uNoise, q*.0105).r, b = texture2D(uNoise, q*.034+.3).r;
  return clamp((a-.30)*1.9 + (b-.5)*.7, 0., 1.35)*uWind.z; }
vec3 hazeCol(vec3 v){ float s = max(dot(v, SUN), 0.);
  return mix(vec3(.60,.47,.42), vec3(1.55,.80,.36), pow(s, 5.)) + vec3(1.1,.62,.25)*pow(s, 28.)*.8; }
vec3 applyFog(vec3 c, vec3 d){ float L = length(d); vec3 v = d/max(L,.001);
  float k = v.y*.06; float hf = .0030*exp(-max(cameraPosition.y-2.,0.)*.06)*(abs(k*L) > .001 ? (1.-exp(-clamp(k*L,-8.,30.)))/k : L);
  float f = 1.-exp(-(L*.00085 + hf*.8)); return mix(c, hazeCol(v), clamp(f,0.,.97)); }
#endif
`;
export const SHADOW = /* glsl */`
uniform sampler2D uShadow; uniform mat4 uShadowM; uniform float uShadowOn; uniform sampler2D uSplat2;
#include <packing>
float sunShadow(vec3 w){
  float far = 1.-texture2D(uSplat2, w.xz/768.+.5).r;
  vec4 s = uShadowM*vec4(w,1.); vec3 p = s.xyz/s.w; vec2 e = abs(p.xy-.5);
  float inb = uShadowOn*(1.-smoothstep(.42,.49,max(e.x,e.y)))*step(p.z,1.);
  if(inb<=0.) return far;
  float z = p.z-.0022, px = 1./2048.; float r = 0.;
  float a = fract(sin(dot(gl_FragCoord.xy, vec2(12.98,78.2)))*43758.5)*6.283; vec2 o = vec2(cos(a),sin(a))*px*1.6;
  r += step(z, unpackRGBAToDepth(texture2D(uShadow,p.xy+o))); r += step(z, unpackRGBAToDepth(texture2D(uShadow,p.xy-o)));
  o = vec2(-o.y,o.x)*.6; r += step(z, unpackRGBAToDepth(texture2D(uShadow,p.xy+o))); r += step(z, unpackRGBAToDepth(texture2D(uShadow,p.xy-o)));
  return mix(far, r*.25, inb); }
`;
/** Cor do capim no mundo: usada na grama e no terreno, para que um continue no outro ao longe. */
export const GRASSCOL = /* glsl */`
vec3 grassTint(vec2 p, vec4 sp){ vec3 n = texture2D(uNoise, p*.0052).rgb; float m = texture2D(uNoise, p*.031).g;
  vec3 gold = mix(vec3(.62,.36,.085), vec3(.78,.53,.17), m);
  vec3 c = mix(gold, vec3(.50,.20,.055), smoothstep(.50,.70,n.r)*.75);
  c = mix(c, vec3(.24,.29,.065), smoothstep(.55,.35,n.b)*.55*(1.-smoothstep(.5,.7,n.r)));
  c = mix(c, vec3(.16,.27,.06), sp.a); return mix(c, vec3(.05,.035,.03), sp.b*.9); }
`;
// Neblina e sombra de nuvem próprias em todos os materiais padrão do three.js
const C = THREE.ShaderChunk;
C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogD;\n#endif';
C.fog_vertex = '#ifdef USE_FOG\nvFogD = mvPosition.xyz * mat3(viewMatrix);\n#endif';
C.fog_pars_fragment = '#ifdef USE_FOG\nvarying vec3 vFogD;\n' + COMMON + '\n#endif';
C.fog_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb = applyFog(gl_FragColor.rgb, vFogD);\n#endif';
C.lights_fragment_begin = C.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight );\n#ifdef USE_FOG\ndirectLight.color *= cloudSh((cameraPosition+vFogD).xz);\n#endif');
/** Prepara um material padrão com os uniforms globais e, se quiser, alterações de código. */
export function patch(mat, fn, key = '') {
  mat.onBeforeCompile = s => { Object.assign(s.uniforms, G); if (fn) fn(s); s.fragmentShader = s.fragmentShader.replace('#include <common>', () => '#include <common>\n' + COMMON); };
  mat.fn = fn; mat.customProgramCacheKey = () => key; return mat;
}
