// P002.3 — Rue détaillée : asphalte, trottoirs, bordures, pelouses, gravier, haies et voitures.
// Tout est généré dans la visite (textures dessinées pixel par pixel, géométries procédurales) :
// aucun fichier du projet, aucune photo n'est modifié. Inspiré de Vue_basilique_terrasse3 et
// Terrasse_vide_1 : asphalte gris clair usé, traces de pneus, voitures garées des deux côtés.
import * as THREE from 'three';
import { precalculee, noter } from './rue_precalculee.js';   // V001.6
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

function alea(graine) {                // mulberry32, reproductible
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Bruit de valeur 2D raccordable : gx × gy cellules sur l'image entière (répétable sur les deux axes).
function bruitValeur(w, h, gx, gy, rnd) {
  const g = new Float32Array(gx * gy); for (let i = 0; i < g.length; i++) g[i] = rnd();
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = y / h * gy, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty);
    const y0 = (iy % gy) * gx, y1 = ((iy + 1) % gy) * gx;
    for (let x = 0; x < w; x++) {
      const fx = x / w * gx, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx);
      const x0 = ix % gx, x1 = (ix + 1) % gx;
      const a = g[y0 + x0] + (g[y0 + x1] - g[y0 + x0]) * sx;
      const b = g[y1 + x0] + (g[y1 + x1] - g[y1 + x0]) * sx;
      out[y * w + x] = a + (b - a) * sy;
    }
  }
  return out;
}
// somme d'octaves (valeurs centrées sur 0, amplitude ≈ 1)
function fbm(w, h, gx, gy, octaves, rnd) {
  const out = new Float32Array(w * h); let amp = 1, tot = 0;
  for (let o = 0; o < octaves; o++) {
    const n = bruitValeur(w, h, gx << o, gy << o, rnd);
    for (let i = 0; i < out.length; i++) out[i] += (n[i] - 0.5) * amp;
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

function enTexture(canvas, aniso = 8) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

// Grain fin appliqué à toute l'image (rend aussi les marquages « usés »).
function grain(ctx, w, h, force, rnd) {
  const im = ctx.getImageData(0, 0, w, h), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (rnd() - 0.5) * force;
    d[i] += v; d[i + 1] += v; d[i + 2] += v;
  }
  ctx.putImageData(im, 0, 0);
}

// ------------------------------------------------------------------ asphalte
// 2048 × 512 px = 32 m le long de la rue × 8,2 m (largeur de la chaussée, stationnement compris).
export const ASPHALTE_LONGUEUR = 32;
export function textureAsphalte() {
  { const p = precalculee('asphalte'); if (p) return enTexture(p, 16); }   // V001.6 : image précalculée (téléphone)
  const W = 2048, H = 512, LARG = 8.2, pxU = W / ASPHALTE_LONGUEUR, pxV = H / LARG;
  const rnd = alea(4211);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  // 1. fond : gris clair usé, plaques de teinte à grande échelle, granulats clairs et sombres
  const plaques = fbm(W, H, 8, 2, 4, rnd);
  const im = x.createImageData(W, H), d = im.data;
  for (let py = 0; py < H; py++) {
    const v = py / pxV;
    const stationnement = v < 2.2 || v > LARG - 2.2;
    const dLane = Math.abs(v - LARG / 2);
    // traces de pneus : bandes un peu plus sombres et plus lisses dans la voie de circulation
    const trace = Math.exp(-Math.pow((dLane - 0.82) / 0.28, 2)) * 0.07;
    for (let px = 0; px < W; px++) {
      const i = py * W + px;
      let g = 118 + plaques[i] * 26 - trace * 255 * 0.55 + (stationnement ? -4 : 0);
      const r = rnd();
      if (r < 0.020) g += 30 + rnd() * 35;          // granulats clairs
      else if (r < 0.045) g -= 22 + rnd() * 22;     // granulats sombres
      const k = i * 4;
      d[k] = g * 0.985; d[k + 1] = g; d[k + 2] = g * 1.02; d[k + 3] = 255;
    }
  }
  x.putImageData(im, 0, 0);
  const U = u => u * pxU, V = v => v * pxV;
  // 2. rapiéçages : asphalte plus récent, plus sombre, bords nets et joint de bitume
  for (let i = 0; i < 4; i++) {
    const u = rnd() * 30, v = 2.4 + rnd() * 3, l = 1.2 + rnd() * 3.5, h = 0.8 + rnd() * 1.6;
    x.fillStyle = `rgba(60,62,65,${0.10 + rnd() * 0.10})`; x.fillRect(U(u), V(v), U(l), V(h));
    x.strokeStyle = 'rgba(35,35,37,0.30)'; x.lineWidth = 2; x.strokeRect(U(u), V(v), U(l), V(h));
  }
  // tranchée longue rebouchée (réseau), le long du stationnement
  x.fillStyle = 'rgba(70,72,74,0.18)'; x.fillRect(U(3), V(1.7), U(17), V(0.55));
  x.strokeStyle = 'rgba(32,32,34,0.28)'; x.lineWidth = 2; x.strokeRect(U(3), V(1.7), U(17), V(0.55));
  // 3. fissures colmatées : lignes sinueuses de bitume sombre et brillant
  for (let i = 0; i < 12; i++) {
    let u = rnd() * 32, v = rnd() * LARG; const pas = 40 + rnd() * 90; let ang = rnd() * Math.PI * 2;
    x.strokeStyle = `rgba(30,30,32,${0.22 + rnd() * 0.25})`; x.lineWidth = 1.2 + rnd() * 1.6;
    x.beginPath(); x.moveTo(U(u), V(v));
    for (let k = 0; k < pas; k++) { ang += (rnd() - 0.5) * 0.5; u += Math.cos(ang) * 0.03; v += Math.sin(ang) * 0.03; x.lineTo(U(u), V(v)); }
    x.stroke();
  }
  // 4. taches d'huile sous les voitures garées
  for (const vc of [1.1, LARG - 1.1]) for (let u = 1.5; u < 32; u += 5.4 + rnd() * 0.8) {
    for (let k = 0; k < 3; k++) {
      const cx = U(u + (rnd() - 0.5) * 1.4), cy = V(vc + (rnd() - 0.5) * 0.6), r = 6 + rnd() * 16;
      const gr = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      gr.addColorStop(0, `rgba(30,30,32,${0.10 + rnd() * 0.14})`); gr.addColorStop(1, 'rgba(30,30,32,0)');
      x.fillStyle = gr; x.beginPath(); x.ellipse(cx, cy, r * 1.4, r, rnd() * 3, 0, Math.PI * 2); x.fill();
    }
  }
  // 5. caniveaux : bande de béton à joints le long des deux bordures, avec grilles d'égout
  for (const [v0, v1] of [[0, 0.32], [LARG - 0.32, LARG]]) {
    x.fillStyle = 'rgba(150,150,146,0.85)'; x.fillRect(0, V(v0), W, V(v1 - v0));
    for (let u = 0; u < 32; u += 1) { x.fillStyle = 'rgba(60,60,60,0.5)'; x.fillRect(U(u), V(v0), 2, V(v1 - v0)); }
    x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, v0 === 0 ? V(v1) - 2 : V(v0), W, 2);
  }
  for (const [u, v0] of [[7.5, 0.02], [23.5, LARG - 0.3]]) {          // grilles d'avaloir
    x.fillStyle = '#2b2b2c'; x.fillRect(U(u), V(v0), U(0.5), V(0.28));
    x.fillStyle = '#4a4a4a'; for (let k = 1; k < 8; k++) x.fillRect(U(u) + k * U(0.5) / 8, V(v0) + 2, 2, V(0.28) - 4);
  }
  // 6. plaques : bouche d'égout ronde dans la voie, regard carré dans le stationnement
  { const cx = U(14), cy = V(4.6), r = V(0.33);
    x.fillStyle = '#3c3d3f'; x.beginPath(); x.arc(cx, cy, r + 4, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#58595b'; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(30,30,30,0.6)'; x.lineWidth = 2;
    for (let k = -3; k <= 3; k++) { x.beginPath(); x.moveTo(cx - r * 0.8, cy + k * r / 4); x.lineTo(cx + r * 0.8, cy + k * r / 4); x.stroke(); } }
  x.fillStyle = '#4b4c4e'; x.fillRect(U(27), V(6.6), U(0.6), V(0.6));
  x.strokeStyle = '#2a2a2b'; x.lineWidth = 3; x.strokeRect(U(27), V(6.6), U(0.6), V(0.6));
  // 7. marquages blancs usés : limite du stationnement (continue) et flèche de sens unique
  x.fillStyle = 'rgba(232,232,226,0.78)';
  for (const v of [2.2, LARG - 2.2]) x.fillRect(0, V(v) - 3, W, 6);
  { const u = 20, v = LARG / 2;
    x.beginPath(); x.moveTo(U(u), V(v) - 6); x.lineTo(U(u + 3.2), V(v) - 6); x.lineTo(U(u + 3.2), V(v) - 22);
    x.lineTo(U(u + 4.4), V(v)); x.lineTo(U(u + 3.2), V(v) + 22); x.lineTo(U(u + 3.2), V(v) + 6); x.lineTo(U(u), V(v) + 6); x.closePath(); x.fill(); }
  // 8. usure : effacement irrégulier de la peinture et grain général
  { const usure = fbm(W, H, 32, 8, 3, rnd), im2 = x.getImageData(0, 0, W, H), d2 = im2.data;
    for (let i = 0, p = 0; i < d2.length; i += 4, p++) {
      const lum = d2[i + 1];
      if (lum > 175) {                       // peinture : on la ternit par endroits
        const k = THREE.MathUtils.clamp(0.55 + usure[p] * 1.6, 0.15, 1);
        const base = 116;
        d2[i] = base + (d2[i] - base) * k; d2[i + 1] = base + (d2[i + 1] - base) * k; d2[i + 2] = base + (d2[i + 2] - base) * k;
      }
    }
    x.putImageData(im2, 0, 0); }
  grain(x, W, H, 14, rnd);
  return enTexture(noter('asphalte', c), 16);
}

// ------------------------------------------------------------------ trottoir (dalles de 30 cm)
// 1024 × 1024 px = 3 m × 3 m.
export function textureTrottoir() {
  { const p = precalculee('trottoir'); if (p) return enTexture(p, 8); }   // V001.6 : image précalculée (téléphone)
  const W = 1024, rnd = alea(77), n = 10, t = W / n;
  const c = document.createElement('canvas'); c.width = c.height = W;
  const x = c.getContext('2d');
  const sal = fbm(W, W, 4, 4, 4, rnd);
  const im = x.createImageData(W, W), d = im.data;
  const teinteDalle = []; for (let i = 0; i < n * n; i++) teinteDalle.push((rnd() - 0.5) * 8);
  for (let py = 0; py < W; py++) for (let px = 0; px < W; px++) {
    const i = py * W + px, k = i * 4;
    const tx = Math.floor(px / t), ty = Math.floor(py / t);
    const lx = px - tx * t, ly = py - ty * t;
    const joint = lx < 2 || ly < 2 || lx > t - 2 || ly > t - 2;
    let g = 172 + teinteDalle[ty * n + tx] + sal[i] * 30 + (rnd() - 0.5) * 12;
    if (rnd() < 0.03) g -= 18;
    if (joint) g = 138 + rnd() * 14;
    d[k] = g; d[k + 1] = g * 0.99; d[k + 2] = g * 0.965; d[k + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  // taches, chewing-gums, dalles fendues
  for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(60,58,55,${0.15 + rnd() * 0.3})`; x.beginPath(); x.arc(rnd() * W, rnd() * W, 2 + rnd() * 4, 0, 7); x.fill(); }
  for (let i = 0; i < 5; i++) {
    const tx = Math.floor(rnd() * n), ty = Math.floor(rnd() * n);
    x.strokeStyle = 'rgba(70,68,64,0.6)'; x.lineWidth = 1.5; x.beginPath();
    x.moveTo(tx * t + rnd() * t, ty * t); x.lineTo(tx * t + rnd() * t, ty * t + t * 0.5); x.lineTo(tx * t + rnd() * t, ty * t + t); x.stroke();
  }
  return enTexture(noter('trottoir', c), 8);
}

// ------------------------------------------------------------------ bordure en pierre bleue / granit
// 512 × 128 px = 2 m de long × 0,5 m (dessus et face vue).
export function textureBordure() {
  { const p = precalculee('bordure'); if (p) return enTexture(p, 8); }   // V001.6 : image précalculée (téléphone)
  const W = 512, H = 128, rnd = alea(91);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const im = x.createImageData(W, H), d = im.data, sal = fbm(W, H, 8, 2, 3, rnd);
  for (let i = 0; i < W * H; i++) {
    let g = 150 + sal[i] * 28 + (rnd() - 0.5) * 34;
    if (rnd() < 0.05) g += 30;
    d[i * 4] = g * 0.97; d[i * 4 + 1] = g; d[i * 4 + 2] = g * 1.03; d[i * 4 + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  x.fillStyle = 'rgba(50,50,52,0.7)'; for (const u of [0, 256]) x.fillRect(u, 0, 3, H);   // joints tous les 1 m
  return enTexture(noter('bordure', c), 8);
}

// ------------------------------------------------------------------ gazon
// 1024 × 1024 px = 4 m × 4 m : fond nuancé + ~110 000 brins dessinés, trèfle, pâquerettes.
export function textureGazon() {
  { const p = precalculee('gazon'); if (p) return enTexture(p, 8); }   // V001.6 : image précalculée (téléphone)
  const W = 1024, rnd = alea(2024);
  const c = document.createElement('canvas'); c.width = c.height = W;
  const x = c.getContext('2d');
  const n1 = fbm(W, W, 4, 4, 4, rnd), n2 = fbm(W, W, 16, 16, 2, rnd);
  const im = x.createImageData(W, W), d = im.data;
  for (let i = 0; i < W * W; i++) {
    const k = 0.78 + n1[i] * 0.5 + n2[i] * 0.2, sec = Math.max(0, n1[i] - 0.18) * 1.6;   // zones plus sèches
    d[i * 4] = (52 + sec * 60) * k; d[i * 4 + 1] = (80 + sec * 30) * k; d[i * 4 + 2] = (30 + sec * 8) * k; d[i * 4 + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const verts = ['#3f6224', '#4d7429', '#5c8530', '#6c9338', '#7fa244', '#8fae4f', '#a3b25c', '#56772c', '#344f1d'];
  x.lineCap = 'round';
  for (let i = 0; i < 110000; i++) {
    const px = rnd() * W, py = rnd() * W, l = 3 + rnd() * 7, a = rnd() * Math.PI * 2;
    x.strokeStyle = verts[Math.floor(rnd() * verts.length)]; x.globalAlpha = 0.55 + rnd() * 0.45; x.lineWidth = 0.8 + rnd() * 1.2;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
  }
  x.globalAlpha = 1;
  for (let i = 0; i < 260; i++) {                                     // touffes de trèfle
    const cx = rnd() * W, cy = rnd() * W;
    for (let k = 0; k < 6; k++) { x.fillStyle = rnd() < 0.5 ? '#4f7f2e' : '#5f8f36'; x.beginPath(); x.arc(cx + (rnd() - 0.5) * 14, cy + (rnd() - 0.5) * 14, 2.4, 0, 7); x.fill(); }
  }
  for (let i = 0; i < 140; i++) {                                     // pâquerettes et quelques boutons d'or
    const cx = rnd() * W, cy = rnd() * W, jaune = rnd() < 0.25;
    x.fillStyle = jaune ? '#e6c83a' : '#f4f2ea'; x.beginPath(); x.arc(cx, cy, jaune ? 1.6 : 2.0, 0, 7); x.fill();
    if (!jaune) { x.fillStyle = '#e8c640'; x.beginPath(); x.arc(cx, cy, 0.8, 0, 7); x.fill(); }
  }
  grain(x, W, W, 10, rnd);
  return enTexture(noter('gazon', c), 8);
}

// ------------------------------------------------------------------ chemin stabilisé (gravier)
// 1024 × 1024 px = 3 m × 3 m.
export function textureGravier() {
  { const p = precalculee('gravier'); if (p) return enTexture(p, 8); }   // V001.6 : image précalculée (téléphone)
  const W = 1024, rnd = alea(555);
  const c = document.createElement('canvas'); c.width = c.height = W;
  const x = c.getContext('2d');
  const n1 = fbm(W, W, 4, 4, 4, rnd), im = x.createImageData(W, W), d = im.data;
  for (let i = 0; i < W * W; i++) {
    const k = 1 + n1[i] * 0.22;
    d[i * 4] = 178 * k; d[i * 4 + 1] = 160 * k; d[i * 4 + 2] = 128 * k; d[i * 4 + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  for (let i = 0; i < 26000; i++) {
    const px = rnd() * W, py = rnd() * W, r = 1 + rnd() * 3.2, v = rnd();
    x.fillStyle = v < 0.33 ? '#8f7f66' : v < 0.66 ? '#cdbb98' : '#e2d6bd';
    x.beginPath(); x.ellipse(px, py, r, r * (0.6 + rnd() * 0.4), rnd() * 3, 0, 7); x.fill();
    x.fillStyle = 'rgba(0,0,0,0.18)'; x.beginPath(); x.ellipse(px + 0.8, py + 0.9, r, r * 0.6, 0, 0, 7); x.fill();
  }
  grain(x, W, W, 12, rnd);
  return enTexture(noter('gravier', c), 8);
}

// ------------------------------------------------------------------ variation des sols (shader)
// Assombrit / éclaircit doucement les sols à grande échelle (taches de 10 à 40 m) pour casser la
// répétition des textures ; « double » mélange une seconde lecture de la texture à une autre échelle.
const GLSL_VB = /* glsl */`
varying vec3 vPosSol;
float hs(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vbs(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hs(i), hs(i + vec3(1,0,0)), f.x), mix(hs(i + vec3(0,1,0)), hs(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hs(i + vec3(0,0,1)), hs(i + vec3(1,0,1)), f.x), mix(hs(i + vec3(0,1,1)), hs(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;
export function variationSol(mat, { force = 0.12, double = false, fin = 0, cle = 'sol' } = {}) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPosSol;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPosSol = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_VB)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${double ? `vec4 t2 = texture2D(map, vMapUv * 0.37 + vec2(0.29, 0.63));
        diffuseColor.rgb = diffuse * mix(sampledDiffuseColor.rgb, t2.rgb, 0.42);` : ''}
        float macro = (vbs(vPosSol * 0.045) - 0.5) * 1.0 + (vbs(vPosSol * 0.17) - 0.5) * 0.5 + (vbs(vPosSol * 0.6) - 0.5) * ${fin.toFixed(3)};
        diffuseColor.rgb *= 1.0 + macro * ${force.toFixed(3)};`);
  };
  mat.customProgramCacheKey = () => 'variationSol-' + cle + force + double + fin;
  mat.needsUpdate = true;
  return mat;
}

// ------------------------------------------------------------------ voitures détaillées
// Ombrage précalculé dans les couleurs de sommets (même principe que le reste de l'extérieur).
const SOLEIL = new THREE.Vector3(-0.35, 0.80, 0.50).normalize();
function ombrer(geo, hex, amb = 0.58, dif = 0.5, lisse = 0) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv'); g.deleteAttribute('uv1');
  if (lisse > 0) { g.deleteAttribute('normal'); g = toCreasedNormals(g, lisse); }   // surfaces galbées : ombrage continu
  else g.computeVertexNormals();
  const c = new THREE.Color(hex), n = g.attributes.normal, p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    let k = amb + dif * Math.max(0, nx * SOLEIL.x + ny * SOLEIL.y + nz * SOLEIL.z) + 0.10 * ny;
    if (ny < -0.5) k *= 0.45;                       // dessous : dans l'ombre
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const boiteC = (cx, cy, cz, lx, ly, lz) => new THREE.BoxGeometry(lx, ly, lz).translate(cx, cy, cz);

// Modèles : L longueur, W largeur, H hauteur, g garde au sol, rw rayon de roue, capot : hauteur avant,
// ceinture : bas des vitres, av : distance avant → pied de pare-brise, pb : course du pare-brise,
// toit : longueur du toit, arr : type d'arrière (hayon, coffre, break, fourgon).
const MODELES = [
  { nom: 'citadine',  L: 3.65, W: 1.66, H: 1.50, g: 0.15, rw: 0.29, capot: 0.80, ceinture: 0.96, av: 0.95, pb: 0.62, toit: 1.25, arr: 'hayon',   poids: 0.22 },
  { nom: 'compacte',  L: 4.20, W: 1.79, H: 1.46, g: 0.15, rw: 0.31, capot: 0.80, ceinture: 0.97, av: 1.20, pb: 0.72, toit: 1.40, arr: 'hayon',   poids: 0.30 },
  { nom: 'berline',   L: 4.75, W: 1.83, H: 1.44, g: 0.15, rw: 0.32, capot: 0.78, ceinture: 0.95, av: 1.30, pb: 0.78, toit: 1.30, arr: 'coffre',  poids: 0.18 },
  { nom: 'break-suv', L: 4.55, W: 1.86, H: 1.68, g: 0.20, rw: 0.36, capot: 0.98, ceinture: 1.10, av: 1.15, pb: 0.66, toit: 1.95, arr: 'break',   poids: 0.20 },
  { nom: 'fourgon',   L: 5.00, W: 1.98, H: 2.05, g: 0.20, rw: 0.34, capot: 1.02, ceinture: 1.10, av: 0.75, pb: 0.55, toit: 3.55, arr: 'fourgon', poids: 0.10 },
];

function modeleVoiture(M, lod = 0) {            // lod 0 : proche, détaillé ; lod 1 : lointain, allégé
  const { L, W, H, g, rw, capot, ceinture, av, pb, toit } = M;
  const xf = L / 2, xr = -L / 2, ra = rw + 0.06, hw0 = W / 2;
  const xRoueAv = xf - Math.max(0.75, L * 0.19), xRoueAr = xr + Math.max(0.62, L * 0.17);
  const xPb = xf - av, xToitAv = xPb - pb, xToitAr = xToitAv - toit;
  const fourgon = M.arr === 'fourgon';
  const xArr = M.arr === 'coffre' ? xToitAr - 0.55 : Math.max(xr + 0.1, xToitAr - 0.12);   // base de la lunette arrière
  const cl = (v, a, b) => Math.min(b, Math.max(a, v));
  // --- profil latéral : dessous (passages de roue, arrondis) et dessus (nez, capot, ceinture, arrière)
  const yBas = x => {
    for (const xw of [xRoueAv, xRoueAr]) if (Math.abs(x - xw) < ra) return Math.max(g, rw + Math.sqrt(ra * ra - (x - xw) ** 2) * 0.98);
    const e = Math.max((x - (xf - 0.14)) / 0.14, ((xr + 0.14) - x) / 0.14);
    return e > 0 ? g + 0.16 * (1 - Math.sqrt(Math.max(0, 1 - e * e))) : g;
  };
  const yHaut = x => {
    if (x > xf - 0.24) { const u = (x - (xf - 0.24)) / 0.24; return capot - 0.08 + 0.09 * Math.sqrt(Math.max(0, 1 - u * u)); }
    if (x > xPb) { const t = (xf - 0.24 - x) / (xf - 0.24 - xPb); return capot + 0.01 + (ceinture - capot - 0.01) * t + 0.05 * t * (1 - t); }
    if (fourgon) {
      if (x > xToitAv) { const t = (xPb - x) / (xPb - xToitAv); return ceinture + (H - ceinture) * Math.sin(t * Math.PI / 2) ** 0.8; }
      const e = ((xr + 0.08) - x) / 0.08; return e > 0 ? H - 0.08 * (1 - Math.sqrt(Math.max(0, 1 - e * e))) : H;
    }
    if (M.arr === 'coffre') {
      if (x > xArr) return ceinture + 0.02 * (xPb - x) / (xPb - xArr);
      const e = ((xr + 0.16) - x) / 0.16;
      return e > 0 ? ceinture + 0.03 - 0.17 * (1 - Math.sqrt(Math.max(0, 1 - e * e))) : ceinture + 0.02 + 0.01 * (xArr - x) / (xArr - xr);
    }
    const e = ((xr + 0.12) - x) / 0.12;
    return e > 0 ? ceinture - 0.11 * (1 - Math.sqrt(Math.max(0, 1 - e * e))) : ceinture;
  };
  // --- vue en plan : rétrécissement et arrondi des angles avant / arrière
  const bout = x => cl((Math.abs(x) - (L / 2 - 0.55)) / 0.55, 0, 1);
  const demiLargeur = x => hw0 * (1 - 0.075 * bout(x) ** 2);
  const recul = (x, z) => -Math.sign(x) * 0.13 * Math.pow(Math.abs(z) / hw0, 4) * bout(x) ** 2;
  // --- coque « lissée » : stations en long, section arrondie (bas rentré, flanc bombé, épaule, toit bombé)
  const NS = lod ? 12 : 32, sections = [];
  for (let i = 0; i <= NS; i++) {
    const t = -1 + 2 * i / NS;
    sections.push(L / 2 * (0.6 * t + 0.4 * Math.sin(t * Math.PI / 2)));
  }
  const profil = (yb, yt, hw) => {
    const h = yt - yb, bombe = 0.03;
    return [[0, yt + bombe], [hw * 0.42, yt + bombe * 0.78], [hw * 0.86, yt], [hw * 0.95, yt - Math.min(0.035, h * 0.08)],
            [hw * 0.988, yt - Math.min(0.11, h * 0.22)], [hw, yb + h * 0.6], [hw, yb + h * 0.34],
            [hw * 0.982, yb + Math.min(0.06, h * 0.12)], [hw * 0.9, yb], [0, yb]];
  };
  const pos = [], idx = [];
  let nAnneau = 0;
  for (const x of sections) {
    const pts = profil(yBas(x), yHaut(x), demiLargeur(x));
    const anneau = [...pts.map(([z, y]) => [z, y]), ...pts.slice(1, -1).reverse().map(([z, y]) => [-z, y])];
    nAnneau = anneau.length;
    for (const [z, y] of anneau) pos.push(x + recul(x, z), y, z);
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < nAnneau; j++) {
    const a = i * nAnneau + j, b = i * nAnneau + (j + 1) % nAnneau, c = a + nAnneau, d = b + nAnneau;
    idx.push(a, b, c, b, d, c);
  }
  for (const i of [0, NS]) {            // fermeture avant / arrière (éventail)
    const base = i * nAnneau; let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < nAnneau; j++) { cx += pos[(base + j) * 3]; cy += pos[(base + j) * 3 + 1]; cz += pos[(base + j) * 3 + 2]; }
    const ci = pos.length / 3; pos.push(cx / nAnneau, cy / nAnneau, cz / nAnneau);
    for (let j = 0; j < nAnneau; j++) { const a = base + j, b = base + (j + 1) % nAnneau; idx.push(ci, a, b, ci, b, a); }   // deux faces : toujours visible de l'extérieur
  }
  const coque = new THREE.BufferGeometry();
  coque.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); coque.setIndex(idx);
  const peinture = [], vitres = [], details = [];
  const peintureLisse = [coque];
  // --- vitrages
  const Wv = W * 0.86;
  if (fourgon) {
    const v = new THREE.Shape();                            // pare-brise, posé 1 cm au-dessus de la pente
    const n = 14; v.moveTo(xPb - 0.02, ceinture + 0.06);
    for (let k = 0; k <= n; k++) { const x = xPb - 0.02 - (xPb - 0.02 - (xToitAv + 0.06)) * k / n; v.lineTo(x, yHaut(x) + 0.012); }
    for (let k = n; k >= 0; k--) { const x = xPb - 0.02 - (xPb - 0.02 - (xToitAv + 0.06)) * k / n; v.lineTo(x, yHaut(x) - 0.03); }
    const gv = new THREE.ExtrudeGeometry(v, { depth: Wv * 0.96, bevelEnabled: false, curveSegments: 1 });
    gv.translate(0, 0, -Wv * 0.96 / 2); vitres.push(gv);
    for (const sz of [-1, 1]) vitres.push(boiteC(xToitAv - 0.38, (ceinture + H) / 2 + 0.05, sz * (hw0 + 0.004), 0.78, H - ceinture - 0.32, 0.012));
  } else {
    // habitacle vitré, rétréci vers le haut (« tumblehome »), toit peint par-dessus
    const v = new THREE.Shape();
    v.moveTo(xPb, ceinture - 0.01); v.lineTo(xToitAv + 0.06, H - 0.07); v.quadraticCurveTo(xToitAv, H - 0.04, xToitAv - 0.08, H - 0.04);
    v.lineTo(xToitAr + 0.08, H - 0.04); v.quadraticCurveTo(xToitAr, H - 0.05, xToitAr - 0.03, H - 0.09);
    v.lineTo(xArr, yHaut(xArr) - 0.01);
    const gv = new THREE.ExtrudeGeometry(v, { depth: Wv, bevelEnabled: !lod, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 1, curveSegments: lod ? 1 : 3 });
    gv.translate(0, 0, -Wv / 2);
    const p = gv.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = cl((p.getY(i) - ceinture) / (H - ceinture), 0, 1);
      p.setZ(i, p.getZ(i) * (1 - 0.16 * t));
    }
    vitres.push(gv);
    // toit bombé (petite coque), montants B et C peints
    const lt = (xToitAv - 0.06) - (xToitAr + 0.06), lr = Wv * 0.84 / 2 + 0.03;
    const toitS = new THREE.Shape(), xa = xToitAr + 0.06, xb2 = xToitAv - 0.06, rr = 0.14;
    toitS.moveTo(xa + rr, -lr); toitS.lineTo(xb2 - rr, -lr); toitS.quadraticCurveTo(xb2, -lr, xb2, -lr + rr);
    toitS.lineTo(xb2, lr - rr); toitS.quadraticCurveTo(xb2, lr, xb2 - rr, lr); toitS.lineTo(xa + rr, lr);
    toitS.quadraticCurveTo(xa, lr, xa, lr - rr); toitS.lineTo(xa, -lr + rr); toitS.quadraticCurveTo(xa, -lr, xa + rr, -lr);
    const toitG = new THREE.ExtrudeGeometry(toitS, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.03, bevelSegments: lod ? 1 : 2, curveSegments: lod ? 1 : 3 })
      .rotateX(-Math.PI / 2).translate(0, H - 0.045, 0);
    peintureLisse.push(toitG);
    const xB = xPb - pb - (M.arr === 'coffre' ? toit * 0.42 : toit * 0.38);
    const effiler = geo => { const q = geo.attributes.position;          // même rétrécissement que les vitres
      for (let i = 0; i < q.count; i++) q.setZ(i, q.getZ(i) * (1 - 0.16 * cl((q.getY(i) - ceinture) / (H - ceinture), 0, 1))); return geo; };
    peinture.push(effiler(new THREE.BoxGeometry(0.09, H - ceinture - 0.05, Wv + 0.035).translate(xB, (ceinture + H) / 2 - 0.03, 0)));
    if (M.arr !== 'hayon') peinture.push(effiler(new THREE.BoxGeometry(0.08, H - ceinture - 0.06, Wv + 0.03).translate(xToitAr + 0.05, (ceinture + H) / 2 - 0.035, 0)));
    M._xB = xB;
    // joint noir au pied des vitres
    details.push(ombrer(boiteC((xPb + xArr) / 2, ceinture + 0.012, 0, xPb - xArr - 0.05, 0.025, Wv + 0.03), 0x151618, 0.8, 0.2));
  }
  // rétroviseurs (coque peinte + vitre)
  for (const sz of [-1, 1]) {
    peintureLisse.push(new THREE.SphereGeometry(1, lod ? 5 : 8, lod ? 3 : 5).scale(0.055, 0.05, 0.085).translate(xPb - 0.12, ceinture + 0.08, sz * (demiLargeur(xPb) * 0.9 + 0.06)));
    details.push(ombrer(boiteC(xPb - 0.12, ceinture + 0.05, sz * (demiLargeur(xPb) * 0.9 + 0.02), 0.03, 0.02, 0.06), 0x151618, 0.8, 0.2));
  }
  // --- joints de portières et poignées
  const sombre = 0x1c1d1f, xd1 = Math.min(xPb - 0.03, xRoueAv - ra - 0.06);
  const joints = fourgon ? [xd1, xToitAv - 0.82, xToitAv - 1.95] : M.nom === 'citadine' ? [xd1, (M._xB ?? xd1 - 1) - 0.02] : [xd1, M._xB, xRoueAr + ra * 0.85];
  if (!lod) for (const xj of joints) for (const sz of [-1, 1]) {
    const yb = yBas(xj) + 0.07, yt = Math.min(yHaut(xj), fourgon ? H - 0.25 : ceinture) - 0.06;
    details.push(ombrer(boiteC(xj, (yb + yt) / 2, sz * demiLargeur(xj) * 0.996, 0.008, yt - yb, 0.008), sombre, 0.9, 0.1));
  }
  if (!lod) for (let k = 0; k + 1 < joints.length; k++) for (const sz of [-1, 1]) {
    const xp = joints[k + 1] + 0.16;
    details.push(ombrer(boiteC(xp, Math.min(yHaut(xp), ceinture) - 0.14, sz * (demiLargeur(xp) * 0.996 + 0.006), 0.17, 0.035, 0.02), 0x2a2b2e, 0.8, 0.3));
  }
  // --- roues : pneu, flanc, jante claire à rayons, moyeu
  for (const xw of [xRoueAv, xRoueAr]) for (const sz of [-1, 1]) {
    const zc = sz * (hw0 - 0.16);
    details.push(ombrer(new THREE.CylinderGeometry(rw, rw, 0.21, lod ? 8 : 18).rotateX(Math.PI / 2).translate(xw, rw, zc), 0x19191a, 0.7, 0.3));
    if (!lod) details.push(ombrer(new THREE.TorusGeometry(rw * 0.8, rw * 0.17, 3, 14, Math.PI * 2).translate(xw, rw, zc + sz * 0.09), 0x222224, 0.75, 0.35));
    details.push(ombrer(new THREE.CylinderGeometry(rw * 0.62, rw * 0.62, 0.02, lod ? 6 : 14).rotateX(Math.PI / 2).translate(xw, rw, zc + sz * 0.095), 0xa9adb1, 0.78, 0.35));
    if (!lod) for (let r = 0; r < 5; r++) {                    // ouvertures de jante (sombres)
      const a = r * Math.PI * 2 / 5 + 0.3;
      details.push(ombrer(new THREE.CylinderGeometry(rw * 0.13, rw * 0.13, 0.012, 6).rotateX(Math.PI / 2)
        .translate(xw + Math.cos(a) * rw * 0.38, rw + Math.sin(a) * rw * 0.38, zc + sz * 0.106), 0x2a2b2d, 0.8, 0.1));
    }
    if (!lod) details.push(ombrer(new THREE.CylinderGeometry(rw * 0.14, rw * 0.14, 0.03, 8).rotateX(Math.PI / 2).translate(xw, rw, zc + sz * 0.105), 0x55585c, 0.8, 0.2));
  }
  // --- pare-chocs galbés (suivent l'arrondi en plan), feux, plaques belges, calandre
  const avant = (sens, yb, hb, ep, couleur) => {
    const xb = sens > 0 ? xf : xr, n = lod ? 6 : 12, s = new THREE.Shape(), hwB = demiLargeur(xb) * 0.985;
    for (let k = 0; k <= n; k++) { const z = -hwB + 2 * hwB * k / n, xe = xb + recul(xb, z); s[k ? 'lineTo' : 'moveTo'](xe + sens * 0.025, z); }
    for (let k = n; k >= 0; k--) { const z = -hwB + 2 * hwB * k / n, xe = xb + recul(xb, z); s.lineTo(xe - sens * ep, z); }
    return ombrer(new THREE.ExtrudeGeometry(s, { depth: hb, bevelEnabled: !lod, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, curveSegments: 1 })
      .rotateX(-Math.PI / 2).translate(0, yb, 0), couleur, 0.62, 0.45, Math.PI / 4);
  };
  details.push(avant(1, g + 0.07, 0.2, 0.08, 0x2c2e31), avant(-1, g + 0.07, 0.2, 0.08, 0x2c2e31));
  const yPhare = Math.min(capot - 0.17, g + 0.55);
  const surX = (xb, z) => xb + recul(xb, z);
  for (const sz of [-1, 1]) {
    const zp = sz * (hw0 - 0.30);
    details.push(ombrer(boiteC(surX(xf, zp) - 0.02, yPhare, zp, 0.06, 0.12, 0.36), 0xe4eaee, 0.98, 0.2));
    details.push(ombrer(boiteC(surX(xf, zp) - 0.012, yPhare - 0.03, zp - sz * 0.07, 0.06, 0.05, 0.12), 0x8a9196, 0.9, 0.2));   // optique
    const yFeu = fourgon ? g + 0.78 : Math.min(yHaut(xr + 0.05), ceinture) - 0.15, zf = sz * (hw0 - 0.22);
    details.push(ombrer(boiteC(surX(xr, zf) + 0.012, yFeu, zf, 0.05, fourgon ? 0.36 : 0.13, 0.28), 0xa51d19, 0.95, 0.2));
    details.push(ombrer(boiteC(surX(xr, zf) + 0.004, yFeu - (fourgon ? 0.1 : 0.03), zf + sz * 0.02, 0.05, 0.04, 0.1), 0xe9e4dc, 0.95, 0.1));   // feu de recul
  }
  for (const [xp, dxp] of [[xf + 0.03, 1], [xr - 0.03, -1]]) {
    details.push(ombrer(boiteC(xp, g + 0.36, 0, 0.02, 0.11, 0.52), 0xf2f2ee, 0.95, 0.15));
    details.push(ombrer(boiteC(xp + dxp * 0.011, g + 0.36, 0, 0.01, 0.045, 0.36), 0xb3262a, 0.95, 0.1));
    details.push(ombrer(boiteC(xp + dxp * 0.011, g + 0.36, -0.22 * 1, 0.01, 0.09, 0.05), 0x2b4fa0, 0.95, 0.1));   // bande européenne
  }
  details.push(ombrer(boiteC(xf - 0.005, yPhare - 0.07, 0, 0.04, 0.12, W * 0.40), 0x1d1f22, 0.8, 0.2));
  // antenne de toit (requin)
  if (!fourgon && !lod) details.push(ombrer(boiteC(xToitAr + 0.12, H + 0.03, 0, 0.14, 0.05, 0.05), 0x1a1b1d, 0.8, 0.3));
  // une seule géométrie par modèle : aPeint = 1 → teinte de la voiture (instanceColor), aReflet = force du reflet
  const marquer = (geo, peint, reflet) => {
    const n = geo.attributes.position.count;
    geo.setAttribute('aPeint', new THREE.BufferAttribute(new Float32Array(n).fill(peint), 1));
    geo.setAttribute('aReflet', new THREE.BufferAttribute(new Float32Array(n).fill(reflet), 1));
    return geo;
  };
  const geo = mergeGeometries([
    ...peintureLisse.map(p => marquer(ombrer(p, 0xffffff, 0.56, 0.52, Math.PI / 3), 1, 0.16)),
    ...peinture.map(p => marquer(ombrer(p, 0xffffff), 1, 0.16)),
    ...vitres.map(p => marquer(ombrer(p, 0x1b232b, 0.75, 0.35), 0, 0.42)),
    ...details.map(p => marquer(p, 0, 0.0)),
  ], false);
  return { nom: M.nom, L, W, geo };
}

// Ombre de contact sous chaque voiture (tache douce rectangulaire).
function textureOmbreVoiture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  x.filter = 'blur(6px)'; x.fillStyle = 'rgba(0,0,0,0.85)';
  x.beginPath(); x.roundRect(16, 12, 96, 40, 14); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function instancier(geo, mat, liste, nom, couleur) {
  const im = new THREE.InstancedMesh(geo, mat, liste.length);
  im.name = 'Extérieur · ' + nom;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  liste.forEach((it, i) => {
    e.set(0, it.rot, 0); q.setFromEuler(e);
    m.compose(new THREE.Vector3(it.x, it.z, -it.y), q, new THREE.Vector3(it.s, it.s, it.s));
    im.setMatrixAt(i, m);
    if (couleur) im.setColorAt(i, new THREE.Color(it.couleur));
  });
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere(); im.matrixAutoUpdate = false;
  return im;
}

// Construit toutes les voitures garées. lignes : [{ y, sens }] (sens ±1 = direction de stationnement).
// Renvoie le groupe, les matériaux à reflets et un réglage détaillé / simplifié.
export function construireVoitures({ ZS, lignes, x0, x1, portee, rnd, qualite, garder = null }) {
  const groupe = new THREE.Group(); groupe.name = 'Voitures';
  const TEINTES = [0xdcdcda, 0xe9e9e7, 0x16171a, 0x202326, 0x7d8287, 0x5b6168, 0x9aa0a6, 0x273a5a, 0x1f2f4a,
                   0x7a1c20, 0xa52a26, 0xc9c3b6, 0x3c4a3c, 0x4a3a2c, 0x2f5f7a, 0xb8bcc0];
  const tirage = () => { let r = rnd(), k = 0; for (; k < MODELES.length - 1; k++) { r -= MODELES[k].poids; if (r <= 0) break; } return k; };
  const voitures = [], ombres = [];
  for (const { y, sens } of lignes) {
    let x = x0 + rnd() * 3;
    while (x < x1) {
      const k = tirage(), M = MODELES[k];
      const ecart = 0.55 + rnd() * 1.4;
      if (rnd() < 0.14) { x += 5 + rnd() * 4; continue; }          // place libre
      const cx = x + M.L / 2;
      const it = { x: cx, y: y + (rnd() - 0.5) * 0.25, z: ZS, s: 1, rot: (sens > 0 ? 0 : Math.PI) + (rnd() - 0.5) * 0.035,
                   couleur: TEINTES[Math.floor(rnd() * TEINTES.length)] };
      it.k = k;
      // V001.6 : le tirage reste le même (mêmes voitures aux mêmes places) ; sur téléphone, les lointaines sont omises
      if (garder && !garder(cx)) { x += M.L + ecart; continue; }
      voitures.push(it);
      ombres.push({ x: cx + 0.25, y: it.y - 0.15, z: ZS + 0.015, s: 1, rot: it.rot, L: M.L, W: M.W });
      x += M.L + ecart;
    }
  }
  // Un seul matériau : la teinte de l'instance ne s'applique qu'à la peinture (aPeint), le reflet varie par sommet (aReflet).
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, combine: THREE.MixOperation, reflectivity: 0.16 });
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPeint;\nattribute float aReflet;\nvarying float vReflet;')
      .replace('#include <color_vertex>', `vColor = vec4(1.0);   // vColor est un vec4 dans three r187
        #ifdef USE_COLOR
          vColor.rgb *= color.rgb;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aPeint);
        #endif
        vReflet = aReflet;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vReflet;')
      .replace('#include <envmap_fragment>', '#define reflectivity vReflet\n#include <envmap_fragment>');
  };
  mat.customProgramCacheKey = () => 'voitures-p0023';
  // Découpage en tronçons de 80 m le long de la rue : la caméra ignore les tronçons hors champ.
  // Tronçon proche (|x| < portée) : modèle détaillé, ou allégé si « Voitures détaillées » est décoché ; au-delà : allégé.
  const TRONCON = 80;
  const groupeDetail = new THREE.Group(), groupeSimpleProche = new THREE.Group(), groupeSimpleLoin = new THREE.Group();
  const geoDet = MODELES.map(M => modeleVoiture(M, 0).geo), geoAll = MODELES.map(M => modeleVoiture(M, 1).geo);
  const parTroncon = new Map();
  for (const it of voitures) {
    const t = Math.floor(it.x / TRONCON), cle = t + ':' + it.k;
    if (!parTroncon.has(cle)) parTroncon.set(cle, { t, k: it.k, liste: [] });
    parTroncon.get(cle).liste.push(it);
  }
  let nbDetail = 0;
  for (const { t, k, liste } of parTroncon.values()) {
    const proche = Math.abs((t + 0.5) * TRONCON) < portee, nom = MODELES[k].nom + ' · tronçon ' + t;
    if (proche) {
      groupeDetail.add(instancier(geoDet[k], mat, liste, 'voitures ' + nom, true)); nbDetail += liste.length;
      groupeSimpleProche.add(instancier(geoAll[k], mat, liste, 'voitures allégées ' + nom, true));
    } else groupeSimpleLoin.add(instancier(geoAll[k], mat, liste, 'voitures allégées ' + nom, true));
  }
  // ombres de contact
  const matOmbre = new THREE.MeshBasicMaterial({ map: textureOmbreVoiture(), transparent: true, depthWrite: false, color: 0x000000,
    opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const geoOmbre = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const imO = new THREE.InstancedMesh(geoOmbre, matOmbre, ombres.length); imO.name = 'Extérieur · ombres des voitures';
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    ombres.forEach((o, i) => { e.set(0, o.rot, 0); q.setFromEuler(e); m.compose(new THREE.Vector3(o.x, o.z, -o.y), q, new THREE.Vector3(o.L * 1.25, 1, o.W * 1.45)); imO.setMatrixAt(i, m); });
    imO.instanceMatrix.needsUpdate = true; imO.computeBoundingSphere(); imO.renderOrder = 1; }
  groupe.add(groupeDetail, groupeSimpleProche, groupeSimpleLoin, imO);
  const regler = detail => { groupeDetail.visible = !!detail; groupeSimpleProche.visible = !detail; };
  regler(qualite !== 'faible');
  const nb = { detaillees: nbDetail, total: voitures.length, troncons: groupeDetail.children.length + groupeSimpleLoin.children.length };
  return { groupe, materiauxReflets: [mat], regler, nb };
}
export { modeleVoiture as _modeleVoiture, MODELES as _MODELES };   // pour les tests de rendu isolé
