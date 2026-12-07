// LES PORTES DU TEMPS · V001.0 — outils partagés par les adaptateurs de mondes.
// Ce module tourne dans la page de l'univers ; il agit sur la fenêtre du monde (w) et sur son objet window.__visite (v).

export const attendre = ms => new Promise(r => setTimeout(r, ms));
export const lisse = t => t * t * (3 - 2 * t);

// Écrit (ou efface) la position de départ que le monde lit lui-même au chargement (sessionStorage, même origine).
export function poserDepart(cle, point) {
  try {
    if (point) sessionStorage.setItem(cle, JSON.stringify({ x: point.x, y: point.y, yaw: point.yaw ?? 0, pitch: point.pitch ?? -0.05 }));
    else sessionStorage.removeItem(cle);
  } catch (e) { /* stockage indisponible : le monde partira de son point habituel */ }
}

// Vérifie qu'un point d'arrivée est libre dans la grille de collisions du monde ; sinon, cherche autour
// (couronnes de 10 cm jusqu'à 60 cm), puis se rabat sur le point de secours déclaré. Jamais dans un mur.
export function pointSur(grille, p, rayon, secours) {
  if (!grille || !p) return { ...p, controle: 'non vérifié' };
  if (grille.cercleLibre(p.x, p.y, rayon)) return { ...p, controle: 'libre' };
  for (let d = 0.1; d <= 0.6 + 1e-6; d += 0.1) {
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * 2 * Math.PI, x = p.x + d * Math.cos(a), y = p.y + d * Math.sin(a);
      if (grille.cercleLibre(x, y, rayon)) return { ...p, x, y, controle: `déplacé de ${(d * 100).toFixed(0)} cm` };
    }
  }
  if (secours && grille.cercleLibre(secours.x, secours.y, rayon)) return { ...secours, controle: 'secours' };
  return { ...p, controle: 'bloqué (aucun point libre trouvé)' };
}

// Animation calée sur les images du monde (s'arrête si le monde disparaît).
export function animer(w, duree, fn) {
  return new Promise(fin => {
    const t0 = w.performance.now();
    const pas = () => {
      let k;
      try { k = Math.min(1, (w.performance.now() - t0) / (duree * 1000)); fn(k); } catch (e) { fin(); return; }
      if (k >= 1) fin(); else w.requestAnimationFrame(pas);
    };
    w.requestAnimationFrame(pas);
    setTimeout(fin, duree * 1000 + 1500);   // garde : jamais d'attente sans fin
  });
}

// Touches maintenues oubliées par le monde (sinon le visiteur continuerait de marcher pendant le passage).
export function relacherTouches(w) { try { w.dispatchEvent(new w.Event('blur')); } catch (e) {} }

// Demande la capture de la souris sur la vue 3D du monde. Le navigateur peut exiger un geste (clic) :
// on le respecte (rien n'est contourné) et on efface le message d'erreur que le monde afficherait alors.
export async function capturerSouris(w, v) {
  const toile = v.renderer.domElement;
  if (w.document.pointerLockElement === toile) return true;
  try {
    const p = toile.requestPointerLock();
    if (p && p.then) await Promise.race([p, attendre(800).then(() => { throw new Error('délai'); })]);
    else await attendre(300);
  } catch (e) { /* refus : geste requis */ }
  const ok = w.document.pointerLockElement === toile;
  if (!ok) { const err = w.document.getElementById('erreur'); if (err) { err.hidden = true; setTimeout(() => (err.hidden = true), 60); } }
  return ok;
}

// Au premier geste dans le monde (clic, touche) : rappel donné à l'adaptateur (relancer un son refusé par la règle
// de lecture automatique, par exemple). Une seule fois.
export function auPremierGeste(w, fn) {
  const f = () => { w.removeEventListener('pointerdown', f, true); w.removeEventListener('keydown', f, true); try { fn(); } catch (e) { console.warn(e); } };
  w.addEventListener('pointerdown', f, true); w.addEventListener('keydown', f, true);
}

// Indication discrète affichée par l'univers au centre-bas de l'écran (« Sortir de l'appartement »…).
export function indice(texte) {
  const el = document.getElementById('indice-passage'); if (!el) return;
  if (texte) { if (el.textContent !== texte) el.textContent = texte; el.hidden = false; }
  else el.hidden = true;
}
