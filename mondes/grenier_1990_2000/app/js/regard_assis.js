// ROOM 1990–2000 · P001.5.1 — Regard libre en position assise et chaise pivotante.
//
// Deux mouvements, une seule souris :
//  · la TÊTE tourne tout de suite avec la souris (± 70° par rapport au buste, haut/bas réalistes) ;
//  · la CHAISE suit le regard : au-delà de 34° de tête, elle pivote doucement vers le regard (sans changer
//    ce que l'on voit) ; si l'on pousse la souris au-delà de la butée de la tête, la chaise tourne aussitôt
//    d'autant. On peut ainsi faire le tour complet de la pièce sans jamais « bloquer ».
// Chaise : le modèle V001.5 est un seul objet (6 matériaux). Sans toucher au GLB, ses triangles sont répartis
// à l'exécution entre le piétement fixe (étoile, roulettes, bas de colonne, sous 0,26 m) et l'assise
// pivotante (siège, dossier, accoudoirs), qui tourne autour de l'axe réel de la colonne (origine du modèle,
// à ± 2 mm). Les attributs de sommets sont partagés : aucune géométrie copiée.
// Encombrement mesuré sur la scène (scripts/balayage_chaise.py → docs/BALAYAGE_CHAISE_P001.5.1.json) :
// rapprochée du bureau, l'assise pivote librement jusqu'à ≈ 95° ; au-delà le dossier atteindrait le bureau.
// Elle recule alors progressivement jusqu'à sa place d'origine (10 cm), atteinte à 130° : marge ≥ 5 cm
// partout, ≥ 8 cm dos au bureau. Le recul découle toujours de l'angle : il ne peut pas « dériver ».
import * as THREE from 'three';

const HAUTEUR_PIETEMENT = 0.26;               // m, repère local de la chaise
const TETE_MAX = THREE.MathUtils.degToRad(70); // rotation de la tête par rapport au buste
const TETE_CONFORT = THREE.MathUtils.degToRad(34);
const SUIVI_CHAISE = 2.2, SUIVI_MAX = 1.3;    // rad/s par rad d'écart ; plafond (rad/s)
const PITCH_MIN = -1.25, PITCH_MAX = 1.30;     // ≈ −72° (clavier, sol) · +74° (plafond, Velux)
const VITESSE_CLAVIER = 1.1;                   // rad/s : Q/D ou flèches font pivoter la chaise
const lisse = t => t * t * (3 - 2 * t);
const Y = new THREE.Vector3(0, 1, 0);

// recul (m) nécessaire pour que l'assise tournée de theta ne touche rien (balayage de la scène)
export function reculPour(theta) {
  const a = Math.abs(Math.atan2(Math.sin(theta), Math.cos(theta)));
  const t = THREE.MathUtils.clamp((a - THREE.MathUtils.degToRad(90)) / THREE.MathUtils.degToRad(40), 0, 1);
  return lisse(t);   // fraction du rapprochement (0 : contre le bureau, 1 : place d'origine)
}

export class RegardAssis {
  constructor(chaise) {
    this.chaise = chaise; this.assise = null;
    this.theta = 0; this.tete = 0; this.pitch = 0;
    this.clavier = 0; this._v = new THREE.Vector3();
    if (chaise) this._separer(chaise);
  }

  // piétement / assise : répartition des triangles par hauteur (repère local de la chaise)
  _separer(chaise) {
    const assise = this.assise = new THREE.Group(); assise.name = 'Chaise · assise pivotante (P001.5.1)';
    const maillages = []; chaise.traverse(o => { if (o.isMesh) maillages.push(o); });
    let nb = { fixe: 0, pivot: 0 };
    for (const m of maillages) {
      const g = m.geometry, pos = g.attributes.position;
      const idx = g.index ? g.index.array : Array.from({ length: pos.count }, (_, i) => i);
      // la matrice locale du maillage dans la chaise (identité pour un export glTF multi-matériaux)
      m.updateMatrix(); const M = m.matrix, v = new THREE.Vector3();
      const haut = [], bas = [];
      for (let t = 0; t < idx.length; t += 3) {
        let ymax = -Infinity;
        for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, idx[t + k]).applyMatrix4(M); ymax = Math.max(ymax, v.y); }
        (ymax > HAUTEUR_PIETEMENT ? haut : bas).push(idx[t], idx[t + 1], idx[t + 2]);
      }
      nb.fixe += bas.length / 3; nb.pivot += haut.length / 3;
      if (!haut.length) continue;
      if (!bas.length) { assise.add(m); continue; }   // entièrement pivotant : on déplace le maillage
      const g2 = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) g2.setAttribute(k, a);
      const Tab = pos.count > 65535 ? Uint32Array : Uint16Array;
      g2.setIndex(new THREE.BufferAttribute(new Tab(haut), 1)); g.setIndex(new THREE.BufferAttribute(new Tab(bas), 1));
      g.computeBoundingSphere(); g2.computeBoundingSphere(); g.computeBoundingBox(); g2.computeBoundingBox();
      const m2 = new THREE.Mesh(g2, m.material); m2.name = m.name + ' · assise';
      m2.matrixAutoUpdate = false; m2.matrix.copy(m.matrix); m2.userData = { ...m.userData };
      assise.add(m2);
    }
    chaise.add(assise); assise.updateMatrixWorld(true);
    this.triangles = nb;
  }

  // le visiteur s'assoit : mémoire de la pose de référence validée (P001.1)
  debuter(ref, axe) {
    this.ref = ref;                                   // { pos, yaw, pitch } face au CRT
    this.axe = axe.clone();                           // axe de la colonne, chaise rapprochée (monde)
    this.decalage = ref.pos.clone().sub(axe); this.decalage.y = 0;   // les yeux par rapport à l'axe
    this.theta = 0; this.tete = 0; this.pitch = ref.pitch; this.clavier = 0;
  }
  // depuis une pose de caméra quelconque (fin de transition) : la chaise garde son angle, la tête prend le reste
  reprendre(yaw, pitch, theta = this.theta) {
    this.theta = theta;
    this.tete = THREE.MathUtils.clamp(this._ecart(yaw - this.ref.yaw - theta), -TETE_MAX, TETE_MAX);
    this.pitch = THREE.MathUtils.clamp(pitch, PITCH_MIN, PITCH_MAX);
  }
  _ecart(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  // souris (mouvement relatif, souris capturée) : réponse immédiate, sans lissage
  tourner(dx, dy, sensibilite) {
    this.tete -= dx * sensibilite;
    if (this.tete > TETE_MAX) { this.theta += this.tete - TETE_MAX; this.tete = TETE_MAX; }
    else if (this.tete < -TETE_MAX) { this.theta += this.tete + TETE_MAX; this.tete = -TETE_MAX; }
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sensibilite, PITCH_MIN, PITCH_MAX);
  }

  // par image : la chaise rattrape doucement le regard (le regard, lui, ne bouge pas)
  avancer(dt) {
    if (this.clavier) { this.theta += this.clavier * VITESSE_CLAVIER * dt; }
    const exces = Math.abs(this.tete) - TETE_CONFORT;
    if (exces > 0) {
      const d = Math.sign(this.tete) * Math.min(exces, Math.min(SUIVI_MAX, exces * SUIVI_CHAISE) * dt);
      this.theta += d; this.tete -= d;
    }
    this.theta = this._ecart(this.theta);
  }

  // pose de la caméra pour (theta, tete, pitch) ; rapprochement : fraction 0 (contre le bureau) … 1 (origine)
  pose(theta = this.theta, tete = this.tete, pitch = this.pitch, rapprochement = DECALAGE) {
    const r = reculPour(theta) * rapprochement;
    const p = this.decalage.clone().applyAxisAngle(Y, theta).add(this.axe); p.x += r;
    p.y = this.ref.pos.y;
    return { pos: p, yaw: this.ref.yaw + theta + tete, pitch, recul: r };
  }
  // la chaise : angle de l'assise et recul (le piétement recule avec elle)
  poserChaise(theta, xChaise) {
    if (!this.chaise) return;
    this.chaise.position.x = xChaise;
    if (this.assise) this.assise.rotation.y = theta;
    this.chaise.updateMatrixWorld(true);
  }
}
export const DECALAGE = 0.10;   // m : rapprochement de la chaise au bureau en s'asseyant (P001.1)
