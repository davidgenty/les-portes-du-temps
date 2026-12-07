// LES PORTES DU TEMPS · V001.6 — textures de la rue précalculées, pour le téléphone.
//
// Sur ordinateur, les textures de la rue (asphalte, trottoirs, gazon, façades, ciel…) sont dessinées au chargement,
// pixel par pixel. Sur un téléphone, ce dessin prend de longues secondes. Comme elles sont tirées au sort avec une
// graine fixe, elles sont toujours les mêmes : elles ont été dessinées une fois et enregistrées en images
// (textures/rue_precalculee/, outil : outils/precalcul_telephone/textures_rue.html). Le téléphone télécharge ces images au lieu de les
// dessiner ; le rendu est le même. Sur ordinateur, rien ne change : ce module ne sert pas.
//
// Usage dans un générateur : const p = precalculee('asphalte'); if (p) return enTexture(p, 16);
//                            …dessin…; return enTexture(noter('asphalte', c), 16);
const IMAGES = new Map();
// mode « relevé » (outil de précalcul seulement) : les toiles dessinées sont gardées pour être enregistrées
export const RELEVE = { actif: false, toiles: new Map() };

export function precalculee(nom) { return IMAGES.get(nom) || null; }
export function noter(nom, toile) { if (RELEVE.actif) RELEVE.toiles.set(nom, toile); return toile; }

// charge les images listées dans liste.json ; en cas d'échec, les textures seront simplement dessinées comme avant
export async function chargerPrecalcul(base) {
  const liste = await (await fetch(base + 'liste.json', { cache: 'no-cache' })).json();
  await Promise.all(liste.map(({ nom, fichier }) => new Promise((ok, ko) => {
    const im = new Image();
    im.onload = () => { IMAGES.set(nom, im); ok(); };
    im.onerror = () => ko(new Error('image précalculée illisible : ' + fichier));
    im.src = base + fichier;
  })));
  return IMAGES.size;
}
