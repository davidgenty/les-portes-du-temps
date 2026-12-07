// ROOM 1990–2000 — Visite immersive P001.1 (maquette Blender V001.5).
// P001.5.1 : regard libre en position assise et chaise pivotante (poste.js, regard_assis.js).
// P001.4 : chaîne hi-fi en état de marche (js/hifi/) : radios, cassettes, vinyle.
// P001.1 : posture accroupie (C), position assise au bureau (poste.js) et Pentium 166 interactif
// (js/pentium/). Le reste est inchangé depuis P001.0.
// Architecture, navigation, collisions, qualités et banc d'essai repris de BRUSSELS APARTMENT 3D
// (08_VISITE_IMMERSIVE/P002.7/app/js/main.js), sans les fonctions propres à l'appartement
// (télévision, musique, rue, terrasse). Ajout : la tête se baisse sous les rampants.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GrilleCollision, nomPiece } from './collisions.js';
import { appliquerLightmaps, adapterMateriaux } from './ambiance.js';
import { fusionnerStatiques } from './fusion.js';
import { lancerBanc, resumeTexte } from './banc.js';
import { Poste } from './poste.js';
import { EcranCRT } from './pentium/ecran_crt.js';
import { Machine } from './pentium/machine.js';
import { SonsPentium } from './pentium/sons.js';
import { InternetPentium } from './pentium/internet.js';
import { ChaineHifi } from './hifi/chaine.js';

const T_DEBUT = performance.now();
const EXPORT = '../export/';
const MODELE = EXPORT + 'grenier_V001.5_visite.glb';
const COLLISIONS = EXPORT + 'collisions.json';
const METADONNEES = EXPORT + 'metadonnees_export.json';
const CONFIG = 'config.json';
const CONFIG_PENTIUM = 'pentium.json';

// Valeurs par défaut, remplacées par app/config.json (modifiable sans toucher au code).
const C = {
  hauteur_yeux: 1.65,        // m au-dessus du sol (propriétaire ≈ 1,77 m)
  marge_tete: 0.15,          // sous un rampant, les yeux restent à cette distance sous le plafond
  vitesse_marche: 1.25,      // m/s, marche tranquille dans un grenier
  facteur_course: 1.8,       // Maj
  sensibilite: 0.0022,       // rad par pixel
  champ_vision: 72,          // degrés (vertical)
  exposition_lightmap: 1.0,
  exposition: 0.92,
  intensite_environnement: 0.22,
};

const QUALITES = {
  faible: { ratio: 0.65, antialias: false, environnement: false, anisotropie: 1,
            note: 'Faible : résolution 65 %, lumière précalculée sans reflets.' },
  moyen:  { ratio: 0.85, antialias: false, environnement: true,  anisotropie: 4,
            note: 'Moyen : résolution 85 %, lumière précalculée, reflets doux. Réglage par défaut.' },
  eleve:  { ratio: 1.0,  antialias: true,  environnement: true,  anisotropie: 8,
            note: 'Élevé : pleine résolution et anticrénelage (rechargement de la page).' },
};
const params = new URLSearchParams(location.search);
let qualite = params.get('qualite') || localStorage.getItem('grenier.qualite') || 'moyen';
if (!QUALITES[qualite]) qualite = 'moyen';
const Q = () => QUALITES[qualite];

// ------------------------------------------------------------------ rendu
const canvas = document.getElementById('scene');
// alpha : l'écran du Pentium (page HTML placée derrière la toile) apparaît par un « trou » transparent
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: Q().antialias, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('captures') });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping;   // même transformation de vue que la scène Blender V001.5 (AgX)
renderer.toneMappingExposure = C.exposition;
renderer.shadowMap.enabled = false;   // ombres et lumière déjà contenues dans les lightmaps

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc8ced6);
const camera = new THREE.PerspectiveCamera(C.champ_vision, 1, 0.05, 1500);
camera.rotation.order = 'YXZ';

// Secours si la lumière précalculée manque : éclairage simple temps réel (sans ombre).
const hemi = new THREE.HemisphereLight(0xfff4e6, 0x8a7560, 2.0);
const jour = new THREE.DirectionalLight(0xf2f6ff, 1.0); jour.position.set(-6, 8, -2);
scene.add(hemi, jour);

let envTexture = null, modele = null, grille = null, eclairageCuit = null, exterieur = [];
let collisionsActives = true;
let poste = null, machine = null, ecran = null, sons = null, hifi = null;
// P001.2 : navigateur moderne du Pentium (cadence d'image et volume réglés quelques fois par seconde)
let tInternet = 0; const ENCEINTES_BUREAU = new THREE.Vector3(-0.6645, 0.847, -2.539);

function appliquerQualite() {
  const q = Q();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5) * q.ratio);
  redimensionner();
  hemi.visible = jour.visible = !eclairageCuit;
  if (q.environnement && !envTexture) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  scene.environment = q.environnement ? envTexture : null;
  scene.environmentIntensity = eclairageCuit ? C.intensite_environnement : 0.35;
  if (modele) modele.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (m.isMeshStandardMaterial) {
        if (m.userData.metalBase === undefined) m.userData.metalBase = m.metalness;
        // sans reflet d'ambiance, un métal pur paraîtrait noir (réglage Bruxelles)
        if (m.userData.metalBase >= 0.6) m.metalness = q.environnement ? m.userData.metalBase : 0.3;
      }
      for (const k of ['map', 'bumpMap', 'emissiveMap']) {
        if (m[k]) { m[k].anisotropy = Math.min(q.anisotropie, renderer.capabilities.getMaxAnisotropy()); m[k].needsUpdate = true; }
      }
      m.needsUpdate = true;
    }
  });
  document.getElementById('note-qualite').textContent = q.note;
}

// ?taille=LxH : rend la visite dans un cadre de taille fixe en haut à gauche (captures de validation)
const TAILLE = (params.get('taille') || '').match(/^(\d+)x(\d+)$/);
const largeurVue = () => (TAILLE ? +TAILLE[1] : window.innerWidth);
const hauteurVue = () => (TAILLE ? +TAILLE[2] : window.innerHeight);
if (TAILLE) { canvas.style.width = TAILLE[1] + 'px'; canvas.style.height = TAILLE[2] + 'px'; }
function redimensionner() {
  const w = largeurVue(), h = hauteurVue();
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', redimensionner);

// ------------------------------------------------------------------ état du visiteur
// Position en coordonnées Blender (x, y) ; three.js : X = x, Y = z, Z = -y.
const joueur = { x: 0, y: -0.3, yaw: 0, pitch: -0.05, yeux: C.hauteur_yeux };
const hauteurYeux = () => parseFloat(localStorage.getItem('grenier.yeux')) || C.hauteur_yeux;

// Espace maintenu : le visiteur se hisse sur la pointe des pieds. L'appui des Velux est à 1,71 m :
// à 1,65 m on ne voit que le ciel ; en se hissant, on découvre le quartier par-dessus l'appui.
// Accroupi : pas de pointe des pieds en même temps.
const hausse = () => (!accroupi && touches.has('Space') && document.pointerLockElement === canvas) ? (C.hausse_pointe_pieds ?? 0.30) : 0;
function cibleYeux() {
  if (!grille) return accroupi ? hauteurAccroupi() : hauteurYeux();
  const libre = grille.hauteurLibreTete(joueur.x, joueur.y) - C.marge_tete;
  if (accroupi) return grille.hauteurSol(joueur.x, joueur.y) + Math.min(hauteurAccroupi(), libre);
  const h = Math.min(hauteurYeux() + hausse(), libre);
  return grille.hauteurSol(joueur.x, joueur.y) + Math.max(1.05, h);
}

// ------------------------------------------------------------------ posture accroupie (P001.1)
// Touche C (bascule) : le regard descend réellement à ≈ 60 cm du sol pour regarder le château, les
// figurines, le Rancor et sa grotte à leur hauteur. Le corps garde la même emprise au sol : la grille de
// collisions (meubles, château, grotte, escalier, murs) s'applique à l'identique.
let accroupi = false;
const hauteurAccroupi = () => C.hauteur_accroupi ?? 0.60;
const elPosture = document.getElementById('posture');
function basculerAccroupi() {
  if (!accroupi) { accroupi = true; majPosture(); return; }
  // se relever : il faut la place au-dessus de la tête (rampants, pannes) ; sinon on reste accroupi
  const libre = grille ? grille.hauteurLibreTete(joueur.x, joueur.y) - C.marge_tete : 3;
  if (libre < 1.05) { majPosture('Pas assez de hauteur pour se relever ici : avancer un peu'); return; }
  accroupi = false; majPosture();
}
function majPosture(msg) {
  elPosture.hidden = !accroupi && !msg;
  elPosture.textContent = msg || (accroupi ? 'Accroupi · C pour se relever' : '');
  clearTimeout(majPosture.t);
  if (msg) majPosture.t = setTimeout(() => majPosture(), 2500);
}
function reinitialiser() {
  const [x, y] = grille ? grille.depart : [0, -0.3];
  joueur.x = x; joueur.y = y; joueur.yaw = 0; joueur.pitch = -0.05;   // regard vers la pièce principale
  accroupi = false; majPosture();
  joueur.yeux = cibleYeux();
}

// ------------------------------------------------------------------ entrées
const touches = new Set();
// e.code désigne la position physique : Z d'un clavier AZERTY et W d'un QWERTY donnent « KeyW ».
const AVANT = ['KeyW', 'ArrowUp'], ARRIERE = ['KeyS', 'ArrowDown'];
const GAUCHE = ['KeyA', 'ArrowLeft'], DROITE = ['KeyD', 'ArrowRight'];
window.addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
  // assis au bureau : le clavier appartient au Pentium (Échap est géré par poste.js) ; en regard libre
  // (P001.5.1), seules les mesures (F) et le plein écran (P) restent ici
  if (poste && poste.actif) {
    if (poste.mode === 'assis' && !poste.trans && !e.repeat) { if (e.code === 'KeyF') basculerFps(); if (e.code === 'KeyP') pleinEcran(); }
    return;
  }
  if (hifi && hifi.actif) return;   // devant la chaîne : Échap et Tab sont gérés par chaine.js
  touches.add(e.code);
  if (e.code === 'KeyC' && !e.repeat && verrouille()) basculerAccroupi();
  if (e.code === 'KeyE' && !e.repeat && verrouille() && poste) { if (!poste.agir() && hifi) hifi.agir(); }
  if (e.code === 'KeyR') reinitialiser();
  if (e.code === 'KeyF') basculerFps();
  if (e.code === 'KeyP' && !e.repeat) pleinEcran();
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', e => touches.delete(e.code));
window.addEventListener('blur', () => touches.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden) touches.clear(); });
const appuye = liste => liste.some(k => touches.has(k));

let tVerrou = 0;
const verrouille = () => document.pointerLockElement === canvas;
document.addEventListener('mousemove', e => {
  if (!verrouille()) return;
  // juste après la capture, certains navigateurs envoient un saut parasite : ignoré
  if (performance.now() - tVerrou < 150 && (Math.abs(e.movementX) > 120 || Math.abs(e.movementY) > 120)) return;
  // P001.5.1 : assis, la souris oriente la tête (et la chaise) au lieu du corps debout
  if (poste && poste.regarder(e.movementX, e.movementY, C.sensibilite)) return;
  joueur.yaw -= e.movementX * C.sensibilite;
  joueur.pitch -= e.movementY * C.sensibilite;
  joueur.pitch = Math.max(-1.40, Math.min(1.40, joueur.pitch));
});
document.addEventListener('pointerlockchange', () => {
  const v = verrouille();
  if (v) tVerrou = performance.now();
  if (v) document.getElementById('reprise').hidden = true;
  // assis au bureau, la souris est volontairement libérée : ce n'est pas une pause
  const assis = (poste && poste.actif) || (hifi && hifi.actif);
  document.getElementById('accueil').hidden = v || assis;     // souris libérée = visite en pause, menu affiché
  document.getElementById('hud').hidden = !v;
  if (!v) { touches.clear(); document.getElementById('indication').hidden = true; }
});
document.addEventListener('pointerlockerror', () => afficherErreur('Le navigateur a refusé la capture de la souris. Cliquer de nouveau dans la page.'));
function entrer() {
  const p = canvas.requestPointerLock();
  if (p && p.catch) p.catch(() => afficherErreur('Capture de la souris refusée par le navigateur. Cliquer de nouveau dans la page.'));
}
function pleinEcran() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().then(() => { if (modele && !verrouille()) entrer(); }).catch(() => {});
}
document.getElementById('btn-entrer').addEventListener('click', () => {
  document.getElementById('btn-entrer').textContent = 'Reprendre la visite';
  entrer();
});
canvas.addEventListener('click', () => {
  // P001.5.1 : assis en regard libre, le clic agit sur ce que vise le centre de la vue (pas le clic qui capture)
  if (poste && poste.actif) { if (verrouille() && poste.mode === 'assis' && performance.now() - tVerrou > 250) poste.agir(); return; }
  if (hifi && hifi.actif) return;
  if (!verrouille() && modele) entrer();
  else if (verrouille() && poste) { if (!poste.agir() && hifi) hifi.agir(); }
});

// ------------------------------------------------------------------ interface
const selQualite = document.getElementById('qualite');
selQualite.value = qualite;
selQualite.addEventListener('change', () => {
  const ancienAA = Q().antialias;
  qualite = selQualite.value;
  localStorage.setItem('grenier.qualite', qualite);
  if (Q().antialias !== ancienAA) {
    sessionStorage.setItem('grenier.position', JSON.stringify(joueur));
    location.reload();   // l'anticrénelage se choisit à la création du contexte WebGL
  } else appliquerQualite();
});
const elFps = document.getElementById('fps');
const caseFps = document.getElementById('fps-actif');
caseFps.checked = localStorage.getItem('grenier.fps') === '1';
elFps.hidden = !caseFps.checked;
caseFps.addEventListener('change', () => { elFps.hidden = !caseFps.checked; localStorage.setItem('grenier.fps', caseFps.checked ? '1' : '0'); });
function basculerFps() { caseFps.checked = !caseFps.checked; caseFps.dispatchEvent(new Event('change')); }
document.getElementById('collisions-actives').addEventListener('change', e => (collisionsActives = e.target.checked));
document.getElementById('vue-exterieure').addEventListener('change', e => { for (const o of exterieur) o.visible = e.target.checked; });
document.getElementById('btn-reinit').addEventListener('click', reinitialiser);
document.getElementById('btn-reinit-hud').addEventListener('click', reinitialiser);
document.getElementById('btn-plein-ecran').addEventListener('click', pleinEcran);
const curseurYeux = document.getElementById('hauteur-yeux'), valYeux = document.getElementById('val-yeux');
curseurYeux.value = hauteurYeux(); valYeux.textContent = hauteurYeux().toFixed(2) + ' m';
curseurYeux.addEventListener('input', () => {
  localStorage.setItem('grenier.yeux', curseurYeux.value); valYeux.textContent = (+curseurYeux.value).toFixed(2) + ' m';
});
document.getElementById('btn-yeux-defaut').addEventListener('click', () => {
  localStorage.removeItem('grenier.yeux'); curseurYeux.value = C.hauteur_yeux; valYeux.textContent = C.hauteur_yeux.toFixed(2) + ' m';
});
document.getElementById('btn-banc').addEventListener('click', () => lancerTest());
const caseCrt = document.getElementById('effets-crt'), curseurVol = document.getElementById('volume-pentium');
caseCrt.checked = localStorage.getItem('grenier.crt') !== '0';
caseCrt.addEventListener('change', () => { localStorage.setItem('grenier.crt', caseCrt.checked ? '1' : '0'); ecran?.definirEffets(caseCrt.checked, caseCrt.checked); });
curseurVol.value = localStorage.getItem('grenier.volume') ?? 0.6;
curseurVol.addEventListener('input', () => { localStorage.setItem('grenier.volume', curseurVol.value); sons?.regler(+curseurVol.value); });
async function lancerTest() {
  const panneau = document.getElementById('banc');
  document.getElementById('accueil').hidden = true;
  panneau.hidden = false;
  const txt = panneau.querySelector('pre'), lien = panneau.querySelector('a');
  lien.hidden = true;
  txt.textContent = 'Test de performance en cours (≈ 60 s) : ne pas toucher à la souris ni au clavier…';
  try {
    const r = await lancerBanc({ qualite, progression: p => (txt.textContent = `Test en cours… ${(p * 100).toFixed(0)} %`) });
    txt.textContent = resumeTexte(r);
    const blob = new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' });
    lien.href = URL.createObjectURL(blob);
    lien.download = `banc_P001.0_${qualite}.json`;
    lien.hidden = false;
    window.__dernierBanc = r;
  } catch (e) { txt.textContent = 'Échec du test : ' + e.message; }
}
function afficherErreur(msg) {
  const el = document.getElementById('erreur');
  el.textContent = msg; el.hidden = false;
  setTimeout(() => (el.hidden = true), 8000);
}
function infoWebGL() {
  const gl = renderer.getContext(), d = gl.getExtension('WEBGL_debug_renderer_info');
  const nom = d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'carte graphique non communiquée par le navigateur';
  document.getElementById('info-webgl').textContent = `WebGL 2 · ${nom}`;
}

// ------------------------------------------------------------------ chargement
async function charger() {
  const etat = document.getElementById('etat-chargement');
  const barre = document.getElementById('barre-progression');
  try {
    try { Object.assign(C, await (await fetch(CONFIG, { cache: 'no-cache' })).json()); } catch (e) { console.warn('[visite] config.json absent : valeurs par défaut'); }
    camera.fov = C.champ_vision; camera.updateProjectionMatrix(); renderer.toneMappingExposure = C.exposition;
    const rep = await fetch(COLLISIONS, { cache: 'no-cache' });
    if (!rep.ok) throw new Error('collisions.json introuvable (' + rep.status + ')');
    grille = new GrilleCollision(await rep.json());
    reinitialiser();
    const sauve = sessionStorage.getItem('grenier.position');
    if (sauve) { Object.assign(joueur, JSON.parse(sauve)); sessionStorage.removeItem('grenier.position'); }
    const meta = await (await fetch(METADONNEES, { cache: 'no-cache' })).json();

    const gltf = await new GLTFLoader().loadAsync(MODELE, ev => {
      // V001.6 : servi compressé (GitHub Pages), la taille annoncée est celle du fichier compressé : on affiche alors
      // seulement les Mo reçus
      if (!ev.lengthComputable || ev.loaded > ev.total) { etat.textContent = `Chargement du grenier… ${(ev.loaded / 1e6).toFixed(1)} Mo reçus`; return; }
      {
        barre.style.width = (ev.loaded / ev.total * 100).toFixed(0) + '%';
        etat.textContent = `Chargement du grenier… ${(ev.loaded / 1e6).toFixed(1)} / ${(ev.total / 1e6).toFixed(1)} Mo`;
      }
    });
    modele = gltf.scene;
    let nb = 0;
    modele.traverse(o => {
      if (!o.isMesh) return;
      nb++; o.castShadow = o.receiveShadow = false;
      o.matrixAutoUpdate = false; o.updateMatrix();
    });
    modele.updateMatrixWorld(true);
    // Paysage des Velux : maillages issus de ENVIRONNEMENT_EXTERIEUR_V001_5 (préfixe « EXT · » à l'export)
    modele.traverse(o => { if (o.name.startsWith('EXT_') && !(o.parent && o.parent.name.startsWith('EXT_'))) exterieur.push(o); });
    scene.add(modele);
    etat.textContent = 'Lumière précalculée et matériaux…';
    const journal = await adapterMateriaux(modele, meta, EXPORT);
    modele.traverse(o => { if (o.userData.ciel) exterieur.push(o); });
    if (meta.lightmaps && Object.keys(meta.lightmaps).length) {
      const textures = {};
      // V001.6 : sur téléphone ou tablette, l'éclairage intérieur en 2048 px (JPEG, 0,7 Mo au lieu de 8,4 Mo) ;
      // en cas d'absence, l'original est chargé
      const TELEPHONE = { 'lightmap_interieur.png': 'telephone/lightmap_interieur_2048.jpg' };
      const leger = document.documentElement.classList.contains('tactile');
      const chargerLm = f => new THREE.TextureLoader().loadAsync(EXPORT + f);
      await Promise.all(Object.entries(meta.lightmaps).filter(([, v]) => v.fichier).map(async ([k, v]) => {
        textures[k] = leger && TELEPHONE[v.fichier] ? await chargerLm(TELEPHONE[v.fichier]).catch(() => chargerLm(v.fichier)) : await chargerLm(v.fichier);
      }));
      eclairageCuit = appliquerLightmaps(modele, meta.lightmaps, textures, C.exposition_lightmap);
      console.info('[visite] lumière précalculée :', eclairageCuit.materiaux.length, 'matériaux ; sans UV :', eclairageCuit.sansUV, '; non attribués :', eclairageCuit.sansEnsemble, '; lumière par sommets :', eclairageCuit.parSommets, 'maillages');
    } else console.warn('[visite] export sans lumière précalculée : éclairage temps réel de secours');
    console.info('[visite] maillages :', nb, '· adaptations :', journal);
    // fusion d'affichage (moins d'appels de rendu) ; le paysage reste à part pour la case « Paysage des Velux »
    const exclus = new Set(); for (const e of exterieur) e.traverse(o => exclus.add(o));
    // la chaise reste un objet à part : elle se rapproche du bureau quand on s'assoit (P001.1)
    const chaise = modele.getObjectByName('Chaise_de_bureau_·_référence_actuelle');
    const exclusInterieur = new Set(exclus); if (chaise) chaise.traverse(o => exclusInterieur.add(o));
    // P001.4 : pièces mobiles de la chaîne hi-fi (touches, molettes, portes, capot, bras, plateau…)
    for (const n of ChaineHifi.noeudsAnimes(modele)) n.traverse(o => exclusInterieur.add(o));
    if (!params.has('sans-fusion')) {
      const fi = fusionnerStatiques(modele, scene, { exclure: exclusInterieur });
      // paysage : fusionné à part, dans un groupe que la case « Paysage des Velux » masque avec le reste
      const groupeExt = new THREE.Group(); groupeExt.name = 'Paysage (fusion d’affichage)'; scene.add(groupeExt);
      const fe = fusionnerStatiques(modele, groupeExt, { seulement: exclus });
      exterieur.push(groupeExt);
      console.info('[visite] fusion d’affichage : intérieur', fi.avant, '->', fi.apres, '; paysage', fe.avant, '->', fe.apres, fi.echecs + fe.echecs ? `(${fi.echecs + fe.echecs} échecs)` : '');
    }
    await installerPentium();
    await installerHifi();
    appliquerQualite();
    infoWebGL();
    etat.textContent = 'Préparation de l’affichage…';
    renderer.compile(scene, camera);
    document.getElementById('chargement').hidden = true;
    document.getElementById('accueil').hidden = false;
    const tempsChargement = (performance.now() - T_DEBUT) / 1000;
    window.__visite = { pret: true, joueur, grille, renderer, scene, camera, modele, reinitialiser, eclairageCuit, exterieur, journal, tempsChargement, cibleYeux, stats: () => renderer.info.render,
      poste, machine, ecran, sons, hifi, basculerAccroupi, etatAccroupi: () => accroupi };
    console.info('[visite] chargement complet en', tempsChargement.toFixed(1), 's');
    if (params.has('banc')) lancerTest();
  } catch (err) {
    console.error(err);
    etat.textContent = 'Erreur : ' + err.message +
      (location.protocol === 'file:' ? '\nOuvrir la visite avec LANCER_VISITE.bat (serveur local requis).' : '');
  }
}

// ------------------------------------------------------------------ Pentium 166 (P001.1)
// Emplacements relevés dans la maquette V001.5 (coordonnées Blender, voir RAPPORT_P001.1.md) :
// dalle « CRT · dalle 4:3 convexe » x -0.5544, y 2.368…2.702, z 0.8905…1.1425 (face +X) ;
// « Fujitsu · bouton marche » (-0.561, 3.190, 0.961) ; « Fujitsu · témoin système / disque » ;
// « CRT · interrupteur elliptique » et « CRT · témoin de veille ».
const B = (x, y, z) => new THREE.Vector3(x, z, -y);   // Blender -> three.js
async function installerPentium() {
  let cfg = {};
  try { cfg = await (await fetch(CONFIG_PENTIUM, { cache: 'no-cache' })).json(); } catch (e) { console.warn('[visite] pentium.json absent'); }
  cfg.durees ||= {}; cfg.bios ||= {}; cfg.ecran ||= {};
  if (params.has('demarrage-rapide')) cfg.durees.facteur = 0.25;
  const X = new THREE.Vector3(1, 0, 0);
  const dalle = { centre: B(-0.5535, 2.535, 1.0165), normale: X.clone(), largeur: 0.334, hauteur: 0.334 * 0.75 };
  ecran = new EcranCRT({ scene, camera, dalle, largeurPx: cfg.ecran.largeur_px || 800, hauteurPx: cfg.ecran.hauteur_px || 600 });
  if (TAILLE) Object.assign(ecran.couche.style, { right: 'auto', bottom: 'auto', width: TAILLE[1] + 'px', height: TAILLE[2] + 'px' });
  sons = new SonsPentium(cfg, B(-0.67, 3.13, 0.95), '');
  sons.regler(+(localStorage.getItem('grenier.volume') ?? cfg.sons?.volume ?? 0.6));
  machine = new Machine({ ecran, config: cfg, sons, scene, base: '', voyants: {
    systeme: { position: B(-0.5619, 3.158, 0.9615), normale: X },
    disque: { position: B(-0.5619, 3.142, 0.9615), normale: X },
    moniteur: { position: B(-0.5484, 2.627, 0.8585), normale: X } } });
  if (localStorage.getItem('grenier.crt') === '0') ecran.definirEffets(false, false);
  machine._majVoyants();
  machine.internet = new InternetPentium(cfg); machine.internet.sons = sons;
  poste = new Poste({ scene, camera, canvas, ecran, machine, dalle, grille, joueur,
    chaise: modele.getObjectByName('Chaise_de_bureau_·_référence_actuelle'),
    zones: { chaise: B(0.07, 2.505, 0.56), moniteur: B(-0.575, 2.535, 1.0), alimentation: B(-0.5608, 3.19, 0.9605), interrupteurMoniteur: B(-0.548, 2.651, 0.8585) },
    rendreVerrou: () => {
      const p = canvas.requestPointerLock();
      const echec = () => (document.getElementById('reprise').hidden = false);
      if (p && p.catch) p.catch(echec); else setTimeout(() => { if (!verrouille()) echec(); }, 300);
    } });
  poste.hauteurDebout = () => hauteurYeux();
  // V001.2 : assis, viser la chaîne hi-fi et cliquer (ou E) l'utilise ; Échap ramène sur la chaise
  poste.autreAction = () => !!hifi && hifi.agir({ pos: camera.position.clone(), yaw: camera.rotation.y, pitch: camera.rotation.x });
  poste.occupe = () => !!hifi && hifi.actif;
}

// ------------------------------------------------------------------ chaîne hi-fi (P001.4)
async function installerHifi() {
  try {
    hifi = new ChaineHifi({ scene, camera, canvas, modele, sons, grille, joueur,
      rendreVerrou: () => {
        const p = canvas.requestPointerLock();
        const echec = () => (document.getElementById('reprise').hidden = false);
        if (p && p.catch) p.catch(echec); else setTimeout(() => { if (!verrouille()) echec(); }, 300);
      } });
    await hifi.charger();
  } catch (e) { console.error('[hifi]', e); hifi = null; }
}

// ------------------------------------------------------------------ boucle
let tPrec = performance.now(), accFps = 0, nbImages = 0, accMs = 0;
const elPiece = document.getElementById('piece');
let pieceAffichee = '';
function boucle() {
  const tMaint = performance.now();
  const dt = Math.min((tMaint - tPrec) / 1000, 0.1);
  tPrec = tMaint;
  if (hifi) hifi.animerChaine(dt);
  const pilote = (poste ? poste.mettreAJour(dt) : false) || (hifi ? hifi.mettreAJour(dt) : false);
  // V001.2 : assis en regard libre, la chaîne hi-fi peut être visée comme debout
  if (pilote && hifi && !hifi.actif && poste && poste.mode === 'assis' && !poste.trans && verrouille()) hifi.viser(poste.cible);
  else if (pilote && hifi && hifi.cible && !hifi.actif && poste && poste.mode !== 'debout') hifi.viser(true);
  if (modele && verrouille() && !pilote) {
    const av = (appuye(AVANT) ? 1 : 0) - (appuye(ARRIERE) ? 1 : 0);
    const la = (appuye(DROITE) ? 1 : 0) - (appuye(GAUCHE) ? 1 : 0);
    if (av || la) {
      const vitesse = C.vitesse_marche * (touches.has('ShiftLeft') || touches.has('ShiftRight') ? C.facteur_course : 1) * (accroupi ? (C.facteur_accroupi ?? 0.55) : 1);
      const n = Math.hypot(av, la);
      const s = Math.sin(joueur.yaw), c = Math.cos(joueur.yaw);
      // Repère Blender : avant = (-sin yaw, cos yaw), droite = (cos yaw, sin yaw)
      const dx = ((-s) * av + c * la) / n * vitesse * dt;
      const dy = (c * av + s * la) / n * vitesse * dt;
      if (collisionsActives) grille.deplacer(joueur, dx, dy, grille.rayon);
      else { joueur.x += dx; joueur.y += dy; }
    }
  }
  if (!pilote) {
    // marches, rampants : suivi doux ; s'accroupir / se relever : descente plus lente, sans balancement
    if (grille) { const ecart = cibleYeux() - joueur.yeux; joueur.yeux += ecart * Math.min(1, dt * (Math.abs(ecart) > 0.25 ? 4.5 : 8)); }
    camera.position.set(joueur.x, joueur.yeux, -joueur.y);
    camera.rotation.set(joueur.pitch, joueur.yaw, 0);
    if (poste && verrouille()) poste.viser();
    if (hifi && verrouille()) hifi.viser(poste?.cible);
  }
  const t0 = performance.now();
  renderer.render(scene, camera);
  if (ecran) ecran.rendre(largeurVue(), hauteurVue());
  if (sons) sons.suivre(camera);
  if (poste) poste.apresRendu();
  if (machine?.internet && t0 - tInternet > 300) {
    tInternet = t0;
    machine.internet.regler({
      mode: poste.mode, allume: machine.etat === 'DESKTOP', moniteur: machine.moniteurAllume,
      distance: camera.position.distanceTo(ENCEINTES_BUREAU), visible: ecran.allume && ecran.visible !== false,
      echelleEcran: (ecran.cadre ? ecran.echelle() : 1) * (window.devicePixelRatio || 1), volume: sons.volume });
  }
  accMs += performance.now() - t0;
  const piece = nomPiece(joueur.x, joueur.y);
  if (piece !== pieceAffichee) { elPiece.textContent = piece; pieceAffichee = piece; }
  accFps += dt; nbImages++;
  if (accFps >= 0.5) {
    if (!elFps.hidden) {
      const i = renderer.info.render;
      elFps.textContent = `${(nbImages / accFps).toFixed(0)} FPS · ${(1000 * accFps / nbImages).toFixed(1)} ms/image · CPU rendu ${(accMs / nbImages).toFixed(1)} ms · ${i.calls} appels · ${(i.triangles / 1000).toFixed(0)} k tri · ${qualite}`;
    }
    accFps = 0; nbImages = 0; accMs = 0;
  }
  requestAnimationFrame(boucle);
}

redimensionner();
appliquerQualite();
charger();
requestAnimationFrame(boucle);
