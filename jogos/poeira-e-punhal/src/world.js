import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smooth, rng, fbm2, noise2, noise3 } from './util.js';
import { G, COMMON, SHADOW, GRASSCOL, SUN, patch } from './shaders.js';

export const SIZE = 768, SEG = 384, CELL = SIZE / SEG, N = SEG + 1;
const H = new Float32Array(N * N), splat = new Uint8Array(N * N * 4), splat2 = new Uint8Array(N * N * 4);
export const START = { x: 0, z: -235 };
export const CAMPS = [
  { x: -78, z: -108, r: 17, name: 'Cacimba da Onça', foes: ['facao', 'facao', 'lanca'] },
  { x: 92, z: 22, r: 18, name: 'Curral do Meio', foes: ['facao', 'lanca', 'facao', 'bruto'] },
  { x: -66, z: 128, r: 19, name: 'Fazenda Tapera', foes: ['lanca', 'facao', 'bruto', 'facao', 'lanca'] },
  { x: 38, z: 246, r: 24, name: 'Lajedo do Juízo', foes: ['capitao'], boss: true },
];
const PATHS = [[START, CAMPS[0]], [CAMPS[0], CAMPS[1]], [CAMPS[1], CAMPS[2]], [CAMPS[2], CAMPS[3]]].map(([a, b]) => {
  const pts = [], nx = b.z - a.z, nz = a.x - b.x, L = Math.hypot(nx, nz);
  for (let i = 0; i <= 24; i++) { const t = i / 24, w = Math.sin(t * Math.PI) * (fbm2(t * 4 + a.x, b.z, 2) - .5) * 70; pts.push([lerp(a.x, b.x, t) + nx / L * w, lerp(a.z, b.z, t) + nz / L * w]); } return pts;
});
const pathDist = (x, z) => { let m = 1e9; for (const P of PATHS) for (let i = 0; i < 24; i++) { const [ax, az] = P[i], [bx, bz] = P[i + 1], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)); m = Math.min(m, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return m; };
export const streamZ = x => -34 + 26 * Math.sin(x * .013) + 9 * Math.sin(x * .037 + 1);
function rawH(x, z) {
  let h = 2.2 + fbm2(x * .0065 + 40, z * .0065 + 11, 4) * 15 + fbm2(x * .03, z * .03, 3) * 1.6;
  const r = Math.hypot(x, z); h += smooth(300, 384, r) * (14 + 22 * fbm2(x * .02, z * .02, 3));
  const L = Math.hypot(x - 38, z - 246); h = lerp(h, 17, 1 - smooth(18, 62, L));
  const d = Math.abs(z - streamZ(x)); h = lerp(-.42, h, smooth(3, 46, d));
  return h;
}
export const flatOf = c => c.h ??= rawH(c.x, c.z);
/** Altura do chão com a mesma triangulação da malha: pés e capim encostam de verdade. */
export function groundY(x, z) {
  const u = clamp((x / SIZE + .5) * SEG, 0, SEG - .001), v = clamp((z / SIZE + .5) * SEG, 0, SEG - .001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * N + i;
  const h00 = H[k], h10 = H[k + 1], h01 = H[k + N], h11 = H[k + N + 1];
  return a + b < 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
}
export const splatAt = (x, z, c) => { const i = clamp(Math.round((x / SIZE + .5) * SEG), 0, SEG), j = clamp(Math.round((z / SIZE + .5) * SEG), 0, SEG); return splat[(j * N + i) * 4 + c] / 255; };
export const obstacles = []; // {x,z,r,h}
export const world = { grass: null, fires: [], flags: [], spots: [] };

function bakeTerrain() {
  CAMPS.forEach(flatOf);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i / SEG - .5) * SIZE, z = (j / SEG - .5) * SIZE; let h = rawH(x, z), dirt = 0, burn = 0;
    for (const c of CAMPS) { const d = Math.hypot(x - c.x, z - c.z); h = lerp(c.h, h, smooth(c.r * .8, c.r * 2.1, d)); dirt = Math.max(dirt, 1 - smooth(c.r * .45, c.r * .95, d + (noise2(x * .3, z * .3) - .5) * 7)); if (c.boss) burn = 1 - smooth(20, 46, d + noise2(x * .15, z * .15) * 14); }
    const pd = pathDist(x, z); dirt = Math.max(dirt, (1 - smooth(.6, 2.6, pd + (noise2(x * .5, z * .5) - .5) * 1.6)) * .95); h -= (1 - smooth(0, 4, pd)) * .12;
    H[j * N + i] = h; const sd = Math.abs(z - streamZ(x)), k = (j * N + i) * 4;
    const pat = fbm2(x * .045 + 9, z * .045, 3); dirt = Math.max(dirt, smooth(.63, .74, pat) * .8);
    let g = lerp(.5, 1.25, fbm2(x * .02 + 3, z * .02 + 70, 3)) * (1 - dirt) * smooth(.15, 1.1, h); g *= 1 - smooth(310, 370, Math.hypot(x, z)) * .5;
    splat[k] = clamp(g * .8) * 255; splat[k + 1] = dirt * 255; splat[k + 2] = burn * 255; splat[k + 3] = (1 - smooth(5, 24, sd)) * 200;
  }
}
const tex = (d, linear = true) => { const t = new THREE.DataTexture(d, N, N); t.minFilter = t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter; t.needsUpdate = true; return t; };
/** Sombra longa e assada de cada árvore, para o mapa distante. */
function stampShadow(x, z, r, h, s = .8) {
  const sl = Math.hypot(SUN.x, SUN.z), dx = -SUN.x / sl, dz = -SUN.z / sl, off = h * sl / SUN.y, L = off * .5 + r, cx = x + dx * off * .6, cz = z + dz * off * .6;
  const i0 = Math.floor(((cx - L) / SIZE + .5) * SEG), i1 = Math.ceil(((cx + L) / SIZE + .5) * SEG), j0 = Math.floor(((cz - L) / SIZE + .5) * SEG), j1 = Math.ceil(((cz + L) / SIZE + .5) * SEG);
  for (let j = Math.max(0, j0); j <= Math.min(SEG, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(SEG, i1); i++) {
    const px = (i / SEG - .5) * SIZE - cx, pz = (j / SEG - .5) * SIZE - cz, a = (px * dx + pz * dz) / L, b = (px * -dz + pz * dx) / r, q = 1 - smooth(.4, 1.1, Math.hypot(a, b)), k = (j * N + i) * 4;
    splat2[k] = Math.max(splat2[k], q * s * 255);
  }
}

function terrainMesh() {
  const g = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); g.rotateX(-Math.PI / 2); const p = g.attributes.position;
  // PlaneGeometry divide cada célula na diagonal (i+1,j)-(i,j+1), igual a groundY
  for (let k = 0; k < p.count; k++) p.setY(k, H[k]); g.computeVertexNormals();
  const nr = g.attributes.normal, nd = new Uint8Array(N * N * 4);
  for (let k = 0; k < N * N; k++) { splat2[k * 4 + 1] = nr.getX(k) * 127 + 128; splat2[k * 4 + 2] = nr.getZ(k) * 127 + 128; splat2[k * 4 + 3] = 255; } void nd;
  const m = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uSplat; uniform sampler2D uSplat2; uniform float uShadowOn; uniform vec3 uFocus; uniform float uGrassFar;\n' + COMMON + GRASSCOL + 'float tH(vec2 p){ return texture2D(uNoise,p*.11).g*.6+texture2D(uNoise,p*.53).g*.3+texture2D(uNoise,p*2.3).a*.05; }')
      .replace('#include <map_fragment>', `
        vec4 sp = texture2D(uSplat, vW.xz/768.+.5); float d1 = texture2D(uNoise, vW.xz*.11).g, d2 = texture2D(uNoise, vW.xz*.7).g, d3 = texture2D(uNoise, vW.xz*3.1).a;
        vec3 soil = mix(vec3(.34,.15,.065), vec3(.56,.32,.16), d1*.7+d2*.4); soil *= .82+.3*d2; soil = mix(soil, vec3(.62,.50,.38), smoothstep(.90,.96,d3)*.5*step(.45,d2));
        soil = mix(soil, vec3(.10,.065,.04), sp.a*.6*(1.-smoothstep(.0,1.2,vW.y))); soil = mix(soil, vec3(.045,.035,.032)*(0.6+d2), sp.b);
        float far = smoothstep(uGrassFar*.45, uGrassFar*.95, distance(vW.xz, uFocus.xz)); float cover = smoothstep(.12,.5,sp.r + (d2-.5)*.35);
        vec3 gr = grassTint(vW.xz, sp); diffuseColor.rgb = mix(soil, gr*mix(.42, .82+.3*(d1-.5), far), cover*mix(.75,.95,far));`)
      .replace('#include <normal_fragment_maps>', `
        { float e=.07, fade=1.-smoothstep(8.,40.,length(vFogD)); vec2 q=vW.xz; float a=tH(q); vec3 bn=vec3(a-tH(q+vec2(e,0.)),0.,a-tH(q+vec2(0.,e)))*(2.6*fade);
          normal = normalize(normal + (viewMatrix*vec4(bn,0.)).xyz); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { float fs = texture2D(uSplat2, vW.xz/768.+.5).r; float nearK = uShadowOn*(1.-smoothstep(16.,22.,distance(vW.xz,uFocus.xz))); reflectedLight.directDiffuse *= 1.-fs*(1.-nearK); }
        { vec3 v = normalize(vFogD); reflectedLight.directDiffuse += gr*cover*far*pow(max(dot(v,SUN),0.),3.)*vec3(1.6,1.05,.5)*cloudSh(vW.xz); }`);
  }, 'terr');
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; return mesh;
}

/* ---------- céu, nuvens assadas e serras ao longe ---------- */
const SKY = /* glsl */`
vec3 skyBase(vec3 v){ float s = max(dot(v,SUN),0.), y = max(v.y,0.);
  vec3 c = mix(vec3(.62,.50,.46), vec3(.11,.22,.46), pow(smoothstep(0.,.75,y),.62));
  c = mix(c, vec3(1.35,.62,.27), exp(-y*7.)*(.35+.65*pow(s,3.))); c += vec3(1.6,.85,.35)*pow(s,9.)*.45 + vec3(3.,1.9,.9)*pow(s,120.)*.6;
  return mix(c, hazeCol(v), exp(-y*13.)); }`;
export function bakeSky(renderer) {
  const rt = new THREE.WebGLRenderTarget(2048, 1024, { type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, generateMipmaps: false, depthBuffer: false });
  const m = new THREE.ShaderMaterial({ uniforms: G, depthTest: false, vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: COMMON + SKY + `
    varying vec2 vU; float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    float f(vec2 p){ float s=0.,a=.5; for(int i=0;i<8;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.1; a*=.52; } return s; }
    float dens(vec2 p){ vec2 w=vec2(f(p*.7),f(p*.7+9.)); float c=smoothstep(.50,.86,f(p+w*1.3)); float ci=smoothstep(.45,1.,f(vec2(p.x*.35+w.x*2.,p.y*1.5)))*.45; return max(c,ci); }
    void main(){ float a=(vU.x-.5)*6.28318, e=(vU.y)*1.5708; vec3 v=vec3(cos(e)*sin(a), sin(e), cos(e)*cos(a)); vec3 c=skyBase(v);
      if(v.y>.015){ vec2 p=v.xz/(v.y+.12)*1.15; float d=dens(p); vec2 L=normalize(SUN.xz)*.14; float o=dens(p+L)*.7+dens(p+L*2.2)*.5;
        float s=max(dot(v,SUN),0.); vec3 lit=mix(vec3(1.0,.72,.56),vec3(2.6,1.5,.75),pow(s,4.)), sh=mix(vec3(.40,.33,.40),vec3(.72,.38,.27),pow(s,2.));
        vec3 cc=mix(lit,sh,clamp(o*1.05,0.,1.)); cc+=vec3(2.4,1.4,.6)*pow(s,14.)*(1.-d)*d*3.; c=mix(c,cc,d*smoothstep(.015,.16,v.y)*.94); }
      gl_FragColor=vec4(c,1.); }` });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; const sc = new THREE.Scene(); sc.add(q);
  renderer.setRenderTarget(rt); renderer.render(sc, new THREE.Camera()); renderer.setRenderTarget(null);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uSky: { value: rt.texture } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }',
    fragmentShader: `uniform sampler2D uSky; varying vec3 vD; const vec3 SUN=vec3(${SUN.toArray().map(n => n.toFixed(5))}); void main(){ vec3 v=normalize(vD); float s=dot(v,SUN);
      vec2 u=vec2(atan(v.x,v.z)/6.28318+.5, max(asin(clamp(v.y,-1.,1.))/1.5708,.002)); vec3 c=textureLod(uSky,u,0.).rgb; c+=vec3(26.,17.,8.)*smoothstep(.99962,.99982,s); gl_FragColor=vec4(c,1.); }` }));
  sky.frustumCulled = false; sky.renderOrder = -10; return sky;
}
function serras() {
  const A = 420, R = 26, pos = [], idx = [];
  for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) {
    const a = i / A * Math.PI * 2, r = 372 + Math.pow(j / R, 1.35) * 1000, x = Math.sin(a) * r, z = Math.cos(a) * r, wrapx = Math.cos(a) * 3 + 9, wrapz = Math.sin(a) * 3 + 9;
    let y = 8 + fbm2(wrapx * 2 + r * .004, wrapz * 2, 4) * 26 * smooth(372, 480, r);
    const m = fbm2(wrapx * 1.7 + 30, wrapz * 1.7 + r * .0022, 3); y += smooth(.52, .60, m) * (75 + 60 * m) * smooth(560, 800, r) * (1 - smooth(1220, 1372, r) * .5);
    const p2 = noise2(wrapx * 5 + r * .009, wrapz * 5); y += Math.pow(smooth(.72, .97, p2), .6) * 70 * smooth(430, 560, r); // inselbergs
    if (j === 0) y = -12; pos.push(x, y, z); if (j < R && i < A) { const k = j * (A + 1) + i; idx.push(k, k + A + 1, k + 1, k + 1, k + A + 1, k + A + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = patch(new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }), s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position; vN2=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN2;').replace('#include <map_fragment>', `float st=texture2D(uNoise,vec2(vW.y*.013,vW.x*.0006)).g; float ro=1.-smoothstep(.62,.85,abs(normalize(vN2).y)); vec3 sc=mix(vec3(.42,.25,.10),vec3(.20,.21,.075),texture2D(uNoise,vW.xz*.009).g); diffuseColor.rgb=mix(sc,mix(vec3(.36,.19,.12),vec3(.60,.40,.28),st),ro);`);
  }, 'serra');
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o;
}
function water(sky) {
  const pos = [], idx = []; const n = 300; for (let i = 0; i <= n; i++) { const x = (i / n - .5) * SIZE; for (const s of [-1, 1]) pos.push(x, 0, streamZ(x) + s * 11); if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...G, uSky: sky.material.uniforms.uSky }, vertexShader: 'varying vec3 vW; void main(){ vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
    fragmentShader: COMMON + SHADOW + `varying vec3 vW; uniform sampler2D uSky; uniform sampler2D uSplat;
    float wv(vec2 p){ return texture2D(uNoise,p*.09+vec2(uTime*.02,uTime*.008)).g+texture2D(uNoise,p*.23-vec2(uTime*.017,-uTime*.03)).g*.6+texture2D(uNoise,p*.7+vec2(uTime*.06,0.)).g*.25; }
    void main(){ vec3 d=vW-cameraPosition; vec3 v=normalize(d); float e=.12,a=wv(vW.xz); vec3 n=normalize(vec3((a-wv(vW.xz+vec2(e,0.)))*.9,1.,(a-wv(vW.xz+vec2(0.,e)))*.9));
      vec3 r=reflect(v,n); r.y=abs(r.y); vec3 sk=textureLod(uSky,vec2(atan(r.x,r.z)/6.28318+.5,max(asin(r.y)/1.5708,.01)),0.).rgb; float f=.04+.96*pow(1.-max(dot(-v,n),0.),5.);
      float sh=sunShadow(vW); vec3 c=mix(vec3(.10,.085,.045),sk*.85,f); c+=vec3(9.,5.6,2.6)*pow(max(dot(r,SUN),0.),420.)*sh; gl_FragColor=vec4(applyFog(c,d),mix(.62,.98,f)); }` });
  const o = new THREE.Mesh(g, m); o.renderOrder = 2; return o;
}

/* ---------- vegetação ---------- */
const canvasTex = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); fn(x, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const dilate = (x, w, h) => { const i = x.getImageData(0, 0, w, h), d = i.data; let r = 0, g = 0, b = 0, n = 0; for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 200) { r += d[k]; g += d[k + 1]; b += d[k + 2]; n++; } for (let k = 0; k < d.length; k += 4) if (d[k + 3] < 40) { d[k] = r / n; d[k + 1] = g / n; d[k + 2] = b / n; } x.putImageData(i, 0, 0); };
function cardTextures() {
  const R = rng(5);
  const flower = canvasTex(256, 256, (x, w, h) => { for (let k = 0; k < 150; k++) { const a = R() * 6.28, r = Math.sqrt(R()) * 104, px = 128 + Math.cos(a) * r, py = 128 + Math.sin(a) * r, s = 8 + R() * 9, l = 46 + R() * 18; for (let i = 0; i < 5; i++) { const q = i * 1.257 + R(); x.fillStyle = `hsl(${43 + R() * 7} 96% ${l + R() * 8}%)`; x.beginPath(); x.ellipse(px + Math.cos(q) * s * .55, py + Math.sin(q) * s * .55, s * .55, s * .42, q, 0, 7); x.fill(); } x.fillStyle = '#c46a08'; x.beginPath(); x.arc(px, py, s * .2, 0, 7); x.fill(); } dilate(x, w, h); });
  const leaf = canvasTex(256, 256, (x, w, h) => { for (let k = 0; k < 170; k++) { const a = R() * 6.28, r = Math.sqrt(R()) * 108, px = 128 + Math.cos(a) * r, py = 128 + Math.sin(a) * r, s = 7 + R() * 8; x.fillStyle = `hsl(${68 + R() * 28} ${34 + R() * 20}% ${20 + R() * 20}%)`; x.save(); x.translate(px, py); x.rotate(R() * 6.28); x.beginPath(); x.moveTo(-s, 0); x.quadraticCurveTo(0, -s * .62, s, 0); x.quadraticCurveTo(0, s * .62, -s, 0); x.fill(); x.restore(); } dilate(x, w, h); });
  const palm = canvasTex(256, 256, (x, w, h) => { for (let k = 0; k < 44; k++) { const a = -Math.PI / 2 + (k / 43 - .5) * 3.9, L = 150 * (.72 + .28 * Math.cos((k / 43 - .5) * 3)) * (.9 + R() * .15); x.save(); x.translate(128, 178); x.rotate(a); const g = x.createLinearGradient(0, 0, L, 0); g.addColorStop(0, '#6d7a34'); g.addColorStop(.7, '#94994a'); g.addColorStop(1, '#c2a55c'); x.fillStyle = g; x.beginPath(); x.moveTo(0, -1); x.lineTo(L * .5, -4.2); x.lineTo(L, 0); x.lineTo(L * .5, 4.2); x.fill(); x.restore(); } x.fillStyle = '#7a6a35'; x.fillRect(125, 172, 6, 84); dilate(x, w, h); });
  return { flower, leaf, palm };
}
class Geo { constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  tube(pts, rad, col, seg = 7) { const b = this.p.length / 3, up = new THREE.Vector3(), t = new THREE.Vector3(), s = new THREE.Vector3(); pts.forEach((q, k) => { t.subVectors(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]).normalize(); up.set(.31, .1, .94); s.crossVectors(t, up).normalize(); up.crossVectors(s, t); for (let j = 0; j <= seg; j++) { const a = j / seg * 6.2832, c = Math.cos(a), d = Math.sin(a), r = rad[k]; const nx = s.x * c + up.x * d, ny = s.y * c + up.y * d, nz = s.z * c + up.z * d; this.p.push(q.x + nx * r, q.y + ny * r, q.z + nz * r); this.n.push(nx, ny, nz); this.u.push(j / seg, q.y); this.c.push(col.r, col.g, col.b); if (k && j < seg) { const A = b + (k - 1) * (seg + 1) + j, B = A + seg + 1; this.i.push(A, A + 1, B, B, A + 1, B + 1); } } }); }
  card(c, ax, ay, center, ao, flat) { const b = this.p.length / 3, n = new THREE.Vector3(); for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const x = c.x + ax.x * (u - .5) + ay.x * (v - .5), y = c.y + ax.y * (u - .5) + ay.y * (v - .5), z = c.z + ax.z * (u - .5) + ay.z * (v - .5); n.set(x - center.x, (y - center.y) * 1.2 + (flat || .25), z - center.z).normalize(); this.p.push(x, y, z); this.n.push(n.x, n.y, n.z); this.u.push(u, v); this.c.push(ao, ao, ao); } this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i); return g; } }
const rv = (R, s = 1) => new THREE.Vector3(R() - .5, R() - .5, R() - .5).normalize().multiplyScalar(s);
function broadleaf(seed, { h = 6, spread = 3.4, cards = 700, size = 1.1, bark = 0x4a3a2e, twist = .5, droop = 0 }) {
  const R = rng(seed), wood = new Geo(), woodLo = new Geo(), tips = [], col = new THREE.Color(bark);
  const grow = (p, d, L, r, dep) => { const n = 5, pts = [p.clone()], rad = [r]; const q = p.clone(), dir = d.clone(); for (let k = 1; k <= n; k++) { dir.addScaledVector(rv(R), twist * .5).normalize(); dir.y += dep ? .06 - droop : .12; dir.normalize(); q.addScaledVector(dir, L / n); pts.push(q.clone()); rad.push(r * (1 - .42 * k / n)); if (dep >= 2 && k > 1) tips.push(q.clone()); } wood.tube(pts, rad, col, dep ? 6 : 9); if (dep < 2) woodLo.tube([pts[0], pts[2], pts[5]], [rad[0], rad[2], rad[5]], col, 5); if (dep < 3) { const m = dep ? 2 + (R() * 2 | 0) : 4; for (let k = 0; k < m; k++) { const a = k / m * 6.28 + R(), t = dir.clone().multiplyScalar(dep ? .7 : .5).add(new THREE.Vector3(Math.cos(a), .25 + R() * .4, Math.sin(a)).multiplyScalar(.75)).normalize(); grow(q, t, L * (.62 + R() * .2), r * .55, dep + 1); } } else tips.push(q.clone()); };
  grow(new THREE.Vector3(0, -.3, 0), new THREE.Vector3(0, 1, 0), h * .36, h * .034, 0);
  const cen = new THREE.Vector3(); tips.forEach(t => cen.add(t)); cen.divideScalar(tips.length); let mr = 0; tips.forEach(t => mr = Math.max(mr, t.distanceTo(cen)));
  const mk = (n, s) => { const L = new Geo(), Q = rng(seed + 1); for (let k = 0; k < n; k++) { const t = tips[Q() * tips.length | 0].clone().add(rv(Q, Q() * size * .55)); const a = rv(Q, s * (.75 + Q() * .5)), b = new THREE.Vector3().crossVectors(a, rv(Q)).setLength(a.length()); L.card(t, a, b, cen, clamp(.42 + .62 * t.distanceTo(cen) / mr + (t.y - cen.y) * .05, .35, 1.05)); } return L.build(); };
  void spread; return { wood: wood.build(), woodLo: woodLo.build(), hi: mk(cards, size), lo: mk(cards / 7 | 0, size * 2.3), r: mr, h: cen.y };
}
function palmTree(seed, h) {
  const R = rng(seed), wood = new Geo(), pts = [], rad = []; for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(new THREE.Vector3(Math.sin(t * 1.3 + seed) * .35 * t, h * t - .3, Math.cos(t * 1.7) * .3 * t)); rad.push(.17 - .05 * t + (k ? 0 : .06)); } wood.tube(pts, rad, new THREE.Color(0x6d5b49), 9);
  const top = pts[10], mk = n => { const L = new Geo(); for (let k = 0; k < n; k++) { const e = 1.35 - 2.4 * (k / n), a = k * 2.4, d = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), s = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).applyAxisAngle(d, (R() - .5) * 1.2), c = top.clone().addScaledVector(d, .95), z = 1.7 + R() * .3; L.card(c, s.multiplyScalar(z), d.clone().multiplyScalar(z), top, .55 + .5 * (e + 1) / 2.4); } return L.build(); };
  return { wood: wood.build(), hi: mk(46), lo: mk(24), r: 1.8, h };
}
/** Mandacaru: colunas com gomos, braços em candelabro e espinhos. */
function mandacaru(seed, lo = false) {
  const R = rng(seed), g = new Geo(), sp = new Geo(), fl = new Geo(), rib = 6;
  const col = (pts, r) => { const b = g.p.length / 3, S = rib * (lo ? 2 : 4), t = new THREE.Vector3(), s = new THREE.Vector3(), u = new THREE.Vector3(); const n = pts.length; pts.forEach((q, k) => { t.subVectors(pts[Math.min(k + 1, n - 1)], pts[Math.max(k - 1, 0)]).normalize(); u.set(.2, 0, .97); s.crossVectors(t, u).normalize(); u.crossVectors(s, t); const cap = k === n - 1 ? .12 : k === n - 2 ? .72 : k === n - 3 ? .95 : 1; for (let j = 0; j <= S; j++) { const a = j / S * 6.2832, w = Math.cos(a * rib) * .5 + .5, rr = r * cap * (.70 + .34 * Math.pow(w, .7)), c = Math.cos(a), d = Math.sin(a), nx = s.x * c + u.x * d, ny = s.y * c + u.y * d, nz = s.z * c + u.z * d; g.p.push(q.x + nx * rr, q.y + ny * rr, q.z + nz * rr); g.n.push(nx, ny + (cap < .9 ? .6 : 0), nz); g.u.push(j / S, q.y); const l = .55 + .5 * w, y = clamp(q.y / 1.2); g.c.push(lerp(.30, .16, y) * l, lerp(.24, .30, y) * l, lerp(.13, .12, y) * l); if (k && j < S) { const A = b + (k - 1) * (S + 1) + j, B = A + S + 1; g.i.push(A, A + 1, B, B, A + 1, B + 1); }
    if (!lo && k && j % 4 === 0 && j < S) for (let e = 0; e < 3; e++) { const o = new THREE.Vector3(q.x + nx * rr, q.y + ny * rr + (R() - .5) * .1, q.z + nz * rr), D = new THREE.Vector3(nx, ny, nz).addScaledVector(rv(R), .7).normalize(), W = new THREE.Vector3().crossVectors(D, t).setLength(.003), i = sp.p.length / 3, E = o.clone().addScaledVector(D, .045 + R() * .04); for (const P of [[o, 1], [o, -1], [E, 0]]) { sp.p.push(P[0].x + W.x * P[1], P[0].y + W.y * P[1], P[0].z + W.z * P[1]); sp.n.push(nx, .4, nz); sp.u.push(0, 0); sp.c.push(.75, .62, .42); } sp.i.push(i, i + 1, i + 2); } } }); };
  const H0 = 2.6 + R() * 1.8, tr = []; for (let k = 0; k <= 14; k++) tr.push(new THREE.Vector3(Math.sin(k * .3 + seed) * .04, -.2 + H0 * k / 14, Math.cos(k * .27) * .04)); col(tr, .15);
  const arms = 4 + R() * 4 | 0; for (let a = 0; a < arms; a++) { const y = .8 + R() * H0 * .5, w = a / arms * 6.28 + R() * .6, o = .3 + R() * .32, L = .9 + R() * 1.6, P = []; for (let k = 0; k <= 13; k++) { const t = k / 13, b = Math.min(1, t * 2.6), q = Math.sin(b * 1.5708) * o; P.push(new THREE.Vector3(Math.cos(w) * q, y + (1 - Math.cos(b * 1.5708)) * o * .8 + Math.max(0, t - .3) * L * 1.3, Math.sin(w) * q)); } col(P, .085 + R() * .02); if (R() < .6) { const e = P[11], d = new THREE.Vector3(Math.cos(w), .3, Math.sin(w)); for (let k = 0; k < 9; k++) { const q = k / 9 * 6.28, s = new THREE.Vector3(-Math.sin(w), 0, Math.cos(w)), v2 = s.clone().multiplyScalar(Math.cos(q)).add(new THREE.Vector3(0, Math.sin(q), 0)), A = e.clone().addScaledVector(d, .1), B = A.clone().addScaledVector(v2, .1).addScaledVector(d, .09), i = fl.p.length / 3, z = new THREE.Vector3().crossVectors(v2, d).multiplyScalar(.04); for (const [P0, m] of [[A, 0], [A.clone().lerp(B, .7), 1], [A.clone().lerp(B, .7), -1], [B, 0]]) { fl.p.push(P0.x + z.x * m, P0.y + z.y * m, P0.z + z.z * m); fl.n.push(d.x, d.y, d.z); fl.u.push(0, 0); fl.c.push(.95, .9, .8); } fl.i.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } } }
  return mergeGeometries([g, sp, fl].filter(q => q.p.length).map(q => q.build()));
}
function boulder(seed, det = 9) {
  const g = new THREE.IcosahedronGeometry(1, det), p = g.attributes.position, c = []; for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k); let r = .78 + .42 * noise3(x * 1.1 + seed * 9, y * 1.1, z * 1.1 + 5) + .10 * noise3(x * 3.2, y * 3.2 + seed, z * 3.2) + .025 * noise3(x * 11, y * 11, z * 11 + seed); const cr = Math.abs(noise3(x * 1.6 + seed, y * 1.6 + 8, z * 1.6) - .5); r -= .07 * (1 - smooth(0, .035, cr)); p.setXYZ(k, x * r, y * r * .72, z * r); const s = .85 + .3 * noise3(x * 5, y * 5, z * 5); c.push(s, s, s); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); const q = g.toNonIndexed ? g : g; q.deleteAttribute('uv'); const m = smoothMerge(q); m.computeVertexNormals(); return m;
}
function smoothMerge(g) { const p = g.attributes.position, c = g.attributes.color, map = new Map(), P = [], C = [], I = []; for (let k = 0; k < p.count; k++) { const key = `${Math.round(p.getX(k) * 1e4)},${Math.round(p.getY(k) * 1e4)},${Math.round(p.getZ(k) * 1e4)}`; let i = map.get(key); if (i === undefined) { i = P.length / 3; map.set(key, i); P.push(p.getX(k), p.getY(k), p.getZ(k)); C.push(c.getX(k), c.getY(k), c.getZ(k)); } I.push(i); } const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); o.setIndex(I); return o; }

const windVert = (amt, hK) => s => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + COMMON).replace('#include <project_vertex>', `
    vec4 wp = vec4(transformed,1.);
    #ifdef USE_INSTANCING
      wp = instanceMatrix*wp; vec3 org = instanceMatrix[3].xyz;
    #else
      vec3 org = modelMatrix[3].xyz;
    #endif
    float gk = gust(org.xz), hh = max(transformed.y,0.)*${hK.toFixed(3)}; float ph = dot(wp.xyz, vec3(1.7,2.3,1.1));
    wp.xz += uWind.xy*(gk*.9+.12*sin(uTime*1.3+org.x))*hh*hh*${amt.toFixed(2)}; wp.xyz += vec3(sin(uTime*3.1+ph), cos(uTime*2.7+ph*1.3)*.6, sin(uTime*2.3+ph*.7))*(.012+.045*gk)*min(hh*2.,1.)*${(amt > .5 ? 1 : .2).toFixed(1)};
    vec4 mvPosition = viewMatrix*modelMatrix*wp; gl_Position = projectionMatrix*mvPosition;`)
    .replace('#include <worldpos_vertex>', `#if defined(USE_ENVMAP)||defined(USE_SHADOWMAP)\n vec4 worldPosition = modelMatrix*wp;\n#endif`);
};
const foliageMat = (map, trans) => {
  const m = patch(new THREE.MeshStandardMaterial({ map, alphaTest: .42, side: THREE.DoubleSide, roughness: .85, vertexColors: true, envMapIntensity: .8 }), s => { windVert(1, .11)(s);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
    { vec3 v = normalize(vFogD); float b = pow(max(dot(v,SUN),0.),3.)*.9+.22; float shd = 1.;
      #if NUM_DIR_LIGHT_SHADOWS > 0
        shd = mix(.35,1.,getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]));
      #endif
      reflectedLight.directDiffuse += diffuseColor.rgb*vec3(${trans})*b*shd*cloudSh((cameraPosition+vFogD).xz); }`); }, 'fol' + trans);
  return m;
};
const depthMat = (map, amt, hK) => patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: map || null, alphaTest: map ? .42 : 0, side: THREE.DoubleSide }), windVert(amt, hK), 'dep' + !!map + amt + hK);

/** Árvores e pedras em blocos de 96 m: o recorte por câmera e o nível de detalhe são por bloco. */
class Field { constructor(scene) { this.scene = scene; this.kinds = []; }
  add(parts, items, { lod = 60, far = 460, cast = 55 } = {}) { const B = 96, map = new Map(); for (const t of items) { const k = `${Math.floor(t.x / B)},${Math.floor(t.z / B)}`; (map.get(k) || map.set(k, []).get(k)).push(t); }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    for (const L of map.values()) { let cx = 0, cz = 0; L.forEach(t => { cx += t.x / L.length; cz += t.z / L.length; }); const chunk = { cx, cz, lod, far, cast, m: [] };
      for (const pt of parts) { const im = new THREE.InstancedMesh(pt.geo, pt.mat, L.length); L.forEach((t, i) => { e.set(t.tx || 0, t.ry, t.tz || 0); im.setMatrixAt(i, m4.compose(p.set(t.x, t.y, t.z), q.setFromEuler(e), s.set(t.s * (t.sx || 1), t.s * (t.sy || 1), t.s * (t.sz || 1)))); if (t.col) im.setColorAt(i, t.col); }); im.computeBoundingSphere(); im.boundingSphere.radius += 3; im.castShadow = !pt.lo; im.receiveShadow = true; if (pt.dep) im.customDepthMaterial = pt.dep; im.matrixAutoUpdate = false; this.scene.add(im); chunk.m.push([im, pt.lod]); } this.kinds.push(chunk); } }
  update(c, force) { for (const k of this.kinds) { const d = Math.max(0, Math.hypot(c.x - k.cx, c.z - k.cz) - 48); for (const [m, l] of k.m) { m.visible = !!force || (d < k.far && (l === undefined || (l === 0 ? d < k.lod : d >= k.lod))); m.castShadow = d < k.cast && l !== 1; } } }
}

function place(R, n, ok, min, list) { const out = []; let tries = 0; while (out.length < n && tries++ < n * 40) { const x = (R() - .5) * 700, z = (R() - .5) * 700; if (Math.hypot(x, z) > 372 || !ok(x, z)) continue; if (list.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < (min + (o.k || 0)) ** 2)) continue; const o = { x, z, y: groundY(x, z), ry: R() * 6.28, s: 1, k: min * .5 }; out.push(o); list.push(o); } return out; }
function vegetation(scene) {
  const R = rng(42), T = cardTextures(), F = new Field(scene), all = [];
  const barkM = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), s => { windVert(1, .11)(s); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB=uv;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vB;').replace('#include <color_fragment>', '#include <color_fragment>\n{ float b=texture2D(uNoise,vec2(vB.x*2.,vB.y*.35)).g, c=texture2D(uNoise,vec2(vB.x*5.,vB.y*.9)).g; diffuseColor.rgb*=.45+1.1*b*b+.5*c; }'); }, 'bark');
  const free = (x, z) => pathDist(x, z) > 4 && Math.abs(z - streamZ(x)) > 9 && CAMPS.every(c => Math.hypot(x - c.x, z - c.z) > c.r + 3) && Math.hypot(x - START.x, z - START.z) > 13;
  const kind = (gens, tex, trans, items, amt, o) => { const mt = foliageMat(tex, trans), dp = depthMat(tex, 1, .11), db = depthMat(null, 1, .11); gens.forEach((g, i) => { const it = items.filter((_, k) => k % gens.length === i); it.forEach(t => { obstacles.push({ x: t.x, z: t.z, r: .32 * t.s, h: 9 }); stampShadow(t.x, t.z, g.r * t.s, g.h * t.s); }); F.add([...(g.woodLo ? [{ geo: g.wood, mat: barkM, dep: db, lod: 0 }, { geo: g.woodLo, mat: barkM, lod: 1, lo: 1 }] : [{ geo: g.wood, mat: barkM, dep: db }]), { geo: g.hi, mat: mt, lod: 0, dep: dp }, { geo: g.lo, mat: mt, lod: 1, lo: 1 }], it, o); }); };
  // craibeira: a árvore-herói, toda em flor amarela
  const hero = [{ x: 9, z: -214 }, { x: -96, z: -86 }, { x: 60, z: -60 }, { x: -20, z: 60 }, { x: 120, z: 44 }, { x: -40, z: 160 }, { x: 66, z: 214 }, { x: 14, z: 222 }].map(o => ({ ...o, y: groundY(o.x, o.z) - .1, ry: R() * 6, s: 1.25, k: 8 })); all.push(...hero);
  const crai = hero.concat(place(R, 58, free, 13, all)); crai.forEach(t => t.s = t.s * (.85 + R() * .4));
  kind([broadleaf(11, { h: 8, cards: 1150, size: 1.15 }), broadleaf(29, { h: 9.5, cards: 1300, size: 1.2, twist: .7 })], T.flower, '1.5,1.05,.35', crai);
  const jua = place(R, 120, free, 8, all); jua.forEach(t => t.s = .7 + R() * .5); kind([broadleaf(3, { h: 6, cards: 900, size: 1, bark: 0x5b4c3e }), broadleaf(8, { h: 5.4, cards: 850, size: .95, twist: .8, bark: 0x54453a })], T.leaf, '1.1,1.0,.32', jua);
  const car = place(R, 95, (x, z) => { const d = Math.abs(z - streamZ(x)); return d > 7 && d < 34 && pathDist(x, z) > 4 && CAMPS.every(c => Math.hypot(x - c.x, z - c.z) > c.r + 2); }, 5, all); car.forEach(t => t.s = .8 + R() * .45); kind([palmTree(1, 9), palmTree(5, 11.5)], T.palm, '1.2,1.0,.4', car);
  const cacM = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, side: THREE.DoubleSide }), null, 'cac');
  const mand = place(R, 230, free, 5, all); mand.forEach(t => { t.s = .8 + R() * .6; obstacles.push({ x: t.x, z: t.z, r: .3 * t.s, h: 3 }); }); [1, 2, 3, 4].forEach(i => F.add([{ geo: mandacaru(i), mat: cacM, lod: 0 }, { geo: mandacaru(i, true), mat: cacM, lod: 1, lo: 1 }], mand.filter((_, k) => k % 4 === i - 1), { far: 240, lod: 14 }));
  // lajedos e pedras
  const rockM = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 }), s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;').replace('#include <fog_vertex>', '#include <fog_vertex>\n{ mat4 im = mat4(1.);\n#ifdef USE_INSTANCING\n im = instanceMatrix;\n#endif\n vW=(modelMatrix*im*vec4(transformed,1.)).xyz; vWN=mat3(modelMatrix)*mat3(im)*objectNormal; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN; float tri(vec3 p, vec3 w){ return texture2D(uNoise,p.zy).g*w.x+texture2D(uNoise,p.xz).g*w.y+texture2D(uNoise,p.xy).g*w.z; }')
      .replace('#include <color_fragment>', '#include <color_fragment>\n vec3 tw=pow(abs(normalize(vWN)),vec3(4.)); tw/=tw.x+tw.y+tw.z; float t1=tri(vW*.12,tw), t2=tri(vW*.9,tw), t3=tri(vW*3.,tw); vec3 rk=mix(vec3(.30,.235,.20),vec3(.52,.42,.34),t1*.6+t2*.6); rk=mix(rk,vec3(.46,.25,.13),smoothstep(.5,.75,t1)*.6); rk=mix(rk,vec3(.42,.42,.27),smoothstep(.56,.66,t2)*smoothstep(.1,.7,vWN.y)*.55); diffuseColor.rgb*=rk*(.7+.6*t3);')
      .replace('#include <normal_fragment_maps>', '{ float e=.03; vec3 q=vW*.9; float a=tri(q,tw)+tri(q*3.6,tw)*.4; vec3 g=vec3(tri(q+vec3(e,0,0),tw)+tri(q*3.6+vec3(e*3.6,0,0),tw)*.4-a,tri(q+vec3(0,e,0),tw)+tri(q*3.6+vec3(0,e*3.6,0),tw)*.4-a,tri(q+vec3(0,0,e),tw)+tri(q*3.6+vec3(0,0,e*3.6),tw)*.4-a); normal=normalize(normal-(viewMatrix*vec4(g,0.)).xyz*2.4); }'); }, 'rock');
  const rocks = []; for (let c = 0; c < 46; c++) { const a = place(R, 1, free, 9, all)[0]; if (!a) continue; const big = 1.2 + R() * R() * 3.4; const m = 3 + (R() * 6 | 0); for (let k = 0; k < m; k++) { const s = k ? big * (.15 + R() * .4) : big, an = R() * 6.28, d = k ? big * (.7 + R() * .8) : 0, x = a.x + Math.cos(an) * d, z = a.z + Math.sin(an) * d; if (pathDist(x, z) < s + 1.5) continue; rocks.push({ x, z, y: groundY(x, z) + s * .12, ry: R() * 6.28, s, sx: .9 + R() * .5, sy: .7 + R() * .6, tx: (R() - .5) * .4 }); if (s > .5) obstacles.push({ x, z, r: s * .92, h: s }); if (s > 1) stampShadow(x, z, s, s * .6, .6); } }
  for (let k = 0; k < 260; k++) { const x = (R() - .5) * 640, z = (R() - .5) * 640; rocks.push({ x, z, y: groundY(x, z), ry: R() * 6, s: .1 + R() * .25 }); }
  const L = CAMPS[3]; for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283 + .1, d = L.r + 3 + R() * 3, s = 1.6 + R() * 2.2, x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d; if (pathDist(x, z) < 4) continue; rocks.push({ x, z, y: groundY(x, z) + s * .2, ry: R() * 6, s, sy: 1 + R() * .8 }); obstacles.push({ x, z, r: s * .95, h: s }); }
  const big = rocks.filter(r => r.s >= .6), sml = rocks.filter(r => r.s < .6);
  [1, 2, 3].forEach(i => { F.add([{ geo: boulder(i), mat: rockM, lod: 0 }, { geo: boulder(i, 4), mat: rockM, lod: 1, lo: 1 }], big.filter((_, k) => k % 3 === i - 1), { far: 420, cast: 40, lod: 25 }); F.add([{ geo: boulder(i + 3, 3), mat: rockM }], sml.filter((_, k) => k % 3 === i - 1), { far: 90, cast: 5 }); });
  world.rockMat = rockM; return F;
}

/* ---------- arraiais dos jagunços ---------- */
function camps(scene) {
  const R = rng(9), box = (w, h, d, x, y, z, c, ry = 0, tz = 0) => { const g = new THREE.BoxGeometry(w, h, d, Math.ceil(w * 2), Math.ceil(h * 2), Math.ceil(d * 2)), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const n = noise3(p.getX(k) * 2.1 + x, p.getY(k) * 2.1, p.getZ(k) * 2.1 + z) - .5; p.setXYZ(k, p.getX(k) + n * .06, p.getY(k) + n * .05, p.getZ(k) + n * .06); } g.rotateZ(tz); g.rotateY(ry); g.translate(x, y, z); const col = new THREE.Color(c), a = []; for (let k = 0; k < p.count; k++) a.push(col.r, col.g, col.b); g.setAttribute('color', new THREE.Float32BufferAttribute(a, 3)); return g; };
  const taipa = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\n vW=(modelMatrix*vec4(transformed,1.)).xyz;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <color_fragment>', '#include <color_fragment>\n{ vec2 q=vec2(vW.x+vW.z,vW.y); float a=texture2D(uNoise,q*.21).g,b=texture2D(uNoise,q*.9).g; float cr=smoothstep(.02,.0,abs(texture2D(uNoise,q*.13+.4).g-.5)); diffuseColor.rgb*=(.55+.5*a+.45*b)*(1.-cr*.55); }'); }, 'taipa');
  CAMPS.forEach((c, ci) => {
    const g = [], y = c.h, at = (a, d) => [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d];
    if (!c.boss) for (let k = 0; k < 2 + (ci > 0); k++) { const a = 1.1 + k * 1.75 + ci, [x, z] = at(a, c.r * .82), ry = -a + Math.PI / 2, w = 5, d = 3.8, h = 2.4, f = (px, py, pz) => { const s = Math.sin(ry), q = Math.cos(ry); return [x + px * q + pz * s, y + py, z - px * s + pz * q]; };
      const B = (w1, h1, d1, px, py, pz, col, tz) => g.push(box(w1, h1, d1, ...f(px, py, pz), col, ry, tz)); const mud = 0x9c6238, wd = 0x4a3222;
      B(w, h, .22, 0, h / 2, -d / 2, mud); B(.22, h, d, -w / 2, h / 2, 0, mud); B(.22, h, d, w / 2, h / 2, 0, mud); B(1.7, h, .22, -1.65, h / 2, d / 2, mud); B(1.7, h, .22, 1.65, h / 2, d / 2, mud); B(1.6, .5, .22, 0, h - .25, d / 2, mud); B(1.5, 1.9, .06, -.05, .95, d / 2 - .25, 0x15100c);
      for (const s of [-1, 1]) { const t = box(w + .9, .16, 2.75, 0, 0, 0, 0x8a4a2c); t.rotateX(s * .5); t.translate(0, h + .62, s * 1.12); t.rotateY(ry); t.translate(x, y, z); g.push(t); for (let i = 0; i < 22; i++) { const r = new THREE.CylinderGeometry(.115, .115, 2.7, 7, 1, true, 0, Math.PI).toNonIndexed(); const cc = new THREE.Color(0xa35431).multiplyScalar(.7 + R() * .5), ar = []; for (let q = 0; q < r.attributes.position.count; q++) ar.push(cc.r, cc.g, cc.b); r.setAttribute('color', new THREE.Float32BufferAttribute(ar, 3)); r.rotateX(Math.PI / 2); r.rotateZ(Math.PI / 2); r.rotateX(s * .5); r.translate(-w / 2 - .3 + i * .27, h + .72, s * 1.12); r.rotateY(ry); r.translate(x, y, z); r.setIndex([...Array(r.attributes.position.count).keys()]); g.push(r); } }
      B(.14, 2.3, .14, -2.3, 1.15, d / 2 + 1.2, wd); B(.14, 2.3, .14, 2.3, 1.15, d / 2 + 1.2, wd);
      for (let i = -1; i <= 1; i++) obstacles.push({ x: f(i * 1.7, 0, 0)[0], z: f(i * 1.7, 0, 0)[2], r: 2.05, h: 4 }); }
    const F = c.boss ? 0 : 30; for (let k = 0; k < F; k++) { const a = k / F * 6.283, [x, z] = at(a, c.r + 1.5); if (pathDist(x, z) < 3.4) continue; const gy = groundY(x, z); g.push(box(.13, 1.35 + R() * .2, .13, x, gy + .55, z, 0x5d4634, R() * 3, (R() - .5) * .14)); for (const yy of [.45, .95]) g.push(box(.07, .08, (c.r + 1.5) * 6.283 / F * 1.04, x + (at(a + .1, c.r + 1.5)[0] - x) / 2, gy + yy, z + (at(a + .1, c.r + 1.5)[1] - z) / 2, 0x6a5140, -a - .1)); obstacles.push({ x, z, r: .5, h: 1.2 }); }
    for (let k = 0; k < 6 && !c.boss; k++) { const [x, z] = at(R() * 6, c.r * (.35 + R() * .3)), s = .55 + R() * .3; { const pr = [[0, 0], [.30, 0], [.46, .25], [.50, .52], [.40, .82], [.24, .96], [.27, 1.08], [.31, 1.12], [.22, 1.10], [.18, .92], [0, .90]].map(q => new THREE.Vector2(q[0] * s, q[1] * s)); const v = new THREE.LatheGeometry(pr.reverse(), 22); const cc = new THREE.Color(k % 2 ? 0xa65a34 : 0x8a4527), ar = []; for (let q = 0; q < v.attributes.position.count; q++) ar.push(cc.r, cc.g, cc.b); v.setAttribute('color', new THREE.Float32BufferAttribute(ar, 3)); v.computeVertexNormals(); const nn = v.attributes.normal; if (nn.getX(22 * 0 + 5 * 23) * v.attributes.position.getX(5 * 23) + nn.getZ(5 * 23) * v.attributes.position.getZ(5 * 23) < 0) { const I = v.index.array; for (let q = 0; q < I.length; q += 3) { const t = I[q]; I[q] = I[q + 1]; I[q + 1] = t; } v.computeVertexNormals(); } v.translate(x, y, z); g.push(v); } obstacles.push({ x, z, r: s * .75, h: s }); }
    if (g.length) { const m = new THREE.Mesh(mergeGeometries(g.map(q => q.index ? q : (q.setIndex([...Array(q.attributes.position.count).keys()]), q))), taipa); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); }
    world.fires.push({ x: c.x, y: c.h, z: c.z, camp: c }); if (!c.boss) obstacles.push({ x: c.x, z: c.z, r: .8, h: .6 });
    const st = []; for (let k = 0; k < 9; k++) { const a = k / 9 * 6.28, r = new THREE.IcosahedronGeometry(.2 + R() * .06, 1); const ar = []; for (let q = 0; q < r.attributes.position.count; q++) ar.push(.42, .38, .36); r.setAttribute('color', new THREE.Float32BufferAttribute(ar, 3)); r.deleteAttribute('uv'); r.translate(c.x + Math.cos(a) * .72, c.h + .06, c.z + Math.sin(a) * .72); st.push(r); } const sm = new THREE.Mesh(mergeGeometries(st), world.rockMat); sm.receiveShadow = true; scene.add(sm);
  });
}

/* ---------- capim ---------- */
function bladeGeo(seg, count, seed) {
  const g = new THREE.InstancedBufferGeometry(), p = [], i = []; for (let k = 0; k < seg; k++) p.push(-1, k / seg, 0, 1, k / seg, 0); p.push(0, 1, 0); for (let k = 0; k < seg - 1; k++) { const a = k * 2; i.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } const l = seg * 2 - 2; i.push(l, l + 1, l + 2);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(i); const R = rng(seed), a = new Float32Array(count * 4), n = Math.ceil(Math.sqrt(count)); const ord = [...Array(count).keys()]; for (let k = count - 1; k > 0; k--) { const j = R() * (k + 1) | 0;[ord[k], ord[j]] = [ord[j], ord[k]]; }
  ord.forEach((c, k) => { a[k * 4] = ((c % n) + R()) / n; a[k * 4 + 1] = ((c / n | 0) + R()) / n; a[k * 4 + 2] = k / count; a[k * 4 + 3] = R(); }); g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = count; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g;
}
class Grass {
  constructor(scene) {
    const mk = (near) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: G, defines: near ? { NEAR: 1 } : {}, vertexShader: `
      attribute vec4 aR; uniform sampler2D uH; uniform sampler2D uSplat; uniform sampler2D uSplat2; uniform sampler2D uTrample; uniform vec3 uFocus; uniform float uGrassFar; uniform float uGrassDens;
      varying vec3 vC; varying vec3 vN; varying vec3 vW; varying vec4 vT; ${COMMON}${GRASSCOL}
      float hAt(vec2 p){ vec2 u=clamp((p/768.+.5)*384.,0.,383.99); ivec2 i=ivec2(u); vec2 f=u-vec2(i); float a=texelFetch(uH,i,0).r,b=texelFetch(uH,i+ivec2(1,0),0).r,c=texelFetch(uH,i+ivec2(0,1),0).r,d=texelFetch(uH,i+ivec2(1,1),0).r; return f.x+f.y<1.? a+(b-a)*f.x+(c-a)*f.y : d+(c-d)*(1.-f.x)+(b-d)*(1.-f.y); }
      void main(){
        float S=modelMatrix[0][0]; vec2 o=modelMatrix[3].xz; vec2 p=o+aR.xy*S; float D=distance(p,uFocus.xz); vec2 suv=p/768.+.5; vec4 sp=texture2D(uSplat,suv); vec4 s2=texture2D(uSplat2,suv);
        float r1=aR.w, r2=fract(aR.w*57.31+aR.z*13.7), r3=fract(aR.w*113.7+aR.z*7.3);
        vec3 cl=texture2D(uNoise,p*.085).rgb; vec4 tr=texture2D(uTrample,p/64.); float tk=tr.b*(1.-smoothstep(26.,30.,D));
        #ifdef NEAR
          float keep=mix(1.,.40,smoothstep(7.,26.,D))*uGrassDens; float wide=mix(1.,1.9,smoothstep(7.,26.,D));
        #else
          float keep=mix(1.,.34,smoothstep(40.,uGrassFar,D)); float wide=mix(2.0,5.2,smoothstep(28.,uGrassFar,D));
        #endif
        float sc=1.-smoothstep(keep-.10,keep,aR.z); sc*=1.-smoothstep(uGrassFar*.82,uGrassFar,D+r2*12.); sc*=smoothstep(.10,.30,sp.r+(r3-.5)*.18);
        #ifdef NEAR
          sc*=1.-smoothstep(27.,31.,D+r2*3.);
        #else
          sc*=smoothstep(24.,30.,D+r2*3.);
        #endif
        float stalk=step(.945,r3)*(1.-sp.a*.6); float h=(.34+.62*sp.r)*(.55+.55*cl.g+.35*r2)*(1.+stalk*.55)*sc; h*=1.-.80*step(.5,tr.a)*(1.-smoothstep(26.,30.,D));
        if(h<.03){ gl_Position=vec4(2.,2.,2.,1.); return; }
        float t=position.y, sd=position.x; float an=cl.b*9.+(r1-.5)*2.6; vec2 f=vec2(cos(an),sin(an));
        float g=gust(p); float fl=sin(uTime*(2.4+r2*1.7)+r1*40.+dot(p,uWind.xy)*.8);
        vec2 b=f*(.20+.42*r2)+uWind.xy*(g*1.05+.07)+(uWind.xy*.10+vec2(-uWind.y,uWind.x)*.05)*fl*(.25+g); vec2 td=tr.rg*2.-1.; b=mix(b,td*1.9,clamp(tk*1.25,0.,1.));
        float bl=length(b); float le=min(bl,1.25); vec2 bd=b/max(bl,.001); float ca=cos(le),sa=sin(le);
        vec3 p1=vec3(0.,h*.55,0.)+vec3(bd.x,0.,bd.y)*h*.08*le, p2=vec3(bd.x*sa*h,ca*h,bd.y*sa*h); float it=1.-t; vec3 q=2.*it*t*p1+t*t*p2; vec3 T=normalize(2.*it*p1+2.*t*(p2-p1));
        float w=mix(.0052,.0090,r1)*wide; float prof=mix(1.-t*t*.9, .30+1.05*smoothstep(.60,.76,t)*(1.-smoothstep(.86,1.,t)*.85), stalk);
        vec3 side=normalize(vec3(-f.y,0.,f.x)+vec3(-bd.y,0.,bd.x)*.8); vec3 W=vec3(p.x,hAt(p)-.02,p.y)+q; float cd=distance(cameraPosition,W); if(cd<1.5){ float q2=smoothstep(.55,1.5,cd); W.y-=(1.-q2)*h*t; w*=q2; } vec3 V=normalize(cameraPosition-W); vec3 N=normalize(cross(side,T)); if(dot(N,V)<0.) N=-N;
        vec3 cs=normalize(cross(T,V)); side=normalize(mix(side,cs*sign(dot(cs,side)+.001),.55)); W+=side*sd*w*prof;
        vN=normalize(N+side*sd*.55+vec3(0.,.35,0.)); vW=W; vT=vec4(t, stalk, 1.-s2.r, sd);
        vec3 c=grassTint(p,sp); c*=.80+.42*r2; vec3 rootC=c*vec3(.34,.36,.30); vC=mix(rootC,c,smoothstep(0.,.75,t)); vC=mix(vC,vec3(.80,.60,.32),stalk*smoothstep(.55,.72,t)*.8*(1.-sp.b)); vC*=1.+g*.12*t;
        gl_Position=projectionMatrix*viewMatrix*vec4(W,1.); }`,
      fragmentShader: COMMON + SHADOW + `varying vec3 vC; varying vec3 vN; varying vec3 vW; varying vec4 vT;
      void main(){ vec3 d=vW-cameraPosition; vec3 V=-normalize(d); vec3 N=normalize(vN);
        #ifdef NEAR
          float sh=sunShadow(vW);
        #else
          float sh=vT.z;
        #endif
        sh*=cloudSh(vW.xz); float ao=mix(.30,1.,smoothstep(0.,.65,vT.x)); float nl=clamp(dot(N,SUN)*.55+.45,0.,1.); float bk=pow(max(dot(-V,SUN),0.),3.);
        vec3 sun=vec3(4.3,2.75,1.45); vec3 c=vC*(sun*sh*nl*.62*ao + mix(vec3(.30,.24,.20),vec3(.52,.55,.66),N.y*.5+.5)*ao*.95);
        c+=vC*vC*sun*sh*(bk*2.1+.18)*smoothstep(.1,.9,vT.x)*1.15; vec3 H=normalize(SUN+V); c+=sun*sh*pow(max(dot(N,H),0.),26.)*.055*vT.x;
        gl_FragColor=vec4(applyFog(c,d),1.); }` });
    this.near = []; this.far = []; this.scene = scene; this.mN = mk(true); this.mF = mk(false); this.S1 = 6; this.S2 = 16; this.build(1);
  }
  build(q) { // q: densidade
    for (const m of [...this.near, ...this.far]) { this.scene.remove(m); } this.near = []; this.far = [];
    const add = (g, m, s, n, L) => { for (let k = 0; k < n; k++) { const o = new THREE.Mesh(g, m); o.scale.setScalar(s); o.frustumCulled = false; o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; o.visible = false; this.scene.add(o); L.push(o); } };
    add(bladeGeo(5, Math.round(4300 * q), 1), this.mN, this.S1, 130, this.near); add(bladeGeo(3, Math.round(3000 * q), 2), this.mF, this.S2, 330, this.far);
    this.sp = new THREE.Sphere(); this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4();
  }
  update(cam, f) {
    this.fr.setFromProjectionMatrix(this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); const F = G.uGrassFar.value;
    const run = (L, S, r0, r1) => { let k = 0; const n = Math.ceil(r1 / S), ci = Math.floor(f.x / S), cj = Math.floor(f.z / S), hr = S * .72; for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const x = (ci + i) * S, z = (cj + j) * S, mx = x + S / 2, mz = z + S / 2, d = Math.hypot(mx - f.x, mz - f.z); if (d - hr > r1 || d + hr < r0 || k >= L.length) continue; if (splatAt(mx, mz, 0) < .02 && S < 8 && splatAt(x, z, 0) < .02 && splatAt(x + S, z + S, 0) < .02) continue; this.sp.center.set(mx, groundY(mx, mz) + .5, mz); this.sp.radius = hr + 2; if (!this.fr.intersectsSphere(this.sp)) continue; const o = L[k++]; o.visible = true; o.matrixWorld.makeScale(S, 1, S).setPosition(x, 0, z); } for (; k < L.length; k++) L[k].visible = false; };
    run(this.near, this.S1, 0, 31); run(this.far, this.S2, 22, F);
  }
}
/** Mapa de capim pisado e cortado em volta do jogador (64 m, toroidal). */
class Trample { constructor() { this.n = 128; this.d = new Uint8Array(this.n ** 2 * 4); this.t = new THREE.DataTexture(this.d, this.n, this.n); this.t.wrapS = this.t.wrapT = THREE.RepeatWrapping; this.t.minFilter = this.t.magFilter = THREE.LinearFilter; G.uTrample.value = this.t; for (let k = 0; k < this.d.length; k += 4) this.d[k] = this.d[k + 1] = 128; this.cx = this.cz = null; this.acc = 0; }
  stamp(x, z, r, dx, dz, a = 1, cut = 0) { const n = this.n, R = Math.ceil(r * 2), ci = Math.round(x * 2), cj = Math.round(z * 2); for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const px = (ci + i) / 2 - x, pz = (cj + j) / 2 - z, d = Math.hypot(px, pz); if (d > r) continue; const k = ((((cj + j) % n) + n) % n * n + (((ci + i) % n) + n) % n) * 4, w = (1 - d / r) * a; let vx = px + dx * r, vz = pz + dz * r; const l = Math.hypot(vx, vz) || 1; vx /= l; vz /= l; const m = clamp(w * 1.8); this.d[k] = lerp(this.d[k], vx * 127 + 128, m); this.d[k + 1] = lerp(this.d[k + 1], vz * 127 + 128, m); this.d[k + 2] = Math.max(this.d[k + 2], m * 255); if (cut && d < r * .8) this.d[k + 3] = 255; } }
  update(dt, f) { const n = this.n, cx = Math.floor(f.x * 2), cz = Math.floor(f.z * 2); if (this.cx === null) { this.cx = cx; this.cz = cz; } const clr = (i, j) => { const k = ((((j % n) + n) % n) * n + (((i % n) + n) % n)) * 4; this.d[k + 2] = 0; this.d[k + 3] = 0; }; let g = 0; while (this.cx !== cx && g++ < n) { const s = Math.sign(cx - this.cx); this.cx += s; for (let j = 0; j < n; j++) clr(this.cx + (s > 0 ? n / 2 - 1 : -n / 2), j); } this.cx = cx; g = 0; while (this.cz !== cz && g++ < n) { const s = Math.sign(cz - this.cz); this.cz += s; for (let i = 0; i < n; i++) clr(i, this.cz + (s > 0 ? n / 2 - 1 : -n / 2)); } this.cz = cz; this.acc += dt; if (this.acc > .066) { const q = this.acc * 42 | 0; this.acc = 0; for (let k = 2; k < this.d.length; k += 4) if (this.d[k]) this.d[k] = Math.max(0, this.d[k] - q); } this.t.needsUpdate = true; } }

export async function buildWorld(scene, renderer, step) {
  await step('Esculpindo o sertão', .08); bakeTerrain();
  const ht = new THREE.DataTexture(H, N, N, THREE.RedFormat, THREE.FloatType); ht.minFilter = ht.magFilter = THREE.NearestFilter; ht.needsUpdate = true; G.uH.value = ht;
  await step('Plantando craibeiras e mandacarus', .2); const field = vegetation(scene); const ter = terrainMesh();
  G.uSplat.value = tex(splat); G.uSplat2.value = tex(splat2); scene.add(ter, serras());
  await step('Acendendo o fim de tarde', .36); const sky = bakeSky(renderer); scene.add(sky, water(sky));
  const es = new THREE.Scene(), es2 = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { ...G, uSky: sky.material.uniforms.uSky }, vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: COMMON + 'uniform sampler2D uSky; varying vec3 vD; void main(){ vec3 v=normalize(vD); vec3 c=textureLod(uSky,vec2(atan(v.x,v.z)/6.28318+.5,max(asin(v.y)/1.5708,.01)),0.).rgb; if(v.y<0.) c=mix(c*.6,vec3(.30,.19,.10),smoothstep(0.,-.15,v.y)); gl_FragColor=vec4(min(c,vec3(6.)),1.); }' })); es.add(es2);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, 0, .1, 100).texture; scene.environmentIntensity = 1.0;
  await step('Erguendo os arraiais', .42); camps(scene);
  world.grass = new Grass(scene); world.trample = new Trample(); world.field = field; world.sky = sky; return world;
}
