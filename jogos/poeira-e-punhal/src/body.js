import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smooth, noise3, rng } from './util.js';
import { patch } from './shaders.js';

/* Esqueleto: pose de repouso em A, 1,72 m. +X é a esquerda do personagem, +Z a frente. */
const a = Math.SQRT1_2;
export const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, clavL: 5, armL: 6, foreL: 7, handL: 8, clavR: 9, armR: 10, foreR: 11, handR: 12, thighL: 13, shinL: 14, footL: 15, toeL: 16, thighR: 17, shinR: 18, footR: 19, toeR: 20 };
const S = [.165, 1.405, -.012], UA = .272, FA = .248;
const armPts = s => [[.03 * s, 1.42, -.01], [S[0] * s, S[1], S[2]], [(S[0] + UA * a) * s, S[1] - UA * a, S[2]], [(S[0] + (UA + FA) * a) * s, S[1] - (UA + FA) * a, S[2]]];
const legPts = s => [[.09 * s, .92, 0], [.098 * s, .50, .006], [.1 * s, .09, -.022], [.108 * s, .032, .115]];
export const REST = [[0, .95, 0], [0, 1.08, -.004], [0, 1.25, -.012], [0, 1.465, -.022], [0, 1.555, -.004], ...armPts(1), ...armPts(-1), ...legPts(1), ...legPts(-1)].map(p => new THREE.Vector3(...p));
export const LEN = { UA, FA, TH: REST[13].distanceTo(REST[14]), SH: REST[14].distanceTo(REST[15]) };
const SEGS = [[0, [0, .97, 0]], [1, [0, 1.2, 0]], [2, [0, 1.42, -.015]], [3, [0, 1.54, -.008]], [4, [0, 1.72, 0]], [5, S], [6, null, 7], [7, null, 8], [8, [(S[0] + (UA + FA + .16) * a), S[1] - (UA + FA + .16) * a, 0]], [9, [-S[0], S[1], S[2]]], [10, null, 11], [11, null, 12], [12, [-(S[0] + (UA + FA + .16) * a), S[1] - (UA + FA + .16) * a, 0]], [13, null, 14], [14, null, 15], [15, null, 16], [16, [.112, .03, .18]], [17, null, 18], [18, null, 19], [19, null, 20], [20, [-.112, .03, .18]]].map(([i, p, j]) => [REST[i].toArray(), p || REST[j].toArray()]);

/* ---- distância com sinal ---- */
const seg = (p, A, C) => { const x = C[0] - A[0], y = C[1] - A[1], z = C[2] - A[2], px = p[0] - A[0], py = p[1] - A[1], pz = p[2] - A[2], t = clamp((px * x + py * y + pz * z) / (x * x + y * y + z * z || 1)); return [Math.hypot(px - x * t, py - y * t, pz - z * t), t]; };
const cap = (p, A, C, r0, r1 = r0) => { const x = C[0] - A[0], y = C[1] - A[1], z = C[2] - A[2], px = p[0] - A[0], py = p[1] - A[1], pz = p[2] - A[2], t = clamp((px * x + py * y + pz * z) / (x * x + y * y + z * z || 1)); return Math.hypot(px - x * t, py - y * t, pz - z * t) - lerp(r0, r1, t); };
const ell = (p, c, r) => { const x = (p[0] - c[0]), y = (p[1] - c[1]), z = (p[2] - c[2]), k0 = Math.hypot(x / r[0], y / r[1], z / r[2]), k1 = Math.hypot(x / r[0] ** 2, y / r[1] ** 2, z / r[2] ** 2); return k1 < 1e-6 ? -Math.min(...r) : k0 * (k0 - 1) / k1; };
const sm = (x, y, k) => { const h = Math.max(k - Math.abs(x - y), 0) / k; return Math.min(x, y) - h * h * k * .25; };
const sub = (x, y, k) => -sm(-x, y, k);
const mir = p => [Math.abs(p[0]), p[1], p[2]];

/** Superfície por "surface nets", com blocos vazios pulados. */
function mesh(f, lo, hi, h) {
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / h) + 2), [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz).fill(1), K = 6, at = (i, j, k) => (k * ny + j) * nx + i, q = [0, 0, 0];
  for (let k = 0; k < nz; k += K) for (let j = 0; j < ny; j += K) for (let i = 0; i < nx; i += K) {
    q[0] = lo[0] + (i + K / 2) * h; q[1] = lo[1] + (j + K / 2) * h; q[2] = lo[2] + (k + K / 2) * h; const d = f(q); const big = Math.abs(d) > K * h * 1.35;
    for (let c = k; c < Math.min(nz, k + K); c++) for (let b = j; b < Math.min(ny, j + K); b++) for (let e = i; e < Math.min(nx, i + K); e++) { if (big) F[at(e, b, c)] = d; else { q[0] = lo[0] + e * h; q[1] = lo[1] + b * h; q[2] = lo[2] + c * h; F[at(e, b, c)] = f(q); } }
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), P = [], I = [], ed = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]], v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { let m = 0; for (let c = 0; c < 8; c++) { v[c] = F[at(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]; if (v[c] < 0) m |= 1 << c; } if (m === 0 || m === 255) continue; let x = 0, y = 0, z = 0, w = 0; for (const [s, t] of ed) if ((m >> s & 1) !== (m >> t & 1)) { const u = v[s] / (v[s] - v[t]); x += lerp(s & 1, t & 1, u); y += lerp(s >> 1 & 1, t >> 1 & 1, u); z += lerp(s >> 2, t >> 2, u); w++; } id[at(i, j, k)] = P.length / 3; P.push(lo[0] + (i + x / w) * h, lo[1] + (j + y / w) * h, lo[2] + (k + z / w) * h); }
  const quad = (A, C, D, E, fl) => { if (A < 0 || C < 0 || D < 0 || E < 0) return; fl ? I.push(A, C, D, A, D, E) : I.push(A, D, C, A, E, D); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const s = F[at(i, j, k)] < 0; if (s !== F[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], s); if (s !== F[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], s); if (s !== F[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], s); }
  const N = new Float32Array(P.length), e = h * .6; for (let k = 0; k < P.length; k += 3) { const x = P[k], y = P[k + 1], z = P[k + 2], gx = f([x + e, y, z]) - f([x - e, y, z]), gy = f([x, y + e, z]) - f([x, y - e, z]), gz = f([x, y, z + e]) - f([x, y, z - e]), l = Math.hypot(gx, gy, gz) || 1; N[k] = gx / l; N[k + 1] = gy / l; N[k + 2] = gz / l; }
  return { P, N, I };
}

/* ---- volumes do corpo ---- */
function shape(o) {
  const w = o.wide || 0, fem = o.fem ? 1 : 0;
  const torso = p => { const q = mir(p); let d = ell(p, [0, 1.285, -.012], [.150 + w * .5, .175, .104 + w * .5]); d = sm(d, cap(q, [0, 1.41, -.02], [.155 + w * .4, 1.398, -.014], .05 + w * .3), .09); d = sm(d, ell(p, [0, 1.10, -.002], [.122 - .010 * fem + w * .9, .15, .090 + w * .9]), .08); d = sm(d, ell(p, [0, .955, -.008], [.152 + .010 * fem + w * .5, .115, .112 + w * .5]), .08); if (fem) d = sm(d, ell(q, [.062, 1.275, .068], [.056, .058, .050]), .05); d = sm(d, cap(p, [0, 1.40, -.02], [0, 1.54, -.008], .054 + w * .25), .05); return d; };
  const [, s0, e0, w0] = armPts(1), [h0, k0, a0, t0] = legPts(1);
  const arm = (p, add = 0) => { const q = mir(p); return sm(cap(q, s0, e0, .050 + w * .4 + add, .040 + w * .25 + add), cap(q, e0, w0, .041 + w * .25 + add, .029 + w * .15 + add), .03); };
  const leg = (p, add = 0) => { const q = mir(p); return sm(cap(q, h0, k0, .082 + w * .4 + add, .054 + w * .2 + add), sm(cap(q, k0, a0, .052 + w * .2 + add, .036 + w * .1 + add), ell(q, [.1, .37, -.024], [.050 + add, .11, .050 + add]), .03), .04); };
  return { torso, arm, leg, s0, e0, w0, h0, k0, a0, t0 };
}
function hand(p) { // punho fechado em volta do cabo; eixo do cabo = Z
  const q = mir(p), [wx, wy, wz] = armPts(1)[3], u = [(q[0] - wx) * a - (q[1] - wy) * a, (q[0] - wx) * -a - (q[1] - wy) * a, q[2] - wz]; // u0: ao longo da mão, u1: palma, u2: polegar
  let d = ell(u, [.045, -.004, 0], [.052, .019, .040]); d = sm(d, cap(u, [-.02, 0, 0], [.02, 0, 0], .024, .023), .02);
  for (let k = 0; k < 4; k++) { const z = .030 - k * .0195, l = [.0, .004, .001, -.006][k], r = .0098 - k * .0005; const f1 = cap(u, [.082, -.002, z], [.108 + l, .016, z], r), f2 = cap(u, [.108 + l, .016, z], [.092 + l, .042, z * .95], r * .95), f3 = cap(u, [.092 + l, .042, z * .95], [.066, .040, z * .9], r * .88); d = sm(d, sm(f1, sm(f2, f3, .006), .006), .008); }
  d = sm(d, sm(cap(u, [.022, .006, .030], [.056, .026, .046], .0125, .0105), cap(u, [.056, .026, .046], [.084, .040, .030], .0105, .009), .006), .012); return d;
}
export const GRIP = { along: .088, palm: .022 }; // centro do cabo em relação ao punho
function headSdf(p, fem) {
  const q = mir(p); let d = ell(p, [0, 1.655, -.012], [.076, .098, .096]); d = sm(d, ell(p, [0, 1.585, .022], [.056 - .004 * fem, .062, .064]), .045); d = sm(d, ell(p, [0, 1.540, .058], [.022, .017, .022]), .03);
  d = sm(d, ell(q, [.045, 1.600, .054], [.022, .018, .022]), .03); d = sm(d, cap(q, [.012, 1.652, .080], [.044, 1.650, .066], .009, .008), .014); d = sub(d, ell(q, [.031, 1.630, .094], [.0185, .0125, .020]), .012);
  { const ex = q[0] - .031, ey = p[1] - 1.6295, ez = p[2] - .0715, R = Math.hypot(ex, ey, ez) - .0150, op = (.0050 + (ey < 0 ? -.0012 : 0)) * (1 - (ex / .0158) ** 2) - Math.abs(ey + .06 * ex); d = sm(d, Math.max(R, op * .9), .004); }
  d = sm(d, cap(p, [0, 1.645, .082], [0, 1.602, .102], .0065, .0105), .012); d = sm(d, ell(q, [.0095, 1.597, .092], [.0075, .0062, .009]), .007); d = sm(d, ell(p, [0, 1.574, .0815], [.0215, .0058, .011]), .006); d = sm(d, ell(p, [0, 1.5645, .080], [.0175, .0066, .011]), .005); d = sub(d, cap(q, [0, 1.5695, .0945], [.019, 1.5700, .084], .0014), .003);
  d = sm(d, ell(q, [.0765, 1.622, -.008], [.009, .029, .017]), .008); d = sm(d, cap(p, [0, 1.42, -.024], [0, 1.57, -.014], .052 - .006 * fem, .047 - .005 * fem), .025); return d;
}

const TYPE = { skin: 0, cloth: 1, leather: 2, metal: 3, straw: 4, eye: 5 };
class Builder {
  constructor(k = 1) { this.g = []; this.k = k; }
  sdf(f, lo, hi, h, bones, col, mat) { this.push(mesh(f, lo, hi, h * this.k), bones, col, mat); }
  push({ P, N, I }, bones, col, mat) {
    const n = P.length / 3, C = new Float32Array(n * 3), M = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), c = new THREE.Color(), p = [0, 0, 0], base = new THREE.Color(typeof col === 'number' ? col : 0xffffff);
    for (let k = 0; k < n; k++) { p[0] = P[k * 3]; p[1] = P[k * 3 + 1]; p[2] = P[k * 3 + 2]; c.copy(base); let m = mat; if (typeof col === 'function') { const r = col(p, c); if (r) m = r; } C[k * 3] = c.r; C[k * 3 + 1] = c.g; C[k * 3 + 2] = c.b; M[k * 3] = m[0]; M[k * 3 + 1] = m[1]; M[k * 3 + 2] = m[2];
      if (typeof bones === 'number') { si[k * 4] = bones; sw[k * 4] = 1; continue; }
      const L = bones.map(b => { const [d] = seg(p, SEGS[b][0], SEGS[b][1]); let w = 1 / Math.pow(d + .012, 5); if ((b >= 13 && b < 17) || (b >= 5 && b < 9)) w *= smooth(-.03, .03, p[0]); else if (b >= 17 || (b >= 9 && b < 13)) w *= smooth(.03, -.03, p[0]); return [b, w]; }).sort((x, y) => y[1] - x[1]).slice(0, 4); const s = L.reduce((x, y) => x + y[1], 0); L.forEach(([b, w], i) => { si[k * 4 + i] = b; sw[k * 4 + i] = w / s; }); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('aM', new THREE.BufferAttribute(M, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setIndex(I); this.g.push(g);
  }
  geo(g, bone, col, mat) { if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]); this.push({ P: g.attributes.position.array, N: g.attributes.normal.array, I: [...g.index.array] }, bone, col, mat); }
  build() { const g = mergeGeometries(this.g); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3); return g; }
}
const X = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
function star(r, t = .004, n = 8, k = .42) { const s = new THREE.Shape(); for (let i = 0; i < n * 2; i++) { const q = i / (n * 2) * 6.2832, R = i % 2 ? r * k : r; s[i ? 'lineTo' : 'moveTo'](Math.cos(q) * R, Math.sin(q) * R); } s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelSize: r * .08, bevelThickness: t * .6, bevelSegments: 1, steps: 1 }); }
const coin = (r, t = .004) => new THREE.CylinderGeometry(r, r * .96, t, 14).rotateX(Math.PI / 2);

/** Chapéu de couro com a aba dobrada em meia-lua, estrelas e moedas. */
function hatHalfMoon(b, c, rich) {
  const cy = 1.712, crown = new THREE.SphereGeometry(1, 28, 14, 0, 6.2832, 0, 1.62), p = crown.attributes.position; for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k); p.setXYZ(k, x * .092, y * .082 - .012 * Math.exp(-(x * x + z * z) * 9), z * .112 - .012); } crown.translate(0, cy, 0); crown.computeVertexNormals(); b.geo(crown, B.head, c, [.62, 0, TYPE.leather]);
  const brim = s => { // s=1 frente, -1 trás: leque erguido
    const P = [], I = [], nu = 110, nv = 34, T = .0045; for (let side = 0; side < 2; side++) for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu * 2 - 1, v = j / nv, an = u * 1.5, w = Math.cos(an); const x0 = Math.sin(an) * .098, z0 = (w * .118 - .012) * 1; const H = (s > 0 ? .150 : .118) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.4)), .55) + .006; const spread = 1 + v * 1.05 * Math.pow(Math.abs(u), .8); const lean = .020 + .045 * v * (1 - v * .55); P.push(x0 * spread * 1.12, cy - .008 + v * H - Math.pow(Math.abs(u), 6) * .012 * v, s * (Math.abs(z0) * (1 - .5 * v * Math.abs(u)) + lean * w + (side ? -T : T) * .5) - (s < 0 ? .024 : 0)); }
    const row = nu + 1, off = row * (nv + 1); for (let side = 0; side < 2; side++) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = side * off + j * row + i; (side === 0) === (s > 0) ? I.push(k, k + 1, k + row, k + row, k + 1, k + row + 1) : I.push(k, k + row, k + 1, k + row, k + row + 1, k + 1); } for (let i = 0; i < nu; i++) { const k = nv * row + i; s > 0 ? I.push(k, k + 1, k + off, k + off, k + 1, k + off + 1) : I.push(k, k + off, k + 1, k + off, k + off + 1, k + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g; };
  const paint = (q, col) => { col.set(c); const r = Math.hypot(q[0] / .2, (q[1] - cy) / .15); if (r > .80 && r < .86) col.set(0xd9b36a); else if (r > .9 && r < .94) col.set(0x8c2a1c); };
  b.geo(brim(1), B.head, paint, [.58, 0, TYPE.leather]); b.geo(brim(-1), B.head, paint, [.58, 0, TYPE.leather]);
  if (rich) { const M = [.28, 1, TYPE.metal]; b.geo(X(star(.030), 0, cy + .080, .152, -.16), B.head, 0xe9c777, M); for (const s of [-1, 1]) { b.geo(X(star(.021), .074 * s, cy + .066, .134, -.14, s * .42), B.head, 0xe2e0d4, M); b.geo(X(coin(.010), .114 * s, cy + .044, .108, -.1, s * .75), B.head, 0xe9c777, M); }
    for (let k = -6; k <= 6; k++) { const an = k * .2; b.geo(X(coin(.0088), Math.sin(an) * .108, cy + .012, Math.cos(an) * .134 - .012, -.12, an), B.head, k % 2 ? 0xe9c777 : 0xd8d5c8, M); } }
  for (const s of [-1, 1]) b.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[.085, 1.70, .015], [.082, 1.62, .028], [.058, 1.553, .040], [.0, 1.522, .062]].map(q => new THREE.Vector3(q[0] * s, q[1], q[2]))), 14, .0032, 5), B.head, 0x3a2114, [.7, 0, TYPE.leather]);
}
/** Chapéu de vaqueiro, de aba curta. */
function hatPlain(b, c) { const pr = [[0, .088], [.05, .088], [.082, .070], [.092, .030], [.094, 0], [.12, -.004], [.150, .004], [.166, .013], [.165, .009], [.148, -.001], [.12, -.009], [.090, -.008]].map(q => new THREE.Vector2(...q)); const g = new THREE.LatheGeometry(pr, 36), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const x = p.getX(k), z = p.getZ(k), r = Math.hypot(x, z); p.setXYZ(k, x, p.getY(k) + Math.max(0, r - .1) * (Math.abs(x) / r) * .35 - (r < .06 ? .012 : 0), z * 1.15 - .008); } g.translate(0, 1.708, 0); { const I = g.index.array; for (let k = 0; k < I.length; k += 3) { const t = I[k]; I[k] = I[k + 1]; I[k + 1] = t; } } g.computeVertexNormals(); b.geo(g, B.head, c, [.7, 0, TYPE.leather]); }

export function buildBody(o) {
  const b = new Builder(o.rich && o.fem ? 1.08 : 1.32), s = shape(o), fem = o.fem ? 1 : 0, TOR = [0, 1, 2, 3, 5, 6, 9, 10], n = (p, f, k = 0) => noise3(p[0] * f + k, p[1] * f + 3, p[2] * f + 7) - .5;
  const LE = [.72, 0, TYPE.leather], CL = [.92, 0, TYPE.cloth], MT = [.3, 1, TYPE.metal], skin = new THREE.Color(o.skin), hx = c => new THREE.Color(c);
  // cabeça
  b.sdf(p => headSdf(p, fem), [-.1, 1.44, -.13], [.1, 1.78, .13], o.mask ? .0046 : .0034, [2, 3, 4], (p, c) => {
    c.copy(skin); const x = Math.abs(p[0]), y = p[1], z = p[2]; c.multiplyScalar(.93 + .22 * n(p, 60)); const lip = Math.exp(-((x / .020) ** 2 + ((y - 1.5695) / .0085) ** 2) * 1.3) * (z > .07 ? 1 : 0); c.lerp(hx(fem ? 0x7a2f26 : 0x5a2f22), lip * .75); const ck = Math.exp(-(((x - .042) / .02) ** 2 + ((y - 1.595) / .017) ** 2)); c.lerp(hx(0x9a4a30), ck * .22);
    if (z > .05) { const br = Math.exp(-(((x - .033) / .020) ** 4 + ((y - 1.6520 + .13 * (x - .022) - 3.2 * Math.max(0, x - .036) ** 1.6) / .0042) ** 2)); c.lerp(hx(0x120a07), br * .92); const ey = Math.exp(-(((x - .031) / .0185) ** 4 + ((y - 1.6345) / .0065) ** 2)); c.lerp(hx(0x1a0d08), ey * .72); }
    if (!fem) { const bd = smooth(1.605, 1.575, y) * smooth(1.50, 1.535, y) * smooth(.0, .04, z); c.lerp(hx(0x16100c), bd * (.45 + .3 * (o.beard || 0))); const ms = Math.exp(-((x / .024) ** 4 + ((y - 1.584) / .006) ** 2)) * (z > .07); c.lerp(hx(0x0e0806), ms * .8); } if ((z < (fem ? .015 : -.002 + .6 * Math.max(0, y - 1.66)) || y > 1.70) && y > (fem ? 1.58 : 1.585) && !(x > .070 && y < 1.65)) c.lerp(hx(0x0b0706), .95); return [.52 + .1 * n(p, 90), 0, TYPE.skin]; }, LE);
  for (const q of [-1, 1]) { const g = new THREE.SphereGeometry(.0136, 28, 40); g.rotateX(Math.PI / 2); g.translate(q * .031, 1.6295, .0715); b.geo(g, B.head, (p, c) => { const d = Math.hypot(p[0] - q * .031, p[1] - 1.6295); c.set(d < .0027 ? 0x020101 : d < .0060 ? 0x3a1a0a : d < .0067 ? 0x140a06 : 0xb5a797); }, [.12, 0, TYPE.eye]); }
  // mãos
  for (const q of [1, -1]) { const w = armPts(q)[3], L = q > 0 ? 7 : 11; const lo = [Math.min(w[0] - .03, w[0] + q * .13 - .02), w[1] - .14, -.075], hi = [Math.max(w[0] + .03, w[0] + q * .13 + .02), w[1] + .05, .065]; b.sdf(p => p[0] * q < .3 ? 1 : hand(p), lo, hi, .0042, [L, L + 1], (p, c) => { c.copy(skin).multiplyScalar(.92 + .3 * n(p, 70)); if (o.gloves) c.set(0x2a1a10); return [o.gloves ? .75 : .55, 0, o.gloves ? 2 : 0]; }, LE); }
  // camisa com dobras
  const fold = p => .010 * n(p, 9) + .006 * Math.sin(p[1] * 46 + p[0] * 22 + n(p, 7) * 9) * smooth(1.25, 1.05, p[1]);
  const shirt = p => { const q = mir(p); let sl = s.arm(p, .013); const [de, t] = seg(q, s.s0, s.w0); sl -= .010 * Math.exp(-(((t - .52) / .12) ** 2)) + .0035 * Math.sin(t * 74 + n(p, 9) * 6) * smooth(.15, .4, t); void de; let d = sm(s.torso(p) - .014 - fold(p), sl, .035); d = Math.max(d, p[1] - 1.462 - .3 * p[2], .90 - p[1]); const along = (q[0] - s.w0[0]) * a - (q[1] - s.w0[1]) * a; return Math.max(d, along + .012); };
  const sc = hx(o.shirt); b.sdf(shirt, [-.62, .88, -.17 - (o.wide || 0)], [.62, 1.50, .17 + (o.wide || 0)], .0085, [0, 1, 2, 5, 6, 7, 9, 10, 11], (p, c) => { c.copy(sc).multiplyScalar(.86 + .35 * n(p, 11) + .15 * n(p, 40)); c.lerp(hx(0x5a3a22), clamp(n(p, 5) * 1.1) * .5); }, CL);
  // gibão / colete de couro
  if (o.vest) { const vc = hx(o.vest); b.sdf(p => { let d = Math.abs(s.torso(p) - .029 - fold(p) * .6) - .0078; d = Math.max(d, p[1] - 1.425, 1.0 - p[1] + .02 * Math.cos(p[0] * 9)); if (p[2] > 0) d = Math.max(d, .028 + Math.max(0, p[1] - 1.2) * .34 - Math.abs(p[0])); return Math.max(d, Math.abs(p[0]) - .176 - (o.wide || 0)); }, [-.24, .96, -.19 - (o.wide || 0)], [.24, 1.46, .19 + (o.wide || 0)], .0085, TOR, (p, c) => { c.copy(vc).multiplyScalar(.8 + .5 * n(p, 14)); const e = Math.abs(p[0]) - .028 - Math.max(0, p[1] - 1.2) * .34; if (p[2] > 0 && e < .013) c.multiplyScalar(1.5); }, LE); }
  // calça e perneiras
  const pants = p => { let d = s.leg(p, .018); d -= .006 * n(p, 13) + .004 * Math.sin(p[1] * 52 + p[2] * 26 + n(p, 8) * 7) * smooth(.75, .5, p[1]); d = sm(d, s.torso(p) - .016, .05); return Math.max(d, p[1] - 1.01, .30 - p[1]); };
  const pc = hx(o.pants); b.sdf(pants, [-.27, .27, -.19 - (o.wide || 0)], [.27, 1.04, .19 + (o.wide || 0)], .0088, [0, 13, 14, 17, 18], (p, c) => { c.copy(pc).multiplyScalar(.85 + .4 * n(p, 12)); c.lerp(hx(0x7a4c2a), smooth(.55, .3, p[1]) * .45); }, CL);
  const lc = hx(o.leather); b.sdf(p => { const w = .006 * Math.sin(p[1] * 95) * .35; let d = s.leg(p, .024 + .012 * smooth(.30, .47, p[1])) - w; return Math.max(d, p[1] - .455 - .03 * smooth(0, .06, p[2]), .085 - p[1]); }, [-.22, .06, -.14], [.22, .52, .14], .0085, [14, 15, 18, 19], (p, c) => { c.copy(lc).multiplyScalar(.75 + .5 * n(p, 15)); const k = p[1] * 15 % 1; if (Math.abs(p[0]) > .125 && k < .35) c.set(0xc9a05a).multiplyScalar(.7); }, LE);
  // alpercatas/botina
  b.sdf(p => { const q = mir(p); let d = sm(cap(q, [.1, .085, -.025], [.102, .045, -.045], .042, .036), cap(q, [.102, .052, -.01], [.110, .034, .130], .041, .034), .04); d = sm(d, ell(q, [.112, .028, .150], [.040, .028, .045]), .02); const sole = Math.max(Math.hypot((q[0] - .106) / .048, (q[2] - .048) / .148) * .048 - .048, Math.abs(p[1] - .007) - .008); return Math.min(Math.max(d, .012 - p[1], p[1] - .125), sole); }, [-.19, -.01, -.12], [.19, .15, .23], .0072, [15, 16, 19, 20], (p, c) => { c.copy(lc).multiplyScalar(p[1] < .016 ? .4 : .62 + .5 * n(p, 20)); if (p[1] > .03 && Math.abs((p[2] - .06) % .045) < .006) c.set(0xb98a48).multiplyScalar(.6); }, LE);
  // braçadeiras
  b.sdf(p => { const q = mir(p), al = (q[0] - s.w0[0]) * a - (q[1] - s.w0[1]) * a; return Math.max(s.arm(p, .017), al + .010, -al - .125 - .01); }, [-.6, .98, -.09], [.6, 1.2, .07], .0075, [7, 11], (p, c) => { c.copy(lc).multiplyScalar(.8 + .5 * n(p, 18)); const al = (Math.abs(p[0]) - s.w0[0]) * a - (p[1] - s.w0[1]) * a; if (Math.abs(al + .02) < .005 || Math.abs(al + .118) < .005) c.set(o.trim || 0xc9a05a); }, LE);
  // cinturão e correias cruzadas
  const belt = o.sash || o.leather; b.sdf(p => Math.max(Math.abs(s.torso(p) - .034 - .003 * n(p, 10)) - .006, Math.abs(p[1] - 1.005 - .012 * p[0]) - .032), [-.25, .95, -.2 - (o.wide || 0)], [.25, 1.06, .2 + (o.wide || 0)], .0078, [0, 1], (p, c) => { c.set(belt).multiplyScalar(.8 + .5 * n(p, 16)); if (Math.abs(Math.abs(p[1] - 1.005 - .012 * p[0]) - .025) < .004) c.set(o.trim || 0xc9a05a); }, LE);
  b.geo(X(new THREE.BoxGeometry(.055, .046, .010), 0, 1.005, .158 + (o.wide || 0) * 1.1, -.05), B.hips, 0xd9b36a, MT);
  const strap = (sg, w, y0, y1, th) => p => { const t = (p[1] - y0) / (y1 - y0), xc = lerp(-.125, .105, t) * sg * (p[2] > 0 ? 1 : 1); const nx = .23 / Math.hypot(.23, y1 - y0); return Math.max(Math.abs(s.torso(p) - th) - .0045, (Math.abs(p[0] - xc) * Math.sqrt(1 - nx * nx) - w), y0 - p[1] - .02, p[1] - 1.47); };
  const straps = o.straps ?? 2; for (let k = 0; k < straps; k++) { const sg = k ? -1 : 1; b.sdf(strap(sg, .024, 1.0, 1.44, .036 + k * .006), [-.24, .98, -.2 - (o.wide || 0)], [.24, 1.5, .2 + (o.wide || 0)], .0076, [0, 1, 2, 5, 9], (p, c) => { c.set(o.strap || 0x5a3018).multiplyScalar(.8 + .5 * n(p, 17)); if (o.rich) { const t = (p[1] - 1.0) / .44, xc = lerp(-.125, .105, t) * sg, e = Math.abs(p[0] - xc), z = (p[1] * 26 + 9) % 1; if (e > .017) c.set(0xe0b04a); else if (Math.abs(z - .5) + e * 26 < .42) c.set([0xb8321f, 0x2b6a6b, 0xe7d7b0][Math.floor(p[1] * 26) % 3]); } }, LE);
    // cartuchos na bandoleira da frente
    for (let i = 0; i < 15; i++) { const y = 1.06 + i * .0225, t = (y - 1) / .44, x = lerp(-.125, .105, t) * sg; let z = .2 + (o.wide || 0); for (let j = 0; j < 60 && s.torso([x, y, z]) > .046 + k * .006; j++) z -= .004; if (z < 0) continue; const g = new THREE.CylinderGeometry(.0052, .0062, .034, 8); g.rotateZ(-.55 * sg - Math.PI / 2 + 1.1 * sg); g.translate(x, y, z + .002); b.geo(g, y > 1.2 ? B.chest : B.spine, i % 5 ? 0xd2a24c : 0xb87333, [.28, 1, TYPE.metal]); } }
  // bornais bordados
  if (o.bags) for (const q of [-1, 1]) { b.sdf(p => { const x = [Math.abs(p[0] - .185 * q) - .036, Math.abs(p[1] - .925) - .075, Math.abs(p[2] + .015) - .085]; return Math.hypot(Math.max(x[0], 0), Math.max(x[1], 0), Math.max(x[2], 0)) + Math.min(Math.max(...x), 0) - .014 - .006 * n(p, 14); }, [.185 * q - .07, .82, -.13], [.185 * q + .07, 1.03, .10], .005, B.hips, (p, c) => { c.set(0x7d5a36).multiplyScalar(.85 + .4 * n(p, 13)); const u = p[2] + .015, v = p[1] - .925, r = Math.hypot(u, v); if ((p[0] - .185 * q) * q > .034) { const an = Math.atan2(v, u), f = .034 + .016 * Math.cos(an * 8); if (Math.abs(u) > .078 || Math.abs(v) > .070) c.set(0xc9964a); else if (r < .012) c.set(0xe7d7b0); else if (r < f) c.set(0xb8321f); else if (r < f + .007) c.set(0xe7d7b0); else if (Math.abs(Math.abs(u) - Math.abs(v)) < .006) c.set(0x2b6a6b); } }, CL); }
  // lenço no pescoço
  if (o.scarf) b.sdf(p => { const y = p[1] - 1.455 - .22 * Math.max(0, -p[2]) + .30 * Math.max(0, p[2]); const r = Math.hypot(p[0], (p[2] + .012) * .92); let d = Math.hypot(r - .066 - .010 * smooth(0, .1, p[2]), y * .8) - .021 - .008 * n(p, 22) - .003 * Math.sin(Math.atan2(p[0], p[2]) * 9 + y * 120); return sm(d, ell(p, [0, 1.405, .092], [.022, .024, .020]), .02); }, [-.13, 1.35, -.13], [.13, 1.54, .14], .006, [2, 3], (p, c) => { c.set(o.scarf).multiplyScalar(.75 + .5 * n(p, 30)); if (((p[0] * 55 + 90) % 1) < .22 && ((p[1] * 55 + 90) % 1) < .22) c.set(0xe9dcc0); }, CL);
  if (o.mask) b.sdf(p => { const d = headSdf(p, fem) - .0075 - .003 * n(p, 35); return Math.max(Math.abs(d) - .003, p[1] - 1.612 + .25 * Math.max(0, .06 - p[2]), 1.50 - p[1] - .4 * Math.max(0, p[2] - .02), .0 - p[2]); }, [-.1, 1.44, -.01], [.1, 1.63, .14], .0052, [3, 4], (p, c) => { c.set(o.mask).multiplyScalar(.75 + .6 * n(p, 28)); }, CL);
  if (o.hat === 'lua') hatHalfMoon(b, o.hatc || 0x6b3d20, o.rich); else hatPlain(b, o.hatc || 0x4a2f1c);
  // bainha na cintura, à esquerda
  { const g = new THREE.BoxGeometry(.016, .62, .052, 1, 12, 1); g.translate(0, -.31, 0); g.rotateX(.62); g.rotateZ(.10); g.translate(.205 + (o.wide || 0), 1.02, .02); b.geo(g, B.hips, (p, c) => { c.set(0x3a2012); if (p[1] > .985 || p[1] < .56) c.set(0xc9a05a); }, LE); }
  if (o.rich) for (const [x, y, z, B1] of [[.0, 1.405, .114, B.chest]]) b.geo(X(new THREE.TorusGeometry(.013, .0045, 8, 18), x, y, z), B1, 0xe9c777, MT);
  void rng; return b.build();
}

export const bodyMaterial = () => { const fade = { value: 0 }; const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide }), s => {
  s.uniforms.uFade = fade; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aM; varying vec3 vM; varying vec3 vR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvM=aM; vR=position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
    varying vec3 vM; varying vec3 vR; uniform float uFade;
    float tn(vec3 p){ vec3 w=vec3(.34); return texture2D(uNoise,p.zy).g*w.x+texture2D(uNoise,p.xz).g*w.y+texture2D(uNoise,p.xy).g*w.z; }
    float surf(vec3 p, float t){ if(t<.5) return tn(p*9.)*.35; if(t<1.5){ vec2 q=vec2(p.x+p.z,p.y+p.z*.3)*1500.; return (sin(q.x)*sin(q.y))*.10+tn(p*3.)*.8; } if(t<2.5) return tn(p*5.)*.55+tn(p*17.)*.22; return tn(p*4.)*.12; }`)
    .replace('#include <map_fragment>', `float T0=vM.z; if(uFade>0.){ float q=tn(vR*2.2)*1.2; if(q<uFade) discard; diffuseColor.rgb*=smoothstep(uFade,uFade+.25,q); }`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(vM.x+(T0>1.5?(tn(vR*7.)-.5)*.5:0.),.08,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vM.y;')
    .replace('#include <normal_fragment_maps>', `{ float e=.0011, k=1.-smoothstep(3.,14.,length(vFogD)); if(k>0.){ float h=surf(vR,T0); vec3 dx=dFdx(vR), dy=dFdy(vR); float hx=surf(vR+dx,T0)-h, hy=surf(vR+dy,T0)-h; vec3 px=dFdx(-vViewPosition)*1., py=dFdy(-vViewPosition)*1.; vec3 r1=cross(py,normal), r2=cross(normal,px); float det=dot(px,r1); vec3 gr=sign(det)*(hx*r1+hy*r2)*.0028*k; normal=normalize(abs(det)*normal-gr); } }`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
    { vec3 v=normalize(vFogD); float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.); float bk=pow(max(dot(v,SUN)*.5+.5,0.),2.); reflectedLight.directDiffuse += diffuseColor.rgb*vec3(2.6,1.6,.8)*rim*bk*(T0<1.5?1.1:.5)*cloudSh((cameraPosition+vFogD).xz); if(T0<.5) reflectedLight.directDiffuse += diffuseColor.rgb*vec3(.5,.13,.05)*.35; }
    if(uFade>0.){ float q=tn(vR*2.2)*1.2; totalEmissiveRadiance += vec3(5.,1.5,.3)*(1.-smoothstep(uFade,uFade+.05,q)); }`);
  }, 'body'); mat.fade = fade; return mat; };

/** Armas: lâmina com fio, espiga e cabo; eixo +Y é a ponta, origem na mão. */
export function weapon(kind) {
  const b = new Builder(), M = [.17, 1, TYPE.metal], L = kind === 'lanca' ? .34 : kind === 'bruto' ? .80 : kind === 'capitao' ? .92 : .80, W = kind === 'bruto' ? .042 : .024, y0 = kind === 'lanca' ? 1.02 : .10;
  const P = [], I = [], n = 26; for (let k = 0; k <= n; k++) { const t = k / n, y = y0 + L * t, cv = kind === 'lanca' ? 0 : .055 * t * t, belly = kind === 'lanca' ? Math.sin(Math.min(1, t * 1.6 + .25) * Math.PI) ** .7 * (1 - t * .5) + .15 : 1 + .28 * Math.sin(t * 2.6), tip = t > .86 ? Math.sqrt(Math.max(0, 1 - ((t - .86) / .14) ** 2)) : 1, w = W * belly * tip, th = .0042 * (1 - t * .55); P.push(0, y, -w * .75 - cv, th, y, -w * .3 - cv, 0, y, w - cv, -th, y, -w * .3 - cv); if (k) for (let i = 0; i < 4; i++) { const A = (k - 1) * 4 + i, C = (k - 1) * 4 + (i + 1) % 4; I.push(A, A + 4, C, C, A + 4, C + 4); } }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g = g.toNonIndexed(); g.computeVertexNormals(); b.geo(g, 0, (p, c) => { c.set(p[2] > W * .55 ? 0xf4f2ee : 0xa9abb0); }, M);
  if (kind === 'lanca') { b.geo(new THREE.CylinderGeometry(.0125, .0145, 1.95, 10, 8).translate(0, .08, 0), 0, 0x5b3a20, [.7, 0, 2]); b.geo(new THREE.CylinderGeometry(.017, .015, .09, 10).translate(0, 1.02, 0), 0, 0xc9a05a, [.3, 1, 3]); }
  else { b.geo(new THREE.CylinderGeometry(.0125, .0145, .20, 12, 10).translate(0, -.005, 0), 0, (p, c) => { c.set((p[1] * 60 + 20) % 1 < .5 ? 0x2a160c : 0xd6c6a4); }, [.5, 0, 2]); b.geo(new THREE.SphereGeometry(.021, 14, 10).scale(1, .8, 1).translate(0, -.112, 0), 0, 0xd9b36a, [.25, 1, 3]); const q = new THREE.CatmullRomCurve3([[0, .122, -.062], [0, .100, -.040], [0, .095, 0], [0, .092, .040], [0, .070, .062]].map(v => new THREE.Vector3(...v))); b.geo(new THREE.TubeGeometry(q, 20, .0072, 8), 0, 0xd9b36a, [.25, 1, 3]); b.geo(new THREE.CylinderGeometry(.020, .018, .014, 14).translate(0, .095, 0), 0, 0xd9b36a, [.25, 1, 3]); }
  const o = b.build(); o.deleteAttribute('skinIndex'); o.deleteAttribute('skinWeight'); return { geo: o, tip: y0 + L, base: y0 + (kind === 'lanca' ? 0 : .08) };
}
export const LOOKS = {
  heroi: { fem: true, rich: true, bags: true, hat: 'lua', skin: 0x8a5233, shirt: 0x8f7a56, vest: 0x5a3019, pants: 0x4c4a3a, leather: 0x5e3820, sash: 0x7e2016, trim: 0xe0b04a, scarf: 0xa3221a, hatc: 0x7a4726 },
  facao: { skin: 0x7a4a30, shirt: 0x6d6a5c, vest: 0x33241a, pants: 0x3d3a34, leather: 0x3a271a, mask: 0x3f4a4a, straps: 1, hatc: 0x3c281a, trim: 0x6d563a },
  lanca: { skin: 0x6b3f29, shirt: 0x7b5a3c, pants: 0x45392b, leather: 0x4a3120, mask: 0x7a5a2c, straps: 1, hatc: 0x5a4028, trim: 0x6d563a },
  bruto: { wide: .045, skin: 0x7d4a31, shirt: 0x4c3a30, vest: 0x241812, pants: 0x2f2a26, leather: 0x2c1c12, straps: 2, hatc: 0x2a1b12, beard: 1, gloves: true, trim: 0x7a6040 },
  capitao: { wide: .012, skin: 0x8a5a40, shirt: 0x3a3c33, vest: 0x1c1512, pants: 0x32342c, leather: 0x1e1410, sash: 0x5a4a1e, scarf: 0x1b1b1e, straps: 2, rich: true, hatc: 0x1d1511, beard: 1, gloves: true, trim: 0xbfa050 },
};
