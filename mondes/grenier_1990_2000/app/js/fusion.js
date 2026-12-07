// ROOM 1990–2000 · P001.0 — Fusion d'affichage des maillages statiques.
// Le GLB garde chaque pièce séparée (futures interactions : hi-fi, luminaires, Velux, ordinateur…).
// À l'affichage seulement, les maillages qui partagent un même matériau et les mêmes attributs sont
// regroupés en un seul maillage : beaucoup moins d'appels de rendu, donc moins de travail pour le processeur.
// Les objets d'origine restent dans la scène, masqués, avec leur nom : une version future pourra
// exclure un groupe de la fusion (option « exclure ») pour l'animer.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const signature = g => Object.keys(g.attributes).sort().map(k => {
  const a = g.attributes[k]; return `${k}:${a.itemSize}:${a.array.constructor.name}:${a.normalized}`;
}).join('|') + (g.index ? '|i' : '|n');

export function fusionnerStatiques(racine, parent, { exclure = new Set(), seulement = null } = {}) {
  racine.updateMatrixWorld(true);
  const groupes = new Map();
  racine.traverse(o => {
    if (!o.isMesh || exclure.has(o) || (seulement && !seulement.has(o)) || Array.isArray(o.material) || o.userData.ciel) return;
    const k = o.material.uuid + '#' + signature(o.geometry);
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k).push(o);
  });
  let avant = 0, apres = 0, echecs = 0;
  const fusions = [];
  for (const liste of groupes.values()) {
    avant += liste.length;
    if (liste.length < 2) { apres += 1; continue; }
    const geoms = liste.map(o => {
      const g = o.geometry.index ? o.geometry.clone() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      // une échelle négative inverse l'ordre des sommets : on rétablit l'orientation des faces
      if (o.matrixWorld.determinant() < 0 && g.index) {
        const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
      }
      return g;
    });
    const fus = mergeGeometries(geoms, false);
    geoms.forEach(g => g.dispose());
    if (!fus) { echecs++; apres += liste.length; continue; }
    fus.computeBoundingSphere(); fus.computeBoundingBox();
    const m = new THREE.Mesh(fus, liste[0].material);
    m.name = 'Fusion · ' + (liste[0].material.name || 'matériau');
    m.userData.fusionnes = liste.map(o => o.name);
    m.matrixAutoUpdate = false; m.renderOrder = liste[0].renderOrder;
    parent.add(m); fusions.push(m);
    for (const o of liste) o.visible = false;
    apres += 1;
  }
  return { avant, apres, echecs, fusions };
}
