// LES PORTES DU TEMPS · V001.0 — adaptateur du monde « Bruxelles » (BRUSSELS APARTMENT 3D P002.7).
//
// Le code de l'appartement n'est pas modifié : l'adaptateur lit et règle ce que la visite expose déjà
// (window.__visite : joueur, grille, scene, camera, musique, tv…). Il fournit à l'orchestrateur :
//   preparer   : position de départ et reprise de la bande originale écrites là où la visite les lit elle-même ;
//   arriver    : point d'arrivée vérifié (collisions), menu d'entrée masqué après un passage, télévision restaurée ;
//   surveiller : déclencheur « porte » — viser la porte d'entrée du patio (« Sortir de l'appartement »), cliquer
//                ou appuyer sur E. La porte de la salle de bains et les placards ne sont pas concernés ;
//   partir     : la porte s'ouvre réellement (rotation sur ses paumelles) sur le noir, pendant le fondu ;
//   sauver     : bande originale (morceau, position, lecture) et télévision (vidéo, position, lecture).
import { poserDepart, pointSur, animer, relacherTouches, capturerSouris, auPremierGeste, indice, attendre, lisse } from './commun.js';

const RAYON_JOUEUR = 0.20;          // même valeur que app/js/main.js de P002.7
const CLE_REPRISE_MUSIQUE = 'visite.musique.reprise';

export default {
  preparer({ cfg, point, etat }) {
    poserDepart(cfg.cle_position, point);
    // la bande originale reprend d'elle-même au chargement si on lui laisse une reprise (mécanisme de P002.4)
    try {
      if (etat?.musique) sessionStorage.setItem(CLE_REPRISE_MUSIQUE, JSON.stringify(etat.musique));
      else sessionStorage.removeItem(CLE_REPRISE_MUSIQUE);
    } catch (e) {}
  },

  async arriver({ w, v, cfg, mode, point, etat, memoire }) {
    const bilan = {};
    if (mode === 'passage') {
      const doc = w.document, acc = doc.getElementById('accueil');
      if (acc) {
        acc.hidden = true;
        // « Commencer la visite » imposerait la musique : après un passage, ce bouton reprend simplement la visite,
        // la bande originale gardant l'état qu'elle avait (choix du propriétaire conservé)
        const btn = doc.getElementById('btn-entrer'), silence = doc.getElementById('btn-entrer-silence');
        if (btn) btn.textContent = 'Reprendre la visite';
        if (silence) silence.hidden = true;
        acc.addEventListener('click', e => {
          if (!e.target.closest || !e.target.closest('#btn-entrer')) return;
          e.stopPropagation(); e.preventDefault();
          v.musique?.premiereInteraction?.();
          const p = v.renderer.domElement.requestPointerLock(); if (p && p.catch) p.catch(() => {});
        }, true);
      }
      if (point) {
        const p = pointSur(v.grille, point, RAYON_JOUEUR, cfg.points.secours);
        const oeil = v.joueur.yeux - v.grille.hauteurSol(v.joueur.x, v.joueur.y);      // hauteur des yeux du visiteur
        Object.assign(v.joueur, { x: p.x, y: p.y, yaw: p.yaw, pitch: p.pitch, penche: 0 });
        v.joueur.yeux = v.grille.hauteurSol(p.x, p.y) + oeil;
        bilan.arrivee = { x: +p.x.toFixed(3), y: +p.y.toFixed(3), controle: p.controle };
      }
    }
    if (etat) {
      bilan.musique = etat.musique ? (etat.musique.enLecture ? 'reprise en lecture' : 'reprise en pause') : 'aucune';
      bilan.television = await restaurerTele(w, v, etat.tele, memoire);
    }
    return bilan;
  },

  verrouiller({ w, v }) { return capturerSouris(w, v); },

  surveiller({ w, v, passages, declencher }) {
    const arrets = passages.filter(p => p.declencheur?.type === 'porte').map(p => surveillerPorte(w, v, p, declencher));
    return () => { arrets.forEach(f => f()); indice(null); };
  },

  async partir({ w, v, passage }) {
    relacherTouches(w); indice(null);
    if (passage.declencheur.type === 'porte') await ouvrirPorte(w, v, passage.declencheur);
  },

  sauver({ w, v, memoire }) {
    const e = { format: 1 };
    try {
      const m = v.musique;
      if (m && m.morceaux?.length) e.musique = { index: m.index, temps: m.audio.currentTime || 0, enLecture: !m.audio.paused || !!m.attenteInteraction };
    } catch (err) { console.warn('[bruxelles] musique non relevée', err); }
    try { e.tele = sauverTele(v, memoire); } catch (err) { console.warn('[bruxelles] télévision non relevée', err); }
    return e;
  },

  aide() {
    return `<table>
      <tr><td><kbd>Z</kbd><kbd>Q</kbd><kbd>S</kbd><kbd>D</kbd> / flèches</td><td>marcher · <kbd>Maj</kbd> courir</td></tr>
      <tr><td><kbd>M</kbd></td><td>bande originale (lecture / pause)</td></tr>
      <tr><td><kbd>T</kbd> / clic sur l'écran</td><td>télévision et sa télécommande</td></tr>
      <tr><td><kbd>F</kbd></td><td>mesures · <kbd>R</kbd> point de départ</td></tr>
    </table>
    <p>Pour rejoindre le grenier : dans le patio d'entrée, viser la porte d'entrée (« Sortir de l'appartement »), puis cliquer ou appuyer sur <kbd>E</kbd>.</p>`;
  },
};

// ------------------------------------------------------------------ déclencheur « porte »
// La porte est visée depuis le centre de la vue (comme la télévision), à moins de distance_max mètres.
// Une action volontaire (clic, E) est nécessaire : approcher ou regarder la porte ne suffit pas.
function surveillerPorte(w, v, passage, declencher) {
  const d = passage.declencheur, vantail = v.scene.getObjectByName(d.objet);
  const boite = vantail && boiteMonde(vantail);
  if (!boite) { console.warn('[bruxelles] porte introuvable :', d.objet); return () => {}; }
  boite.expandByScalar(0.02);
  const cam = v.camera, toile = v.renderer.domElement, dir = cam.position.clone();
  const t0 = w.performance.now(), delai = (d.rearmement?.delai ?? 1.0) * 1000;
  let vise = false, fini = false, tVerrou = 0, id = 0;
  // V001.5 : au doigt (téléphone, tablette), on touche la vue
  const texte = `${d.texte || 'Sortir'} · ${w.document.documentElement.classList.contains('tactile') ? 'toucher' : 'clic ou E'}`;
  const verrou = () => w.document.pointerLockElement === toile;
  const surVerrou = () => { if (verrou()) tVerrou = w.performance.now(); };
  const pas = () => {
    if (fini) return;
    let ok = false;
    if (verrou() && w.performance.now() - t0 > delai && !v.tv?.cinema) {
      cam.getWorldDirection(dir);
      const t = rayonBoite(cam.position, dir, boite);
      ok = t !== null && t <= (d.distance_max ?? 2.0);
    }
    if (ok !== vise) { vise = ok; indice(vise ? texte : null); }
    id = w.requestAnimationFrame(pas);
  };
  const lancer = e => {
    e.stopImmediatePropagation(); e.preventDefault();
    fini = true; indice(null); declencher(passage);
  };
  const touche = e => { if (vise && !fini && e.code === 'KeyE' && !e.repeat) lancer(e); };
  const souris = e => { if (vise && !fini && e.button === 0 && verrou() && w.performance.now() - tVerrou > 400) lancer(e); };
  w.addEventListener('keydown', touche, true);
  w.addEventListener('mousedown', souris, true);
  w.document.addEventListener('pointerlockchange', surVerrou);
  surVerrou();
  id = w.requestAnimationFrame(pas);
  return () => {
    fini = true; try { w.cancelAnimationFrame(id); } catch (e) {}
    w.removeEventListener('keydown', touche, true); w.removeEventListener('mousedown', souris, true);
    w.document.removeEventListener('pointerlockchange', surVerrou);
  };
}
// boîte englobante (repère du monde) d'un objet de la maquette, maillage simple ou groupe multi-matériaux
function premierMaillage(o) { let m = null; o.traverse(x => { if (!m && x.isMesh && x.geometry) m = x; }); return m; }
function boiteMonde(o) {
  const m = premierMaillage(o); if (!m) return null;
  if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
  o.updateMatrixWorld(true);
  return new (m.geometry.boundingBox.constructor)().setFromObject(o, true);
}
// intersection rayon / boîte alignée (méthode des tranches) ; distance ou null
function rayonBoite(o, d, b) {
  let tmin = 0, tmax = Infinity;
  for (const k of ['x', 'y', 'z']) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < b.min[k] || o[k] > b.max[k]) return null; continue; }
    let t1 = (b.min[k] - o[k]) / d[k], t2 = (b.max[k] - o[k]) / d[k];
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin;
}

// La porte pivote sur ses paumelles (nœud « Axe paumelles », parent du vantail dans la maquette) ; derrière elle,
// un simple fond noir (la cage d'escalier n'est pas modélisée). Le visiteur trop proche recule d'un pas pour que
// le vantail ne le traverse pas.
async function ouvrirPorte(w, v, d) {
  const scene = v.scene, vantail = scene.getObjectByName(d.objet), axe = scene.getObjectByName(d.axe);
  if (!vantail || !axe) return;
  const angle = d.ouverture?.angle ?? -0.7, duree = d.ouverture?.duree ?? 1.0;
  try { fondNoir(w, scene, vantail); } catch (e) { console.warn('[bruxelles] fond noir', e); }
  // axe vertical du monde exprimé dans le repère du parent de l'axe
  axe.updateMatrixWorld(true);
  const q0 = axe.quaternion.clone(), qParent = q0.clone().identity();
  if (axe.parent) axe.parent.getWorldQuaternion(qParent);
  const haut = v.camera.up.clone().set(0, 1, 0).applyQuaternion(qParent.invert()).normalize();
  const qa = q0.clone();
  // recul éventuel du visiteur (coordonnées Blender : x = X, y = -Z)
  const charn = axe.getWorldPosition(v.camera.position.clone());
  const j = v.joueur, hx = charn.x, hy = -charn.z;
  const dist = Math.hypot(j.x - hx, j.y - hy), x0 = j.x, y0 = j.y;
  let cible = null;
  if (dist < 1.0 && j.y > hy) {
    const ux = (j.x - hx) / (dist || 1), uy = (j.y - hy) / (dist || 1);
    const c = { x: hx + ux * 1.02, y: hy + uy * 1.02 };
    if (v.grille.cercleLibre(c.x, c.y, RAYON_JOUEUR)) cible = c;
  }
  await animer(w, duree, k => {
    const s = lisse(k);
    qa.setFromAxisAngle(haut, angle * s);
    axe.quaternion.copy(q0).premultiply(qa);
    axe.updateMatrix(); axe.updateMatrixWorld(true);
    if (cible) { const s2 = lisse(Math.min(1, k * 1.6)); j.x = x0 + (cible.x - x0) * s2; j.y = y0 + (cible.y - y0) * s2; }
  });
}
// (tableau créé dans la fenêtre du monde : three.js y vérifie le type des données avec instanceof)
function fondNoir(w, scene, vantail) {
  const b = boiteMonde(vantail), ref = premierMaillage(vantail); if (!b || !ref) return;
  const G = ref.geometry.constructor, A = ref.geometry.getAttribute('position').constructor, Mesh = ref.constructor;
  let Basique = null;
  scene.traverse(o => { if (!Basique && o.material && !Array.isArray(o.material) && o.material.isMeshBasicMaterial) Basique = o.material.constructor; });
  const x0 = b.min.x - 0.06, x1 = b.max.x + 0.06, y0 = b.min.y - 0.02, y1 = b.max.y + 0.06, z = b.max.z + 0.06;
  const g = new G();
  g.setAttribute('position', new A(new w.Float32Array([x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z]), 3));
  const mat = Basique ? new Basique({ color: 0x000000, side: 2, fog: false })
                      : Object.assign([].concat(ref.material)[0].clone(), { map: null, lightMap: null, envMap: null, roughness: 1, metalness: 0 });
  if (!Basique) { mat.color?.set(0x000000); mat.emissive?.set(0x000000); mat.side = 2; }
  const m = new Mesh(g, mat); m.name = 'LES PORTES DU TEMPS · fond noir derrière la porte'; m.frustumCulled = false;
  scene.add(m);
}

// ------------------------------------------------------------------ télévision
// La liste choisie par le propriétaire (fichiers ou poignées), la vidéo courante, sa position, lecture ou pause.
// Les fichiers choisis restent dans la mémoire de l'univers (aucune copie sur le disque).
function sauverTele(v, memoire) {
  const tv = v.tv; if (!tv) return null;
  // copies propres à l'univers (Array.from, structuredClone et File de cette page) : aucun objet de la page quittée
  memoire.teleListe = Array.from(tv.liste, e => ({
    id: String(e.id), nom: String(e.nom), poignee: e.poignee ? structuredClone(e.poignee) : null, cle: e.cle == null ? null : String(e.cle), incompatible: false, url: null,
    fichier: e.fichier ? new File([e.fichier], e.fichier.name, { type: e.fichier.type, lastModified: e.fichier.lastModified }) : null,
  }));
  const vid = tv.video, aSource = !!vid.getAttribute('src');
  return { etat: tv.etat, index: tv.index, enLecture: tv.etat === 'video' && aSource && !vid.paused,
           temps: aSource && isFinite(vid.currentTime) ? vid.currentTime : 0, musiqueSuspendue: !!tv.musiqueSuspendue, nb: tv.liste.length };
}
async function restaurerTele(w, v, s, memoire) {
  const tv = v.tv; if (!tv || !s) return 'rien à restaurer';
  await attendre(300);                       // la liste enregistrée (IndexedDB) est relue par la visite au chargement
  const liste = memoire.teleListe;
  // fichiers recréés dans la fenêtre du nouveau monde (aucune copie : même contenu, référence au même fichier)
  const F = w.File;
  if (liste && liste.length) tv.liste = liste.map(e => ({ ...e, fichier: e.fichier ? new F([e.fichier], e.fichier.name, { type: e.fichier.type, lastModified: e.fichier.lastModified }) : null }));
  if (tv.liste.length) tv.index = Math.max(0, Math.min(s.index, tv.liste.length - 1));
  tv.majListe(); tv.majInterface();
  const e = tv.liste[tv.index];
  if (e && e.cle && s.temps > 5) tv.positions[e.cle] = Math.round(s.temps * 10) / 10;
  if (s.musiqueSuspendue) tv.musiqueSuspendue = true;
  if (s.etat === 'eteinte') return tv.liste.length ? `éteinte (${tv.liste.length} vidéo(s) dans la liste)` : 'éteinte';
  tv.etat = 'accueil'; tv.afficher();
  if (e) await tv.charger(tv.index, { lecture: s.enLecture, interactif: false });
  tv.majInterface();
  if (s.enLecture) auPremierGeste(w, () => { if (tv.etat === 'video' && tv.video.paused) tv.jouer(); });
  return e ? `${e.nom} · ${s.enLecture ? 'en lecture' : 'en pause'} à ${Math.floor(s.temps / 60)} min ${Math.floor(s.temps % 60)} s` : 'allumée';
}
