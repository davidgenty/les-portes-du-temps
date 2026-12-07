// P002.6 — Télévision interactive du salon.
//
// Principes (repris de la télévision de ROOM 1992, adaptés à Three.js) :
//  - éteinte par défaut ; extinction = pause, position mémorisée ; rallumage sans lecture automatique ;
//  - un seul lecteur : un élément <video> unique, une seule VideoTexture, réutilisés en plein écran ;
//  - vidéos locales choisies par le propriétaire (sélecteur natif), lues par URL d'objet (jamais copiées,
//    jamais envoyées ailleurs, jamais chargées entièrement en mémoire) ;
//  - fichier illisible : message clair, l'application continue, on peut choisir un autre fichier ;
//  - volumes TV et musique indépendants, préférences mémorisées.
//
// Coût : la texture n'est envoyée à la carte graphique qu'à chaque NOUVELLE image vidéo
// (requestVideoFrameCallback, géré par three.js) ; rien en pause ; télé éteinte = décodeur libéré.

import * as THREE from 'three';

const CLE_PREFS = 'visite.tv.prefs';
const CLE_POSITIONS = 'visite.tv.positions';
const BASE_IDB = 'visite-tv', MAGASIN = 'fichiers';
const DISTANCE_MAX = 5.0;          // m : tout le salon, pas à travers les murs
const EXTENSIONS = /\.(mp4|m4v|webm|ogv|ogg|mov|mkv|avi|wmv|mpg|mpeg|3gp)$/i;

const SVG = {
  marche: '<svg viewBox="0 0 24 24"><path d="M11 3h2v9h-2zm6.6 2.4 1.4 1.4A8 8 0 1 1 5 6.8l1.4-1.4A6 6 0 1 0 17.6 5.4z"/></svg>',
  dossier: '<svg viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v11H3z"/></svg>',
  fichier: '<svg viewBox="0 0 24 24"><path d="M4 5h11v4l5-3v12l-5-3v4H4z"/></svg>',
  lecture: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>',
  prec: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM19 5.5v13L9.5 12z"/></svg>',
  suiv: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM5 5.5v13L14.5 12z"/></svg>',
  boucle: '<svg viewBox="0 0 24 24"><path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z"/></svg>',
  volume: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>',
  muet: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zm11.6 0 1.4-1.4 2 2 2-2 1.4 1.4-2 2 2 2-1.4 1.4-2-2-2 2-1.4-1.4 2-2z"/></svg>',
  plein: '<svg viewBox="0 0 24 24"><path d="M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z"/></svg>',
  liste: '<svg viewBox="0 0 24 24"><path d="M4 6h12v2H4zm0 5h12v2H4zm0 5h8v2H4zm14-2v-4l4 3z"/></svg>',
  reduire: '<svg viewBox="0 0 24 24"><path d="M5 11h14v2H5z"/></svg>',
  fermer: '<svg viewBox="0 0 24 24"><path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg>',
  tele: '<svg viewBox="0 0 24 24"><path d="M3 5h18v12H3zm2 2v8h14V7zM8 19h8v2H8z"/></svg>',
  format: '<svg viewBox="0 0 24 24"><path d="M3 6h18v12H3zm2 2v8h14V8zm2 2h4v1.6H8.6V12H7zm10 4h-4v-1.6h2.4V12H17z"/></svg>',
  retirer: '<svg viewBox="0 0 24 24"><path d="m7 6 5 5 5-5 1 1-5 5 5 5-1 1-5-5-5 5-1-1 5-5-5-5z"/></svg>',
};
const MODES_REPETITION = {
  individuelle: 'Lecture individuelle : arrêt à la fin de la vidéo',
  continue: 'Lecture continue : enchaîne la liste puis s’arrête',
  liste: 'Répéter la liste',
  video: 'Répéter cette vidéo',
};
const MODES_FORMAT = {
  original: 'Original : proportions conservées, bandes noires si nécessaire',
  auto: 'Ajustement automatique : remplit l’écran si le recadrage reste minime (≤ 8 %), sinon bandes noires',
  remplissage: 'Remplissage : occupe tout l’écran, l’image est recadrée',
};

const fmt = s => {
  if (!isFinite(s) || s < 0) return '0:00';
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = String(Math.floor(s % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const cleFichier = f => `${f.name}|${f.size}|${f.lastModified}`;

// ------------------------------------------------------------------ IndexedDB (poignées de fichiers)
// Seules les POIGNÉES (autorisations accordées par le propriétaire via le sélecteur) sont conservées,
// jamais le contenu des vidéos. Le navigateur redemande l'autorisation après une relance.
function ouvrirBase() {
  return new Promise((ok, ko) => {
    if (!('indexedDB' in window)) return ko(new Error('IndexedDB indisponible'));
    const r = indexedDB.open(BASE_IDB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(MAGASIN, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
async function baseOp(mode, fn) {
  const db = await ouvrirBase();
  return new Promise((ok, ko) => {
    const tx = db.transaction(MAGASIN, mode), st = tx.objectStore(MAGASIN);
    const r = fn(st);
    tx.oncomplete = () => { db.close(); ok(r && r.result); };
    tx.onerror = () => { db.close(); ko(tx.error); };
  });
}

// ------------------------------------------------------------------ écran d'accueil (dessiné une fois)
function texteAccueil() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 576;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 1024, 576);
  grad.addColorStop(0, '#16202b'); grad.addColorStop(1, '#0b0f14');
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 576);
  g.fillStyle = 'rgba(217,163,127,.9)'; g.fillRect(452, 196, 120, 3);
  g.textAlign = 'center'; g.fillStyle = '#f4efe6';
  g.font = '600 46px "Segoe UI", system-ui, sans-serif'; g.fillText('Télévision', 512, 176);
  g.font = '30px "Segoe UI", system-ui, sans-serif'; g.fillStyle = '#e6ddd1';
  g.fillText('Sélectionner une vidéo', 512, 268);
  g.font = '21px "Segoe UI", system-ui, sans-serif'; g.fillStyle = '#a9b4bf';
  g.fillText('Télécommande en bas à gauche  ·  touche T  ·  menu Échap', 512, 330);
  g.fillText('Cliquer sur l’écran pour éteindre', 512, 366);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// halo : dégradé radial doux, teinté par la couleur moyenne de l'image
function texteHalo() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export class Television {
  /**
   * @param {object} o
   *  scene, camera, renderer, modele, musique (LecteurMusical),
   *  libererSouris(): rend le curseur (sans ouvrir le menu Échap), estVerrouille(): bool
   */
  constructor(o) {
    Object.assign(this, o);
    this.prefs = { volume: 70, muet: false, repetition: 'continue', format: 'original', musique: 'pause',
                   spatial: true, halo: true, reduite: false, listeVisible: false };
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem(CLE_PREFS) || '{}')); } catch (e) {}
    try { this.positions = JSON.parse(localStorage.getItem(CLE_POSITIONS) || '{}'); } catch (e) { this.positions = {}; }
    this.etat = 'eteinte';             // eteinte | accueil | video
    this.liste = [];                   // { id, nom, fichier: File|null, poignee, url, cle, incompatible }
    this.index = -1;
    this.vise = false;
    this.cinema = false;
    this.musiqueSuspendue = false;     // la musique a été mise en pause PAR la télévision
    this.musiqueAttenuee = false;
    this.stats = { urlsCreees: 0, urlsLiberees: 0, chargements: 0 };
    this.construireEcran();
    this.construireVideo();
    this.construireInterface();
    this.brancherMenu();
    this.restaurerListe();
    this.majInterface();
  }

  // ================================================================ 3D : écran, vidéo, halo
  construireEcran() {
    // Écran existant (maillage « Écrans éteints » du grand téléviseur P002.5) : on le mesure, on ne le modifie pas.
    let ecran = null, tele = null;
    this.modele.traverse(o => {
      if (/Grand_t.l.viseur/i.test(o.name) && o.isGroup) tele = o;
      if (o.isMesh && /Grand_t.l.viseur/i.test(o.name) && [].concat(o.material).some(m => /cran/i.test(m.name))) ecran = o;
    });
    this.tele = tele;
    const b = new THREE.Box3();
    if (ecran) { ecran.updateWorldMatrix(true, false); b.setFromObject(ecran); }
    else b.set(new THREE.Vector3(0.277, 0.571, 1.275), new THREE.Vector3(0.2795, 1.5888, 3.095));   // valeurs mesurées
    this.ecranTrouve = !!ecran;
    // L'écran regarde vers +X (salon). Largeur selon Z, hauteur selon Y.
    this.L = b.max.z - b.min.z; this.H = b.max.y - b.min.y;
    this.centre = new THREE.Vector3(b.max.x, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
    this.normale = new THREE.Vector3(1, 0, 0);

    this.groupe = new THREE.Group(); this.groupe.name = 'P002.6 · Télévision interactive';
    this.groupe.position.copy(this.centre);
    this.groupe.rotation.y = Math.PI / 2;     // plan XY → face vers +X, sans inversion (droite du spectateur = −Z)
    // fond noir (bandes noires d'une vraie télé allumée), 1 mm devant la dalle
    this.fond = new THREE.Mesh(new THREE.PlaneGeometry(this.L, this.H),
      new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false, fog: false }));
    this.fond.position.z = 0.001;
    // image (vidéo ou écran d'accueil), 2 mm devant la dalle : pas de z-fighting
    this.matImage = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
    this.image = new THREE.Mesh(new THREE.PlaneGeometry(this.L, this.H), this.matImage);
    this.image.position.z = 0.002;
    this.groupe.add(this.fond, this.image);
    this.groupe.visible = false;
    this.texAccueil = texteAccueil();

    // halo lumineux (illusion peu coûteuse : deux plans additifs, aucune lumière dynamique)
    const tH = texteHalo();
    const matHalo = () => new THREE.MeshBasicMaterial({ map: tH, color: 0x6f8fb0, transparent: true, opacity: 0.0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    this.haloMur = new THREE.Mesh(new THREE.PlaneGeometry(this.L * 1.7, this.H * 1.9), matHalo());
    this.haloMur.rotation.y = Math.PI / 2;
    this.haloMur.position.set(0.012, this.centre.y + 0.05, this.centre.z);   // sur le mur, derrière la télé
    this.haloMeuble = new THREE.Mesh(new THREE.PlaneGeometry(0.19, this.L * 1.08), matHalo());
    this.haloMeuble.rotation.x = -Math.PI / 2;
    this.haloMeuble.position.set(0.385, 0.4815, this.centre.z);   // dessus du meuble (0,28 → 0,48 m), sous l'écran
    this.halo = new THREE.Group(); this.halo.add(this.haloMur, this.haloMeuble); this.halo.visible = false;
    this.scene.add(this.groupe, this.halo);
    this.couleurHalo = new THREE.Color(0x6f8fb0);
    this.cibleHalo = new THREE.Color(0x6f8fb0);

    // occultants pour le clic : tout le modèle sauf le téléviseur lui-même
    this.occultants = [];
    this.modele.traverse(o => { if (o.isMesh && !(tele && isDescendant(o, tele))) this.occultants.push(o); });
    this.raycaster = new THREE.Raycaster();
    this.rayon = new THREE.Ray();
    this.boiteEcran = new THREE.Box3(
      new THREE.Vector3(this.centre.x - 0.03, this.centre.y - this.H / 2, this.centre.z - this.L / 2),
      new THREE.Vector3(this.centre.x + 0.01, this.centre.y + this.H / 2, this.centre.z + this.L / 2));
  }

  construireVideo() {
    // Un seul élément <video>, logé dans le conteneur « cinéma » (masqué hors plein écran).
    this.cinemaEl = document.createElement('div'); this.cinemaEl.id = 'tv-cinema';
    const v = this.video = document.createElement('video');
    v.playsInline = true; v.preload = 'metadata'; v.disablePictureInPicture = true;
    v.setAttribute('playsinline', ''); v.controls = false;
    this.cinemaEl.appendChild(v);
    document.body.appendChild(this.cinemaEl);
    this.texVideo = new THREE.VideoTexture(v);
    this.texVideo.colorSpace = THREE.SRGBColorSpace;      // couleurs fidèles (pas de double conversion)
    this.texVideo.minFilter = THREE.LinearFilter; this.texVideo.magFilter = THREE.LinearFilter;
    this.texVideo.generateMipmaps = false;
    v.addEventListener('loadedmetadata', () => this.metadonnees());
    v.addEventListener('timeupdate', () => this.majProgression());
    v.addEventListener('play', () => { this.majInterface(); this.coordonnerMusique(true); });
    v.addEventListener('pause', () => { this.memoriserPosition(); this.majInterface(); });
    v.addEventListener('ended', () => this.finDeVideo());
    v.addEventListener('error', () => this.erreurVideo());
    v.addEventListener('volumechange', () => this.majInterface());
    // image en pause après un déplacement ou au chargement : on force l'envoi de cette image unique
    for (const ev of ['loadeddata', 'seeked']) v.addEventListener(ev, () => { this.texVideo.needsUpdate = true; this.majInterface(); });
    this.appliquerVolume();
  }

  // ================================================================ sélection des vidéos
  // Sélecteur natif : API d'accès aux fichiers (Chrome / Edge, autorisation conservable) sinon <input type=file>.
  async choisirFichiers() {
    if (window.showOpenFilePicker) {
      try {
        const poignees = await window.showOpenFilePicker({ multiple: true, id: 'videos-tv',
          types: [{ description: 'Vidéos', accept: { 'video/*': ['.mp4', '.m4v', '.webm', '.ogv', '.mov', '.mkv', '.avi', '.wmv', '.mpg', '.mpeg'] } }],
          excludeAcceptAllOption: false });
        await this.ajouterPoignees(poignees);
      } catch (e) { if (e.name !== 'AbortError') this.message('Sélection impossible : ' + e.message); }
      return;
    }
    this.entreeFichiers.click();
  }
  async choisirDossier() {
    if (window.showDirectoryPicker) {
      try {
        const dos = await window.showDirectoryPicker({ id: 'videos-tv', mode: 'read' });
        const poignees = [];
        for await (const h of dos.values()) if (h.kind === 'file' && EXTENSIONS.test(h.name)) poignees.push(h);
        poignees.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
        if (!poignees.length) { this.message(`Aucune vidéo reconnue dans « ${dos.name} »`); return; }
        await this.ajouterPoignees(poignees);
        this.message(`${poignees.length} vidéo(s) ajoutée(s) depuis « ${dos.name} »`);
      } catch (e) { if (e.name !== 'AbortError') this.message('Dossier inaccessible : ' + e.message); }
      return;
    }
    this.entreeDossier.click();
  }
  async ajouterPoignees(poignees) {
    const ajoutes = [];
    for (const h of poignees) {
      let f = null; try { f = await h.getFile(); } catch (e) {}
      ajoutes.push(this.nouvelElement(h.name, f, h));
    }
    this.integrer(ajoutes);
    this.sauverListe();
  }
  // Fichiers venant d'un <input type=file> (ou d'un test) : utilisables pendant la session seulement.
  ajouterFichiers(fichiers) {
    const vids = [...fichiers].filter(f => (f.type && f.type.startsWith('video/')) || EXTENSIONS.test(f.name));
    const rejetes = fichiers.length - vids.length;
    if (!vids.length) { this.message('Aucun fichier vidéo dans la sélection'); return; }
    vids.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
    this.integrer(vids.map(f => this.nouvelElement(f.name, f, null)));
    if (rejetes) this.message(`${rejetes} fichier(s) ignoré(s) : ce ne sont pas des vidéos`);
  }
  nouvelElement(nom, fichier, poignee) {
    return { id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2), nom, fichier, poignee,
             url: null, cle: fichier ? cleFichier(fichier) : null, incompatible: false };
  }
  integrer(elements) {
    const vide = this.index < 0;
    // pas de doublon (même fichier déjà dans la liste)
    const cles = new Set(this.liste.map(e => e.cle).filter(Boolean));
    const nouveaux = elements.filter(e => !e.cle || !cles.has(e.cle));
    this.liste.push(...nouveaux);
    this.majListe();
    if (nouveaux.length && (vide || this.etat !== 'video')) {
      if (this.etat === 'eteinte') this.allumer({ sansReprise: true });
      this.charger(this.liste.indexOf(nouveaux[0]), { lecture: true });
    } else if (nouveaux.length) this.message(`${nouveaux.length} vidéo(s) ajoutée(s) à la liste`);
  }
  async retirer(i) {
    const e = this.liste[i]; if (!e) return;
    const courant = i === this.index;
    if (courant) { this.memoriserPosition(); this.libererVideo(); this.index = -1; }
    if (e.url) { URL.revokeObjectURL(e.url); this.stats.urlsLiberees++; }
    this.liste.splice(i, 1);
    if (!courant && i < this.index) this.index--;
    if (courant) { this.etat = this.etat === 'eteinte' ? 'eteinte' : 'accueil'; this.afficher(); this.coordonnerMusique(false); }
    this.sauverListe(); this.majListe(); this.majInterface();
  }

  // URL d'objet : créée au moment de la lecture, libérée quand on change de vidéo (une seule vivante).
  async fichierDe(e, interactif) {
    if (e.fichier) return e.fichier;
    if (!e.poignee) return null;
    try {
      let p = await e.poignee.queryPermission({ mode: 'read' });
      if (p !== 'granted' && interactif) p = await e.poignee.requestPermission({ mode: 'read' });
      if (p !== 'granted') { this.message(`Autoriser de nouveau la lecture de « ${e.nom} » : cliquer sur son nom dans la liste`); return null; }
      e.fichier = await e.poignee.getFile(); e.cle = cleFichier(e.fichier);
      return e.fichier;
    } catch (err) {
      this.message(`« ${e.nom} » est introuvable (déplacé ou supprimé ?) : le choisir de nouveau`);
      return null;
    }
  }

  async charger(i, { lecture = false, debut = false, interactif = true } = {}) {
    const e = this.liste[i]; if (!e) return;
    const f = await this.fichierDe(e, interactif);
    if (!f) { this.index = i; this.majListe(); this.majInterface(); return; }
    // libère l'ancienne URL (une seule URL d'objet vivante à la fois)
    for (const x of this.liste) if (x !== e && x.url) { URL.revokeObjectURL(x.url); x.url = null; this.stats.urlsLiberees++; }
    if (!e.url) { e.url = URL.createObjectURL(f); this.stats.urlsCreees++; }
    this.memoriserPosition();
    this.index = i; e.incompatible = false;
    this.lectureDemandee = lecture;
    const pos = debut ? 0 : (this.positions[e.cle] || 0);
    this.positionAReprendre = pos > 5 ? pos : 0;
    this.stats.chargements++;
    this.video.src = e.url;
    this.video.load();
    this.minuterieChargement = setTimeout(() => {
      if (this.video.readyState < 1 && this.liste[this.index] === e) this.signalerIncompatible(e, 'le navigateur ne parvient pas à lire ce fichier');
    }, 10000);
    if (this.etat === 'eteinte') this.etat = 'accueil';
    this.majListe(); this.majInterface();
  }

  metadonnees() {
    clearTimeout(this.minuterieChargement);
    const v = this.video, e = this.liste[this.index];
    if (!e) return;
    if (!v.videoWidth || !v.videoHeight) { this.signalerIncompatible(e, 'aucune piste vidéo lisible (codec non pris en charge ?)'); return; }
    if (this.positionAReprendre && this.positionAReprendre < (v.duration || 0) - 3) v.currentTime = this.positionAReprendre;
    this.etat = this.etat === 'eteinte' ? 'eteinte' : 'video';
    this.afficher();
    if (v.videoHeight > 1200 || v.videoWidth > 2100)
      this.message(`Vidéo ${v.videoWidth}×${v.videoHeight} : sur ce PC, une version 1080p (MP4 H.264) sera plus fluide`, 9000);
    this.enchainement = null;
    if (this.lectureDemandee && this.etat === 'video') this.jouer();
    this.majInterface();
  }
  erreurVideo() {
    const e = this.liste[this.index];
    if (!e || !this.video.getAttribute('src')) return;       // libération volontaire : pas une erreur
    const c = this.video.error ? this.video.error.code : 0;
    const raison = { 1: 'lecture interrompue', 2: 'erreur de lecture du fichier', 3: 'décodage impossible (fichier abîmé ou codec non pris en charge)',
                     4: 'format ou codec non pris en charge par ce navigateur' }[c] || 'erreur inconnue';
    this.signalerIncompatible(e, raison);
  }
  signalerIncompatible(e, raison) {
    clearTimeout(this.minuterieChargement);
    e.incompatible = true;
    this.libererVideo();
    const ench = this.enchainement; this.enchainement = null;
    if (ench && ench.sautes < this.liste.length) {           // lecture enchaînée : on saute ce fichier
      this.message(`« ${e.nom} » illisible (${raison}) : vidéo suivante`, 8000);
      this.majListe(); this.enchainer(this.index, ench.boucler, ench.sautes + 1); return;
    }
    if (this.etat !== 'eteinte') { this.etat = 'accueil'; this.afficher(); }
    this.message(`« ${e.nom} » : ${raison}. Format conseillé : MP4 (vidéo H.264, son AAC). Choisir un autre fichier.`, 12000);
    this.coordonnerMusique(false);
    this.majListe(); this.majInterface();
  }
  // Coupe le décodeur : plus aucune image décodée, mémoire vidéo libérée.
  libererVideo() {
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }

  // ================================================================ marche / arrêt
  basculerAlimentation() { if (this.etat === 'eteinte') this.allumer(); else this.eteindre(); }

  allumer({ sansReprise = false } = {}) {
    if (this.etat !== 'eteinte') return;
    this.etat = 'accueil';
    // Dernière vidéo encore disponible : on la recharge EN PAUSE à la dernière position (pas de lecture automatique).
    if (!sansReprise && this.index >= 0 && this.liste[this.index]) {
      this.charger(this.index, { lecture: false, interactif: false });
      this.proposerReprise = true;
    }
    this.afficher();
    this.ouvrirTelecommande();
    this.majInterface();
  }

  eteindre() {
    if (this.etat === 'eteinte') return;
    if (this.cinema) this.quitterCinema();
    this.memoriserPosition();
    this.libererVideo();                 // arrêt, son coupé, décodeur libéré
    this.etat = 'eteinte';
    this.proposerReprise = false;
    this.afficher();
    this.coordonnerMusique(false);       // la musique revient si c'est la télé qui l'avait arrêtée
    this.el.classList.add('fermee');
    this.majInterface();
  }

  afficher() {
    const allumee = this.etat !== 'eteinte';
    this.groupe.visible = allumee;
    this.halo.visible = allumee && this.prefs.halo;
    if (!allumee) return;
    if (this.etat === 'video' && this.video.videoWidth) {
      this.matImage.map = this.texVideo;
      this.cadrer(this.video.videoWidth / this.video.videoHeight);
    } else {
      this.matImage.map = this.texAccueil;
      this.cadrer(16 / 9, true);
      this.cibleHalo.setHex(0x5f7d9c);
    }
    this.matImage.needsUpdate = true;
  }

  // Proportions : jamais de déformation. Original = image entière (bandes noires) ;
  // Remplissage = recadrage centré ; Auto = remplit si le recadrage ne dépasse pas 8 %, sinon Original.
  cadrer(ar, accueil = false) {
    const ecran = this.L / this.H;
    let mode = accueil ? 'remplissage' : this.prefs.format;
    if (mode === 'auto') mode = Math.abs(1 - Math.min(ar, ecran) / Math.max(ar, ecran)) <= 0.08 ? 'remplissage' : 'original';
    const t = this.matImage.map;
    if (mode === 'remplissage') {
      this.image.scale.set(1, 1, 1);
      if (t) {
        if (ar > ecran) { t.repeat.set(ecran / ar, 1); t.offset.set((1 - ecran / ar) / 2, 0); }
        else { t.repeat.set(1, ar / ecran); t.offset.set(0, (1 - ar / ecran) / 2); }
      }
    } else {
      if (t) { t.repeat.set(1, 1); t.offset.set(0, 0); }
      if (ar > ecran) this.image.scale.set(1, ecran / ar, 1);   // bandes en haut et en bas
      else this.image.scale.set(ar / ecran, 1, 1);              // bandes sur les côtés (4:3, vertical)
    }
    this.modeEffectif = mode;
  }

  // ================================================================ lecture
  async jouer() {
    if (this.etat === 'eteinte') this.allumer({ sansReprise: true });
    if (this.index < 0) { this.choisirFichiers(); return; }
    if (!this.video.getAttribute('src')) { await this.charger(this.index, { lecture: true }); return; }
    this.proposerReprise = false;
    this.preparerAudio();
    try { await this.video.play(); } catch (e) { if (e.name !== 'AbortError') this.message('Lecture refusée par le navigateur : cliquer sur ▶'); }
    this.majInterface();
  }
  pause() { this.video.pause(); }
  basculerLecture() { if (this.video.paused) this.jouer(); else this.pause(); }
  recommencer() { this.proposerReprise = false; this.video.currentTime = 0; this.jouer(); }
  async sauter(d) {
    const n = this.liste.length; if (!n) return;
    let i = this.index, essais = 0;
    do { i = (i + d + n) % n; essais++; } while (this.liste[i].incompatible && essais < n);
    await this.charger(i, { lecture: true, debut: false });
  }
  finDeVideo() {
    const e = this.liste[this.index]; if (e && e.cle) delete this.positions[e.cle];
    this.sauverPositions();
    const mode = this.prefs.repetition, n = this.liste.length;
    if (mode === 'video') { this.video.currentTime = 0; this.jouer(); return; }
    if (mode === 'individuelle') { this.coordonnerMusique(false, true); this.majInterface(); return; }
    this.enchainer(this.index, mode === 'liste', 0);
  }
  // Passe à la vidéo suivante lisible ; un fichier qui se révèle illisible en chemin est sauté lui aussi.
  enchainer(depuis, boucler, sautes) {
    const n = this.liste.length;
    for (let k = 1; k <= n; k++) {
      const i = depuis + k;
      if (i >= n && !boucler) break;
      const j = i % n;
      if (!this.liste[j].incompatible) { this.enchainement = { boucler, sautes }; this.charger(j, { lecture: true, debut: true }); return; }
    }
    this.enchainement = null; this.coordonnerMusique(false, true); this.majInterface();
  }
  memoriserPosition() {
    const e = this.liste[this.index];
    if (!e || !e.cle || !this.video.getAttribute('src') || !isFinite(this.video.duration)) return;
    const t = this.video.currentTime;
    if (t > 5 && t < this.video.duration - 5) this.positions[e.cle] = Math.round(t * 10) / 10;
    else delete this.positions[e.cle];
    this.sauverPositions();
  }

  // ================================================================ son (volume, spatialisation)
  preparerAudio() {
    if (this.ctx) { this.majSpatial(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.source = this.ctx.createMediaElementSource(this.video);   // un seul flux : le son de la vidéo
      this.gain = this.ctx.createGain();
      this.panner = this.ctx.createPanner();
      Object.assign(this.panner, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 2.2, rolloffFactor: 1.0, maxDistance: 30 });
      const p = this.panner;
      if (p.positionX) { p.positionX.value = this.centre.x + 0.05; p.positionY.value = this.centre.y; p.positionZ.value = this.centre.z; }
      else p.setPosition(this.centre.x + 0.05, this.centre.y, this.centre.z);
      this.source.connect(this.gain);
      this.video.volume = 1;
      this.majSpatial(); this.appliquerVolume();
    } catch (e) { console.warn('[tv] Web Audio indisponible, son non spatialisé', e); this.ctx = null; }
  }
  majSpatial() {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    try { this.gain.disconnect(); this.panner.disconnect(); } catch (e) {}
    if (this.prefs.spatial && !this.cinema) { this.gain.connect(this.panner); this.panner.connect(this.ctx.destination); }
    else this.gain.connect(this.ctx.destination);     // plein écran ou option désactivée : son normal
  }
  appliquerVolume() {
    const v = Math.max(0, Math.min(100, this.prefs.volume)) / 100, k = this.prefs.muet ? 0 : v * v;
    if (this.ctx) { this.video.volume = 1; this.gain.gain.setTargetAtTime(k, this.ctx.currentTime, 0.05); }
    else this.video.volume = k;
    if (this.el) {
      this.el.querySelector('.tv-volume').value = this.prefs.volume;
      const b = this.el.querySelector('.tv-muet'); b.innerHTML = this.prefs.muet ? SVG.muet : SVG.volume;
      b.title = this.prefs.muet ? 'Rétablir le son' : 'Couper le son';
    }
  }
  reglerVolume(v) { this.prefs.volume = +v; if (this.prefs.muet && +v > 0) this.prefs.muet = false; this.appliquerVolume(); this.sauverPrefs(); }
  basculerMuet() { this.prefs.muet = !this.prefs.muet; this.appliquerVolume(); this.sauverPrefs(); }

  // Musique d'ambiance : pause (défaut), atténuation, ou les deux ensemble. Jamais de relance d'une musique
  // que le propriétaire avait arrêtée lui-même.
  coordonnerMusique(videoEnCours, finNaturelle = false) {
    const m = this.musique; if (!m) return;
    const mode = this.prefs.musique;
    if (videoEnCours) {
      if (mode === 'pause' && !m.audio.paused) { this.musiqueSuspendue = true; m.pauseEnFondu(); }
      else if (mode === 'attenuer' && !this.musiqueAttenuee) { this.musiqueAttenuee = true; m.attenuer(0.25); }
      return;
    }
    // télé éteinte, vidéo retirée, fichier illisible ou fin de lecture
    if (this.musiqueSuspendue) {
      this.musiqueSuspendue = false;
      if (m.audio.paused && m.prefs.active) m.reprendreEnFondu();
    }
    if (this.musiqueAttenuee) { this.musiqueAttenuee = false; m.attenuer(1); }
  }

  // Nouveau réglage choisi dans le menu pendant une lecture : on défait l'effet précédent, puis on applique le nouveau.
  changerModeMusique() {
    this.coordonnerMusique(false);
    if (this.etat === 'video' && !this.video.paused) this.coordonnerMusique(true);
  }

  // ================================================================ visée et clic sur l'écran
  // Appelé par la boucle de rendu. La visée est testée 10 fois par seconde (pas à chaque image).
  miseAJour(camera, dt, maintenant) {
    if (this.ctx && this.prefs.spatial && !this.cinema && !this.video.paused) {
      const l = this.ctx.listener, p = camera.position, f = camera.getWorldDirection(this._dir || (this._dir = new THREE.Vector3()));
      if (l.positionX) {
        l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
        l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
      } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
    }
    if (this.halo.visible) this.majHalo(dt, maintenant);
    if (!this.estVerrouille() || this.cinema) { this.definirVise(false); return; }
    if (maintenant - (this.tVisee || 0) < 100) return;
    this.tVisee = maintenant;
    this.definirVise(this.calculerVisee(camera));
  }
  calculerVisee(camera) {
    this.rayon.origin.copy(camera.position);
    camera.getWorldDirection(this.rayon.direction);
    const pt = this.rayon.intersectBox(this.boiteEcran, this._pt || (this._pt = new THREE.Vector3()));
    if (!pt) return false;
    const d = pt.distanceTo(camera.position);
    if (d > DISTANCE_MAX || this.rayon.direction.x > -0.15) return false;   // trop loin, ou écran vu par la tranche / de dos
    // rien entre l'œil et l'écran (murs, meubles) : un seul lancer de rayon limité à la distance utile
    this.raycaster.set(this.rayon.origin, this.rayon.direction);
    this.raycaster.near = 0.05; this.raycaster.far = d - 0.04;
    return this.raycaster.intersectObjects(this.occultants, false).length === 0;
  }
  definirVise(v) {
    if (v === this.vise) return;
    this.vise = v;
    document.body.classList.toggle('vise-tele', v);
    this.indice.textContent = this.etat === 'eteinte' ? 'Cliquer pour allumer la télévision' : 'Cliquer pour éteindre la télévision';
    this.indice.classList.toggle('visible', v);
  }
  // Clic gauche en visite : renvoie true si le clic a été consommé par la télévision.
  clic() {
    if (!this.vise || this.cinema) return false;
    const t = performance.now();
    if (t - (this.dernierClic || 0) < 400) return true;     // anti double-déclenchement
    this.dernierClic = t;
    const allumer = this.etat === 'eteinte';
    this.basculerAlimentation();
    this.tVisee = 0; this.vise = null; this.definirVise(false);
    if (allumer) this.libererSouris();                       // curseur libre pour la télécommande
    return true;
  }

  // Halo : couleur moyenne de l'image, échantillonnée 2 fois par seconde sur 8 × 8 pixels.
  majHalo(dt, maintenant) {
    if (this.etat === 'video' && !this.video.paused && maintenant - (this.tEchantillon || 0) > 500 && this.video.readyState >= 2) {
      this.tEchantillon = maintenant;
      try {
        if (!this.ctxEch) { const c = document.createElement('canvas'); c.width = c.height = 8; this.ctxEch = c.getContext('2d', { willReadFrequently: true }); }
        this.ctxEch.drawImage(this.video, 0, 0, 8, 8);
        const d = this.ctxEch.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        this.cibleHalo.setRGB(r / 64 / 255, g / 64 / 255, b / 64 / 255, THREE.SRGBColorSpace);
      } catch (e) {}
    }
    this.couleurHalo.lerp(this.cibleHalo, Math.min(1, dt * 3));
    const lum = this.etat === 'video' ? 0.16 : 0.07;
    for (const m of [this.haloMur.material, this.haloMeuble.material]) { m.color.copy(this.couleurHalo); m.opacity = lum; }
  }

  // ================================================================ plein écran (mode cinéma)
  // Même élément <video> : pas de second décodage. Le rendu 3D est suspendu pendant ce temps.
  async entrerCinema() {
    if (this.etat !== 'video' || this.cinema) return;
    this.cinema = true;
    this.cinemaEl.classList.add('actif');
    this.cinemaEl.classList.toggle('remplir', this.prefs.format === 'remplissage');
    this.cinemaEl.appendChild(this.el);          // la télécommande suit dans le plein écran
    this.majSpatial();
    try { await this.cinemaEl.requestFullscreen({ navigationUI: 'hide' }); }
    catch (e) { this.message('Plein écran refusé par le navigateur : affichage dans la fenêtre (Échap ou ⤢ pour revenir)'); }
    this.reveillerCinema();
    this.majInterface();
  }
  quitterCinema() {
    if (!this.cinema) return;
    this.cinema = false;
    this.cinemaEl.classList.remove('actif');
    document.body.appendChild(this.el);
    if (document.fullscreenElement === this.cinemaEl) document.exitFullscreen().catch(() => {});
    this.majSpatial();
    this.majInterface();
  }
  basculerCinema() { if (this.cinema) this.quitterCinema(); else this.entrerCinema(); }
  reveillerCinema() {
    this.cinemaEl.classList.remove('calme');
    clearTimeout(this.tCalme);
    this.tCalme = setTimeout(() => { if (this.cinema && !this.survol) this.cinemaEl.classList.add('calme'); }, 3000);
  }

  // ================================================================ télécommande
  construireInterface() {
    const el = this.el = document.createElement('div');
    el.id = 'telecommande';
    el.className = 'fermee';
    el.innerHTML = `
      <button class="tv-icone" title="Ouvrir la télécommande (T)">${SVG.tele}</button>
      <div class="tv-panneau">
        <div class="tv-entete">
          <span class="tv-voyant"></span>
          <div class="tv-infos"><div class="tv-titre">Télévision</div><div class="tv-sous-titre">Éteinte</div></div>
          <button class="tv-liste-btn" title="Afficher la liste de lecture">${SVG.liste}</button>
          <button class="tv-reduire" title="Réduire en icône">${SVG.reduire}</button>
          <button class="tv-fermer" title="Fermer la télécommande (T pour la rouvrir)">${SVG.fermer}</button>
        </div>
        <div class="tv-reprise" hidden>
          <button class="tv-reprendre">Reprendre</button><button class="tv-debut">Depuis le début</button>
        </div>
        <div class="tv-temps"><span class="tv-ecoule">0:00</span>
          <input type="range" class="tv-progression" min="0" max="1" step="0.1" value="0" aria-label="Position dans la vidéo">
          <span class="tv-duree">0:00</span></div>
        <div class="tv-commandes">
          <button class="tv-marche" title="Marche / arrêt">${SVG.marche}</button>
          <button class="tv-choisir" title="Choisir une ou plusieurs vidéos">${SVG.fichier}</button>
          <button class="tv-prec" title="Vidéo précédente">${SVG.prec}</button>
          <button class="tv-lecture" title="Lecture / pause">${SVG.lecture}</button>
          <button class="tv-suiv" title="Vidéo suivante">${SVG.suiv}</button>
          <button class="tv-boucle" title="">${SVG.boucle}<span class="tv-mode"></span></button>
          <button class="tv-format" title="">${SVG.format}<span class="tv-mode-f"></span></button>
          <button class="tv-plein" title="Plein écran vidéo">${SVG.plein}</button>
        </div>
        <div class="tv-son">
          <button class="tv-muet" title="Couper le son">${SVG.volume}</button>
          <input type="range" class="tv-volume" min="0" max="100" step="1" aria-label="Volume de la télévision">
          <button class="tv-ajouter principal-tv">Choisir une vidéo</button>
        </div>
        <div class="tv-message"></div>
        <div class="tv-liste" hidden>
          <div class="tv-liste-entete"><strong>Liste de lecture</strong>
            <button class="tv-ajout-fichiers">+ Vidéos</button><button class="tv-ajout-dossier">+ Dossier</button></div>
          <ol class="tv-elements"></ol>
          <p class="tv-note"></p>
        </div>
      </div>`;
    document.body.appendChild(el);
    const $ = s => el.querySelector(s);
    this.entreeFichiers = Object.assign(document.createElement('input'), { type: 'file', multiple: true,
      accept: 'video/*,.mp4,.m4v,.webm,.ogv,.mov,.mkv,.avi,.wmv,.mpg,.mpeg' });
    this.entreeDossier = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    this.entreeDossier.setAttribute('webkitdirectory', '');
    for (const inp of [this.entreeFichiers, this.entreeDossier]) {
      inp.hidden = true; document.body.appendChild(inp);
      inp.addEventListener('change', () => { this.ajouterFichiers(inp.files); inp.value = ''; });
    }
    $('.tv-marche').addEventListener('click', () => this.basculerAlimentation());
    for (const s of ['.tv-choisir', '.tv-ajouter', '.tv-ajout-fichiers']) $(s).addEventListener('click', () => this.choisirFichiers());
    $('.tv-ajout-dossier').addEventListener('click', () => this.choisirDossier());
    $('.tv-lecture').addEventListener('click', () => this.basculerLecture());
    $('.tv-prec').addEventListener('click', () => this.sauter(-1));
    $('.tv-suiv').addEventListener('click', () => this.sauter(1));
    $('.tv-boucle').addEventListener('click', () => this.changerRepetition());
    $('.tv-format').addEventListener('click', () => this.changerFormat());
    $('.tv-plein').addEventListener('click', () => this.basculerCinema());
    $('.tv-muet').addEventListener('click', () => this.basculerMuet());
    $('.tv-volume').addEventListener('input', e => this.reglerVolume(e.target.value));
    $('.tv-liste-btn').addEventListener('click', () => { this.prefs.listeVisible = !this.prefs.listeVisible; this.sauverPrefs(); this.majInterface(); });
    $('.tv-reduire').addEventListener('click', () => this.reduire(true));
    $('.tv-icone').addEventListener('click', () => this.reduire(false));
    $('.tv-fermer').addEventListener('click', () => this.fermerTelecommande());
    $('.tv-reprendre').addEventListener('click', () => this.jouer());
    $('.tv-debut').addEventListener('click', () => this.recommencer());
    const prog = $('.tv-progression');
    prog.addEventListener('input', () => { this.glisse = true; $('.tv-ecoule').textContent = fmt(+prog.value); });
    prog.addEventListener('change', () => { if (isFinite(this.video.duration)) this.video.currentTime = +prog.value; this.glisse = false; this.proposerReprise = false; this.majInterface(); });
    // aucun clic sur la télécommande n'atteint la scène (pas d'extinction involontaire)
    for (const ev of ['pointerdown', 'mousedown', 'click', 'dblclick', 'wheel']) el.addEventListener(ev, e => e.stopPropagation());
    el.addEventListener('pointerenter', () => (this.survol = true));
    el.addEventListener('pointerleave', () => (this.survol = false));
    // Espace / flèches ne doivent jamais rester « coincés » dans un bouton de la télécommande
    el.addEventListener('keydown', e => { if (e.code === 'Space' && e.target.tagName === 'BUTTON') e.stopPropagation(); });
    // mode cinéma : mouvement → commandes visibles ; Échap gérée par le navigateur
    this.cinemaEl.addEventListener('mousemove', () => this.reveillerCinema());
    this.cinemaEl.addEventListener('dblclick', e => { if (e.target === this.video) this.quitterCinema(); });
    this.cinemaEl.addEventListener('click', e => { if (e.target === this.video) this.basculerLecture(); });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && this.cinema) this.quitterCinema(); });
    // indication contextuelle sous le viseur
    this.indice = document.createElement('div'); this.indice.id = 'tv-indice';
    document.body.appendChild(this.indice);
  }

  brancherMenu() {
    const q = id => document.getElementById(id);
    const b = q('tv-ouvrir'); if (b) b.addEventListener('click', () => this.ouvrirTelecommande());
    const s = q('tv-musique'); if (s) { s.value = this.prefs.musique; s.addEventListener('change', () => { this.prefs.musique = s.value; this.sauverPrefs(); this.changerModeMusique(); }); }
    const f = q('tv-format'); if (f) { f.value = this.prefs.format; f.addEventListener('change', () => { this.prefs.format = f.value; this.sauverPrefs(); this.afficher(); this.majInterface(); }); }
    const sp = q('tv-spatial'); if (sp) { sp.checked = this.prefs.spatial; sp.addEventListener('change', () => { this.prefs.spatial = sp.checked; this.sauverPrefs(); this.majSpatial(); }); }
    const h = q('tv-halo'); if (h) { h.checked = this.prefs.halo; h.addEventListener('change', () => { this.prefs.halo = h.checked; this.sauverPrefs(); this.afficher(); }); }
  }

  ouvrirTelecommande() { this.el.classList.remove('fermee'); this.reduire(false); }
  fermerTelecommande() { this.el.classList.add('fermee'); }
  basculerTelecommande() { if (this.el.classList.contains('fermee') || this.prefs.reduite) this.ouvrirTelecommande(); else this.fermerTelecommande(); }
  reduire(oui) { this.prefs.reduite = oui; this.sauverPrefs(); this.majInterface(); }
  changerRepetition() {
    const o = Object.keys(MODES_REPETITION); this.prefs.repetition = o[(o.indexOf(this.prefs.repetition) + 1) % o.length];
    this.sauverPrefs(); this.majInterface();
  }
  changerFormat() {
    const o = Object.keys(MODES_FORMAT); this.prefs.format = o[(o.indexOf(this.prefs.format) + 1) % o.length];
    const f = document.getElementById('tv-format'); if (f) f.value = this.prefs.format;
    this.cinemaEl.classList.toggle('remplir', this.prefs.format === 'remplissage');
    this.sauverPrefs(); this.afficher(); this.majInterface();
    this.message(MODES_FORMAT[this.prefs.format], 4000);
  }

  majInterface() {
    if (!this.el) return;
    const $ = s => this.el.querySelector(s), e = this.liste[this.index], v = this.video;
    const enLecture = !v.paused && this.etat === 'video';
    this.el.classList.toggle('reduite', this.prefs.reduite);
    this.el.classList.toggle('allumee', this.etat !== 'eteinte');
    this.el.classList.toggle('en-lecture', enLecture);
    this.el.classList.toggle('plusieurs', this.liste.length > 1);
    this.el.classList.toggle('cinema', this.cinema);
    $('.tv-titre').textContent = e ? e.nom : 'Télévision';
    $('.tv-sous-titre').textContent = this.etat === 'eteinte' ? 'Éteinte · cliquer sur l’écran ou ⏻ pour allumer'
      : !e ? 'Aucune vidéo · « Choisir une vidéo »' : e.incompatible ? 'Fichier illisible'
      : enLecture ? 'Lecture' : (this.etat === 'video' ? 'Pause' : 'Prête');
    $('.tv-lecture').innerHTML = enLecture ? SVG.pause : SVG.lecture;
    $('.tv-lecture').title = enLecture ? 'Pause' : 'Lecture';
    $('.tv-lecture').disabled = this.etat === 'eteinte' && !e;
    $('.tv-plein').disabled = this.etat !== 'video';
    $('.tv-plein').title = this.cinema ? 'Revenir au salon (Échap)' : 'Plein écran vidéo';
    const r = this.prefs.repetition;
    $('.tv-boucle').title = MODES_REPETITION[r];
    $('.tv-boucle').classList.toggle('actif', r === 'liste' || r === 'video');
    $('.tv-mode').textContent = { individuelle: '1×', continue: '→', liste: '∞', video: '1' }[r];
    $('.tv-format').title = MODES_FORMAT[this.prefs.format];
    $('.tv-mode-f').textContent = { original: 'O', auto: 'A', remplissage: 'R' }[this.prefs.format];
    $('.tv-liste').hidden = !this.prefs.listeVisible;
    $('.tv-liste-btn').classList.toggle('actif', this.prefs.listeVisible);
    $('.tv-ajouter').hidden = !!e && !e.incompatible;
    const pos = e && e.cle ? this.positions[e.cle] : 0;
    const rep = $('.tv-reprise');
    rep.hidden = !(this.proposerReprise && this.etat === 'video' && v.paused && pos > 5);
    if (!rep.hidden) $('.tv-reprendre').textContent = `Reprendre à ${fmt(v.currentTime || pos)}`;
    this.majProgression();
  }
  majProgression() {
    const d = this.video.duration, t = this.video.currentTime, $ = s => this.el.querySelector(s);
    const prog = $('.tv-progression'), ok = this.etat === 'video' && isFinite(d);
    prog.disabled = !ok;
    prog.max = ok ? d : 1; $('.tv-duree').textContent = ok ? fmt(d) : '0:00';
    if (!this.glisse) { prog.value = ok ? t : 0; $('.tv-ecoule').textContent = ok ? fmt(t) : '0:00'; }
    prog.style.setProperty('--p', ok && d > 0 ? (t / d * 100).toFixed(2) + '%' : '0%');
  }
  majListe() {
    const ol = this.el.querySelector('.tv-elements');
    ol.textContent = '';
    this.liste.forEach((e, i) => {
      const li = document.createElement('li');
      li.className = (i === this.index ? 'courant ' : '') + (e.incompatible ? 'illisible ' : '') + (!e.fichier ? 'a-autoriser' : '');
      const nom = document.createElement('button'); nom.className = 'tv-nom'; nom.textContent = e.nom;
      nom.title = e.incompatible ? 'Fichier illisible par le navigateur' : !e.fichier ? 'Cliquer pour autoriser de nouveau la lecture' : 'Lire cette vidéo';
      nom.addEventListener('click', () => this.charger(i, { lecture: true }));
      const x = document.createElement('button'); x.className = 'tv-retirer'; x.innerHTML = SVG.retirer; x.title = 'Retirer de la liste';
      x.addEventListener('click', () => this.retirer(i));
      li.append(nom, x); ol.appendChild(li);
    });
    const note = this.el.querySelector('.tv-note');
    note.textContent = !this.liste.length ? 'Aucune vidéo. Les fichiers restent sur ce PC : rien n’est copié ni envoyé.'
      : window.showOpenFilePicker ? 'La liste est conservée ; après une relance, le navigateur peut redemander l’autorisation de lire chaque fichier.'
      : 'Ce navigateur ne conserve pas l’accès aux fichiers : il faudra les choisir de nouveau après une relance.';
  }
  message(txt, duree = 7000) {
    const m = this.el.querySelector('.tv-message');
    m.textContent = txt;
    clearTimeout(this.tMessage); this.tMessage = setTimeout(() => (m.textContent = ''), duree);
  }

  // ================================================================ mémorisation
  sauverPrefs() { localStorage.setItem(CLE_PREFS, JSON.stringify(this.prefs)); }
  sauverPositions() { localStorage.setItem(CLE_POSITIONS, JSON.stringify(this.positions)); }
  async sauverListe() {
    // seules les entrées issues du sélecteur natif (poignées) peuvent être retrouvées après une relance
    try {
      await baseOp('readwrite', st => { st.clear(); this.liste.forEach((e, i) => { if (e.poignee) st.put({ id: e.id, ordre: i, nom: e.nom, poignee: e.poignee, cle: e.cle }); }); });
      localStorage.setItem('visite.tv.courant', this.liste[this.index]?.id || '');
    } catch (e) { /* stockage indisponible : la liste vaut pour la session */ }
  }
  async restaurerListe() {
    try {
      const tout = await baseOp('readonly', st => st.getAll());
      if (!tout || !tout.length) return;
      tout.sort((a, b) => a.ordre - b.ordre);
      this.liste = tout.map(x => ({ id: x.id, nom: x.nom, fichier: null, poignee: x.poignee, url: null, cle: x.cle, incompatible: false }));
      const courant = localStorage.getItem('visite.tv.courant');
      this.index = Math.max(0, this.liste.findIndex(e => e.id === courant));
      this.majListe(); this.majInterface();
    } catch (e) {}
  }
}

function isDescendant(o, parent) { for (let p = o; p; p = p.parent) if (p === parent) return true; return false; }
