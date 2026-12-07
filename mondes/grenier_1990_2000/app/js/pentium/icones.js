// ROOM 1990–2000 · P001.1 — Icônes dessinées pour la simulation (évocation du style Windows 95,
// tracés originaux en SVG : aucun fichier système Microsoft n'est copié).
const S = (corps, t) => `<svg class="ico" width="${t}" height="${t}" viewBox="0 0 32 32" shape-rendering="crispEdges" aria-hidden="true">${corps}</svg>`;

const D = {
  poste: `<rect x="5" y="3" width="22" height="17" fill="#c0c0c0" stroke="#000"/><rect x="8" y="6" width="16" height="11" fill="#008080" stroke="#404040"/>
    <rect x="10" y="20" width="12" height="3" fill="#808080" stroke="#000"/><rect x="4" y="23" width="24" height="6" fill="#c0c0c0" stroke="#000"/>
    <rect x="6" y="25" width="7" height="1" fill="#404040"/><rect x="23" y="25" width="2" height="2" fill="#00c000"/>`,
  corbeille: `<path d="M8 8 L24 8 L22 29 L10 29 Z" fill="#e8e8e8" stroke="#000"/><rect x="6" y="5" width="20" height="3" fill="#c0c0c0" stroke="#000"/>
    <path d="M12 10 L13 27 M16 10 L16 27 M20 10 L19 27" stroke="#808080"/>`,
  ie: `<ellipse cx="16" cy="16" rx="14" ry="6" fill="none" stroke="#f0c000" stroke-width="2.4" transform="rotate(-28 16 16)" shape-rendering="auto"/>
    <circle cx="16" cy="16" r="9" fill="#1e5fd6" stroke="#0a2a80" shape-rendering="auto"/>
    <path d="M10.5 16 h11 c0 -4 -2.5 -6 -5.5 -6 c-3.4 0 -5.6 2.8 -5.6 6 c0 3.4 2.4 6 5.8 6 c2.2 0 3.8 -1 4.8 -2.6" fill="none" stroke="#fff" stroke-width="2.2" shape-rendering="auto"/>`,
  reseau: `<rect x="2" y="3" width="12" height="9" fill="#c0c0c0" stroke="#000"/><rect x="4" y="5" width="8" height="5" fill="#008080"/>
    <rect x="18" y="3" width="12" height="9" fill="#c0c0c0" stroke="#000"/><rect x="20" y="5" width="8" height="5" fill="#008080"/>
    <rect x="10" y="17" width="12" height="9" fill="#c0c0c0" stroke="#000"/><rect x="12" y="19" width="8" height="5" fill="#008080"/>
    <path d="M8 12 V15 H24 V12 M16 15 V17" fill="none" stroke="#000"/><rect x="4" y="28" width="24" height="2" fill="#000080"/>`,
  blocnotes: `<rect x="7" y="5" width="18" height="24" fill="#fff" stroke="#000"/><rect x="7" y="3" width="18" height="4" fill="#3a6ea5" stroke="#000"/>
    <path d="M10 11 H22 M10 14 H22 M10 17 H22 M10 20 H19 M10 23 H21" stroke="#808080"/>`,
  dossier: `<path d="M3 9 H12 L14 7 H22 V11 H29 V27 H3 Z" fill="#f8d850" stroke="#000"/><path d="M3 12 H29" stroke="#c8a020"/>`,
  disque: `<rect x="3" y="12" width="26" height="12" fill="#c0c0c0" stroke="#000"/><rect x="4" y="13" width="24" height="2" fill="#fff"/>
    <rect x="22" y="19" width="3" height="2" fill="#00c000"/><rect x="5" y="19" width="12" height="1" fill="#404040"/>`,
  disquette: `<rect x="6" y="4" width="20" height="24" fill="#202020" stroke="#000"/><rect x="11" y="4" width="10" height="8" fill="#c0c0c0"/>
    <rect x="17" y="5" width="2" height="6" fill="#404040"/><rect x="9" y="16" width="14" height="11" fill="#fff"/>`,
  cdrom: `<rect x="3" y="14" width="26" height="11" fill="#c0c0c0" stroke="#000"/><rect x="5" y="19" width="16" height="2" fill="#404040"/>
    <circle cx="16" cy="9" r="7" fill="#d8d8f0" stroke="#606080" shape-rendering="auto"/><circle cx="16" cy="9" r="1.6" fill="#fff" stroke="#606080" shape-rendering="auto"/>`,
  panneau: `<path d="M3 9 H12 L14 7 H22 V11 H29 V27 H3 Z" fill="#f8d850" stroke="#000"/><rect x="9" y="14" width="14" height="10" fill="#c0c0c0" stroke="#000"/>
    <rect x="11" y="16" width="3" height="6" fill="#008080"/><rect x="16" y="18" width="5" height="2" fill="#800000"/>`,
  imprimantes: `<path d="M3 9 H12 L14 7 H22 V11 H29 V27 H3 Z" fill="#f8d850" stroke="#000"/><rect x="9" y="17" width="15" height="7" fill="#c0c0c0" stroke="#000"/>
    <rect x="11" y="13" width="11" height="4" fill="#fff" stroke="#000"/>`,
  document: `<path d="M7 3 H20 L26 9 V29 H7 Z" fill="#fff" stroke="#000"/><path d="M20 3 V9 H26" fill="#c0c0c0" stroke="#000"/>
    <path d="M10 13 H22 M10 16 H22 M10 19 H22 M10 22 H18" stroke="#808080"/>`,
  aide: `<rect x="6" y="4" width="20" height="24" fill="#800080" stroke="#000"/><rect x="8" y="4" width="2" height="24" fill="#400040"/>
    <text x="17" y="22" font-family="Times New Roman, serif" font-weight="bold" font-size="16" text-anchor="middle" fill="#ffff00">?</text>`,
  executer: `<rect x="4" y="6" width="24" height="20" fill="#fff" stroke="#000"/><rect x="4" y="6" width="24" height="4" fill="#000080"/>
    <path d="M9 21 L18 14 M14 14 H18 V18" stroke="#000" stroke-width="2" fill="none"/>`,
  arreter: `<rect x="5" y="4" width="22" height="16" fill="#c0c0c0" stroke="#000"/><rect x="8" y="7" width="16" height="10" fill="#000"/>
    <rect x="4" y="22" width="24" height="6" fill="#c0c0c0" stroke="#000"/><path d="M16 9 V13" stroke="#ff8000" stroke-width="2"/>`,
  rechercher: `<path d="M5 3 H18 L23 8 V29 H5 Z" fill="#fff" stroke="#000"/><circle cx="17" cy="17" r="6" fill="#bfe3ff" stroke="#000" shape-rendering="auto"/>
    <path d="M21 21 L28 28" stroke="#000" stroke-width="3"/>`,
  parametres: `<path d="M3 9 H12 L14 7 H22 V11 H29 V27 H3 Z" fill="#f8d850" stroke="#000"/><path d="M11 19 L15 23 L23 14" stroke="#000080" stroke-width="2.5" fill="none"/>`,
  programmes: `<path d="M3 9 H12 L14 7 H22 V11 H29 V27 H3 Z" fill="#f8d850" stroke="#000"/><rect x="9" y="14" width="14" height="10" fill="#fff" stroke="#000"/><rect x="9" y="14" width="14" height="3" fill="#000080"/>`,
  explorateur: `<rect x="4" y="6" width="24" height="20" fill="#fff" stroke="#000"/><rect x="4" y="6" width="24" height="4" fill="#000080"/>
    <path d="M6 13 H11 L12 12 H15 V22 H6 Z" fill="#f8d850" stroke="#000"/><path d="M17 14 H26 M17 17 H26 M17 20 H24" stroke="#808080"/>`,
  dos: `<rect x="4" y="6" width="24" height="20" fill="#000" stroke="#808080"/><text x="7" y="20" font-family="Consolas, monospace" font-size="9" fill="#c0c0c0">C:\\&gt;</text>`,
};
export const icone = (nom, t = 32) => S(D[nom] || D.document, t);

// petite flèche des raccourcis
export const FLECHE = `<svg class="fleche" width="11" height="11" viewBox="0 0 11 11" shape-rendering="crispEdges"><rect x="0.5" y="0.5" width="10" height="10" fill="#fff" stroke="#000"/><path d="M3 8 L7 4 M4 3.5 H7.5 V7" stroke="#000" stroke-width="1.4" fill="none"/></svg>`;

// drapeau du bouton Démarrer (quatre carreaux colorés, tracé original)
export const DRAPEAU = `<svg width="18" height="16" viewBox="0 0 18 16" aria-hidden="true"><g transform="skewY(-6)">
  <rect x="2" y="3" width="6" height="5" fill="#f04020"/><rect x="9" y="3" width="6" height="5" fill="#20a020"/>
  <rect x="2" y="9" width="6" height="5" fill="#2050e0"/><rect x="9" y="9" width="6" height="5" fill="#f0c000"/>
  <path d="M1 3 V14 M8.5 2 V15 M15.5 2 V14" stroke="#000" stroke-width="1"/></g></svg>`;
