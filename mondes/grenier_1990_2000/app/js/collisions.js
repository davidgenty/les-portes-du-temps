// Grille de collision 2D simplifiée, indépendante du modèle visuel (méthode BRUSSELS APARTMENT 3D).
// Générée par scripts/exporter_visite.py. Coordonnées Blender (X, Y) en mètres.
// bloc = 1 : obstacle pour le corps (pas de sol, trémie, marche au-delà de la limite de l'escalier,
//            meuble, paroi, hauteur libre trop faible).
// plafond  : hauteur libre au-dessus du sol. Sous les rampants, la tête se baisse ; elle ne passe pas
//            là où la hauteur libre est inférieure à plafond_min.

function decoder(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export class GrilleCollision {
  constructor(d) {
    this.pas = d.pas; this.xmin = d.xmin; this.ymin = d.ymin;
    this.nx = d.nx; this.ny = d.ny;
    this.bloc = decoder(d.bloc);
    this.solCm = decoder(d.sol);
    this.plafondCm = d.plafond ? decoder(d.plafond) : null;
    this.plafondMin = d.plafond_min || 1.38;
    this.rayon = d.rayon || 0.17;
    this.depart = d.depart_blender;
  }

  _k(x, y) {
    const i = Math.floor((x - this.xmin) / this.pas), j = Math.floor((y - this.ymin) / this.pas);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return -1;
    return j * this.nx + i;
  }

  _bloque(i, j) {
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return true;
    return this.bloc[j * this.nx + i] === 1;
  }

  // Le corps (cercle de rayon r) est-il libre, et la tête passe-t-elle au centre ?
  cercleLibre(x, y, r) {
    if (this.hauteurLibre(x, y) < this.plafondMin) return false;
    const p = this.pas;
    const i0 = Math.floor((x - r - this.xmin) / p), i1 = Math.floor((x + r - this.xmin) / p);
    const j0 = Math.floor((y - r - this.ymin) / p), j1 = Math.floor((y + r - this.ymin) / p);
    const r2 = r * r;
    for (let j = j0; j <= j1; j++) {
      const cy0 = this.ymin + j * p, cy1 = cy0 + p;
      const dy = y < cy0 ? cy0 - y : (y > cy1 ? y - cy1 : 0);
      for (let i = i0; i <= i1; i++) {
        if (!this._bloque(i, j)) continue;
        const cx0 = this.xmin + i * p, cx1 = cx0 + p;
        const dx = x < cx0 ? cx0 - x : (x > cx1 ? x - cx1 : 0);
        if (dx * dx + dy * dy < r2) return false;
      }
    }
    return true;
  }

  // Hauteur du sol (m) sous le point, 0 par défaut.
  hauteurSol(x, y) {
    const k = this._k(x, y);
    if (k < 0) return 0;
    const v = this.solCm[k];
    return v ? (v - 50) / 100 : 0;
  }

  // Hauteur libre au-dessus du sol (m) ; 3 m par défaut si la grille ne la fournit pas.
  hauteurLibre(x, y) {
    if (!this.plafondCm) return 3;
    const k = this._k(x, y);
    if (k < 0) return 0;
    return (this.plafondCm[k] + 100) / 100;
  }

  // Hauteur libre minimale dans un petit disque autour de la tête (évite de « toucher » la panne en passant).
  hauteurLibreTete(x, y, r = 0.12) {
    let h = this.hauteurLibre(x, y);
    for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
      const k = this._k(x + dx, y + dy);
      if (k >= 0 && !this.bloc[k]) h = Math.min(h, this.hauteurLibre(x + dx, y + dy));
    }
    return h;
  }

  // Déplacement avec glissement le long des obstacles (axes séparés, sous-pas de 4 cm).
  deplacer(pos, dx, dy, r) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.04));
    const sx = dx / n, sy = dy / n;
    for (let k = 0; k < n; k++) {
      if (this.cercleLibre(pos.x + sx, pos.y, r)) pos.x += sx;
      if (this.cercleLibre(pos.x, pos.y + sy, r)) pos.y += sy;
    }
    return pos;
  }
}

// Zone courante, d'après le plan de la maquette V001.5 (coordonnées Blender).
export function nomPiece(x, y) {
  if (y > 0.02) return 'Pièce principale';
  if (y < -1.5) return 'Palier · côté rayonnage';
  if (x > 0.6 && y < -0.5) return 'Palier · arrivée de l’escalier';
  return 'Palier';
}
