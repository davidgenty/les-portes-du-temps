// ROOM 1990–2000 · P001.4 — La chaîne hi-fi du grenier, en état de marche.
//
// La maquette V001.5 contient déjà toutes les pièces mobiles, chacune sur son propre pivot (charnières, axes,
// touches) : on les anime à l'affichage, sans modifier le GLB. Cette chaîne compacte des années 1990 réunit :
//   - un tuner FM / AM (cadran à aiguille rouge, grosse molette d'accord) : radios françaises réelles, flux
//     officiels publics relayés par le serveur local (app/radios.json) ; souffle entre deux stations ;
//   - deux platines cassette (A : lecture, B : lecture / enregistrement) : vos fichiers du dossier musique/ ;
//     éjection, porte qui s'ouvre, cassette qui se glisse dedans, bobines qui tournent, retour / avance rapide ;
//   - une platine vinyle 33 tours : capot, disque, bras qui se pose dans le sillon et avance vers le centre ;
//   - un égaliseur graphique 6 bandes (les curseurs agissent vraiment), le volume et l'interrupteur POWER.
// Utilisation : viser la chaîne et cliquer (ou E) : on s'accroupit devant elle, la souris est libérée et l'on
// manipule directement les touches, molettes et curseurs (clic, glisser, molette de la souris).
import * as THREE from 'three';
import { AudioHifi, BANDES_EQ } from './audio_hifi.js';

// ------------------------------------------------------------------ relevés dans la maquette (repère three.js)
// cadran : position (z monde) du centre des fréquences imprimées ; l'échelle AM n'est pas linéaire (comme sur
// les vrais postes), d'où une interpolation par segments
const CADRAN = {
  FM: [[88, -2.680], [92, -2.646], [96, -2.612], [100, -2.5775], [104, -2.5435], [108, -2.5095]],
  AM: [[530, -2.680], [600, -2.646], [700, -2.612], [900, -2.578], [1200, -2.5435], [1600, -2.5095]],
};
const LIMITES = { FM: [87.5, 108], AM: [530, 1600] };
const PAS = { FM: 0.05, AM: 1 };              // un cran de molette de la souris
const TOLERANCE = { FM: 0.12, AM: 2.6 };       // au-delà : plus de réception, seulement du souffle
const TOURS_CADRAN = 5;                         // tours de molette d'accord d'un bout à l'autre du cadran
const VITESSE_33 = 33.333 / 60 * 2 * Math.PI;   // rad/s
const BANDE_CASSETTE = 0.0476;                  // m/s (4,76 cm/s)
const RAYON_BOBINE = [0.0110, 0.0245];          // m : moyeu vide, bobine pleine
const SILLON = [0.146, 0.066];                  // m : rayon du premier et du dernier sillon
const lisse = t => t * t * (3 - 2 * t);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

function zCadran(bande, f) {
  const t = CADRAN[bande]; let i = 0;
  while (i < t.length - 2 && f > t[i + 1][0]) i++;
  const [f0, z0] = t[i], [f1, z1] = t[i + 1];
  return z0 + (z1 - z0) * (f - f0) / (f1 - f0);
}
const fmt = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const frequenceTexte = (b, f) => b === 'FM' ? `FM ${f.toFixed(1).replace('.', ',')} MHz` : `AM ${Math.round(f)} kHz`;

// Pièce mobile : rotation autour d'un axe et translation le long d'une direction, exprimés dans le repère du
// monde, appliqués à partir de la pose d'origine du pivot.
class Piece {
  constructor(o) {
    this.o = o; this.p0 = o.position.clone(); this.q0 = o.quaternion.clone();
    o.matrixAutoUpdate = true; o.traverse(c => { c.matrixAutoUpdate = true; });
    o.updateWorldMatrix(true, false);
    this.qMonde = o.getWorldQuaternion(new THREE.Quaternion());
    this.pMonde = o.getWorldPosition(new THREE.Vector3());
    this.angle = 0; this.dep = 0; this.axe = Y; this.dir = X;
  }
  axeLocal(w) { return w.clone().applyQuaternion(this.qMonde.clone().invert()).normalize(); }
  dirParent(w) {
    const p = this.o.parent, a = p.worldToLocal(this.pMonde.clone()), b = p.worldToLocal(this.pMonde.clone().add(w));
    return b.sub(a);
  }
  regler(axeMonde, dirMonde) { this.axeL = this.axeLocal(axeMonde); this.dirP = dirMonde ? this.dirParent(dirMonde) : null; return this; }
  poser(angle = this.angle, dep = this.dep) {
    this.angle = angle; this.dep = dep;
    this.o.quaternion.copy(this.q0); if (angle) this.o.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(this.axeL, angle));
    this.o.position.copy(this.p0); if (dep && this.dirP) this.o.position.addScaledVector(this.dirP, dep);
  }
}

export class ChaineHifi {
  static MOTIF_ANIME = /^(Cassette_[12]_·_touche_\d|Sélecteur_(FM|AM|PHONO)|Bouton_de_réglage_·_pivot_Y|Volume_·_pivot_Y|Alimentation_·_axe_de_pression_Y|Marquage_alimentation|Curseur_sur_la_graduation|Curseur_égaliseur_\w+|Porte_de_cassette_[12]_·_charnière_basse_X|Capot_·_pivot_des_charnières_X|Bras_de_lecture_·_pivot_horizontal_Z|Plateau_·_axe_central_Z|Vinyle_·_axe_central_Z)$/;
  // pièces mobiles : à garder hors de la fusion d'affichage (main.js)
  static noeudsAnimes(modele) { const l = []; modele.traverse(o => { if (ChaineHifi.MOTIF_ANIME.test(o.name)) l.push(o); }); return l; }

  constructor({ scene, camera, canvas, modele, sons, grille, joueur, rendreVerrou }) {
    Object.assign(this, { scene, camera, canvas, sons, grille, joueur, rendreVerrou });
    const racine = this.racine = modele.getObjectByName('Chaîne_hi-fi_·_pivot_du_meuble');
    if (!racine) throw new Error('chaîne hi-fi introuvable dans la maquette');
    const n = this.noeud = nom => { let r = null; racine.traverse(o => { if (!r && o.name === nom) r = o; }); return r; };
    const deplace = 0.0028;   // enfoncement d'une touche (m), vers l'intérieur de la façade (+X)
    this.touches = [1, 2].map(k => [1, 2, 3, 4, 5, 6].map(i => new Piece(n(`Cassette_${k}_·_touche_${i}`)).regler(X, X)));
    this.selecteurs = Object.fromEntries(['FM', 'AM', 'PHONO'].map(s => [s, new Piece(n('Sélecteur_' + s)).regler(X, X)]));
    // V001.4 : l'interrupteur et la petite molette de volume du bas de la façade sont retirés ; POWER passe à droite
    // des touches FM / AM / PHONO (touche de même facture, avec voyant), le volume au grand curseur de V001.3
    for (const nom of ['Alimentation_·_axe_de_pression_Y', 'Marquage_alimentation', 'Volume_·_pivot_Y']) {
      const o = n(nom); if (o) { o.visible = false; o.traverse(c => { c.userData.retire = true; }); }
    }
    this.alim = this._creerToucheAlim(n('Sélecteur_PHONO')) || new Piece(n('Alimentation_·_axe_de_pression_Y')).regler(X, X);
    this.reglage = new Piece(n('Bouton_de_réglage_·_pivot_Y')).regler(X);
    this.molVolume = new Piece(n('Volume_·_pivot_Y')).regler(X);
    this.aiguille = new Piece(n('Curseur_sur_la_graduation')).regler(X, Z);
    this.eqPieces = ['60Hz', '150Hz', '400Hz', '1kHz', '3kHz', '10kHz'].map(f => new Piece(n('Curseur_égaliseur_' + f)).regler(X, Y));
    this.curVolume = this._creerCurseurVolume(n('Curseur_égaliseur_10kHz'));   // V001.3
    this.portes = [1, 2].map(k => new Piece(n(`Porte_de_cassette_${k}_·_charnière_basse_X`)).regler(Z));
    this.capot = new Piece(n('Capot_·_pivot_des_charnières_X')).regler(Z);
    this.bras = new Piece(n('Bras_de_lecture_·_pivot_horizontal_Z')).regler(Y, Y);
    this.plateau = new Piece(n('Plateau_·_axe_central_Z')).regler(Y);
    this.vinyle = new Piece(n('Vinyle_·_axe_central_Z')).regler(Y, Y);
    this.deplaceTouche = deplace;
    // cassettes (coque, étiquette, bobines) : à l'intérieur des portes
    const cass = (suf, bobines) => ['Coque_de_cassette_derrière_le_volet' + suf, 'Étiquette_de_cassette' + suf, ...bobines].map(x => n(x));
    this.cassettesMesh = [cass('', ['Bobine_visible', 'Bobine_visible001']), cass('001', ['Bobine_visible002', 'Bobine_visible003'])];
    this.bobines = this.cassettesMesh.map(l => [new Piece(l[2]).regler(X), new Piece(l[3]).regler(X)]);
    this.cassettePieces = this.cassettesMesh.map(l => l.map(o => { o.matrixAutoUpdate = true; return { o, y0: o.position.clone() }; }));
    this.dirCassette = this.cassettesMesh.map(l => { const p = new Piece(l[0]); return p.dirParent(Y); });
    // étiquettes de cassette et macaron du disque : matériaux propres (les autres objets ne changent pas)
    this.etiquettes = this.cassettesMesh.map(l => { const m = l[1]; m.material = m.material.clone(); return m; });
    this.macaron = n('Macaron_rouge_de_la_face_A'); if (this.macaron) this.macaron.material = this.macaron.material.clone();
    const aig = n('Aiguille_rouge_du_cadran'); if (aig) { aig.material = aig.material.clone(); this.matAiguille = aig.material; }
    // platine : géométrie du bras (pointe de lecture autour du pivot) et centre du plateau
    const pointe = n('Pointe_de_lecture').getWorldPosition(new THREE.Vector3());
    this.brasPivot = this.bras.pMonde.clone(); this.brasPointe = pointe.sub(this.brasPivot);
    this.centrePlateau = this.plateau.pMonde.clone();
    this.thetaSillon = SILLON.map(r => this._thetaPourRayon(r));
    // enceintes hi-fi (membrane du boomer de chaque enceinte)
    const pos = x => n(x).getWorldPosition(new THREE.Vector3());
    this.audio = new AudioHifi(sons, { gauche: pos('Membrane_sous_la_trame'), droite: pos('Membrane_sous_la_trame002') });
    // à la création du circuit son (premier clic) : égaliseur et volume reprennent les réglages de la façade
    this.audio.surActivation = () => { this.etat.eq.forEach((db, i) => this.audio.reglerEq(i, db)); this._poserVolume(); };

    // actions : chaque pièce cliquable → action (on remonte les parents depuis le maillage touché)
    this.actions = new Map();
    const act = (o, a) => this.actions.set(o, a);
    const NOMS_TOUCHES = [['lecture', 'stop', 'retour', 'avance', 'pause', 'ejecter'], ['lecture', 'stop', 'retour', 'avance', 'pause', 'enregistrer']];
    this.touches.forEach((l, d) => l.forEach((p, i) => act(p.o, { t: 'touche', d, i, nom: NOMS_TOUCHES[d][i] })));
    for (const s in this.selecteurs) act(this.selecteurs[s].o, { t: 'selecteur', s });
    act(this.alim.o, { t: 'alim' }); for (const o of this.decorAlim || []) act(o, { t: 'alim' });
    act(this.reglage.o, { t: 'reglage' });
    this.eqPieces.forEach((p, i) => act(p.o, { t: 'eq', i }));
    if (this.curVolume) for (const o of [this.curVolume.o, ...this.decorVolume]) act(o, { t: 'volume', curseur: true });   // V001.3
    racine.traverse(o => { const m = o.name.match(/^Rail_égaliseur(\d*)$/); if (m) act(o, { t: 'eq', i: m[1] ? +m[1] : 0 }); });
    this.portes.forEach((p, d) => act(p.o, { t: 'porte', d }));
    act(this.capot.o, { t: 'capot' }); act(this.bras.o, { t: 'bras' }); const rb = n('Repose-bras'); if (rb) act(rb, { t: 'bras' });
    act(this.vinyle.o, { t: 'disque' }); act(this.plateau.o, { t: 'disque' });
    for (const nom of ['Fenêtre_noire_des_fréquences', 'Curseur_sur_la_graduation']) { const o = n(nom); if (o) act(o, { t: 'cadran' }); }
    this.maillages = []; racine.traverse(o => { if (o.isMesh) this.maillages.push(o); });

    // zone de visée (debout) : toute la chaîne avec ses enceintes et la platine
    const zone = this.zone = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 1.0), new THREE.MeshBasicMaterial({ visible: false }));
    zone.position.set(0.97, 0.62, -2.55); zone.name = 'Zone · chaîne hi-fi'; zone.updateMatrixWorld(true); scene.add(zone);
    this.raycaster = new THREE.Raycaster();

    // ------------------------------------------------------------------ état
    const s = JSON.parse(localStorage.getItem('grenier.hifi') || '{}');
    this.etat = {
      marche: false, selecteur: ['FM', 'AM', 'PHONO'].includes(s.selecteur) ? s.selecteur : 'FM',
      f: { FM: s.fm ?? 105.1, AM: s.am ?? 1000 }, bandeRadio: s.bandeRadio === 'AM' ? 'AM' : 'FM',
      volume: s.volume ?? 0.45, eq: s.eq || this.eqPieces.map(p => this._eqDepuisPosition(p)), effets: s.effets ?? true,
    };
    this.decks = [0, 1].map(d => ({ d, album: null, nomAlbum: s.decks?.[d] ?? (d === 0 ? 'Mes chansons' : null), pos: 0, etat: 'arret', porte: 0, porteCible: 0, sortie: 0, sortieCible: 0, enfoncees: new Set() }));
    this.disque = { nomAlbum: s.disque ?? 'Mes chansons', album: null, capot: 0, capotCible: 0, theta: 0, levee: 0, vitesse: 0, vitesseCible: 0, etat: 'repos', pos: 0, elevation: 0 };
    this.bandes = JSON.parse(localStorage.getItem('grenier.hifi.bandes') || '{}');   // position de chaque cassette
    this.radios = []; this.albums = [];
    this.mode = 'debout'; this.trans = null; this.cible = null; this.anims = [];
    this.radio = { id: 0, voulu: 0, depuis: 0, titre: '', tTitre: 0, erreur: '' };
    this.tInfo = 0; this.note = ''; this.noteJusqua = 0;
    this._interface();
  }

  async charger() {
    try { this.radios = (await (await fetch('radios.json', { cache: 'no-cache' })).json()).stations || []; } catch (e) { console.warn('[hifi] radios.json illisible', e); }
    try { this.albums = (await (await fetch('musique.json', { cache: 'no-cache' })).json()).albums || []; } catch (e) { console.warn('[hifi] musique : serveur sans /api/musique'); }
    for (const dk of this.decks) dk.album = this._album(dk.nomAlbum);
    this.disque.album = this._album(this.disque.nomAlbum);
    // pose initiale de toutes les pièces
    this.decks.forEach(dk => this._montrerCassette(dk.d, dk.album !== null));
    this._majEtiquette(0); this._majEtiquette(1); this._majMacaron();
    this.vinyle.o.visible = this.disque.album !== null;
    this.eqPieces.forEach((p, i) => this._poserEq(i));
    this._poserSelecteurs(); this._poserAiguille(); this._poserVolume(); this.alim.poser(0, 0);
    console.info('[hifi] chaîne prête :', this.radios.length, 'radios,', this.albums.length, 'album(s) dans musique/');
  }
  _album(nom) { const i = this.albums.findIndex(a => a.nom === nom); return i >= 0 ? i : (this.albums.length && nom ? 0 : null); }
  _sauver() {
    const e = this.etat;
    localStorage.setItem('grenier.hifi', JSON.stringify({ selecteur: e.selecteur, fm: e.f.FM, am: e.f.AM, bandeRadio: e.bandeRadio, volume: e.volume, eq: e.eq, effets: e.effets,
      decks: this.decks.map(d => d.album !== null ? this.albums[d.album].nom : null), disque: this.disque.album !== null ? this.albums[this.disque.album].nom : null }));
  }
  get actif() { return this.mode !== 'debout' || !!this.trans; }

  // ------------------------------------------------------------------ petites animations
  animer(duree, fn) { return new Promise(res => this.anims.push({ t: 0, duree, fn, res })); }
  _avancerAnims(dt) {
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i]; a.t = Math.min(1, a.t + dt / a.duree); a.fn(lisse(a.t));
      if (a.t >= 1) { this.anims.splice(i, 1); a.res(); }
    }
  }
  noter(t, s = 4) { this.note = t; this.noteJusqua = performance.now() + s * 1000; this._majInfo(true); }

  // ------------------------------------------------------------------ poses des pièces
  _eqDepuisPosition(p) { return Math.round(((p.pMonde.y - 0.7325) / 0.0105) * 12); }
  _poserEq(i) { const p = this.eqPieces[i]; p.poser(0, (this.etat.eq[i] / 12) * 0.0105 - (p.pMonde.y - 0.7325)); this.audio.reglerEq(i, this.etat.eq[i]); }
  _poserSelecteurs() { for (const s in this.selecteurs) this.selecteurs[s].poser(0, s === this.etat.selecteur ? this.deplaceTouche : 0); }
  _poserAiguille() {
    const b = this.etat.bandeRadio, f = this.etat.f[b];
    this.aiguille.poser(0, zCadran(b, f) - this.aiguille.pMonde.z);
    const z0 = zCadran(b, LIMITES[b][0]), z1 = zCadran(b, LIMITES[b][1]);
    this.reglage.poser(-((zCadran(b, f) - z0) / (z1 - z0)) * TOURS_CADRAN * 2 * Math.PI);
  }
  // V001.4 : touche POWER à droite de PHONO : copie de la touche PHONO, un peu plus étroite (le bord de la façade
  // est à 3 cm), sérigraphie « POWER » à la hauteur de « FM AM PHONO », voyant rouge allumé quand la chaîne marche
  _creerToucheAlim(phono) {
    if (!phono) return null;
    const parent = phono.parent, w0 = phono.getWorldPosition(new THREE.Vector3());
    const z = -2.3852, decal = new THREE.Vector3(0, 0, z - w0.z);
    const versParent = w => parent.worldToLocal(w.clone());
    const c = phono.clone(true); c.name = 'Touche_POWER';
    c.position.copy(phono.position).add(versParent(w0.clone().add(decal)).sub(versParent(w0)));
    // largeur (le long de z dans le monde) : 0,70 de la touche PHONO
    const zl = Z.clone().applyQuaternion(phono.getWorldQuaternion(new THREE.Quaternion()).invert());
    const ax = ['x', 'y', 'z'].reduce((m, k) => Math.abs(zl[k]) > Math.abs(zl[m]) ? k : m, 'x');
    c.scale[ax] *= 0.70;
    parent.add(c); c.updateMatrixWorld(true);
    const decor = [];
    const plaque = (geo, y, dz, mat, nom, x = 0.8076) => {
      const m = new THREE.Mesh(geo, mat); m.name = nom;
      m.position.copy(versParent(new THREE.Vector3(x, y, z + dz)));
      m.quaternion.copy(parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(new THREE.Quaternion().setFromAxisAngle(Y, -Math.PI / 2)));
      parent.add(m); m.updateMatrixWorld(true); decor.push(m); return m;
    };
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 80;
    const g = cv.getContext('2d'); g.fillStyle = '#262626'; g.font = '56px "Century Gothic", Futura, "Trebuchet MS", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POWER', 128, 44);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    plaque(new THREE.PlaneGeometry(0.026, 0.0081), 0.7455, 0, new THREE.MeshBasicMaterial({ map: tex, transparent: true }), 'Sérigraphie_POWER');
    // voyant : petit disque sur la face de la touche (il recule avec elle quand elle est enfoncée)
    const b = new THREE.Box3().setFromObject(c), xFace = b.min.x - 0.0002;
    const led = new THREE.Mesh(new THREE.CircleGeometry(0.0017, 20), new THREE.MeshBasicMaterial({ color: 0x3a0a08, toneMapped: false }));
    led.name = 'Voyant_POWER';
    led.position.copy(c.worldToLocal(new THREE.Vector3(xFace, 0.731, z)));
    led.quaternion.copy(c.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(new THREE.Quaternion().setFromAxisAngle(Y, -Math.PI / 2)));
    c.add(led); this.ledAlim = led;
    this.decorAlim = decor;
    return new Piece(c).regler(X, X);
  }
  // V001.3 : grand curseur de volume, même allure que ceux de l'égaliseur (course ±1,05 cm autour de 0,7325 m)
  _creerCurseurVolume(modele10k) {
    if (!modele10k) return null;
    const parent = modele10k.parent, pas = 0.0285, yc = 0.7325, course = 0.0105;
    const w0 = modele10k.getWorldPosition(new THREE.Vector3());
    const versParent = w => parent.worldToLocal(w.clone());
    // curseur : copie conforme (mêmes pièces et matières), un pas plus à droite
    const c = modele10k.clone(true); c.name = 'Curseur_égaliseur_volume';
    c.position.copy(modele10k.position).add(versParent(w0.clone().add(new THREE.Vector3(0, 0, pas))).sub(versParent(w0)));
    parent.add(c); c.updateMatrixWorld(true);
    // glissière, graduations et sérigraphie : posées dans le monde contre la façade (x = 0,8076), face au visiteur
    const z = w0.z + pas, xF = 0.8076, decor = [];
    const plaque = (l, h, y, dz, mat, nom) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(l, h), mat); m.name = nom;
      m.position.copy(versParent(new THREE.Vector3(xF, y, z + dz)));
      m.quaternion.copy(parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(new THREE.Quaternion().setFromAxisAngle(Y, -Math.PI / 2)));
      parent.add(m); m.updateMatrixWorld(true); decor.push(m); return m;
    };
    const noir = new THREE.MeshBasicMaterial({ color: 0x0b0b0c });
    const gris = new THREE.MeshBasicMaterial({ color: 0x3c3c3c });
    // mêmes proportions que les glissières de l'égaliseur (relevées à l'écran) : 3,4 mm × 29 mm, 3 graduations à gauche
    plaque(0.0034, 0.029, 0.7335, 0, noir, 'Glissière_du_volume');
    for (const dy of [-0.0062, 0, 0.0062]) plaque(0.003, 0.0005, 0.7335 + dy, -0.0072, gris, 'Graduation_du_volume');
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const g = cv.getContext('2d'); g.fillStyle = '#3c3c3c'; g.font = '40px "Century Gothic", Futura, "Trebuchet MS", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('VOLUME', 128, 34);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    plaque(0.032, 0.008, 0.7155, 0, new THREE.MeshBasicMaterial({ map: tex, transparent: true }), 'Sérigraphie_VOLUME');
    this.decorVolume = decor;
    return new Piece(c).regler(X, Y);
  }
  _poserVolume() { this.molVolume.poser(-(this.etat.volume - 0.5) * 1.6 * Math.PI);
    if (this.ledAlim) this.ledAlim.material.color.set(this.etat.marche ? 0xff2a14 : 0x3a0a08);   // V001.4
    if (this.curVolume) this.curVolume.poser(0, (this.etat.volume * 2 - 1) * 0.0105 - (this.curVolume.pMonde.y - 0.7325)); this.audio.reglerVolume(this.etat.marche ? this.etat.volume : 0); }
  _poserTouches(d) { this.touches[d].forEach((p, i) => p.poser(0, this.decks[d].enfoncees.has(i) ? this.deplaceTouche : 0)); }
  _montrerCassette(d, oui) { for (const { o } of this.cassettePieces[d]) { o.visible = oui; o.userData.retire = !oui; } }
  _majEtiquette(d) {
    const dk = this.decks[d], m = this.etiquettes[d]; if (!m) return;
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#e4d6bc'; g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#b8a27f'; g.lineWidth = 2; for (const y of [44, 84]) { g.beginPath(); g.moveTo(14, y); g.lineTo(498, y); g.stroke(); }
    g.fillStyle = '#2a3e7a'; g.font = 'italic 34px "Comic Sans MS", "Segoe Print", cursive'; g.textAlign = 'center';
    g.fillText(dk.album !== null ? this.albums[dk.album].nom.slice(0, 26) : '', 256, 38);
    g.font = '20px Arial'; g.fillStyle = '#7a5c3a'; g.fillText(d === 0 ? 'FACE A' : 'FACE B', 256, 112);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    if (m.material.map) m.material.map.dispose(); m.material.map = tex; m.material.color.set(0xffffff); m.material.needsUpdate = true;
  }
  _majMacaron() {
    if (!this.macaron) return; const a = this.disque.album;
    let h = 0; const nom = a !== null ? this.albums[a].nom : ''; for (const ch of nom) h = (h * 31 + ch.charCodeAt(0)) % 360;
    this.macaron.material.color.setHSL(h / 360, 0.55, 0.38);
  }

  // ------------------------------------------------------------------ par image
  animerChaine(dt) {
    this._avancerAnims(dt);
    const e = this.etat, now = performance.now();
    // cassettes : position de la bande, bobines, portes
    for (const dk of this.decks) {
      const al = dk.album !== null ? this.albums[dk.album] : null;
      if (dk.etat === 'lecture' && this.deckLecteur === dk && al?.debuts) {
        const a = this.audio.lecteurs.cassette?.a;
        if (a && !a.paused && this.pisteCassette != null) dk.pos = al.debuts[this.pisteCassette] + a.currentTime;
      }
      if ((dk.etat === 'retour' || dk.etat === 'avance') && al?.total) {
        dk.pos += (dk.etat === 'avance' ? 1 : -1) * dt * 28;
        if (dk.pos <= 0 || dk.pos >= al.total) { dk.pos = Math.max(0, Math.min(al.total, dk.pos)); this._stopDeck(dk, true); }
      }
      const vit = !e.marche ? 0 : dk.etat === 'lecture' ? 1 : dk.etat === 'avance' ? 28 : dk.etat === 'retour' ? -28 : 0;
      if (vit && al?.total) {
        const p = Math.max(0, Math.min(1, dk.pos / al.total)), r2 = RAYON_BOBINE[0] ** 2, R2 = RAYON_BOBINE[1] ** 2;
        const rG = Math.sqrt(r2 + (R2 - r2) * (1 - p)), rD = Math.sqrt(r2 + (R2 - r2) * p);   // débitrice, réceptrice
        const [bG, bD] = this.bobines[dk.d];
        bG.poser(bG.angle - vit * BANDE_CASSETTE / rG * dt); bD.poser(bD.angle - vit * BANDE_CASSETTE / rD * dt);
      }
      if (dk.porte !== dk.porteCible) {
        dk.porte += Math.sign(dk.porteCible - dk.porte) * Math.min(Math.abs(dk.porteCible - dk.porte), dt / 0.28);
        this.portes[dk.d].poser(dk.porte * 0.40);
      }
      if (dk.sortie !== dk.sortieCible) {
        dk.sortie += Math.sign(dk.sortieCible - dk.sortie) * Math.min(Math.abs(dk.sortieCible - dk.sortie), dt / 0.35);
        const dir = this.dirCassette[dk.d];
        for (const { o, y0 } of this.cassettePieces[dk.d]) o.position.copy(y0).addScaledVector(dir, dk.sortie * 0.075);
      }
    }
    // platine : plateau, disque, capot, bras
    const dq = this.disque;
    dq.vitesse += Math.sign(dq.vitesseCible - dq.vitesse) * Math.min(Math.abs(dq.vitesseCible - dq.vitesse), dt * (dq.vitesseCible ? 4.5 : 1.6));
    if (dq.vitesse) { this.plateau.poser(this.plateau.angle - dq.vitesse * dt); this.vinyle.poser(this.vinyle.angle - dq.vitesse * dt, dq.elevation); }
    if (dq.capot !== dq.capotCible) { dq.capot += Math.sign(dq.capotCible - dq.capot) * Math.min(Math.abs(dq.capotCible - dq.capot), dt / 0.9); this.capot.poser(-lisse(dq.capot) * 1.2); }
    if (dq.etat === 'lecture' && this.albums[dq.album]?.total) {
      const a = this.audio.lecteurs.platine?.a, al = this.albums[dq.album];
      if (a && !a.paused && this.pisteDisque != null) dq.pos = al.debuts[this.pisteDisque] + a.currentTime;
      dq.theta = this._thetaPourRayon(SILLON[0] + (SILLON[1] - SILLON[0]) * Math.min(1, dq.pos / al.total));
    }
    this.bras.poser(dq.theta, dq.levee);
    if (this.audio.pret && dq.etat === 'lecture' && e.effets && this._sourceEntendue() === 'PHONO' && Math.random() < dt * 5) this.audio.craquement(0.6 + Math.random());
    // radio : connexion à la station accordée (après un court instant d'immobilité de la molette)
    this._gererRadio(now);
    this._sorties();
    if (now - this.tInfo > 250) { this.tInfo = now; this._majInfo(); }
  }

  // ------------------------------------------------------------------ radio
  _stationAccordee() {
    const b = this.etat.bandeRadio, f = this.etat.f[b]; let best = null, ecart = 1e9;
    for (const s of this.radios) if (s.bande === b) { const d = Math.abs(s.frequence - f); if (d < ecart) { ecart = d; best = s; } }
    if (!best || ecart > TOLERANCE[b]) return { station: null, q: 0 };
    const x = Math.max(0, ecart - TOLERANCE[b] * 0.3) / (TOLERANCE[b] * 0.7);
    return { station: best, q: 1 - x * x };
  }
  _sourceEntendue() {
    const e = this.etat; if (!e.marche) return null;
    if (this.decks.some(d => d.etat === 'lecture' || d.etat === 'pause')) return 'cassette';
    return e.selecteur;
  }
  _gererRadio(now) {
    if (!this.audio.pret) return;
    const src = this._sourceEntendue(), { station } = this._stationAccordee();
    const voulu = (src === 'FM' || src === 'AM') && station ? station.id : 0;
    if (voulu !== this.radio.voulu) { this.radio.voulu = voulu; this.radio.depuis = now; }
    const L = this.audio.lecteur('radio');
    if (this.radio.id !== this.radio.voulu && now - this.radio.depuis > (this.radio.voulu ? 350 : 1200)) {
      this.radio.id = this.radio.voulu; this.radio.titre = ''; this.radio.erreur = ''; this.radio.tTitre = now + 4000;
      if (this.radio.id) {
        L.a.src = this.radios.find(r => r.id === this.radio.id)?.url || '';   // version en ligne : flux officiel direct
        L.a.onerror = () => { this.radio.erreur = 'station injoignable pour l’instant'; };
        L.a.play().catch(() => {});
      } else { L.a.pause(); L.a.removeAttribute('src'); L.a.load(); }
    }
    if (false && this.radio.id && now > this.radio.tTitre) {   // version en ligne : pas de titre en cours (serveur local)
      this.radio.tTitre = now + 15000; const id = this.radio.id;
      fetch('/api/radio_titre?id=' + id, { cache: 'no-store' }).then(r => r.json()).then(j => { if (this.radio.id === id) this.radio.titre = j.titre || ''; }).catch(() => {});
    }
  }
  accorder(delta) {
    const e = this.etat, b = e.bandeRadio;
    e.f[b] = Math.max(LIMITES[b][0], Math.min(LIMITES[b][1], Math.round((e.f[b] + delta) / PAS[b]) * PAS[b]));
    this._poserAiguille(); this._sauverPlusTard();
  }
  chercher(sens) {
    const e = this.etat, b = e.bandeRadio, f = e.f[b];
    const l = this.radios.filter(s => s.bande === b).sort((a, c) => a.frequence - c.frequence); if (!l.length) return;
    const s = sens > 0 ? (l.find(x => x.frequence > f + 1e-6) || l[0]) : ([...l].reverse().find(x => x.frequence < f - 1e-6) || l[l.length - 1]);
    this.allerStation(s);
  }
  allerStation(s) {
    const e = this.etat, de = e.f[s.bande];
    if (e.bandeRadio !== s.bande) { e.bandeRadio = s.bande; if (e.selecteur !== 'PHONO') { e.selecteur = s.bande; this._poserSelecteurs(); } }
    if (e.selecteur === 'PHONO' && !this.decks.some(d => d.etat === 'lecture')) { e.selecteur = s.bande; this._poserSelecteurs(); }
    this.animer(0.45, k => { e.f[s.bande] = de + (s.frequence - de) * k; this._poserAiguille(); }).then(() => { e.f[s.bande] = s.frequence; this._poserAiguille(); this._sauver(); });
  }
  _sauverPlusTard() { clearTimeout(this._tSauve); this._tSauve = setTimeout(() => this._sauver(), 600); }

  // ------------------------------------------------------------------ niveaux de sortie
  _sorties() {
    const A = this.audio; if (!A.pret) return;
    const e = this.etat, src = this._sourceEntendue(), radio = src === 'FM' || src === 'AM';
    const { q } = this._stationAccordee();
    const connecte = radio && this.radio.id && this.radio.id === this.radio.voulu;
    const L = A.lecteurs;
    if (L.radio) A.niveau(L.radio.g.gain, connecte ? q : 0, 0.06);
    A.niveau(A.souffleRadio.g.gain, radio ? (1 - (connecte ? q : 0)) * (src === 'AM' ? 0.07 : 0.055) + (src === 'AM' ? 0.004 : 0) : 0, 0.05);
    if (L.cassette) A.niveau(L.cassette.g.gain, src === 'cassette' ? 1 : 0, 0.03);
    A.niveau(A.souffleBande.g.gain, src === 'cassette' && e.effets ? 0.0045 : 0, 0.1);
    A.niveau(A.bobinage.g.gain, e.marche && this.decks.some(d => d.etat === 'avance' || d.etat === 'retour') ? 0.035 : 0, 0.05);
    A.bobinage.filtre.frequency.value = 700 + 500 * Math.sin(performance.now() / 900);
    const phono = src === 'PHONO';
    if (L.platine) A.niveau(L.platine.g.gain, phono && this.disque.etat === 'lecture' ? 1 : 0, 0.05);
    A.niveau(A.grondement.g.gain, phono && e.effets && this.disque.vitesse > 1 ? 0.05 : 0, 0.2);
    A.couleur(src === 'AM' ? 'AM' : src === 'cassette' ? 'cassette' : 'pleine');
    this.sons.suiviForce = e.marche;
  }

  // ------------------------------------------------------------------ commandes
  appuyerAlim() {
    if (!this.audio.activer()) return;
    const e = this.etat; e.marche = !e.marche;
    this.audio.declic(true, 1.3);
    this.alim.poser(0, e.marche ? this.deplaceTouche : 0);
    if (this.matAiguille) { this.matAiguille.emissive?.set(e.marche ? 0xff3010 : 0x000000); this.matAiguille.emissiveIntensity = e.marche ? 0.9 : 0; }
    if (!e.marche) {
      for (const dk of this.decks) if (dk.etat !== 'arret') this._stopDeck(dk, false);
      if (this.disque.etat === 'lecture' || this.disque.etat === 'pose') this.relever();
      this.disque.vitesseCible = 0;
    }
    this._poserVolume(); this._majInfo(true);
  }
  choisirSelecteur(s) {
    if (!this.audio.activer()) return;
    const e = this.etat; this.audio.declic(false);
    e.selecteur = s; if (s !== 'PHONO') e.bandeRadio = s;
    for (const dk of this.decks) if (dk.etat !== 'arret') this._stopDeck(dk, true);   // « auto-tape » : la cassette s'arrête
    this._poserSelecteurs(); this._poserAiguille(); this._sauver();
    if (!e.marche) this.noter('La chaîne est éteinte : appuyez sur POWER (à droite de FM / AM / PHONO).');
  }
  reglerVolume(v) { this.etat.volume = Math.max(0, Math.min(1, v)); this._poserVolume(); this._sauverPlusTard(); }
  reglerEq(i, db) { this.etat.eq[i] = Math.max(-12, Math.min(12, Math.round(db))); this._poserEq(i); this._sauverPlusTard(); }

  // ---------- cassettes
  async _durees(i) {
    const al = this.albums[i]; if (al.total) return al;
    const d = await Promise.all(al.pistes.map(p => new Promise(res => {
      const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => res(isFinite(a.duration) ? a.duration : 0); a.onerror = () => res(0); a.src = p.url;
    })));
    al.durees = d; al.debuts = []; let t = 0; for (const x of d) { al.debuts.push(t); t += x; } al.total = t;
    return al;
  }
  async toucheCassette(d, i) {
    const dk = this.decks[d], nom = ['lecture', 'stop', 'retour', 'avance', 'pause', d === 0 ? 'ejecter' : 'enregistrer'][i];
    this.audio.activer(); this.audio.declic(true);
    // touche momentanée : enfoncée un instant
    const momentanee = nom === 'stop' || nom === 'ejecter' || nom === 'enregistrer';
    if (momentanee) { dk.enfoncees.add(i); this._poserTouches(d); setTimeout(() => { dk.enfoncees.delete(i); this._poserTouches(d); }, 180); }
    if (nom === 'enregistrer') { this.noter('Touche d’enregistrement : rien n’est enregistré dans la visite (aucun micro, aucune capture).'); return; }
    if (nom === 'ejecter') { this.ouvrirPorte(d); return; }
    if (nom === 'stop') { if (dk.etat === 'arret' && d === 1) this.ouvrirPorte(d); else this._stopDeck(dk, false); return; }
    if (!this.etat.marche) { this.noter('La chaîne est éteinte : appuyez sur POWER (à droite de FM / AM / PHONO).'); return; }
    if (dk.album === null || dk.porteCible) { this.noter(dk.album === null ? `Pas de cassette dans la platine ${d ? 'B' : 'A'} : cliquez sur sa porte pour en mettre une.` : 'Refermez d’abord la porte.'); return; }
    if (nom === 'pause') {
      if (dk.etat === 'lecture') { dk.etat = 'pause'; dk.enfoncees.add(4); this.audio.lecteurs.cassette?.a.pause(); }
      else if (dk.etat === 'pause') { dk.enfoncees.delete(4); await this._lireDeck(dk); }
      this._poserTouches(d); return;
    }
    // une seule platine à la fois : l'autre s'arrête
    for (const autre of this.decks) if (autre !== dk && autre.etat !== 'arret') this._stopDeck(autre, false);
    if (nom === 'lecture') { dk.enfoncees = new Set([0]); this._poserTouches(d); await this._lireDeck(dk); }
    else { // retour / avance rapides
      if (dk.etat === 'lecture' || dk.etat === 'pause') this.audio.lecteurs.cassette?.a.pause();
      await this._durees(dk.album);
      dk.etat = nom; dk.enfoncees = new Set([i]); this._poserTouches(d);
    }
  }
  async _lireDeck(dk) {
    const al = await this._durees(dk.album); if (!al.total) { this.noter('Cassette illisible.'); this._stopDeck(dk, false); return; }
    if (dk.pos >= al.total - 0.5) dk.pos = 0;
    dk.etat = 'lecture'; this.deckLecteur = dk; dk.enfoncees.add(0); dk.enfoncees.delete(4); this._poserTouches(dk.d);
    this.audio.couleur('cassette');
    await this._jouerPiste('cassette', al, dk.pos, i => (this.pisteCassette = i), () => this._finPisteCassette(dk));
  }
  _finPisteCassette(dk) {
    const al = this.albums[dk.album]; const i = this.pisteCassette + 1;
    if (dk.etat !== 'lecture') return;
    if (i < al.pistes.length) { dk.pos = al.debuts[i]; this._jouerPiste('cassette', al, dk.pos, k => (this.pisteCassette = k), () => this._finPisteCassette(dk)); }
    else { dk.pos = al.total; this._stopDeck(dk, true); this.noter('Fin de la bande : arrêt automatique.'); }
  }
  // lit l'album à la position « pos » (secondes depuis le début) dans le lecteur « nom »
  async _jouerPiste(nom, al, pos, surPiste, surFin) {
    let i = 0; while (i < al.pistes.length - 1 && pos >= al.debuts[i + 1]) i++;
    surPiste(i);
    const L = this.audio.lecteur(nom), url = al.pistes[i].url;
    if (L.a.getAttribute('src') !== url) { L.a.src = url; await new Promise(res => { L.a.onloadedmetadata = res; L.a.onerror = res; }); }
    try { L.a.currentTime = Math.max(0, pos - al.debuts[i]); } catch (e) {}
    L.a.onended = surFin;
    try { await L.a.play(); } catch (e) {}
  }
  _stopDeck(dk, clac) {
    if (dk.etat === 'lecture' || dk.etat === 'pause') this.audio.lecteurs.cassette?.a.pause();
    dk.etat = 'arret'; dk.enfoncees.clear(); this._poserTouches(dk.d);
    if (clac) this.audio.declic(true, 0.8);
    if (dk.album !== null) { this.bandes[this.albums[dk.album].nom + '#' + dk.d] = dk.pos; localStorage.setItem('grenier.hifi.bandes', JSON.stringify(this.bandes)); }
  }
  ouvrirPorte(d) {
    const dk = this.decks[d];
    if (dk.porteCible) { this.fermerPorte(d); return; }
    if (dk.etat !== 'arret') this._stopDeck(dk, false);
    this.audio.activer(); this.audio.declic(true, 1.1);
    dk.porteCible = 1; dk.sortieCible = dk.album !== null ? 0.18 : 0;   // la cassette se soulève un peu
    if (this.mode !== 'debout') this.ouvrirChoix('cassette', d);
  }
  fermerPorte(d) {
    const dk = this.decks[d]; this.audio.declic(true, 0.9);
    dk.sortieCible = 0; setTimeout(() => { dk.porteCible = 0; }, dk.sortie > 0.05 ? 300 : 0);
    if (this.panneauType === 'cassette') this.fermerPanneau();
  }
  async insererCassette(d, album) {
    const dk = this.decks[d];
    if (!dk.porteCible) { dk.porteCible = 1; await this.animer(0.3, () => {}); }
    if (dk.album !== null) {   // l'ancienne cassette sort
      dk.sortieCible = 1; await this.animer(0.4, () => {}); this._montrerCassette(d, false);
      this.bandes[this.albums[dk.album].nom + '#' + d] = dk.pos;
    }
    dk.album = album; dk.pos = album !== null ? (this.bandes[this.albums[album].nom + '#' + d] || 0) : 0; this._majEtiquette(d); this._sauver();
    if (album === null) { dk.sortie = dk.sortieCible = 0; this.noter(`Platine ${d ? 'B' : 'A'} vide.`); return; }
    dk.sortie = 1; dk.sortieCible = 1; for (const { o, y0 } of this.cassettePieces[d]) o.position.copy(y0).addScaledVector(this.dirCassette[d], 0.075);
    this._montrerCassette(d, true); dk.sortieCible = 0; await this.animer(0.4, () => {});
    this.audio.declic(true, 1.2); dk.porteCible = 0;
    this.noter(`Cassette « ${this.albums[album].nom} » dans la platine ${d ? 'B' : 'A'} : appuyez sur ▶.`);
    this._durees(album);
  }

  // ---------- platine vinyle
  _thetaPour(theta) {   // position (x, z monde) de la pointe pour une rotation theta du bras autour de la verticale
    const c = Math.cos(theta), s = Math.sin(theta), p = this.brasPointe;
    return [this.brasPivot.x + p.x * c + p.z * s, this.brasPivot.z - p.x * s + p.z * c];
  }
  _thetaPourRayon(r) {
    const R = t => { const [x, z] = this._thetaPour(t); return Math.hypot(x - this.centrePlateau.x, z - this.centrePlateau.z); };
    let a = -0.9, b = 0.4; for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (R(m) > r) b = m; else a = m; } return (a + b) / 2;
  }
  basculerCapot() { const dq = this.disque; this.audio.activer(); dq.capotCible = dq.capotCible ? 0 : 1; this.audio.declic(true, 0.6); }
  async poserBras(piste = 0) {
    const dq = this.disque, e = this.etat;
    if (!this.audio.activer()) return;
    if (!e.marche) { this.noter('La chaîne est éteinte : appuyez sur POWER (à droite de FM / AM / PHONO).'); return; }
    if (dq.album === null) { this.noter('Pas de disque sur la platine : cliquez sur le plateau pour en poser un.'); return; }
    if (dq.etat !== 'repos') { if (dq.etat === 'lecture') this.relever(); return; }
    if (e.selecteur !== 'PHONO') { e.selecteur = 'PHONO'; this._poserSelecteurs(); this._sauver(); }
    for (const dk of this.decks) if (dk.etat !== 'arret') this._stopDeck(dk, false);
    const al = await this._durees(dq.album); if (!al.total) { this.noter('Disque illisible.'); return; }
    dq.etat = 'pose'; dq.pos = al.debuts[Math.min(piste, al.pistes.length - 1)];
    dq.vitesseCible = VITESSE_33; this.audio.declic(true, 0.7);
    const t0 = dq.theta, t1 = this._thetaPourRayon(SILLON[0] + (SILLON[1] - SILLON[0]) * dq.pos / al.total);
    await this.animer(0.3, k => (dq.levee = k * 0.009));
    await this.animer(0.9, k => (dq.theta = t0 + (t1 - t0) * k));
    await this.animer(0.6, k => (dq.levee = (1 - k) * 0.009));
    if (dq.etat !== 'pose') return;
    for (let i = 0; i < 6; i++) setTimeout(() => e.effets && this.audio.craquement(1.4), i * 140);   // la pointe touche le sillon
    dq.etat = 'lecture';
    await this._jouerPiste('platine', al, dq.pos, i => (this.pisteDisque = i), () => this._finPisteDisque());
  }
  _finPisteDisque() {
    const dq = this.disque, al = this.albums[dq.album], i = this.pisteDisque + 1;
    if (dq.etat !== 'lecture') return;
    if (i < al.pistes.length) { dq.pos = al.debuts[i]; this._jouerPiste('platine', al, dq.pos, k => (this.pisteDisque = k), () => this._finPisteDisque()); }
    else { this.noter('Fin du disque : le bras revient.'); this.relever(); }
  }
  async relever() {
    const dq = this.disque; if (dq.etat === 'repos' || dq.etat === 'retour') return;
    dq.etat = 'retour'; this.audio.lecteurs.platine?.a.pause();
    const t0 = dq.theta;
    await this.animer(0.3, k => (dq.levee = k * 0.009));
    await this.animer(1.0, k => (dq.theta = t0 * (1 - k)));
    await this.animer(0.4, k => (dq.levee = (1 - k) * 0.009));
    dq.vitesseCible = 0; dq.etat = 'repos'; this.audio.declic(true, 0.6);
  }
  async changerDisque(album) {
    const dq = this.disque;
    if (dq.etat !== 'repos') { this.noter('Relevez d’abord le bras.'); return; }
    if (!dq.capotCible) { this.basculerCapot(); await this.animer(0.9, () => {}); }
    if (dq.album !== null) { await this.animer(0.45, k => { dq.elevation = k * 0.09; this.vinyle.poser(this.vinyle.angle, dq.elevation); }); this.vinyle.o.visible = false; }
    dq.album = album; this._majMacaron(); this._sauver();
    if (album === null) { dq.elevation = 0; this.vinyle.poser(this.vinyle.angle, 0); this.noter('Platine vide.'); return; }
    this.vinyle.o.visible = true;
    await this.animer(0.55, k => { dq.elevation = (1 - k) * 0.09; this.vinyle.poser(this.vinyle.angle, dq.elevation); });
    this.audio.activer(); this.audio.declic(true, 0.5);
    this.noter(`Disque « ${this.albums[album].nom} » posé : cliquez sur le bras pour l’écouter.`);
    this._durees(album);
  }

  // ------------------------------------------------------------------ visée (debout) et mode « chaîne »
  viser(bloque) {
    let c = null;
    if (!bloque && this.mode === 'debout' && !this.trans) {
      this.raycaster.setFromCamera({ x: 0, y: 0 }, this.camera); this.raycaster.far = 2.3;
      if (this.raycaster.intersectObject(this.zone, false).length) c = 'utiliser';
    }
    if (c !== this.cible || bloque !== this._bloque) {
      this.cible = c; this._bloque = bloque;
      if (!bloque) {
        const el = document.getElementById('indication'); el.hidden = !c;
        if (c) el.innerHTML = `<kbd>Clic</kbd> ou <kbd>E</kbd> · Utiliser la chaîne hi-fi${this.etat.marche ? ' (en marche)' : ''}`;
      }
    }
  }
  // V001.2 : retour = pose de la caméra assise quand on utilise la chaîne depuis la chaise de bureau
  agir(retour = null) { if (this.cible !== 'utiliser' || this.trans) return false; this.utiliser(retour); return true; }
  utiliser(retour = null) {
    this.retour = retour;
    this.cible = null; document.getElementById('indication').hidden = true;
    this.audio.activer();
    this.mode = 'facade';   // avant la libération de la souris : la visite ne se met pas en pause
    if (document.pointerLockElement) document.exitPointerLock();
    this._aller('facade');
  }
  _pose(mode) {
    if (mode === 'facade') return { pos: new THREE.Vector3(0.335, 0.70, -2.555), yaw: -Math.PI / 2, pitch: -0.02 };
    return { pos: new THREE.Vector3(0.60, 1.20, -2.575), yaw: -Math.PI / 2, pitch: -0.74 };   // platine, vue du dessus
  }
  _aller(mode, vers = null) {
    const c = this.camera, de = { pos: c.position.clone(), yaw: c.rotation.y, pitch: c.rotation.x };
    vers ||= this._pose(mode);
    let dy = vers.yaw - de.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.trans = { de, vers: { ...vers, yaw: de.yaw + dy }, t: 0, duree: mode === 'debout' ? 0.8 : 0.9, mode };
    this.mode = mode; this._majInterface();
  }
  changerVue() { if (this.mode === 'facade') this._aller('platine'); else if (this.mode === 'platine') this._aller('facade'); }
  seRelever() {
    if (this.mode === 'debout') return;
    this.fermerPanneau();
    if (this.retour) {   // V001.2 : venu de la chaise, on s'y rassoit, le regard là où il était
      const r = this.retour; this.retour = null;
      this._aller('debout', r); this.rendreVerrou(); return;
    }
    const J = this.joueur, g = this.grille;
    const cand = [[0.48, 2.55], [0.48, 2.25], [0.48, 2.85], [0.32, 2.0], [0.32, 3.1], [0.62, 2.0], [0.62, 3.1]];
    const p = cand.find(([x, y]) => !g || g.cercleLibre(x, y, g.rayon)) || [J.x, J.y];
    J.x = p[0]; J.y = p[1]; J.yaw = -Math.PI / 2; J.pitch = -0.30;
    J.yeux = (g ? g.hauteurSol(J.x, J.y) : 0) + 1.65;
    this._aller('debout', { pos: new THREE.Vector3(J.x, J.yeux, -J.y), yaw: J.yaw, pitch: J.pitch });
    this.rendreVerrou();
  }
  // caméra : vrai si elle est pilotée ici
  mettreAJour(dt) {
    if (this.trans) {
      const tr = this.trans; tr.t = Math.min(1, tr.t + dt / tr.duree); const k = lisse(tr.t);
      this.camera.position.lerpVectors(tr.de.pos, tr.vers.pos, k);
      this.camera.rotation.set(tr.de.pitch + (tr.vers.pitch - tr.de.pitch) * k, tr.de.yaw + (tr.vers.yaw - tr.de.yaw) * k, 0);
      if (tr.t >= 1) { this.trans = null; this._majInterface(); }
      return true;
    }
    if (this.mode === 'debout') return false;
    const p = this._pose(this.mode); this.camera.position.copy(p.pos); this.camera.rotation.set(p.pitch, p.yaw, 0);
    return true;
  }

  // ------------------------------------------------------------------ souris en mode « chaîne »
  _toucher(e) {
    const r = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 }, this.camera);
    this.raycaster.far = 3;
    for (const h of this.raycaster.intersectObjects(this.maillages, false)) {
      if (h.object.userData.retire) continue;
      let o = h.object; while (o && o !== this.racine) { const a = this.actions.get(o); if (a) return { a, point: h.point }; o = o.parent; }
      return null;   // autre pièce de la chaîne (caisson…) : rien
    }
    return null;
  }
  _libelle(a) {
    const e = this.etat;
    switch (a.t) {
      case 'touche': { const p = a.d ? 'B' : 'A'; return { lecture: `▶ Lecture (cassette ${p})`, stop: a.d ? '■ Stop · à l’arrêt : ouvrir la porte B' : '■ Stop (cassette A)', retour: `◀◀ Retour rapide (${p})`, avance: `▶▶ Avance rapide (${p})`, pause: `▶‖ Pause (${p})`, ejecter: '⏏ Éjecter (porte A)', enregistrer: '● Enregistrement (désactivé)' }[a.nom]; }
      case 'selecteur': return a.s === 'PHONO' ? 'PHONO : écouter la platine vinyle' : `${a.s} : radio ${a.s === 'FM' ? '(modulation de fréquence)' : '(ondes moyennes)'}`;
      case 'alim': return e.marche ? 'POWER : éteindre la chaîne' : 'POWER : allumer la chaîne';
      case 'reglage': return 'Accord : molette de la souris ou glisser · clic : station suivante (Maj : précédente)';
      case 'volume': return `Volume ${Math.round(e.volume * 100)} % : glisser vers le haut ou le bas · clic sur la glissière · molette`;
      case 'eq': return `Égaliseur ${['60 Hz', '150 Hz', '400 Hz', '1 kHz', '3 kHz', '10 kHz'][a.i]} : ${e.eq[a.i] > 0 ? '+' : ''}${e.eq[a.i]} dB · glisser ou molette`;
      case 'porte': return this.decks[a.d].porteCible ? `Refermer la porte ${a.d ? 'B' : 'A'}` : `Ouvrir la porte ${a.d ? 'B' : 'A'} (changer de cassette)`;
      case 'capot': return this.disque.capotCible ? 'Refermer le capot' : 'Ouvrir le capot de la platine';
      case 'bras': return this.disque.etat === 'lecture' ? 'Relever le bras (arrêter le disque)' : 'Poser le bras sur le disque';
      case 'disque': return 'Changer de disque';
      case 'cadran': return frequenceTexte(e.bandeRadio, e.f[e.bandeRadio]);
    }
    return '';
  }
  _executer(a, e, point) {
    // V001.3 : un clic sur la glissière place directement le curseur de volume à cet endroit
    if (a.t === 'volume' && a.curseur && point) { this.audio.activer(); this.reglerVolume((point.y - (0.7325 - 0.0105)) / 0.021); this._sauver(); return; }
    switch (a.t) {
      case 'touche': this.toucheCassette(a.d, a.i); break;
      case 'selecteur': this.choisirSelecteur(a.s); break;
      case 'alim': this.appuyerAlim(); break;
      case 'reglage': this.audio.activer(); this.chercher(e.shiftKey ? -1 : 1); break;
      case 'porte': this.ouvrirPorte(a.d); break;
      case 'capot': this.basculerCapot(); break;
      case 'bras': if (this.disque.etat === 'lecture') this.relever(); else this.poserBras(); break;
      case 'disque': this.ouvrirChoix('disque'); break;
    }
  }
  _molette(a, sens, fort) {
    if (a.t === 'reglage' || a.t === 'cadran') this.accorder(sens * PAS[this.etat.bandeRadio] * (fort ? 10 : 2));
    else if (a.t === 'volume') this.reglerVolume(this.etat.volume + sens * 0.04);
    else if (a.t === 'eq') this.reglerEq(a.i, this.etat.eq[a.i] + sens);
  }

  // ------------------------------------------------------------------ interface
  _interface() {
    const b = this.bandeau = document.getElementById('bandeau-hifi');
    this.elInfo = b.querySelector('.bh-info'); this.bulle = document.getElementById('bulle-hifi');
    this.panneau = document.getElementById('panneau-hifi');
    b.querySelector('.bh-vue').addEventListener('click', () => this.changerVue());
    b.querySelector('.bh-marche').addEventListener('click', () => this.appuyerAlim());
    b.querySelector('.bh-prec').addEventListener('click', () => { this.audio.activer(); this.chercher(-1); });
    b.querySelector('.bh-suiv').addEventListener('click', () => { this.audio.activer(); this.chercher(1); });
    b.querySelector('.bh-stations').addEventListener('click', () => this.ouvrirChoix('stations'));
    b.querySelector('.bh-musique').addEventListener('click', () => this.ouvrirChoix('musique'));
    b.querySelector('.bh-lever').addEventListener('click', () => this.seRelever());
    const ef = b.querySelector('.bh-effets input'); ef.checked = this.etat.effets;
    ef.addEventListener('change', () => { this.etat.effets = ef.checked; this._sauver(); });
    this.panneau.querySelector('.ph-fermer').addEventListener('click', () => this.fermerPanneau());
    window.addEventListener('keydown', e => {
      if (this.mode === 'debout' || this.trans) return;
      if (e.key === 'Escape') { e.preventDefault(); if (!this.panneau.hidden) this.fermerPanneau(); else this.seRelever(); }
      else if (e.code === 'Tab') { e.preventDefault(); this.changerVue(); }
    });
    // souris : clic, glisser (molettes, curseurs), molette ; seulement en mode « chaîne »
    let glisse = null;
    window.addEventListener('pointerdown', e => {
      if (this.mode === 'debout' || this.trans || e.button !== 0) return;
      if (e.target !== this.canvas) return;
      const t = this._toucher(e); if (!t) return;
      glisse = { a: t.a, point: t.point, x: e.clientX, y: e.clientY, bouge: false, v0: t.a.t === 'volume' ? this.etat.volume : t.a.t === 'eq' ? this.etat.eq[t.a.i] : 0 };
      e.preventDefault();
    });
    window.addEventListener('pointermove', e => {
      if (this.mode === 'debout' || this.trans) { this.bulle.hidden = true; return; }
      if (glisse) {
        const dy = glisse.y - e.clientY, dx = e.clientX - glisse.x;
        if (!glisse.bouge && Math.hypot(dx, dy) > 4) glisse.bouge = true;
        if (glisse.bouge) {
          const a = glisse.a;
          if (a.t === 'reglage' || a.t === 'cadran') { this.accorder((dx + dy - (glisse.dernier || 0)) * PAS[this.etat.bandeRadio] * 0.8); glisse.dernier = dx + dy; }
          else if (a.t === 'volume') this.reglerVolume(glisse.v0 + (a.curseur ? dy / 160 : (dx + dy) / 220));
          else if (a.t === 'eq') this.reglerEq(a.i, glisse.v0 + dy / 6);
          this._bulle(e, this._libelle(a));
        }
        return;
      }
      if (e.target !== this.canvas) { this.bulle.hidden = true; return; }
      const t = this._toucher(e); this.canvas.style.cursor = t ? 'pointer' : '';
      if (t) this._bulle(e, this._libelle(t.a)); else this.bulle.hidden = true;
    });
    window.addEventListener('pointerup', e => {
      if (!glisse) return; const g = glisse; glisse = null;
      if (!g.bouge) this._executer(g.a, e, g.point); else this._sauver();
    });
    window.addEventListener('wheel', e => {
      if (this.mode === 'debout' || this.trans || e.target !== this.canvas) return;
      const t = this._toucher(e); if (!t) return;
      e.preventDefault(); this.audio.activer();
      this._molette(t.a, e.deltaY < 0 ? 1 : -1, e.shiftKey); this._bulle(e, this._libelle(t.a));
    }, { passive: false });
  }
  _bulle(e, t) { if (!t) { this.bulle.hidden = true; return; } this.bulle.textContent = t; this.bulle.hidden = false; this.bulle.style.left = (e.clientX + 16) + 'px'; this.bulle.style.top = (e.clientY + 18) + 'px'; }
  _majInterface() {
    const actif = this.mode !== 'debout';
    this.bandeau.hidden = !actif || !!this.trans;
    document.body.classList.toggle('mode-hifi', actif);
    this.bandeau.querySelector('.bh-vue').textContent = this.mode === 'platine' ? '⇣ Façade (Tab)' : '⇡ Platine vinyle (Tab)';
    this.bandeau.querySelector('.bh-lever').textContent = this.retour ? '⇦ Revenir à la chaise' : '⇧ Se relever';   // V001.2
    this.bandeau.querySelector('.bp-aide').innerHTML = `<span class="nw"><kbd>Échap</kbd> ${this.retour ? 'revenir à la chaise' : 'se relever'}</span>`;
    if (!actif) { this.bulle.hidden = true; this.canvas.style.cursor = ''; }
    this._majInfo(true);
  }
  _majInfo(force) {
    if (this.bandeau.hidden && !force) return;
    const e = this.etat, src = this._sourceEntendue(); let t;
    const btn = this.bandeau.querySelector('.bh-marche'); btn.textContent = e.marche ? '⏻ Éteindre' : '⏻ Allumer';
    if (!e.marche) t = 'Chaîne éteinte · touche POWER à droite de FM / AM / PHONO';
    else if (src === 'cassette') {
      const dk = this.decks.find(d => d.etat === 'lecture' || d.etat === 'pause'), al = this.albums[dk.album];
      const i = this.pisteCassette ?? 0;
      t = `Cassette ${dk.d ? 'B' : 'A'} · ${al.nom} · ${i + 1}/${al.pistes.length} ${al.pistes[i]?.titre ?? ''} · ${fmt(dk.pos)} / ${fmt(al.total || 0)}${dk.etat === 'pause' ? ' · pause' : ''}`;
    } else if (src === 'PHONO') {
      const dq = this.disque, al = dq.album !== null ? this.albums[dq.album] : null;
      t = !al ? 'Platine vinyle · pas de disque' : dq.etat === 'lecture' ? `Vinyle 33 tours · ${al.nom} · ${(this.pisteDisque ?? 0) + 1}/${al.pistes.length} ${al.pistes[this.pisteDisque ?? 0]?.titre ?? ''} · ${fmt(dq.pos)} / ${fmt(al.total || 0)}` : `Vinyle 33 tours · ${al.nom} · bras au repos`;
    } else {
      const { station, q } = this._stationAccordee(), f = frequenceTexte(e.bandeRadio, e.f[e.bandeRadio]);
      if (!station) t = `${f} · souffle (aucune station)`;
      else t = `${f} · ${station.nom}${q < 0.8 ? ' (mal accordée)' : ''}${this.radio.erreur && this.radio.id === station.id ? ' · ' + this.radio.erreur : this.radio.titre && this.radio.id === station.id ? ' · ♪ ' + this.radio.titre : ''}`;
    }
    const dk = this.decks.find(d => d.etat === 'avance' || d.etat === 'retour');
    if (dk && e.marche) t = `Cassette ${dk.d ? 'B' : 'A'} · ${dk.etat === 'avance' ? '▶▶ avance' : '◀◀ retour'} rapide · ${fmt(dk.pos)}`;
    if (this.note && performance.now() < this.noteJusqua) t = this.note;
    if (t !== this._dernierTexte) { this.elInfo.textContent = t; this._dernierTexte = t; }
  }

  // panneau de choix : stations, cassettes, disques
  ouvrirChoix(type, d) {
    const p = this.panneau, titre = p.querySelector('.ph-titre'), liste = p.querySelector('.ph-liste');
    this.panneauType = type; liste.innerHTML = '';
    const bouton = (texte, fn, actif) => { const b = document.createElement('button'); b.textContent = texte; if (actif) b.className = 'actif'; b.addEventListener('click', fn); liste.appendChild(b); return b; };
    const note = t => { const x = document.createElement('p'); x.className = 'ph-note'; x.textContent = t; liste.appendChild(x); };
    const sousTitre = t => { const x = document.createElement('h3'); x.textContent = t; liste.appendChild(x); };
    if (type === 'stations') {
      titre.textContent = `Stations (${this.radios.length}) · cliquer pour accorder la radio`;
      for (const bande of ['FM', 'AM']) {
        sousTitre(bande === 'FM' ? 'FM · fréquences parisiennes' : 'AM · réseau ici, webradios et thématiques');
        for (const s of this.radios.filter(x => x.bande === bande))
          bouton(`${bande === 'FM' ? s.frequence.toFixed(1) : s.frequence} · ${s.nom}`, () => { this.audio.activer(); if (!this.etat.marche) this.appuyerAlim(); this.allerStation(s); }, this.radio.id === s.id);
      }
      note('Flux officiels publics, relayés par le serveur local de la visite. Une radio peut changer d’adresse : le fichier app/radios.json se modifie avec un éditeur de texte.');
    } else if (type === 'cassette' || type === 'disque') {
      const cass = type === 'cassette', actuel = cass ? this.decks[d].album : this.disque.album;
      titre.textContent = cass ? `Platine cassette ${d ? 'B' : 'A'} · choisir une cassette` : 'Platine vinyle · choisir un disque';
      if (!this.albums.length) note('Le dossier musique\\ de la visite est vide : déposez-y vos fichiers MP3, puis rechargez la page (F5).');
      this.albums.forEach((al, i) => bouton(`${cass ? '📼' : '💿'} ${al.nom} · ${al.pistes.length} morceau${al.pistes.length > 1 ? 'x' : ''}`, () => { this.fermerPanneau(); cass ? this.insererCassette(d, i) : this.changerDisque(i); }, i === actuel));
      if (actuel !== null) bouton(cass ? '⏏ Retirer la cassette' : 'Retirer le disque', () => { this.fermerPanneau(); cass ? this.insererCassette(d, null) : this.changerDisque(null); });
      if (actuel !== null) {
        const al = this.albums[actuel]; sousTitre(cass ? 'Aller à un morceau (la bande est bobinée)' : 'Poser le bras sur un morceau');
        al.pistes.forEach((pi, k) => bouton(`${k + 1}. ${pi.titre}`, async () => {
          this.fermerPanneau();
          if (cass) { const dk = this.decks[d]; const a2 = await this._durees(actuel); if (dk.porteCible) this.fermerPorte(d); dk.pos = a2.debuts[k]; setTimeout(() => this.toucheCassette(d, 0), 450); }
          else { if (this.disque.etat !== 'repos') await this.relever(); this.poserBras(k); }
        }));
      }
      note('Une cassette ou un disque = un sous-dossier de musique\\ (les fichiers posés directement dans musique\\ forment « Mes chansons »).');
    } else if (type === 'musique') {
      titre.textContent = 'Cassettes et disques';
      [0, 1].forEach(k => { const dk = this.decks[k]; bouton(`📼 Platine ${k ? 'B' : 'A'} : ${dk.album !== null ? this.albums[dk.album].nom : 'vide'} · changer`, () => { this.ouvrirPorte(k); if (!this.decks[k].porteCible) this.ouvrirChoix('cassette', k); }); });
      bouton(`💿 Platine vinyle : ${this.disque.album !== null ? this.albums[this.disque.album].nom : 'vide'} · changer`, () => this.ouvrirChoix('disque'));
      note('Dossier de la musique : musique\\ dans le dossier de la visite (MP3, M4A, OGG, WAV, FLAC).');
    }
    p.hidden = false;
  }
  fermerPanneau() { this.panneau.hidden = true; this.panneauType = null; }
}
