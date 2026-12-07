// Décor extérieur de la visite P002 : la vue depuis les fenêtres et la terrasse.
// Décor non visitable, généré à partir de app/exterieur.json (cotes estimées d'après les photos).
// Tout est construit ici, dans la visite : aucun fichier Blender ni script Codex n'est concerné.
//
// Repère : on raisonne en coordonnées Blender (X le long de la façade, Y vers la rue, Z vers le haut)
// et on convertit vers three.js : (x, y, z) Blender -> (x, z, -y).
//
// Économie : matériaux non éclairés (MeshBasicMaterial) avec un ombrage précalculé dans les couleurs
// de sommets, géométries fusionnées par matériau et instanciation pour arbres, voitures et lampadaires.
import * as THREE from 'three';
import { precalculee, noter } from './rue_precalculee.js';   // V001.6
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { textureAsphalte, ASPHALTE_LONGUEUR, textureTrottoir, textureBordure, textureGazon, textureGravier,
         variationSol, construireVoitures } from './rue_detaillee.js';

// Direction vers le soleil (repère three.js) : soleil haut, côté appartement, légèrement vers la gauche.
const SOLEIL = new THREE.Vector3(-0.35, 0.80, 0.50).normalize();

function aleatoire(graine) {           // générateur reproductible (mulberry32)
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ géométries de base
function boite(x0, x1, y0, y1, z0, z1, tuile) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  const g = new THREE.BoxGeometry(dx, dz, dy);
  if (tuile) {
    const uv = g.attributes.uv, [tu, tv] = tuile;
    // ordre des faces : +X, -X, +Y, -Y, +Z, -Z (three.js)
    const dims = [[dy, dz], [dy, dz], [dx, dy], [dx, dy], [dx, dz], [dx, dz]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tu, uv.getY(i) * dims[f][1] / tv);
    }
  }
  g.translate((x0 + x1) / 2, (z0 + z1) / 2, -(y0 + y1) / 2);
  return g;
}

// Toit à deux pans, faîtage parallèle à X.
function toit(x0, x1, y0, y1, zb, h) {
  const ym = (y0 + y1) / 2;
  const P = (x, y, z) => [x, z, -y];
  const A = P(x0, y0, zb), B = P(x1, y0, zb), C = P(x1, y1, zb), D = P(x0, y1, zb);
  const R0 = P(x0, ym, zb + h), R1 = P(x1, ym, zb + h);
  const tri = [A, R1, B, A, R0, R1, C, R0, D, C, R1, R0, D, R0, A, B, R1, C];
  const pente = Math.hypot(h, (y1 - y0) / 2), L = x1 - x0, T = 2.0;   // une tuile de texture = 2 m
  const uvA = [0, 0], uvB = [L / T, 0], uvR0 = [0, pente / T], uvR1 = [L / T, pente / T];
  const uv = [uvA, uvR1, uvB, uvA, uvR0, uvR1, uvA, uvR0, uvB, uvA, uvR1, uvR0, [0, 0], [0.5, 1], [1, 0], [0, 0], [0.5, 1], [1, 0]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2));
  g.computeVertexNormals();
  return g;
}

function cylindre(x, y, z0, z1, r, seg = 16) {
  const g = new THREE.CylinderGeometry(r, r, z1 - z0, seg);
  g.translate(x, (z0 + z1) / 2, -y);
  return g;
}

function dome(x, y, z, r, hauteur, seg = 24) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg / 2), 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, hauteur / r, 1);
  g.translate(x, z, -y);
  return g;
}

// Ombrage précalculé : couleur de base × (ambiance + soleil + ciel) dans les couleurs de sommets.
function ombrer(geo, hex, opts = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const c = new THREE.Color(hex), n = g.attributes.normal, p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const amb = opts.amb ?? 0.60, dif = opts.dif ?? 0.45;
  for (let i = 0; i < p.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    let k = amb + dif * Math.max(0, nx * SOLEIL.x + ny * SOLEIL.y + nz * SOLEIL.z) + 0.08 * ny;
    if (opts.degrade) k *= opts.degrade(p.getY(i));
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Regroupe les géométries par matériau puis les fusionne : un appel de dessin par matériau.
class Lot {
  constructor() { this.m = new Map(); }
  add(cle, geo, hex = 0xffffff, opts) {
    if (!this.m.has(cle)) this.m.set(cle, []);
    this.m.get(cle).push(ombrer(geo, hex, opts));
  }
  maillages(mats) {
    const out = [];
    for (const [cle, liste] of this.m) {
      const geo = mergeGeometries(liste, false);
      geo.computeBoundingSphere();
      const me = new THREE.Mesh(geo, mats[cle]);
      me.name = 'Extérieur · ' + cle;
      me.matrixAutoUpdate = false; me.updateMatrix();
      if (mats[cle].transparent) me.renderOrder = 2;
      out.push(me);
    }
    return out;
  }
}

// ------------------------------------------------------------------ textures dessinées
function texture(canvas, aniso = 4) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

function bruit(ctx, w, h, n, alpha) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
}

// Façade bruxelloise : 4 travées de 2,60 m × 2 niveaux de 3,10 m par motif.
// P002.2 : styles reconstitués d'après les photos (enduits clairs, briques de la maquette teintées,
// encadrements de pierre, fenêtres droites ou cintrées, garde-corps en fer forgé, bandeaux, coulures).
function textureFacade(st, graine, IMG) {
  { const p = precalculee('facade' + graine); if (p) return texture(p); }   // V001.6 : image précalculée (téléphone)
  const rnd = aleatoire(graine);
  const W = 1024, H = 608, cw = 256, ch = 304;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = st.mur; x.fillRect(0, 0, W, H);
  if (st.brique && IMG && IMG.brique) {
    // brique de la maquette (texture validée), à l'échelle d'une façade et teintée
    const pat = x.createPattern(IMG.brique, 'repeat');
    const m = new DOMMatrix(); m.scaleSelf(0.42, 0.42); pat.setTransform(m);
    x.fillStyle = pat; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'multiply'; x.fillStyle = st.mur; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'source-over';
  } else {
    bruit(x, W, H, 16000, 0.03);
    // coulures et salissures douces sous les appuis
    for (let i = 0; i < 26; i++) {
      const gx = rnd() * W, gy = rnd() * H, gl = 60 + rnd() * 160;
      const g = x.createLinearGradient(0, gy, 0, gy + gl);
      g.addColorStop(0, 'rgba(60,55,45,0.10)'); g.addColorStop(1, 'rgba(60,55,45,0)');
      x.fillStyle = g; x.fillRect(gx, gy, 6 + rnd() * 18, gl);
    }
  }
  for (let r = 0; r < 2; r++) {
    if (st.bandeaux) { x.fillStyle = 'rgba(255,250,238,0.55)'; x.fillRect(0, r * ch + ch - 14, W, 10); x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(0, r * ch + ch - 4, W, 4); }
    else { x.fillStyle = 'rgba(0,0,0,0.06)'; x.fillRect(0, r * ch + ch - 6, W, 6); }
    for (let k = 0; k < 4; k++) {
      const x0 = k * cw + 54, y0 = r * ch + 52, ww = 148, hh = 186;
      const cintre = st.fenetre === 'cintree';
      // encadrement
      if (st.encadrement === 'pierre') { x.fillStyle = 'rgba(236,230,214,0.9)'; x.fillRect(x0 - 14, y0 - (cintre ? 30 : 18), ww + 28, hh + (cintre ? 30 : 18)); }
      else if (st.encadrement === 'brique') { x.fillStyle = 'rgba(120,70,50,0.55)'; x.fillRect(x0 - 10, y0 - 14, ww + 20, 12); }
      else { x.fillStyle = 'rgba(255,250,240,0.5)'; x.fillRect(x0 - 8, y0 - 14, ww + 16, 10); }
      x.fillStyle = 'rgba(255,250,240,0.7)'; x.fillRect(x0 - 12, y0 + hh, ww + 24, 10);                 // appui
      x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(x0 - 12, y0 + hh + 10, ww + 24, 4);
      // châssis
      x.save(); x.beginPath();
      if (cintre) { x.moveTo(x0, y0 + hh); x.lineTo(x0, y0 + ww / 2); x.arc(x0 + ww / 2, y0 + ww / 2, ww / 2, Math.PI, 0); x.lineTo(x0 + ww, y0 + hh); x.closePath(); }
      else x.rect(x0, y0, ww, hh);
      x.clip();
      x.fillStyle = '#efede7'; x.fillRect(x0, y0, ww, hh);
      const g = x.createLinearGradient(x0, y0, x0 + ww, y0 + hh);
      const clair = rnd() < 0.3;
      g.addColorStop(0, clair ? '#8493a0' : '#36424d'); g.addColorStop(1, clair ? '#4b5966' : '#252e37');
      x.fillStyle = g; x.fillRect(x0 + 7, y0 + 7, ww - 14, hh - 14);
      const om = x.createLinearGradient(0, y0, 0, y0 + 46); om.addColorStop(0, 'rgba(0,0,0,0.5)'); om.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = om; x.fillRect(x0 + 7, y0 + 7, ww - 14, 40);
      x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(x0 + 7, y0 + 7, 10, hh - 14);
      if (rnd() < 0.5) { x.fillStyle = rnd() < 0.5 ? 'rgba(236,229,212,0.85)' : 'rgba(214,204,188,0.8)'; const m2 = rnd() < 0.5; x.fillRect(m2 ? x0 + 7 : x0 + ww / 2, y0 + 7, ww / 2 - 7, hh - 14); }
      x.fillStyle = 'rgba(255,255,255,0.10)'; x.beginPath(); x.moveTo(x0 + 10, y0 + hh - 20); x.lineTo(x0 + 60, y0 + 10); x.lineTo(x0 + 90, y0 + 10); x.lineTo(x0 + 40, y0 + hh - 20); x.fill();
      x.fillStyle = '#efede7'; x.fillRect(x0 + ww / 2 - 3, y0, 6, hh); x.fillRect(x0, y0 + (cintre ? ww / 2 : 54), ww, 6);
      x.restore();
      // garde-corps en fer forgé (étage noble)
      if (st.balcons && r === 1 && rnd() < 0.8) {
        x.strokeStyle = 'rgba(28,28,30,0.9)'; x.lineWidth = 3;
        const yb = y0 + hh - 62; x.strokeRect(x0 - 4, yb, ww + 8, 60);
        for (let bx = x0 + 6; bx < x0 + ww; bx += 12) { x.beginPath(); x.moveTo(bx, yb); x.lineTo(bx, yb + 60); x.stroke(); }
        x.beginPath(); for (let bx = x0 + 6; bx < x0 + ww; bx += 24) { x.moveTo(bx + 12, yb + 30); x.arc(bx + 6, yb + 30, 6, 0, Math.PI * 2); } x.stroke();
      }
    }
  }
  return texture(noter('facade' + graine, c));
}

// Ardoises / tuiles neutres, teintées par les couleurs de sommets (rangées décalées).
function textureToit() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d'); const rnd = aleatoire(77);
  x.fillStyle = '#cfcfcf'; x.fillRect(0, 0, 256, 256);
  for (let y = 0, r = 0; y < 256; y += 16, r++) {
    for (let xx = -((r % 2) * 12); xx < 256; xx += 24) {
      const v = 175 + Math.floor(rnd() * 70);
      x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(xx + 1, y + 1, 22, 14);
    }
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, y + 14, 256, 2);
  }
  bruit(x, 256, 256, 2500, 0.05);
  return texture(c, 8);
}

// Rez-de-chaussée : alternance porte d'entrée / fenêtre à grille, soubassement en pierre bleue.
function textureRez(st, graine, IMG) {
  { const p = precalculee('rez' + graine); if (p) return texture(p); }   // V001.6 : image précalculée (téléphone)
  const mur = st.mur, brique = st.brique;
  const rnd = aleatoire(graine);
  const W = 1024, H = 336, cw = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = mur; x.fillRect(0, 0, W, H);
  if (brique) { x.fillStyle = 'rgba(0,0,0,0.08)'; for (let y = 0; y < H; y += 7) x.fillRect(0, y, W, 1); }
  bruit(x, W, H, 4000, 0.04);
  x.fillStyle = '#5d6166'; x.fillRect(0, H - 52, W, 52);                                 // pierre bleue
  bruit(x, W, 52, 600, 0.06);
  x.fillStyle = 'rgba(255,250,240,0.5)'; x.fillRect(0, 8, W, 10);                        // bandeau
  for (let k = 0; k < 4; k++) {
    const porte = (k === 1) || (k === 3 && rnd() < 0.5);
    const x0 = k * cw + (porte ? 70 : 52), ww = porte ? 116 : 152;
    const y0 = porte ? 46 : 70, hh = porte ? H - 46 - 52 : 170;
    x.fillStyle = 'rgba(255,250,240,0.6)'; x.fillRect(x0 - 12, y0 - 12, ww + 24, hh + 12);
    if (porte) {
      x.fillStyle = choixCouleurPorte(rnd); x.fillRect(x0, y0 + 46, ww, hh - 46);
      x.fillStyle = '#2a333b'; x.fillRect(x0 + 6, y0 + 4, ww - 12, 38);                  // imposte vitrée
      x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(x0 + 10, y0 + 56, ww / 2 - 14, hh - 70);
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(x0 + ww / 2 - 1, y0 + 46, 2, hh - 46);
      x.fillStyle = '#c9b27a'; x.fillRect(x0 + ww / 2 + 8, y0 + hh / 2 + 20, 5, 14);     // poignée
    } else {
      x.fillStyle = '#f1efe9'; x.fillRect(x0, y0, ww, hh);
      x.fillStyle = '#323c45'; x.fillRect(x0 + 7, y0 + 7, ww - 14, hh - 14);
      x.strokeStyle = 'rgba(25,25,25,0.85)'; x.lineWidth = 3;                           // grille
      for (let gx = x0 + 18; gx < x0 + ww - 7; gx += 16) { x.beginPath(); x.moveTo(gx, y0 + 7); x.lineTo(gx, y0 + hh - 7); x.stroke(); }
    }
  }
  return texture(noter('rez' + graine, c));
}
function choixCouleurPorte(rnd) { return ['#3a2a20', '#273a2e', '#1f2c3d', '#5a2a24', '#463a30'][Math.floor(rnd() * 5)]; }

function textureNervures() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, '#a29f97'); g.addColorStop(0.45, '#c3c0b8'); g.addColorStop(0.55, '#7e7b74'); g.addColorStop(1, '#a29f97');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  bruit(x, 64, 64, 300, 0.08);
  return texture(c);
}

function textureCiel(p, IMG) {
  { const p = precalculee(IMG ? 'ciel_photo' : 'ciel'); if (p) return texture(p, 1); }   // V001.6 : image précalculée (téléphone)
  const W = 2048, H = 1024;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, p.zenith); g.addColorStop(0.25, '#8fb2db'); g.addColorStop(0.42, '#b7cde6');
  g.addColorStop(0.49, p.horizon); g.addColorStop(0.505, '#e6e3dc'); g.addColorStop(0.53, '#c9cdc9'); g.addColorStop(1, '#a3a79f');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  if (IMG && IMG.ciel) {
    // Bande de ciel photographique (Vue_terrasse_1) entre ~1,5° et ~34° au-dessus de l'horizon,
    // répétée 4 fois sur le tour (étirée ×2 horizontalement), fondue dans le dégradé en haut et en bas.
    const yBas = H * 0.5 - H * 1.5 / 180, yHaut = H * 0.5 - H * 34 / 180;
    const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = Math.round(yBas - yHaut);
    const t = tmp.getContext('2d');
    for (let k = 0; k < 4; k++) t.drawImage(IMG.ciel, k * W / 4, 0, W / 4 + 1, tmp.height);
    t.globalCompositeOperation = 'destination-in';
    const fondu = t.createLinearGradient(0, 0, 0, tmp.height);
    fondu.addColorStop(0, 'rgba(0,0,0,0)'); fondu.addColorStop(0.22, 'rgba(0,0,0,1)'); fondu.addColorStop(0.9, 'rgba(0,0,0,1)'); fondu.addColorStop(1, 'rgba(0,0,0,0)');
    t.fillStyle = fondu; t.fillRect(0, 0, W, tmp.height);
    x.drawImage(tmp, 0, yHaut);
    // quelques voiles hauts, discrets, pour prolonger la photo vers le zénith
    const rnd2 = aleatoire(9);
    for (let i = 0; i < 30; i++) {
      const cx = rnd2() * W, cy = H * (0.08 + rnd2() * 0.2), l = 120 + rnd2() * 360;
      x.save(); x.translate(cx, cy); x.scale(1, 0.12);
      const gr = x.createRadialGradient(0, 0, 0, 0, 0, l); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.beginPath(); x.arc(0, 0, l, 0, Math.PI * 2); x.fill(); x.restore();
    }
    return texture(noter('ciel_photo', c), 1);
  }
  const rnd = aleatoire(7);
  const bouffee = (ex, ey, r, a, teinte) => {
    const gr = x.createRadialGradient(ex, ey, 0, ex, ey, r);
    gr.addColorStop(0, `rgba(${teinte},${a})`); gr.addColorStop(0.6, `rgba(${teinte},${a * 0.55})`); gr.addColorStop(1, `rgba(${teinte},0)`);
    x.fillStyle = gr; x.beginPath(); x.arc(ex, ey, r, 0, Math.PI * 2); x.fill();
  };
  // voiles d'altitude (cirrus) : traînées étirées
  for (let i = 0; i < 40; i++) {
    const cx = rnd() * W, cy = H * (0.06 + rnd() * 0.25), l = 200 + rnd() * 500;
    x.save(); x.translate(cx, cy); x.rotate((rnd() - 0.5) * 0.25); x.scale(1, 0.06);
    bouffee(0, 0, l, 0.10 + rnd() * 0.12, '255,255,255'); x.restore();
  }
  // cumulus : grappes de bouffées, base plate et ombrée, sommets lumineux, plus petits vers l'horizon
  for (let i = 0; i < p.nuages; i++) {
    const t = Math.pow(rnd(), 0.7);
    const cy = H * (0.16 + 0.31 * t);
    const cx = rnd() * W;
    const taille = (40 + rnd() * 120) * (1.25 - 0.7 * t);
    const n = 6 + Math.floor(rnd() * 10);
    x.save(); x.translate(cx, cy); x.scale(1, 0.55 + 0.25 * (1 - t));
    for (let k = 0; k < n; k++) {
      const ex = (rnd() - 0.5) * taille * 2.4, ey = -Math.abs(rnd() - 0.3) * taille * 0.9;
      bouffee(ex, ey + taille * 0.18, taille * (0.45 + rnd() * 0.4), 0.22, '150,160,175');   // ombre de base
      bouffee(ex, ey, taille * (0.4 + rnd() * 0.45), 0.35 + rnd() * 0.35, '255,255,255');
    }
    x.restore();
  }
  return texture(noter(IMG ? 'ciel_photo' : 'ciel', c), 1);
}

// ------------------------------------------------------------------ modèles instanciés
// Couronne d'arbre : grappe de boules déformées, ombrage doux, plus sombre dessous et au cœur.
function geoCouronne(nbBoules, segU, segV, graine) {
  const rnd = aleatoire(graine), parts = [];
  for (let b = 0; b < nbBoules; b++) {
    const ang = rnd() * Math.PI * 2, rad = b === 0 ? 0 : 0.35 + rnd() * 0.45;
    const ox = Math.cos(ang) * rad, oz = Math.sin(ang) * rad, oy = (rnd() - 0.35) * 0.55;
    const r = b === 0 ? 0.8 : 0.42 + rnd() * 0.3;
    const g = new THREE.SphereGeometry(r, segU, segV);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const k = 1 + 0.16 * Math.sin(vx * 9 + b) * Math.cos(vz * 7 - b) + (rnd() - 0.5) * 0.10;
      p.setXYZ(i, vx * k + ox, vy * k * 0.8 + oy, vz * k + oz);
    }
    g.computeVertexNormals();
    const teinte = 0.82 + rnd() * 0.3;
    const go = ombrer(g, new THREE.Color(teinte, teinte * (0.97 + rnd() * 0.06), teinte * 0.9).getHex(),
      { amb: 0.52, dif: 0.6, degrade: y => 0.55 + 0.45 * THREE.MathUtils.clamp((y + 0.9) / 1.8, 0, 1) });
    // moucheture du feuillage et cœur de la couronne plus sombre (occlusion simulée)
    const pc = go.attributes.position, col = go.attributes.color;
    for (let i = 0; i < pc.count; i++) {
      const d = Math.hypot(pc.getX(i), pc.getY(i) * 1.2, pc.getZ(i));
      const k = (0.86 + rnd() * 0.24) * (0.72 + 0.28 * THREE.MathUtils.clamp(d / 1.15, 0, 1));
      col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
    }
    parts.push(go);
  }
  return mergeGeometries(parts, false);
}

function geoVoiture() {
  const parts = [
    ombrer(boite(-2.1, 2.1, -0.87, 0.87, 0.28, 0.95), 0xffffff),                // caisse (teinte par instance)
    ombrer(boite(-1.2, 1.0, -0.8, 0.8, 0.95, 1.42), 0x2a3036),                  // vitres
    ombrer(boite(-1.7, 1.7, -0.8, 0.8, 0.0, 0.32), 0x1b1b1c),                   // roues
  ];
  return mergeGeometries(parts, false);
}

function instances(geo, mat, liste, nom) {
  const im = new THREE.InstancedMesh(geo, mat, liste.length);
  im.name = 'Extérieur · ' + nom;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  liste.forEach((it, i) => {
    e.set(0, it.rot || 0, 0); q.setFromEuler(e);
    m.compose(new THREE.Vector3(it.x, it.z, -it.y), q, new THREE.Vector3(it.sx, it.sz, it.sy));
    im.setMatrixAt(i, m);
    if (it.couleur) im.setColorAt(i, new THREE.Color(it.couleur));
  });
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere();
  im.matrixAutoUpdate = false;
  return im;
}

// ------------------------------------------------------------------ construction
export function construireExterieur(P, IMG = {}, OPT = {}) {
  const H = P.hauteur_appartement_au_dessus_de_la_rue;
  const ZS = -H;                         // niveau de la rue
  const R = P.rue;
  const rnd = aleatoire(1992);
  const choix = a => a[Math.floor(rnd() * a.length)];
  const entre = (a, b) => a + rnd() * (b - a);

  const groupe = new THREE.Group(); groupe.name = 'Décor extérieur';
  const detail = new THREE.Group(); detail.name = 'Décor extérieur · détails lointains';
  groupe.add(detail);

  const lot = new Lot(), lotLoin = new Lot();
  const mats = {
    uni: new THREE.MeshBasicMaterial({ vertexColors: true }),
    // P002.3 : sols détaillés (asphalte, dalles, bordures, gazon, gravier) avec variation à grande échelle
    route: variationSol(new THREE.MeshBasicMaterial({ vertexColors: true, map: textureAsphalte() }), { force: 0.14, cle: 'route' }),
    trottoir: variationSol(new THREE.MeshBasicMaterial({ vertexColors: true, map: textureTrottoir() }), { force: 0.12, cle: 'trottoir' }),
    bordure: new THREE.MeshBasicMaterial({ vertexColors: true, map: textureBordure() }),
    gazon: variationSol(new THREE.MeshBasicMaterial({ vertexColors: true, map: textureGazon() }), { force: 0.32, double: true, fin: 0.55, cle: 'gazon' }),
    gravier: variationSol(new THREE.MeshBasicMaterial({ vertexColors: true, map: textureGravier() }), { force: 0.16, double: true, cle: 'gravier' }),
    nervure: new THREE.MeshBasicMaterial({ vertexColors: true, map: textureNervures() }),
    fume: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }),
    depoli: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
    toit: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  };
  // Styles reconstitués d'après les photos de la terrasse (Terrasse_vide_1, Vue_basilique_terrasse1-3)
  const FACADES = [
    { mur: '#d8ccb0', fenetre: 'droite', encadrement: 'pierre', bandeaux: true, balcons: true },     // enduit beige
    { mur: '#e8e2d2', fenetre: 'cintree', encadrement: 'pierre', bandeaux: true, balcons: false },   // crème, baies cintrées
    { mur: '#cdbd9f', fenetre: 'droite', encadrement: 'aucun', bandeaux: false, balcons: true },     // beige soutenu
    { mur: '#eeebe4', fenetre: 'droite', encadrement: 'aucun', bandeaux: true, balcons: false },     // blanc peint
    { mur: '#c98a6a', brique: true, fenetre: 'droite', encadrement: 'pierre', bandeaux: true, balcons: true },   // brique rouge orangé
    { mur: '#a77a62', brique: true, fenetre: 'cintree', encadrement: 'brique', bandeaux: false, balcons: false }, // brique brune
    { mur: '#b6b0a3', fenetre: 'droite', encadrement: 'pierre', bandeaux: true, balcons: false },    // pierre grise
    { mur: '#e2d6b4', fenetre: 'cintree', encadrement: 'aucun', bandeaux: true, balcons: true },     // jaune pâle
  ];
  FACADES.forEach((st, i) => {
    mats['facade' + i] = new THREE.MeshBasicMaterial({ vertexColors: true, map: textureFacade(st, 11 + i, IMG) });
    mats['rez' + i] = new THREE.MeshBasicMaterial({ vertexColors: true, map: textureRez(st, 31 + i, IMG) });
  });
  mats.toit.map = textureToit();
  const HREZ = 3.4;
  const TUILE_FACADE = [10.4, 6.2];

  // ---------- sol et rue
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2).translate(0, ZS - 0.4, 0),
    new THREE.MeshBasicMaterial({ color: 0x8b8f87, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }));
  sol.name = 'Extérieur · sol'; groupe.add(sol);
  const X0 = R.x_debut, X1 = R.x_fin, BAS = ZS - 1.0;
  // trottoirs en dalles et bordures de pierre côté chaussée (0,20 m)
  const [tp0, tp1] = R.trottoir_proche, [tl0, tl1] = R.trottoir_lointain;
  lot.add('trottoir', boite(X0, X1, tp0, tp1 - 0.2, BAS, ZS + 0.15, [3, 3]), 0xffffff);
  lot.add('trottoir', boite(X0, X1, tl0 + 0.2, tl1, BAS, ZS + 0.15, [3, 3]), 0xffffff);
  lot.add('bordure', boite(X0, X1, tp1 - 0.2, tp1, BAS, ZS + 0.15, [2, 0.5]), 0xffffff);
  lot.add('bordure', boite(X0, X1, tl0, tl0 + 0.2, BAS, ZS + 0.15, [2, 0.5]), 0xffffff);
  for (const ch of [R.chaussee_proche, R.chaussee_lointaine])
    lot.add('route', boite(X0, X1, ch[0], ch[1], BAS, ZS, [ASPHALTE_LONGUEUR, ch[1] - ch[0]]));
  // allée centrale : bordures, bandes dallées, pelouses, chemin stabilisé, haies
  const [a0, a1] = R.allee_centrale, am = (a0 + a1) / 2;
  lot.add('bordure', boite(X0, X1, a0, a0 + 0.2, BAS, ZS + 0.15, [2, 0.5]), 0xffffff);
  lot.add('bordure', boite(X0, X1, a1 - 0.2, a1, BAS, ZS + 0.15, [2, 0.5]), 0xffffff);
  lot.add('trottoir', boite(X0, X1, a0 + 0.2, a0 + 0.6, BAS, ZS + 0.15, [3, 3]), 0xf2f2f2);
  lot.add('trottoir', boite(X0, X1, a1 - 0.6, a1 - 0.2, BAS, ZS + 0.15, [3, 3]), 0xf2f2f2);
  lot.add('gazon', boite(X0, X1, a0 + 0.6, am - 1.6, BAS, ZS + 0.12, [4, 4]), 0xeae3d8);
  lot.add('gazon', boite(X0, X1, am + 1.6, a1 - 0.6, BAS, ZS + 0.12, [4, 4]), 0xeae3d8);
  lot.add('gravier', boite(X0, X1, am - 1.6, am + 1.6, BAS, ZS + 0.10, [3, 3]), 0xffffff);
  // haies basses taillées, habillées du feuillage photographié (hauteur légèrement variable)
  if (IMG.feuillage) {
    const th = new THREE.Texture(IMG.feuillage); th.colorSpace = THREE.SRGBColorSpace; th.wrapS = th.wrapT = THREE.RepeatWrapping;
    th.anisotropy = 4; th.needsUpdate = true;
    mats.haie = variationSol(new THREE.MeshBasicMaterial({ vertexColors: true, map: th, color: new THREE.Color(1.05, 1.12, 0.95) }), { force: 0.22, double: true, fin: 0.5, cle: 'haie' });
  } else mats.haie = mats.uni;
  for (let x = X0; x < X1; x += 34) {
    const hh = entre(0.85, 1.05);
    lot.add('haie', boite(x, x + 28, a0 + 0.7, a0 + 1.5, ZS + 0.12, ZS + hh, [1.6, 1.6]), IMG.feuillage ? 0xc8d2bc : 0x34502a);
    lot.add('haie', boite(x, x + 28, a1 - 1.5, a1 - 0.7, ZS + 0.12, ZS + entre(0.85, 1.05), [1.6, 1.6]), IMG.feuillage ? 0xc8d2bc : 0x34502a);
  }

  // ---------- immeuble de l'appartement (travées répétées autour de la maquette)
  const I = P.immeuble, HE = P.hauteur_etage, T = I.travee;
  const niveauxBas = Math.floor((H - 3.0) / HE);           // étages sous l'appartement
  const zRez = -niveauxBas * HE - 0.18;                     // dessus du rez-de-chaussée
  const zToit = (I.etages_dessus + 1) * HE;
  const MAQ = { x0: -0.25, x1: 7.45, y0: -6.1, y1: 1.8, z0: -0.18, z1: 2.68 };   // volume de la maquette

  function travee(i, k) {
    const x0 = -0.1 + i * T, miroir = (i % 2 !== 0), zb = k * HE;
    const notre = i === 0;
    const nervure = miroir;                                  // balcons à redents chez les voisins
    const X = xm => { const l = xm + 0.1; return miroir ? x0 + T - l : x0 + l; };
    const ajout = (cle, xa, xb, ya, yb, za, zbb, hex, tuile) => {
      let u0 = Math.min(X(xa), X(xb)), u1 = Math.max(X(xa), X(xb));
      const z0 = zb + za, z1 = zb + zbb;
      if (k === 0 && !notre && ya < MAQ.y1 && yb > MAQ.y0 && z0 < MAQ.z1 && z1 > MAQ.z0) {   // ne jamais pénétrer la maquette
        if (u1 > MAQ.x0 && u0 < MAQ.x1) { if (u0 < MAQ.x0) u1 = MAQ.x0; else if (u1 > MAQ.x1) u0 = MAQ.x1; else return; }
      }
      if (u1 - u0 < 0.005) return;
      lot.add(cle, boite(u0, u1, ya, yb, z0, z1, tuile), hex);
    };
    // dalle de terrasse (pour notre travée au niveau +1, c'est la « dalle supérieure » de la maquette)
    if (!(notre && k === 1)) ajout('uni', -0.1, 4.45, 0.25, 1.8, -0.18, 0, 0x9a978f);
    // mur du fond de terrasse : briques, linteau, baie vitrée
    ajout('uni', -0.1, 0.43, 0, 0.25, 0, 2.5, 0x8a5b45);
    ajout('uni', 4.18, 4.45, 0, 0.25, 0, 2.5, 0x8a5b45);
    ajout('uni', 0.43, 4.18, 0, 0.25, 2.17, 2.5, 0x9a978f);
    ajout('uni', 0.43, 4.18, 0.03, 0.06, 0.06, 2.17, 0x4f5d66);
    ajout('uni', 0.43, 2.84, 0.06, 0.08, 0.06, 0.8, 0xe4e1d9);
    ajout('uni', 2.84, 2.88, 0.03, 0.10, 0.06, 2.17, 0xc3c8ca);
    ajout('uni', 0.43, 4.18, 0.03, 0.10, 2.13, 2.17, 0xc3c8ca);
    // garde-corps
    if (nervure) {
      ajout('nervure', -0.1, 4.25, 1.62, 1.8, 0, 1.05, 0xffffff, [0.35, 1.05]);
    } else {
      ajout('uni', -0.1, 4.25, 1.725, 1.8, 0, 0.17, 0x9a978f);
      ajout('uni', -0.1, 4.25, 1.725, 1.8, 1.02, 1.08, 0xc3c8ca);
      for (const xp of [0, 1.06, 2.12, 3.18, 4.2]) ajout('uni', xp - 0.02, xp + 0.02, 1.74, 1.78, 0.17, 1.02, 0xc3c8ca);
      ajout('fume', 0.045, 4.18, 1.755, 1.771, 0.17, 1.02, 0x6f7c80);
    }
    // séparation entre terrasses (une seule par paire de travées)
    if (!miroir) {
      ajout('uni', -0.1, 0, 0.25, 1.8, 0, 1.0, 0x6e3434);
      ajout('depoli', -0.09, -0.01, 0.3, 1.75, 1.0, 2.08, 0xdfe4e6);
      ajout('uni', -0.1, 0, 0.25, 1.8, 2.08, 2.12, 0xc3c8ca);
    }
    // partie cuisine : soubassement en L, façade sur rue et fenêtre
    ajout('uni', 4.25, 4.45, 0.25, 1.8, 0, 0.9, 0x9a978f);
    ajout('uni', 4.45, 7.45, 1.72, 1.8, -0.18, 0.9, 0x9a978f);
    ajout('uni', 4.45, 4.6, 0, 1.47, 0, 2.5, 0x9a978f);
    ajout('uni', 4.45, 4.78, 1.47, 1.72, 0.9, 2.5, 0x9a978f);
    ajout('uni', 6.63, 7.45, 1.47, 1.72, 0.9, 2.5, 0x9a978f);
    ajout('uni', 4.78, 6.63, 1.47, 1.72, 2.14, 2.5, 0x9a978f);
    ajout('uni', 4.78, 6.63, 1.58, 1.61, 0.9, 2.14, 0x4f5d66);
    ajout('uni', 4.78, 6.63, 1.56, 1.62, 0.9, 0.94, 0xc3c8ca);
    ajout('uni', 5.69, 5.73, 1.56, 1.62, 0.94, 2.14, 0xc3c8ca);
    if (!(notre && k === -1)) ajout('uni', 4.45, 7.45, 1.47, 1.72, 2.5, 2.68, 0x9a978f);
  }
  const iMin = Math.round((I.x_min + 0.1) / T), iMax = Math.round((I.x_max + 0.1) / T) - 1;
  for (let i = iMin; i <= iMax; i++)
    for (let k = -niveauxBas; k <= I.etages_dessus; k++)
      if (!(i === 0 && k === 0)) travee(i, k);
  const bx0 = -0.1 + iMin * T, bx1 = -0.1 + (iMax + 1) * T;
  // rez-de-chaussée, toiture, pignons
  lot.add('uni', boite(bx0, bx1, -I.profondeur, 1.2, ZS + 0.15, zRez), 0x8f8c85);
  for (let x = bx0 + 1.5; x < bx1 - 3; x += 5.2) lot.add('uni', boite(x, x + 3.2, 1.2, 1.24, ZS + 0.4, zRez - 0.5), 0x3f4a52);
  lot.add('uni', boite(bx0, bx1, -I.profondeur, 1.8, zToit - 0.18, zToit), 0x9a978f);
  lot.add('uni', boite(bx0, bx1, 1.62, 1.8, zToit, zToit + 0.9), 0x9a978f);
  for (const [xa, xb] of [[bx0 - 0.3, bx0], [bx1, bx1 + 0.3]]) lot.add('uni', boite(xa, xb, -I.profondeur, 1.8, ZS + 0.15, zToit + 0.9), 0x938f86);
  // arrière des logements (masqué par la façade, ferme les volumes)
  lot.add('uni', boite(bx0, bx1, -I.profondeur, -6.1, zRez, zToit - 0.18), 0x8f8c85);

  // ---------- rangées de maisons bruxelloises
  const M = P.maisons_en_face;
  function rangee(x0, x1, yFront, sens, profondeur, etages, cible, avecDetails) {
    let x = x0;
    while (x < x1) {
      const nb = 2 + Math.floor(rnd() * (M.baies[1] - M.baies[0] + 1));
      const w = nb * M.largeur_baie;
      const et = etages[0] + Math.floor(rnd() * (etages[1] - etages[0] + 1));
      const h = et * M.hauteur_niveau + entre(-0.3, 0.6);
      const v = Math.floor(rnd() * FACADES.length);
      const ya = sens > 0 ? yFront : yFront - profondeur, yb = sens > 0 ? yFront + profondeur : yFront;
      const tl = 0.86 + rnd() * 0.2, teinte = new THREE.Color(tl, tl * (0.97 + rnd() * 0.05), tl * (0.94 + rnd() * 0.06)).getHex();
      if (avecDetails) {
        cible.add('rez' + v, boite(x, x + w, ya, yb, ZS + 0.15, ZS + HREZ, [10.4, HREZ]), teinte);
        cible.add('facade' + v, boite(x, x + w, ya, yb, ZS + HREZ, ZS + h, TUILE_FACADE), teinte);
        if (et >= 4 && rnd() < 0.35) {                                        // bow-window sur une travée
          const xb = x + M.largeur_baie * Math.floor(rnd() * nb);
          const yv = sens > 0 ? [yFront - 0.7, yFront] : [yFront, yFront + 0.7];
          cible.add('facade' + v, boite(xb, xb + M.largeur_baie, yv[0], yv[1], ZS + HREZ + 0.3, ZS + h - M.hauteur_niveau, TUILE_FACADE), teinte);
          cible.add('uni', boite(xb - 0.05, xb + M.largeur_baie + 0.05, yv[0] - 0.05, yv[1], ZS + h - M.hauteur_niveau, ZS + h - M.hauteur_niveau + 0.18), 0xe6e1d5);
        }
      } else {
        cible.add('facade' + v, boite(x, x + w, ya, yb, ZS + 0.15, ZS + h, TUILE_FACADE), teinte);
      }
      if (avecDetails) {
        const yc = sens > 0 ? [yFront - 0.35, yFront + 0.2] : [yFront - 0.2, yFront + 0.35];
        cible.add('uni', boite(x, x + w, yc[0], yc[1], ZS + h - 0.4, ZS + h), 0xe6e1d5);
      }
      const t = rnd();
      if (t < 0.7) {
        const couleur = choix([0x545a63, 0x4a4f57, 0x5d6168, 0x9a4e36, 0xa6603f, 0x84432f]);
        cible.add('toit', toit(x, x + w, ya, yb, ZS + h, entre(3.0, 5.0)), couleur, { amb: 0.7, dif: 0.35 });
        if (avecDetails && rnd() < 0.45) {                                     // lucarne côté rue
          const xl = x + entre(0.8, Math.max(1.0, w - 2.2)), yl = sens > 0 ? yFront + 0.9 : yFront - 0.9;
          const ya2 = Math.min(yl, yl + sens * 1.4), yb2 = Math.max(yl, yl + sens * 1.4);
          cible.add('uni', boite(xl, xl + 1.3, ya2, yb2, ZS + h, ZS + h + 1.6), 0xe6e2d8);
          const yv2 = sens > 0 ? [ya2 - 0.03, ya2] : [yb2, yb2 + 0.03];
          cible.add('uni', boite(xl + 0.25, xl + 1.05, yv2[0], yv2[1], ZS + h + 0.25, ZS + h + 1.35), 0x36424d);
          cible.add('toit', toit(xl - 0.1, xl + 1.4, ya2 - 0.1, yb2 + 0.1, ZS + h + 1.6, 0.6), couleur, { amb: 0.7, dif: 0.35 });
        }
        if (rnd() < 0.6) {
          const xc = x + entre(0.5, w - 1.2);
          cible.add('uni', boite(xc, xc + 0.7, (ya + yb) / 2 - 0.4, (ya + yb) / 2 + 0.4, ZS + h + 1.5, ZS + h + 5.2), choix([0x8a5b45, 0x9b8e7e]));
        }
      } else {
        cible.add('uni', boite(x, x + w, ya, yb, ZS + h, ZS + h + 0.5), 0x8d8a83);
      }
      x += w + (rnd() < 0.08 ? entre(0.5, 2) : 0);
    }
  }
  rangee(X0 + 80, X1, M.y_facade, +1, 12, M.etages, lot, true);                 // en face
  rangee(-420, I.x_min - 0.4, 1.8, -1, 12, [4, 6], lot, true);                // notre côté, vers la ville
  rangee(I.x_max + 0.4, X1, 1.8, -1, 12, [4, 6], lot, true);                  // notre côté, vers la basilique
  rangee(X0 + 80, -420, 1.8, -1, 12, [4, 6], lotLoin, false);
  rangee(-700, X1, M.y_facade + 16, +1, 14, [3, 6], lotLoin, false);          // îlot arrière
  rangee(-700, X1, M.y_facade + 36, +1, 14, [4, 7], lotLoin, false);

  // ---------- basilique de Koekelberg (volumes simplifiés), au bout de la perspective
  const B = P.basilique, bxF = B.x_facade, by = B.y_axe;
  const BRQ = 0x7a6352, PIE = 0xb4a690, CUI = 0x5d9f8e;
  const lotBas = new Lot();
  const bas = (dx0, dx1, dy0, dy1, z0, z1, c) => lotBas.add('uni', boite(bxF + dx0, bxF + dx1, by + dy0, by + dy1, ZS + z0, ZS + z1), c);
  bas(0, 16, -16, 16, 0, 26, BRQ);                                            // avant-corps
  bas(-5, 0, -10, 10, 0, 18, PIE);                                            // portique
  for (const dy of [-6.5, 0, 6.5]) bas(-5.3, -5.0, dy - 2, dy + 2, 2, 14, 0x3b3530);   // trois arcs sombres
  bas(-0.4, 0, -7, 7, 19, 33, PIE);                                           // grande verrière
  bas(-0.6, -0.4, -6, 6, 20, 32, 0x4a4f55);
  lotBas.add('toit', toit(bxF, bxF + 70, by - 13, by + 13, ZS + 26, 16), CUI, { amb: 0.75, dif: 0.3 });
  for (const s of [-1, 1]) {
    const ty = by + s * 17;
    // tours Art déco à gradins, nervures verticales
    lotBas.add('uni', boite(bxF + 1, bxF + 13, ty - 5, ty + 5, ZS, ZS + 40), BRQ);
    lotBas.add('uni', boite(bxF + 2.2, bxF + 11.8, ty - 3.8, ty + 3.8, ZS + 40, ZS + 52), BRQ);
    lotBas.add('uni', boite(bxF + 3.2, bxF + 10.8, ty - 2.8, ty + 2.8, ZS + 52, ZS + 60), PIE);
    lotBas.add('uni', boite(bxF + 4, bxF + 10, ty - 2.1, ty + 2.1, ZS + 60, ZS + 64), PIE);
    for (const [ox, oy] of [[1, -5], [1, 5], [13, -5], [13, 5]]) lotBas.add('uni', boite(bxF + ox - 0.6, bxF + ox + 0.6, ty + oy - 0.6, ty + oy + 0.6, ZS, ZS + 44), 0x6b5646);
    for (const oy of [-1.6, 0, 1.6]) lotBas.add('uni', boite(bxF + 1.9, bxF + 2.2, ty + oy - 0.35, ty + oy + 0.35, ZS + 41, ZS + 51), 0x3b3530);
    lotBas.add('uni', cylindre(bxF + 7, ty, ZS + 64, ZS + 66, 2.4, 16), PIE);
    lotBas.add('uni', dome(bxF + 7, ty, ZS + 66, 2.4, 3.6, 16), CUI);
    lotBas.add('uni', cylindre(bxF + 7, ty, ZS + 69.6, ZS + 72.5, 0.16, 6), 0x3f3f3f);
    lotBas.add('uni', boite(bxF + 6.2, bxF + 7.8, ty - 0.1, ty + 0.1, ZS + 71.2, ZS + 71.5), 0x3f3f3f);
    bas(16, 70, s * 14, s * 24, 0, 20, BRQ);                                  // bas-côtés
    lotBas.add('toit', toit(bxF + 16, bxF + 70, by + Math.min(s * 14, s * 24), by + Math.max(s * 14, s * 24), ZS + 20, 4), CUI, { amb: 0.75, dif: 0.3 });
  }
  bas(16, 70, -14, 14, 0, 26, BRQ);
  bas(60, 145, -36, 36, 0, 40, BRQ);                                          // corps central
  lotBas.add('toit', toit(bxF + 60, bxF + 145, by - 36, by + 36, ZS + 40, 7), CUI, { amb: 0.75, dif: 0.3 });
  const DX = bxF + 102;
  lotBas.add('uni', cylindre(DX, by, ZS + 40, ZS + 44, 24, 40), PIE);           // socle du tambour
  lotBas.add('uni', cylindre(DX, by, ZS + 44, ZS + 57, 21, 40), 0x8c7a66);      // tambour
  for (let i = 0; i < 28; i++) {                                              // colonnade du tambour
    const a = i / 28 * Math.PI * 2;
    lotBas.add('uni', cylindre(DX + Math.cos(a) * 22.2, by + Math.sin(a) * 22.2, ZS + 44, ZS + 57, 0.55, 6), PIE);
  }
  lotBas.add('uni', cylindre(DX, by, ZS + 57, ZS + 59.5, 23.2, 40), PIE);       // corniche
  lotBas.add('uni', cylindre(DX, by, ZS + 59.5, ZS + 62, 20.5, 40), BRQ);
  // dôme vert-de-gris à côtes : bandes plus sombres tous les 15°
  const gDome = ombrer(dome(DX, by, ZS + 62, 20.5, 24, 48), CUI, { amb: 0.72, dif: 0.38 });
  { const pd = gDome.attributes.position, cd = gDome.attributes.color;
    for (let i = 0; i < pd.count; i++) {
      const ang = Math.atan2(pd.getZ(i) + by, pd.getX(i) - DX);
      const cote = Math.abs(Math.sin(ang * 12));
      const k = cote < 0.12 ? 0.72 : 1.0;
      cd.setXYZ(i, cd.getX(i) * k, cd.getY(i) * k, cd.getZ(i) * k);
    } }
  if (!lotBas.m.has('uni')) lotBas.m.set('uni', []);
  lotBas.m.get('uni').push(gDome);
  lotBas.add('uni', cylindre(DX, by, ZS + 85.5, ZS + 92, 3.0, 16), PIE);        // lanternon
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; lotBas.add('uni', cylindre(DX + Math.cos(a) * 3.1, by + Math.sin(a) * 3.1, ZS + 86, ZS + 92, 0.25, 5), 0xd0c4ae); }
  lotBas.add('uni', dome(DX, by, ZS + 92, 3.2, 3.4, 16), CUI);
  lotBas.add('uni', cylindre(DX, by, ZS + 95.4, ZS + 99.5, 0.25, 6), 0x3f3f3f);
  lotBas.add('uni', boite(DX - 1.2, DX + 1.2, by - 0.15, by + 0.15, ZS + 98, ZS + 98.4), 0x3f3f3f);

  const basilique3D = new THREE.Group(); basilique3D.name = 'Basilique · volumes 3D';
  lotBas.maillages(mats).forEach(m => basilique3D.add(m));
  groupe.add(basilique3D);
  // Vue photographique : découpe de Vue_basilique_terrasse2 (ciel retiré), sur un panneau tourné vers
  // l'appartement. Échelle : la croix (≈ 93 m au-dessus du sol) et la base du portail donnent 0,176 m par pixel source.
  let basiliquePhoto = null;
  if (IMG.basilique) {
    const tex = new THREE.Texture(IMG.basilique); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
    const mpx = B.echelle_m_par_px || 0.176, texPx = 1024 / 2;          // texture : recadrage agrandi ×2 dans 1024 px
    const larg = texPx * mpx, haut = larg;                               // 1024 px de texture = 512 px source
    const geo = new THREE.PlaneGeometry(larg, haut);
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color: new THREE.Color(1.08, 1.06, 1.04) });
    basiliquePhoto = new THREE.Mesh(geo, mat); basiliquePhoto.name = 'Basilique · vue photographique';
    // bas de la texture (8 px de marge) = base du recadrage, 90 px source au-dessus de la base du portail
    const zBasTex = ZS + (1525 - 1435) * mpx - (8 / 2) * mpx;
    // Placement : le dôme de la photo (à 75 % de la largeur de la texture) est aligné sur la direction du
    // dôme des volumes 3D validés (P002.1), vu depuis le garde-corps ; le panneau reste à la profondeur
    // du milieu de la basilique. L'échelle (m par pixel) n'est pas modifiée.
    const oeil = new THREE.Vector3(3.6, 0, -1.9), versDome = new THREE.Vector3(DX, 0, -by).sub(oeil).normalize();
    const pos = oeil.clone().addScaledVector(versDome, (bxF + 55 - oeil.x) / versDome.x);
    pos.addScaledVector(new THREE.Vector3().crossVectors(versDome, new THREE.Vector3(0, 1, 0)).normalize(), -0.25 * larg);
    basiliquePhoto.position.set(pos.x, zBasTex + haut / 2, pos.z);
    basiliquePhoto.lookAt(new THREE.Vector3(3.6, zBasTex + haut / 2, -1.9));
    basiliquePhoto.renderOrder = 1;
    groupe.add(basiliquePhoto);
  }
  const reglerBasilique = photo => {
    if (basiliquePhoto) basiliquePhoto.visible = !!photo;
    basilique3D.visible = !(photo && basiliquePhoto);
  };
  reglerBasilique(OPT.basiliquePhoto !== false);

  // ---------- silhouettes lointaines (tours de la ville)
  for (let i = 0; i < 26; i++) {
    const loin = i < 16;
    const x = loin ? entre(-2600, -1300) : entre(-900, 300), y = loin ? entre(-500, 900) : entre(700, 1800);
    const w = entre(18, 40), h = entre(45, 135);
    lotLoin.add('uni', boite(x, x + w, y, y + entre(18, 35), ZS, ZS + h), choix([0x9aa3ab, 0xa8adb0, 0x8e979e]));
  }

  // ---------- fusion
  lot.maillages(mats).forEach(m => groupe.add(m));
  lotLoin.maillages(mats).forEach(m => detail.add(m));

  // ---------- arbres (instanciés)
  const A = P.arbres_allee;
  const proches = [], loins = [];
  for (const yr of A.rangs_y) for (let x = X0; x < X1; x += A.espacement) {
    const h = entre(A.hauteur[0], A.hauteur[1]), d = entre(A.diametre_couronne[0], A.diametre_couronne[1]);
    const arbre = { x: x + entre(-1, 1), y: yr + entre(-0.6, 0.6), h, d };
    (Math.abs(x) < 300 ? proches : loins).push(arbre);
  }
  for (let i = 0; i < 420; i++) {                                              // parc devant la basilique
    loins.push({ x: entre(B.parc_x[0], B.parc_x[1]), y: entre(-90, 130), h: entre(12, 20), d: entre(7, 11) });
  }
  // V001.6 : sur téléphone (OPT.leger), couronnes de l'allée à facettes moins fines (2,4 fois moins de triangles)
  const couronneProche = OPT.leger ? geoCouronne(13, 8, 6, 3) : geoCouronne(13, 12, 8, 3), couronneLoin = geoCouronne(6, 8, 6, 5);
  const tronc = ombrer(new THREE.CylinderGeometry(0.22, 0.32, 1, 7).translate(0, 0.5, 0), 0x4b3c2e);
  const matArbre = new THREE.MeshBasicMaterial({ vertexColors: true });
  let verts = [0x5b8a36, 0x4c7a2d, 0x6a9a3c, 0x557f33, 0x7aa044, 0x456f2a, 0x8aa84a];
  let matCouronne = matArbre;
  if (IMG.feuillage) {
    // couronnes texturées par le feuillage photographié (Vue_terrasse_1) ; teintes d'instance proches du blanc
    const tf = new THREE.Texture(IMG.feuillage); tf.colorSpace = THREE.SRGBColorSpace; tf.wrapS = tf.wrapT = THREE.RepeatWrapping;
    tf.repeat.set(3, 2); tf.anisotropy = 4; tf.needsUpdate = true;
    // gain de couleur : compense l'ombrage précalculé (sommets) pour retrouver la luminosité moyenne
    // du feuillage photographié, avec un léger retour vers le vert (photo prise par temps couvert)
    matCouronne = new THREE.MeshBasicMaterial({ vertexColors: true, map: tf, color: new THREE.Color(1.32, 1.36, 1.2) });
    verts = [0xffffff, 0xeef6e2, 0xf8fff0, 0xe2ecd6, 0xfff8e8, 0xd8e6cc, 0xf2f2e0];
  }
  const fabrique = (liste, cible, nom, couronne) => {
    const couronnes = liste.map(a => ({ x: a.x, y: a.y, z: ZS + a.h - a.d * 0.42, sx: a.d / 2, sy: a.d / 2, sz: a.d * 0.42, rot: rnd() * 6.28, couleur: choix(verts) }));
    const troncs = liste.map(a => ({ x: a.x, y: a.y, z: ZS, sx: 1, sy: 1, sz: a.h - a.d * 0.5, rot: 0 }));
    cible.add(instances(couronne, matCouronne, couronnes, 'couronnes ' + nom));
    cible.add(instances(tronc, matArbre, troncs, 'troncs ' + nom));
    return couronnes;
  };
  const instProches = fabrique(proches, groupe, 'allée', couronneProche);
  const instLoins = fabrique(loins, detail, 'lointains', couronneLoin);

  // Cartes de feuillage découpées (alphaTest, sans transparence triée) sur le pourtour des couronnes :
  // elles cassent la silhouette sphérique. Arbres de l'allée seulement ; cartes plus nombreuses en Élevé.
  const feuillage = new THREE.Group(); feuillage.name = 'Feuillage détaillé';
  if (IMG.cartes) {
    const tc = new THREE.Texture(IMG.cartes); tc.colorSpace = THREE.SRGBColorSpace; tc.anisotropy = 4; tc.needsUpdate = true;
    const matCartes = new THREE.MeshBasicMaterial({ map: tc, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, color: new THREE.Color(1.22, 1.26, 1.12) });
    const geoCartes = (nb, graine) => {
      const r = aleatoire(graine), parts = [];
      for (let i = 0; i < nb; i++) {
        const th = r() * Math.PI * 2, ph = Math.acos(1 - 2 * Math.pow(r(), 0.8));   // plutôt sur le haut et les côtés
        const n = new THREE.Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
        if (n.y < -0.45) n.y = -0.45 + r() * 0.2;
        n.normalize();
        const t = 0.55 + r() * 0.35;
        const q = new THREE.PlaneGeometry(t, t * 0.9);
        const uv = q.attributes.uv; const variante = r() < 0.5 ? 0 : 0.5;
        for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 0.5 + variante);
        const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), n, new THREE.Vector3(0, 1, 0));
        q.applyMatrix4(new THREE.Matrix4().makeRotationZ(r() * Math.PI * 2));
        q.applyMatrix4(m);
        const p = n.clone().multiply(new THREE.Vector3(1.0, 0.95, 1.0)).multiplyScalar(0.82 + r() * 0.3);
        q.translate(p.x, p.y, p.z);
        parts.push(ombrer(q, 0xffffff, { amb: 0.62, dif: 0.5, degrade: y => 0.7 + 0.3 * THREE.MathUtils.clamp((y + 1) / 2, 0, 1) }));
      }
      return mergeGeometries(parts, false);
    };
    feuillage.add(instances(geoCartes(OPT.qualite === 'eleve' ? 46 : 30, 21), matCartes, instProches, 'cartes de feuillage allée'));
    const detailCartes = instances(geoCartes(14, 23), matCartes, instLoins.slice(0, Math.min(instLoins.length, 340)), 'cartes de feuillage lointaines');
    detailCartes.name = 'cartes lointaines'; detailCartes.visible = OPT.qualite === 'eleve';
    feuillage.add(detailCartes);
  }
  groupe.add(feuillage);

  // Ombres douces des arbres sur la rue et les pelouses (taches précalculées, décalées à l'opposé du soleil)
  const ombres = new THREE.Group(); ombres.name = 'Ombres des arbres';
  {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const cx2 = cv.getContext('2d'); const gr = cx2.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.38)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    cx2.fillStyle = gr; cx2.fillRect(0, 0, 128, 128);
    const tO = new THREE.CanvasTexture(cv);
    const matO = new THREE.MeshBasicMaterial({ map: tO, transparent: true, depthWrite: false, color: 0x1e2a1a,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const geoO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const dx = SOLEIL.x / SOLEIL.y, dzt = SOLEIL.z / SOLEIL.y;          // décalage par mètre de hauteur
    const liste = proches.concat(loins.slice(0, 200)).map(a => {
      const hc = a.h - a.d * 0.42;
      return { x: a.x - dx * hc, y: a.y + dzt * hc, z: ZS + 0.17, sx: a.d * 1.25, sy: a.d * 1.05, sz: 1, rot: rnd() * 3 };
    });
    const im = instances(geoO, matO, liste, 'ombres des arbres'); im.renderOrder = 1;
    ombres.add(im);
  }
  groupe.add(ombres);

  // ---------- voitures garées : 5 modèles détaillés près de l'appartement, version simple au loin
  const cp = R.chaussee_proche, cl = R.chaussee_lointaine;
  const voitures = construireVoitures({
    ZS, x0: -450, x1: X1 - 10, rnd, qualite: OPT.qualite,
    garder: OPT.leger ? x => Math.abs(x) <= 200 : null,   // V001.6 : téléphone, voitures à moins de 200 m seulement
    portee: OPT.qualite === 'eleve' ? 130 : 90,   // tronçons de 80 m : détaillé jusqu'à ±80 m (Moyen) ou ±160 m (Élevé), allégé au-delà
    lignes: [{ y: cp[0] + 1.05, sens: 1 }, { y: cp[1] - 1.05, sens: 1 }, { y: cl[0] + 1.05, sens: -1 }, { y: cl[1] - 1.05, sens: -1 }],
  });
  groupe.add(voitures.groupe);

  // ---------- lampadaires de l'allée
  const lamp = [];
  for (const yl of [a0 + 1.9, a1 - 1.9]) for (let x = -450; x < X1; x += 24) lamp.push({ x, y: yl, z: ZS, sx: 1, sy: 1, sz: 1 });
  const geoLamp = mergeGeometries([
    ombrer(cylindre(0, 0, 0, 5.6, 0.09, 8), 0x2f3b34),
    ombrer(new THREE.SphereGeometry(0.32, 10, 8).translate(0, 5.8, 0), 0xf3ead0, { amb: 0.95, dif: 0.1 }),
  ], false);
  groupe.add(instances(geoLamp, new THREE.MeshBasicMaterial({ vertexColors: true }), lamp, 'lampadaires'));

  // ---------- ciel
  const C = P.ciel;
  const cielProcedural = textureCiel(C, null), cielPhoto = IMG.ciel ? textureCiel(C, IMG) : null;
  const ciel = new THREE.Mesh(new THREE.SphereGeometry(3500, 48, 24),
    new THREE.MeshBasicMaterial({ map: cielPhoto || cielProcedural, side: THREE.BackSide, fog: false, depthWrite: false }));
  ciel.name = 'Extérieur · ciel'; ciel.renderOrder = -10; ciel.frustumCulled = false;
  groupe.add(ciel);

  const fog = new THREE.Fog(new THREE.Color(C.horizon), C.brouillard[0], C.brouillard[1]);
  const materiauxExt = new Set();
  groupe.traverse(o => { if (o.isMesh && o !== ciel) { materiauxExt.add(o.material); if (!o.material.userData.couleurBase) o.material.userData.couleurBase = o.material.color.clone(); } });
  return {
    groupe, detail, fog, couleurHorizon: new THREE.Color(C.horizon),
    suivreCamera(camera) { ciel.position.copy(camera.position); },
    // Variation très lente de la lumière du jour et dérive des nuages
    reglerBasilique,
    reglerFeuillage(actif, qualite) { feuillage.visible = !!actif; const l = feuillage.getObjectByName('cartes lointaines'); if (l) l.visible = qualite === 'eleve'; },
    reglerOmbresArbres(actif) { ombres.visible = !!actif; },
    reglerVoitures(detaillees) { voitures.regler(detaillees); },
    nbVoitures: voitures.nb,
    // Reflets de la rue sur les carrosseries et les vitres : une capture (cube de 128 px) au chargement,
    // depuis le milieu de la chaussée, voitures masquées pendant la capture.
    capturerRefletsVoitures(renderer, scene) {
      const rt = new THREE.WebGLCubeRenderTarget(128);
      const cam = new THREE.CubeCamera(0.3, 4000, rt);
      cam.position.set(0, ZS + 1.3, -(cp[0] + cp[1]) / 2);
      voitures.groupe.visible = false; ciel.position.copy(cam.position);
      cam.update(renderer, scene);
      voitures.groupe.visible = true;
      for (const m of voitures.materiauxReflets) { m.envMap = rt.texture; m.needsUpdate = true; }
      return rt.texture;
    },
    reglerCielPhoto(actif) { ciel.material.map = actif && cielPhoto ? cielPhoto : cielProcedural; ciel.material.needsUpdate = true; },
    reglerLumiere(k, dt) {
      for (const m of materiauxExt) m.color.copy(m.userData.couleurBase).multiplyScalar(k);
      ciel.rotation.y += (dt || 0) * 0.0012;
    },
  };
}
