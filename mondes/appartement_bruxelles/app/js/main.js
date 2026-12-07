// Visite immersive P001 — appartement de Bruxelles (maquette V001.6).
// Navigation à la première personne, collisions simplifiées, trois niveaux de qualité.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GrilleCollision, nomPiece } from './collisions.js';
import { construireExterieur } from './exterieur.js';
import { appliquerLightmap, affinerMateriaux, refletsVitres, respiration, refletsMiroirs, panneauxFumes } from './ambiance.js';
import { lancerBanc, resumeTexte } from './banc.js';
import { LecteurMusical } from './musique.js';
import { Television } from './television.js';
import { chargerPrecalcul } from './rue_precalculee.js';

// V001.6 : téléphone ou tablette (commandes au doigt, posées par tactile.js avant ce module) : chargement allégé.
// La rue reprend ses textures déjà dessinées (images), les reflets calculés au chargement (voitures, miroirs) sont
// omis, et l'affichage respire entre les étapes. Sur ordinateur, rien ne change.
const LEGER = document.documentElement.classList.contains('tactile');
const respirer = () => new Promise(ok => setTimeout(ok, 40));

// P002.4 : bande originale (interface HTML indépendante du rendu 3D)
const musique = new LecteurMusical();
let tv = null;                 // P002.6 : télévision interactive (créée après le chargement du modèle)
let modeTele = false;          // souris libérée pour la télécommande, sans ouvrir le menu Échap
let tVerrou = 0, tLiberation = 0;               // instant de la dernière capture de la souris (garde contre les clics de reprise)

// ------------------------------------------------------------------ options graphiques (P002.2)
// Chaque amélioration est désactivable. Valeurs par défaut selon la qualité ; un choix manuel est
// mémorisé jusqu'au prochain changement de qualité (retour immédiat aux réglages de base).
const OPTIONS_DEFAUT = {
  faible: { feuillage: false, basiliquePhoto: true, cielPhoto: true, ombresArbres: false, miroirs: false, respiration: false, voituresDetaillees: false },
  moyen:  { feuillage: true,  basiliquePhoto: true, cielPhoto: true, ombresArbres: true,  miroirs: true,  respiration: true, voituresDetaillees: true },
  eleve:  { feuillage: true,  basiliquePhoto: true, cielPhoto: true, ombresArbres: true,  miroirs: true,  respiration: true, voituresDetaillees: true },
};
const LIBELLES_OPTIONS = {
  feuillage: 'Feuillage détaillé des arbres', basiliquePhoto: 'Basilique photographique', cielPhoto: 'Ciel photographique',
  ombresArbres: 'Ombres des arbres', miroirs: 'Reflets statiques des miroirs', respiration: 'Variation lente de la lumière',
  voituresDetaillees: 'Voitures détaillées',
};
const IMAGES_PHOTO = { brique: 'textures/brique_projet.png', feuillage: 'textures/feuillage_photo.jpg',
  cartes: 'textures/cartes_feuillage.png', basilique: 'textures/basilique_photo.png', ciel: 'textures/ciel_photo.jpg' };
const chargerImage = url => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { console.warn('[visite] image absente', url); ok(null); }; i.src = url; });
const T_DEBUT = performance.now();

const MODELE = '../export/appartement_V001.6_visite.glb';
const COLLISIONS = '../export/collisions.json';
const EXTERIEUR = 'exterieur.json';
const LIGHTMAP = '../export/lightmap.png';
const METADONNEES = '../export/metadonnees_export.json';
const EXPOSITION_LIGHTMAP = 1.0;   // réglage global de la lumière précalculée

const HAUTEUR_YEUX = 1.65;       // m au-dessus du sol
const RAYON_JOUEUR = 0.20;       // m
const VITESSE_MARCHE = 1.35;     // m/s, marche naturelle en intérieur
const FACTEUR_COURSE = 2.0;      // Maj
const SENSIBILITE = 0.0022;      // rad par pixel
// Se pencher au garde-corps : contre la rambarde de la terrasse, la tête passe au-dessus
// (le corps reste bloqué par les collisions). Permet de voir la rue en contrebas et la basilique.
const PENCHE_MAX = 0.38;         // m vers la rue
const PENCHE_DEBUT_Y = 1.28;     // Y Blender à partir duquel on commence à se pencher

// ------------------------------------------------------------------ qualité
const QUALITES = {
  faible: { ratio: 0.65, antialias: false, environnement: false, lampes: false, anisotropie: 1,
            note: 'Faible : résolution 65 %, lumière précalculée sans reflets, vue extérieure sans les lointains.' },
  moyen:  { ratio: 0.85, antialias: false, environnement: true,  lampes: true,  anisotropie: 4,
            note: 'Moyen : résolution 85 %, lumière précalculée, reflets doux. Réglage par défaut.' },
  eleve:  { ratio: 1.0,  antialias: true,  environnement: true,  lampes: true,  anisotropie: 8,
            note: 'Élevé : pleine résolution et anticrénelage (rechargement de la page).' },
};
const params = new URLSearchParams(location.search);
let qualite = params.get('qualite') || localStorage.getItem('visite.qualite') || 'moyen';
if (!QUALITES[qualite]) qualite = 'moyen';
const Q = () => QUALITES[qualite];

// ------------------------------------------------------------------ rendu
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q().antialias, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = false;  // ombres portées désactivées (coûteuses)

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd8dbdf);   // fond neutre discret
const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 4000);   // la vue porte jusqu'à la basilique
camera.rotation.order = 'YXZ';

// Éclairage simple : ambiance hémisphérique + plafonniers ponctuels par pièce.
const hemi = new THREE.HemisphereLight(0xfff7ea, 0x8f7a66, 2.2);
scene.add(hemi);
const ambiance = new THREE.AmbientLight(0xffffff, 0.35);
scene.add(ambiance);
// Lumière du jour entrant par la baie (sans ombre).
const jour = new THREE.DirectionalLight(0xfff3e0, 1.2);
jour.position.set(2.2, 4.0, -6.0); jour.target.position.set(2.2, 0, 2.0);
scene.add(jour, jour.target);

// Positions en coordonnées Blender (x, y), hauteur 2,30 m.
const PLAFONNIERS = [
  ['Salon côté baie', 2.2, -1.4], ['Salon côté lit', 2.2, -4.3], ['Cuisine', 5.9, -0.3],
  ['Salle de bain', 5.9, -2.9], ['Patio', 5.9, -4.95], ['Terrasse', 2.2, 1.0],
];
const lampes = PLAFONNIERS.map(([, x, y]) => {
  const l = new THREE.PointLight(0xffe9cc, 3.2, 7.5, 1.6);
  l.position.set(x, 2.30, -y);
  scene.add(l);
  return l;
});

let envTexture = null;
function appliquerQualite() {
  const q = Q();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5) * q.ratio);
  redimensionner();
  // Avec la lumière précalculée, les lampes temps réel sont éteintes (elle les remplace).
  lampes.forEach(l => (l.visible = q.lampes && !eclairageCuit));
  hemi.intensity = eclairageCuit ? 0.0 : (q.lampes ? 1.4 : 2.4);
  ambiance.intensity = eclairageCuit ? 0.0 : (q.lampes ? 0.25 : 0.55);
  jour.visible = !eclairageCuit;
  if (q.environnement && !envTexture) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  scene.environment = q.environnement ? envTexture : null;
  // Métaux (chrome, inox, aluminium) : reflet d'ambiance propre, sinon ils paraissent noirs.
  if (modele) modele.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m.isMeshStandardMaterial || m.userData.reflet) continue;
      if (m.userData.metalBase === undefined) m.userData.metalBase = m.metalness;
      if (m.userData.metalBase < 0.6) continue;
      m.envMap = q.environnement ? envTexture : null;
      m.envMapIntensity = 1.0;
      m.metalness = q.environnement ? m.userData.metalBase : 0.3;   // sans reflet, un métal pur serait noir
      m.needsUpdate = true;
    }
  });
  scene.environmentIntensity = eclairageCuit ? 0.22 : 0.35;
  if (modele) modele.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      for (const k of ['map', 'alphaMap', 'normalMap', 'roughnessMap']) {
        if (m[k]) { m[k].anisotropy = Math.min(q.anisotropie, renderer.capabilities.getMaxAnisotropy()); m[k].needsUpdate = true; }
      }
    }
  });
  if (exterieur) exterieur.detail.visible = qualite !== 'faible';
  appliquerOptions();
  document.getElementById('note-qualite').textContent = q.note;
}

function redimensionner() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', redimensionner);

// ------------------------------------------------------------------ état joueur
// Position en coordonnées Blender (x, y) ; three.js : X = x, Y = z, Z = -y.
const joueur = { x: 0, y: 0, yaw: 0, pitch: 0, yeux: HAUTEUR_YEUX, penche: 0 };
let grille = null, modele = null, collisionsActives = true, exterieur = null;
let eclairageCuit = null;   // matériaux éclairés par la lightmap
let miroirs = null;
let options = null;
function optionsCourantes() {
  const base = OPTIONS_DEFAUT[qualite];
  let perso = {};
  try { perso = JSON.parse(localStorage.getItem('visite.options.' + qualite) || '{}'); } catch (e) {}
  return { ...base, ...perso };
}
function appliquerOptions() {
  options = optionsCourantes();
  if (exterieur) {
    exterieur.reglerFeuillage(options.feuillage, qualite);
    exterieur.reglerBasilique(options.basiliquePhoto);
    exterieur.reglerCielPhoto(options.cielPhoto);
    exterieur.reglerOmbresArbres(options.ombresArbres);
    exterieur.reglerVoitures(options.voituresDetaillees);
  }
  if (miroirs) miroirs.reglerMiroirs(options.miroirs);
  for (const [cle, val] of Object.entries(options)) { const c = document.getElementById('opt-' + cle); if (c) c.checked = val; }
}

function reinitialiser() {
  const [x, y] = grille ? grille.depart : [2.1, -3.3];
  joueur.x = x; joueur.y = y; joueur.yaw = 0; joueur.pitch = -0.05;  // regard vers la baie
  joueur.yeux = (grille ? grille.hauteurSol(x, y) : 0) + HAUTEUR_YEUX;
}

// ------------------------------------------------------------------ entrées
const touches = new Set();
// e.code désigne la position physique : la touche Z d'un clavier AZERTY
// et la touche W d'un clavier QWERTY donnent toutes deux « KeyW ».
const AVANT = ['KeyW', 'ArrowUp'], ARRIERE = ['KeyS', 'ArrowDown'];
const GAUCHE = ['KeyA', 'ArrowLeft'], DROITE = ['KeyD', 'ArrowRight'];

window.addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  touches.add(e.code);
  if (e.code === 'KeyR') reinitialiser();
  if (e.code === 'KeyF') basculerFps();
  if (e.code === 'KeyM' && !e.repeat) musique.basculer();
  if (e.code === 'KeyT' && !e.repeat && tv) { tv.basculerTelecommande(); if (verrouille() && !tv.el.classList.contains('fermee')) libererSouris(); }
  if (e.code === 'Escape' && modeTele && !verrouille()) { modeTele = false; afficherModeTele(false); document.getElementById('accueil').hidden = false; }
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', e => {
  touches.delete(e.code);
});
window.addEventListener('blur', () => touches.clear());
const appuye = liste => liste.some(k => touches.has(k));

const verrouille = () => document.pointerLockElement === canvas;
document.addEventListener('mousemove', e => {
  if (!verrouille()) return;
  // juste après la reprise de la souris, certains navigateurs envoient un saut parasite : ignoré (pas de rotation brutale)
  if (performance.now() - tVerrou < 150 && (Math.abs(e.movementX) > 120 || Math.abs(e.movementY) > 120)) return;
  joueur.yaw -= e.movementX * SENSIBILITE;
  joueur.pitch -= e.movementY * SENSIBILITE;
  joueur.pitch = Math.max(-1.45, Math.min(1.45, joueur.pitch));
});
document.addEventListener('pointerlockchange', () => {
  const v = verrouille();
  if (v) { tVerrou = performance.now(); modeTele = false; afficherModeTele(false); }
  // Souris libérée pour la télécommande (clic sur l'écran, touche T) : pas de menu, le salon reste visible.
  document.getElementById('accueil').hidden = v || modeTele;
  document.getElementById('hud').hidden = !v;
  if (!v) touches.clear();
  if (!v && modeTele) afficherModeTele(true);
  musique.modeVisite(v);
});
function libererSouris() {
  if (!verrouille()) return;
  modeTele = true; tLiberation = performance.now();
  document.exitPointerLock();
}
function afficherModeTele(oui) { document.getElementById('reprise-visite').hidden = !oui; }
document.addEventListener('pointerlockerror', () => afficherErreur(
  'Le navigateur a refusé la capture de la souris. Cliquer de nouveau dans la page.'));
function entrer() {
  const p = canvas.requestPointerLock();
  if (p && p.catch) p.catch(() => afficherErreur('Capture de la souris refusée par le navigateur. Cliquer de nouveau dans la page.'));
}
// P002.6 : le propriétaire choisit à l'entrée de démarrer ou non la bande originale (M la lance plus tard).
// Le choix n'est proposé qu'à la première entrée ; ensuite un seul bouton « Reprendre la visite » (la musique
// garde l'état choisi par le propriétaire, comme validé en P002.4).
// Un choix explicite « avec la musique » prime, même après un rechargement (F5) où la musique était en pause.
let choixEntreeFait = false;
function apresPremiereEntree() {
  choixEntreeFait = true;
  document.getElementById('btn-entrer-silence').hidden = true;
  document.getElementById('btn-entrer').textContent = 'Reprendre la visite';
}
document.getElementById('btn-entrer').addEventListener('click', () => {
  if (!choixEntreeFait) { musique.dejaLance = true; musique.activer(true); if (musique.audio.paused) musique.jouer(); }
  else musique.premiereInteraction();
  apresPremiereEntree(); entrer();
});
document.getElementById('btn-entrer-silence').addEventListener('click', () => { musique.dejaLance = true; if (!musique.audio.paused) musique.pause(); apresPremiereEntree(); entrer(); });
// le clic qui vient d'allumer la télé (et de libérer la souris) ne doit pas la recapturer aussitôt
canvas.addEventListener('click', () => { if (!verrouille() && modele && performance.now() - tLiberation > 500) entrer(); });
// P002.6 : clic gauche en visite sur l'écran de la télévision (rayon depuis le centre de la vue).
// Le clic qui capture la souris n'est jamais compté (garde de 400 ms).
canvas.addEventListener('mousedown', e => {
  if (e.button !== 0 || !verrouille() || !tv || performance.now() - tVerrou < 400) return;
  tv.clic();
});

// ------------------------------------------------------------------ interface
const selQualite = document.getElementById('qualite');
selQualite.value = qualite;
selQualite.addEventListener('change', () => {
  const ancienAA = Q().antialias;
  qualite = selQualite.value;
  localStorage.setItem('visite.qualite', qualite);
  localStorage.removeItem('visite.options.' + qualite);   // retour aux réglages de base de cette qualité
  if (Q().antialias !== ancienAA) {
    sessionStorage.setItem('visite.position', JSON.stringify(joueur));
    musique.sauverReprise();   // la musique reprend au même endroit après le rechargement
    location.reload();   // l'anticrénelage se choisit à la création du contexte WebGL
  } else appliquerQualite();
});
const elFps = document.getElementById('fps');
const caseFps = document.getElementById('fps-actif');
caseFps.checked = localStorage.getItem('visite.fps') === '1';
elFps.hidden = !caseFps.checked;
caseFps.addEventListener('change', () => { elFps.hidden = !caseFps.checked; localStorage.setItem('visite.fps', caseFps.checked ? '1' : '0'); });
function basculerFps() { caseFps.checked = !caseFps.checked; caseFps.dispatchEvent(new Event('change')); }
document.getElementById('collisions-actives').addEventListener('change', e => (collisionsActives = e.target.checked));
document.getElementById('vue-exterieure').addEventListener('change', e => {
  if (!exterieur) return;
  exterieur.groupe.visible = e.target.checked;
  scene.fog = e.target.checked ? exterieur.fog : null;
  scene.background = e.target.checked ? exterieur.couleurHorizon : new THREE.Color(0xd8dbdf);
});
document.getElementById('btn-reinit').addEventListener('click', reinitialiser);
{
  const zone = document.getElementById('options-avancees');
  for (const [cle, lib] of Object.entries(LIBELLES_OPTIONS)) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" id="opt-${cle}"> ${lib}`;
    zone.appendChild(l);
    l.querySelector('input').addEventListener('change', e => {
      const perso = JSON.parse(localStorage.getItem('visite.options.' + qualite) || '{}');
      perso[cle] = e.target.checked;
      localStorage.setItem('visite.options.' + qualite, JSON.stringify(perso));
      appliquerOptions();
    });
  }
  document.getElementById('btn-options-defaut').addEventListener('click', () => { localStorage.removeItem('visite.options.' + qualite); appliquerOptions(); });
  document.getElementById('btn-banc').addEventListener('click', () => lancerTest());
}
async function lancerTest() {
  const panneau = document.getElementById('banc');
  document.getElementById('accueil').hidden = true;
  panneau.hidden = false;
  const txt = panneau.querySelector('pre'), lien = panneau.querySelector('a');
  lien.hidden = true;
  txt.textContent = 'Test de performance en cours (60 s) : ne pas toucher à la souris ni au clavier…';
  try {
    const r = await lancerBanc({ qualite, progression: p => (txt.textContent = `Test en cours… ${(p * 100).toFixed(0)} %`) });
    r.options = options;
    txt.textContent = resumeTexte(r);
    const blob = new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' });
    lien.href = URL.createObjectURL(blob);
    lien.download = `banc_${document.title.match(/P\d+(\.\d+)?/)?.[0] || 'visite'}_${qualite}.json`;
    lien.hidden = false;
    window.__dernierBanc = r;
  } catch (e) { txt.textContent = 'Échec du test : ' + e.message; }
}
document.getElementById('btn-reinit-hud').addEventListener('click', reinitialiser);

function afficherErreur(msg) {
  const el = document.getElementById('erreur');
  el.textContent = msg; el.hidden = false;
  setTimeout(() => (el.hidden = true), 8000);
}

// ------------------------------------------------------------------ chargement
async function charger() {
  const etat = document.getElementById('etat-chargement');
  const barre = document.getElementById('barre-progression');
  try {
    const rep = await fetch(COLLISIONS, { cache: 'no-cache' });
    if (!rep.ok) throw new Error('collisions.json introuvable (' + rep.status + ')');
    grille = new GrilleCollision(await rep.json());
    reinitialiser();
    const sauve = sessionStorage.getItem('visite.position');
    if (sauve) { Object.assign(joueur, JSON.parse(sauve)); sessionStorage.removeItem('visite.position'); }

    const gltf = await new GLTFLoader().loadAsync(MODELE, ev => {
      // V001.6 : servi compressé (GitHub Pages), la taille annoncée est celle du fichier compressé : on affiche alors
      // seulement les Mo reçus
      if (!ev.lengthComputable || ev.loaded > ev.total) { etat.textContent = `Chargement du modèle… ${(ev.loaded / 1e6).toFixed(1)} Mo reçus`; return; }
      {
        const p = ev.loaded / ev.total;
        barre.style.width = (p * 100).toFixed(0) + '%';
        etat.textContent = `Chargement du modèle… ${(ev.loaded / 1e6).toFixed(1)} / ${(ev.total / 1e6).toFixed(1)} Mo`;
      }
    });
    modele = gltf.scene;
    preparerModele(modele);
    scene.add(modele);
    etat.textContent = 'Lumière précalculée et matériaux…';
    if (LEGER) await respirer();
    try {
      const meta = await (await fetch(METADONNEES, { cache: 'no-cache' })).json();
      if (meta.lightmap) {
        const tex = await new THREE.TextureLoader().loadAsync(LIGHTMAP);
        eclairageCuit = appliquerLightmap(modele, tex, meta.lightmap.echelle, EXPOSITION_LIGHTMAP);
        console.info('[visite] lumière précalculée :', eclairageCuit.materiaux.length, 'matériaux, sans UV :', eclairageCuit.sansUV);
      }
    } catch (e) { console.warn('[visite] lumière précalculée indisponible, éclairage temps réel conservé', e); }
    console.info('[visite] matériaux affinés :', affinerMateriaux(modele));
    const verreFume = panneauxFumes(modele);   // P002.5 : garde-corps en verre / plexi fumé
    console.info('[visite] panneaux fumés :', verreFume.length);
    tv = new Television({ scene, camera, renderer, modele, musique, libererSouris, estVerrouille: verrouille });
    console.info('[visite] télévision :', tv.ecranTrouve ? 'écran repéré' : 'écran non trouvé, position mesurée utilisée', tv.L.toFixed(3), '×', tv.H.toFixed(3), 'm');
    etat.textContent = 'Construction de la vue extérieure…';
    if (LEGER) {   // V001.6 : textures de la rue déjà dessinées
      await respirer();
      try { console.info('[visite] textures de la rue précalculées :', await chargerPrecalcul('textures/rue_precalculee/')); }
      catch (e) { console.warn('[visite] textures précalculées indisponibles : elles seront dessinées', e); }
    }
    try {
      const repExt = await fetch(EXTERIEUR, { cache: 'no-cache' });
      const IMG = {};
      await Promise.all(Object.entries(IMAGES_PHOTO).map(async ([k, u]) => { IMG[k] = await chargerImage(u); }));
      exterieur = construireExterieur(await repExt.json(), IMG, { qualite, basiliquePhoto: optionsCourantes().basiliquePhoto, leger: LEGER });
      scene.add(exterieur.groupe);
      scene.fog = exterieur.fog;
      scene.background = exterieur.couleurHorizon;
      if (!LEGER) exterieur.capturerRefletsVoitures(renderer, scene);   // V001.6 : pas de reflet de la rue sur téléphone
      console.info('[visite] voitures :', exterieur.nbVoitures);
      exterieur.suivreCamera({ position: new THREE.Vector3(2.2, 1.65, -2.2) });
      const r = refletsVitres(renderer, scene, modele, new THREE.Vector3(2.2, 1.65, -2.2));
      console.info('[visite] vitrages avec reflet :', r.nb);
      for (const m of verreFume) { m.envMap = r.texture; m.envMapIntensity = 1.3; m.needsUpdate = true; }
      // Miroirs : reflet statique corrigé en parallaxe (boîte de la pièce). Coordonnées three.js.
      if (!LEGER) miroirs = refletsMiroirs(renderer, scene, modele, [
        { materiau: 'miroir ovale', capture: new THREE.Vector3(5.35, 1.55, 3.07),
          boite: new THREE.Box3(new THREE.Vector3(4.6, 0, 1.95), new THREE.Vector3(7.2, 2.5, 3.95)) },
        { materiau: 'miroir central', capture: new THREE.Vector3(1.64, 1.25, 4.7),
          boite: new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(4.5, 2.5, 5.85)) },
      ], pos => exterieur.suivreCamera({ position: pos }));
      console.info('[visite] miroirs avec reflet statique :', miroirs ? miroirs.nb : 0);
    } catch (e) { console.error('[visite] vue extérieure indisponible', e); }
    appliquerQualite();
    etat.textContent = 'Préparation de l’affichage…';
    if (LEGER) await respirer();
    renderer.compile(scene, camera);
    document.getElementById('chargement').hidden = true;
    document.getElementById('accueil').hidden = false;
    const tempsChargement = (performance.now() - T_DEBUT) / 1000;
    window.__visite = { pret: true, joueur, grille, renderer, scene, camera, reinitialiser, exterieur, eclairageCuit, miroirs, musique, tv, tempsChargement, stats: () => renderer.info.render };
    console.info('[visite] chargement complet en', tempsChargement.toFixed(1), 's');
    if (params.has('banc')) lancerTest();
  } catch (err) {
    console.error(err);
    etat.textContent = 'Erreur : ' + err.message +
      (location.protocol === 'file:' ? '\nOuvrir la visite avec LANCER_VISITE.bat (serveur local requis).' : '');
  }
}

// Ajustements d'affichage propres à la visite (le modèle source n'est pas modifié).
function preparerModele(racine) {
  let nbMaillages = 0;
  racine.traverse(o => {
    if (!o.isMesh) return;
    nbMaillages++;
    o.castShadow = o.receiveShadow = false;
    o.matrixAutoUpdate = false; o.updateMatrix();
    for (const m of [].concat(o.material)) {
      const nom = (m.name || '').toLowerCase();
      // Vitrages : verre très transparent, sans écriture de profondeur.
      if (nom.includes('verre')) {
        m.transparent = true;
        m.opacity = Math.max(0.12, Math.min(m.opacity, 0.22));
        m.depthWrite = false;
        m.side = THREE.DoubleSide;
        m.roughness = 0.05; m.metalness = 0.0;
      }
      // Miroirs : pas de reflet réel dans ce prototype, aplat gris clair légèrement brillant.
      if (nom.includes('miroir')) {
        m.color.setHex(0xaeb8bf); m.metalness = 0.25; m.roughness = 0.18; if (m.map) m.map = null;
      }
    }
  });
  racine.updateMatrixWorld(true);
  console.info('[visite] maillages :', nbMaillages);
}

// ------------------------------------------------------------------ boucle
let tPrec = performance.now();
let accFps = 0, nbImages = 0;
const elPiece = document.getElementById('piece');
let pieceAffichee = '';

function boucle() {
  const tMaint = performance.now();
  const dt = Math.min((tMaint - tPrec) / 1000, 0.1);
  tPrec = tMaint;
  if (modele && verrouille()) {
    const av = (appuye(AVANT) ? 1 : 0) - (appuye(ARRIERE) ? 1 : 0);
    const la = (appuye(DROITE) ? 1 : 0) - (appuye(GAUCHE) ? 1 : 0);
    if (av || la) {
      const vitesse = VITESSE_MARCHE * (touches.has('ShiftLeft') || touches.has('ShiftRight') ? FACTEUR_COURSE : 1);
      const n = Math.hypot(av, la);
      const s = Math.sin(joueur.yaw), c = Math.cos(joueur.yaw);
      // Repère Blender : avant = (-sin yaw, cos yaw), droite = (cos yaw, sin yaw)
      const dx = ((-s) * av + c * la) / n * vitesse * dt;
      const dy = (c * av + s * la) / n * vitesse * dt;
      if (collisionsActives) grille.deplacer(joueur, dx, dy, RAYON_JOUEUR);
      else { joueur.x += dx; joueur.y += dy; }
    }
  }
  if (grille) {
    // Suivi doux de la hauteur du sol (marche basse de la baie, seuils).
    const cible = grille.hauteurSol(joueur.x, joueur.y) + HAUTEUR_YEUX;
    joueur.yeux += (cible - joueur.yeux) * Math.min(1, dt * 10);
  }
  const surTerrasse = joueur.x > 0 && joueur.x < 4.3 && joueur.y > 0.3;
  const cibleP = surTerrasse ? THREE.MathUtils.clamp((joueur.y - PENCHE_DEBUT_Y) / 0.22, 0, 1) : 0;
  joueur.penche += (cibleP - joueur.penche) * Math.min(1, dt * 5);
  camera.position.set(joueur.x, joueur.yeux - 0.12 * joueur.penche, -(joueur.y + PENCHE_MAX * joueur.penche));
  camera.rotation.set(joueur.pitch, joueur.yaw, 0);
  if (exterieur) exterieur.suivreCamera(camera);
  // Respiration très lente de la lumière du jour (intérieur et extérieur)
  const k = options && options.respiration === false ? 1 : respiration(tMaint / 1000);
  if (eclairageCuit) for (const m of eclairageCuit.materiaux) m.lightMapIntensity = m.userData.lightMapBase * k;
  if (exterieur && exterieur.reglerLumiere) exterieur.reglerLumiere(k, dt);
  if (tv) tv.miseAJour(camera, dt, tMaint);

  // Plein écran vidéo : le salon n'est pas visible, son rendu est suspendu (ressources rendues à la vidéo).
  if (!(tv && tv.cinema)) renderer.render(scene, camera);

  const piece = nomPiece(joueur.x, joueur.y);
  if (piece !== pieceAffichee) { elPiece.textContent = piece; pieceAffichee = piece; }
  accFps += dt; nbImages++;
  if (accFps >= 0.5) {
    if (!elFps.hidden) {
      const i = renderer.info.render;
      elFps.textContent = `${(nbImages / accFps).toFixed(0)} FPS · ${i.calls} appels · ${(i.triangles / 1000).toFixed(0)} k tri · ${qualite}`;
    }
    accFps = 0; nbImages = 0;
  }
  requestAnimationFrame(boucle);
}

redimensionner();
appliquerQualite();
charger();
requestAnimationFrame(boucle);
