// Grille de collision 2D simplifiée, indépendante du modèle visuel.
// Générée par scripts/exporter_visite.py. Coordonnées Blender (X, Y) en mètres.
// bloc = 1 : obstacle entre 0,20 m et 1,90 m, ou absence de sol.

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
    this.depart = d.depart_blender;
  }

  _bloque(i, j) {
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return true;
    return this.bloc[j * this.nx + i] === 1;
  }

  // Un cercle de rayon r centré en (x, y) est-il libre ?
  cercleLibre(x, y, r) {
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
    const i = Math.floor((x - this.xmin) / this.pas), j = Math.floor((y - this.ymin) / this.pas);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return 0;
    const v = this.solCm[j * this.nx + i];
    return v ? (v - 50) / 100 : 0;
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

// Pièce courante, d'après le plan de la maquette (coordonnées Blender).
export function nomPiece(x, y) {
  if (y > 0.06) return x > 4.45 ? "Cuisine" : "Terrasse";
  if (x < 4.55) return "Salon";
  if (y > -1.9) return "Cuisine";
  if (y > -4.0) return "Salle de bain";
  return "Patio d’entrée";
}
