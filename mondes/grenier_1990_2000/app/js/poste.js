// ROOM 1990–2000 · P001.1 — S'asseoir au bureau et utiliser le Pentium.
//
// Modes : « debout » (visite normale) → « assis » (sur la chaise, face au CRT) → « ecran » (on se penche
// vers l'écran pour lire et utiliser la souris) → « agrandi » (l'écran remplit presque toute la vue).
// Esprit de ROOM 1992 (rapprochement de l'appareil, Échap pour revenir d'un cran, format 4:3 respecté,
// effets cathodiques désactivables), mais dans la vraie scène 3D : les trois vues regardent le même écran
// HTML ; rien n'est dupliqué, l'état de Windows et des fenêtres est donc conservé d'une vue à l'autre.
// P001.5.1 : en position assise, regard libre à la souris (souris capturée) et chaise pivotante
// (regard_assis.js). « assis » = regard libre ; « ecran » / « agrandi » = utilisation du Pentium (curseur
// Windows). Le passage de l'un à l'autre est toujours explicite (clic sur l'écran, Échap, bandeau, R).
import * as THREE from 'three';
import { RegardAssis, reculPour, DECALAGE as DECALAGE_CHAISE } from './regard_assis.js';

const DUREE = { assis: 0.9, ecran: 0.6, agrandi: 0.45, debout: 0.8 };
const lisse = t => t * t * (3 - 2 * t);
const ecartAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Poste {
  // dalle (three.js) : { centre, normale, largeur, hauteur } ; chaise : groupe three.js de la chaise
  constructor({ scene, camera, canvas, ecran, machine, dalle, chaise, grille, joueur, zones, rendreVerrou }) {
    Object.assign(this, { scene, camera, canvas, ecran, machine, dalle, chaise, grille, joueur, rendreVerrou });
    this.mode = 'debout'; this.trans = null; this.pose = null; this.cible = null;
    this.chaiseX0 = chaise ? chaise.position.x : 0;
    this.regard = new RegardAssis(chaise);   // P001.5.1 : sépare l'assise pivotante du piétement (en mémoire)
    this.tDeverrou = 0;
    // V001.2 : depuis la chaise, la chaîne hi-fi peut prendre la main (branché par main.js)
    this.autreAction = () => false; this.occupe = () => false;
    this.raycaster = new THREE.Raycaster(); this.raycaster.far = 2.0;
    this.zones = [];
    const invisible = new THREE.MeshBasicMaterial({ visible: false });
    const zone = (geo, pos, action, portee, nom) => {
      const m = new THREE.Mesh(geo, invisible); m.position.copy(pos); m.name = 'Zone · ' + nom;
      m.userData = { action, portee }; m.updateMatrixWorld(true); scene.add(m); this.zones.push(m); return m;
    };
    zone(new THREE.BoxGeometry(0.72, 1.12, 0.62), zones.chaise, 'asseoir', 1.7, 'chaise');
    zone(new THREE.BoxGeometry(0.06, 0.40, 0.44), zones.moniteur, 'asseoir', 1.5, 'moniteur');
    zone(new THREE.SphereGeometry(0.032, 12, 8), zones.alimentation, 'alimentation', 1.25, 'bouton marche de la tour');
    zone(new THREE.SphereGeometry(0.024, 12, 8), zones.interrupteurMoniteur, 'moniteur', 1.25, 'interrupteur du moniteur');

    this.elIndic = document.getElementById('indication');
    this.bandeau = document.getElementById('bandeau-poste');
    this.voile = document.getElementById('voile-agrandi');
    this.reprise = document.getElementById('reprise');
    this._interface();
  }

  get actif() { return this.mode !== 'debout' || !!this.trans; }

  // ------------------------------------------------------------------ visée et actions (debout)
  // Le point visé est le centre de la vue (viseur) ; une zone n'est proposée qu'à portée de main.
  viser() {
    if ((this.mode !== 'debout' && this.mode !== 'assis') || this.trans) { this.cible = null; return; }
    this.raycaster.setFromCamera({ x: 0, y: 0 }, this.camera);
    let action = null;
    if (this.mode === 'debout') {
      const hit = this.raycaster.intersectObjects(this.zones, false).find(h => h.distance <= h.object.userData.portee);
      action = hit ? hit.object.userData.action : null;
    } else {
      // assis, regard libre : l'écran (ou le moniteur), le bouton de la tour, l'interrupteur du moniteur
      const cibles = this.zones.filter(z => z.name !== 'Zone · chaise');
      if (this.ecran.trou.visible) cibles.push(this.ecran.trou);
      const hit = this.raycaster.intersectObjects(cibles, false)[0];
      if (hit) action = hit.object === this.ecran.trou || hit.object.userData.action === 'asseoir' ? 'ecran' : hit.object.userData.action;
    }
    if (action !== this.cible) { this.cible = action; this._indiquer(); }
  }
  _libelle(action) {
    if (action === 'asseoir') return 'S’asseoir au bureau';
    if (action === 'ecran') return 'Utiliser l’écran du Pentium';
    if (action === 'alimentation') return this.machine.allume ? 'Bouton marche : éteindre le Pentium' : 'Bouton marche : allumer le Pentium';
    if (action === 'moniteur') return this.machine.moniteurAllume ? 'Éteindre le moniteur' : 'Allumer le moniteur';
    return '';
  }
  _indiquer() {
    const t = this.cible ? this._libelle(this.cible) : '';
    this.elIndic.hidden = !t;
    if (t) this.elIndic.innerHTML = `<kbd>Clic</kbd> ou <kbd>E</kbd> · ${t}`;
  }
  // clic (souris capturée) ou touche E
  agir() {
    if (!this.cible && this.mode === 'assis' && !this.trans) return this.autreAction();   // V001.2 : chaîne hi-fi
    if (!this.cible || this.trans) return false;
    const a = this.cible;
    if (a === 'asseoir') this.asseoir();
    else if (a === 'ecran') this.utiliserEcran();
    else if (a === 'alimentation') this.machine.appuyerAlimentation();
    else if (a === 'moniteur') this.machine.basculerMoniteur();
    this._indiquer();
    return true;
  }

  // ------------------------------------------------------------------ poses de caméra
  poseAssise() {
    // regard d'une personne assise (≈ 1,17 m), dossier contre le dos, à ≈ 56 cm de la dalle ; légèrement
    // tourné vers la tour pour garder son bouton marche dans le champ
    const c = this.dalle.centre;
    const oeil = new THREE.Vector3(c.x + 0.556, 1.17, c.z);
    return { pos: oeil, yaw: Math.PI / 2 - 0.16, pitch: Math.atan2(c.y - oeil.y, 0.556) + 0.02 };
  }
  poseEcran(remplissage) {
    const d = this.dalle, cam = this.camera;
    const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const dist = Math.max((d.hauteur / 2) / tv / remplissage, (d.largeur / 2) / (tv * cam.aspect) / remplissage);
    return { pos: d.centre.clone().addScaledVector(d.normale, dist), yaw: Math.atan2(d.normale.x, d.normale.z) + 0, pitch: 0 };
  }
  _pose(mode) {
    if (mode === 'assis') return this.poseAssise();
    if (mode === 'ecran') return this.poseEcran(0.70);
    if (mode === 'agrandi') return this.poseEcran(0.965);
    return null;
  }
  _poseActuelle() { return { pos: this.camera.position.clone(), yaw: this.camera.rotation.y, pitch: this.camera.rotation.x }; }

  // rapprochement de la chaise : 1 = contre le bureau (assis), 0 = place d'origine (debout)
  _xChaise(theta, rapprochement) { return this.chaiseX0 - DECALAGE_CHAISE * rapprochement * (1 - reculPour(theta)); }
  _aller(mode, versDebout = null) {
    const de = this._poseActuelle();
    const vers = versDebout || this._pose(mode);
    const thetaDe = this.regard.theta, thetaVers = 0;   // toute transition ramène l'assise face au bureau
    // sens de rotation : celui de la chaise (chemin le plus court vers 0), plus la petite correction de la tête
    let dy = -thetaDe + ecartAngle(vers.yaw - (de.yaw - thetaDe));
    const duree = DUREE[versDebout ? 'debout' : mode] + 0.5 * Math.abs(thetaDe) / Math.PI;
    this.trans = { de, vers: { ...vers, yaw: de.yaw + dy }, t: 0, duree, mode, thetaDe, thetaVers,
                   rapDe: this.mode === 'debout' ? 0 : 1, rapVers: mode === 'debout' ? 0 : 1 };
    this.mode = mode;
    if (mode !== 'assis' && document.pointerLockElement === this.canvas) document.exitPointerLock();
    this._majInterface();
  }

  // ------------------------------------------------------------------ changements de mode
  asseoir() {
    if (this.mode !== 'debout') return;
    this.cible = null; this._indiquer();
    this.canvas.classList.add('poste-actif');
    // P001.5.1 : la souris reste capturée : on s'assoit en regard libre (clic sur l'écran pour l'utiliser)
    const ref = this.poseAssise();
    const axe = this.chaise ? new THREE.Vector3(this.chaiseX0 - DECALAGE_CHAISE, 0, this.chaise.position.z) : ref.pos.clone();
    this.regard.debuter(ref, axe);
    this._aller('assis');
  }
  utiliserEcran() { if ((this.mode === 'assis' || this.mode === 'agrandi') && !this.trans) this._aller('ecran'); }
  // R ou bandeau : revenir face au bureau (pose de référence), en restant en regard libre
  recentrer() { if (this.mode === 'assis' && !this.trans) this._aller('assis'); }
  // regard libre : souris capturée (clic dans la vue, bouton du bandeau)
  regarderAutour() {
    if (this.mode === 'debout' || this.trans) return;
    if (this.mode !== 'assis') this._aller('assis');
    this._quitterFocusPentium();
    this.rendreVerrou();
  }
  _quitterFocusPentium() {
    const a = document.activeElement;
    if (a && a !== document.body && this.ecran.element.contains(a)) a.blur();
  }
  // mouvement de souris capturée : true si consommé ici (assis)
  regarder(dx, dy, sensibilite) {
    if (this.mode === 'debout') return false;
    if (this.mode === 'assis' && !this.trans) this.regard.tourner(dx, dy, sensibilite);
    return true;
  }
  agrandir() { if (this.mode !== 'debout') this._aller(this.mode === 'agrandi' ? 'ecran' : 'agrandi'); }
  seLever() {
    if (this.mode === 'debout') return;
    // place sûre à côté de la chaise, jamais dans le bureau ni dans un meuble
    const J = this.joueur, g = this.grille;
    const candidats = [[0.55, 2.50], [0.50, 2.15], [0.50, 2.85], [0.70, 2.50], [0.35, 1.95], [0.35, 3.05], [0.80, 2.10]];
    // P001.5.1 : on se lève du côté où la chaise est tournée (le plus proche d'un pas devant l'assise),
    // en gardant la direction du regard ; regard vertical ramené dans une plage sûre
    const yb = (this.regard.ref ? this.regard.ref.yaw : Math.PI / 2) + this.regard.theta;
    const cx = this.chaise ? this.chaise.position.x : 0.035, cy = this.chaise ? -this.chaise.position.z : 2.5;
    const vise = [cx - Math.sin(yb) * 0.5, cy + Math.cos(yb) * 0.5];
    const libres = candidats.filter(([x, y]) => !g || g.cercleLibre(x, y, g.rayon));
    // chaise (à peu près) face au bureau : sortie et regard validés depuis P001.1, inchangés
    const tournee = this.mode === 'assis' && Math.abs(this.regard.theta) > THREE.MathUtils.degToRad(60);
    if (tournee) libres.sort((a, b) => Math.hypot(a[0] - vise[0], a[1] - vise[1]) - Math.hypot(b[0] - vise[0], b[1] - vise[1]));
    let p = libres[0] || [J.x, J.y];
    J.x = p[0]; J.y = p[1];
    J.yaw = tournee ? this.camera.rotation.y : Math.PI / 2;
    J.pitch = tournee ? THREE.MathUtils.clamp(this.camera.rotation.x, -0.35, 0.25) : -0.12;
    const yeux = (g ? g.hauteurSol(J.x, J.y) : 0) + this.hauteurDebout();
    J.yeux = yeux;
    this._aller('debout', { pos: new THREE.Vector3(J.x, yeux, -J.y), yaw: J.yaw, pitch: J.pitch });
    this.rendreVerrou();
  }
  retour() {   // Échap : revenir d'un cran
    // P001.3 : en utilisant l'ordinateur, une vidéo en plein écran sur le CRT est quittée d'abord
    if ((this.mode === 'ecran' || this.mode === 'agrandi') && this.machine?.internet?.quitterPleinEcran?.()) return;
    if (this.mode === 'agrandi') this._aller('ecran');
    else if (this.mode === 'ecran') this._aller('assis');   // retour au regard (souris libre : clic dans la vue pour regarder)
    else if (this.mode === 'assis') this.seLever();
  }

  // ------------------------------------------------------------------ par image
  // Renvoie true si la caméra est pilotée ici (assis ou transition).
  mettreAJour(dt) {
    const occupe = this.mode !== 'debout' && this.occupe();
    if (occupe !== !!this._occupe) { this._occupe = occupe; this.canvas.classList.toggle('poste-actif', !occupe); if (occupe && this.cible) { this.cible = null; this._indiquer(); } this._majInterface(); }
    if (occupe) return false;
    if (this.trans) {
      const tr = this.trans; tr.t = Math.min(1, tr.t + dt / tr.duree);
      const k = lisse(tr.t);
      this.camera.position.lerpVectors(tr.de.pos, tr.vers.pos, k);
      this.camera.rotation.set(tr.de.pitch + (tr.vers.pitch - tr.de.pitch) * k, tr.de.yaw + (tr.vers.yaw - tr.de.yaw) * k, 0);
      const theta = tr.thetaDe + (tr.thetaVers - tr.thetaDe) * k;
      this.regard.theta = theta;
      this.regard.poserChaise(theta, this._xChaise(theta, tr.rapDe + (tr.rapVers - tr.rapDe) * k));
      if (tr.t >= 1) {
        this.trans = null;
        if (this.mode === 'debout') { this.canvas.classList.remove('poste-actif'); this.regard.poserChaise(0, this.chaiseX0); }
        if (this.mode === 'assis') this.regard.reprendre(this.camera.rotation.y, this.camera.rotation.x, tr.thetaVers);
        this._majInterface();
      }
      return true;
    }
    if (this.mode === 'debout') return false;
    if (this.mode === 'assis') {
      // regard libre : tête immédiate, chaise qui suit, recul automatique au-delà de 95°
      this.regard.avancer(dt);
      const p = this.regard.pose();
      this.camera.position.copy(p.pos); this.camera.rotation.set(p.pitch, p.yaw, 0);
      this.regard.poserChaise(this.regard.theta, this._xChaise(this.regard.theta, 1));
      const libre = document.pointerLockElement === this.canvas;
      if (libre) this.viser(); else if (this.cible) { this.cible = null; this._indiquer(); }
      if (libre !== this._libre) { this._libre = libre; this._majInterface(); }
      return true;
    }
    // la taille de la fenêtre peut changer : les vues « écran » et « agrandi » se recalent
    const p = this._pose(this.mode);
    this.camera.position.copy(p.pos); this.camera.rotation.set(p.pitch, p.yaw, 0);
    return true;
  }

  // ------------------------------------------------------------------ interface (bandeau sous l'écran)
  _interface() {
    const b = this.bandeau;
    b.querySelector('.bp-ecran').addEventListener('click', () => (this.mode === 'ecran' ? this._aller('assis') : this.utiliserEcran()));
    b.querySelector('.bp-regard').addEventListener('click', () => this.regarderAutour());
    b.querySelector('.bp-centre').addEventListener('click', () => this.recentrer());
    b.querySelector('.bp-agrandir').addEventListener('click', () => this.agrandir());
    b.querySelector('.bp-lever').addEventListener('click', () => this.seLever());
    b.querySelector('.bp-marche').addEventListener('click', () => this.machine.appuyerAlimentation());
    // en position assise, un clic dans la scène (hors de l'écran) peut viser le bouton de la tour ou du moniteur
    window.addEventListener('pointerdown', e => {
      if (this.mode === 'debout' || this.trans || this.occupe()) return;
      if (document.pointerLockElement) return;   // regard libre : le clic est traité au centre de la vue (main.js)
      if (e.target.closest('#ecran-pentium, #bandeau-poste, #accueil, #banc, #panneau-hifi, #bandeau-hifi')) return;
      const r = this.canvas.getBoundingClientRect();
      this.raycaster.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 }, this.camera);
      const hit = this.raycaster.intersectObjects([...this.zones, this.ecran.trou], false).find(h => h.object.userData.action !== 'asseoir');
      if (!hit) { if (this.mode === 'assis' && e.target === this.canvas && e.button === 0) this.regarderAutour(); return; }
      const action = hit.object === this.ecran.trou ? 'ecran' : hit.object.userData.action;
      if (action === 'alimentation') this.machine.appuyerAlimentation();
      else if (action === 'moniteur') this.machine.basculerMoniteur();
      else if (action === 'ecran' && this.mode === 'assis') this.utiliserEcran();
    });
    // assis : un clic sur l'écran rapproche d'abord le regard (on se penche pour lire)
    this.ecran.element.addEventListener('pointerdown', e => {
      if (this.mode === 'assis' && !this.trans) { e.stopPropagation(); e.preventDefault(); this.utiliserEcran(); }
    }, true);
    this.ecran.element.addEventListener('dblclick', e => {
      // double-clic sur le cadre noir autour de l'image : agrandir / revenir (comme la vitre de ROOM 1992)
      if (e.target === this.ecran.element || e.target.classList.contains('ecran-contenu')) this.agrandir();
    });
    window.addEventListener('keydown', e => {
      if (this.mode === 'debout' || this.occupe()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        // regard libre : Échap rend d'abord la souris (le navigateur libère la capture) ; rien d'autre
        if (this.mode === 'assis' && (document.pointerLockElement === this.canvas || performance.now() - this.tDeverrou < 400)) return;
        this.retour();
        return;
      }
      // regard libre : quelques touches de la visite (le clavier n'appartient au Pentium qu'en l'utilisant)
      if (this.mode !== 'assis' || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      const k = e.code;
      if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(k)) this.regard.clavier = (k === 'KeyA' || k === 'ArrowLeft') ? 1 : -1;
      else if (k === 'KeyR' && !e.repeat) this.recentrer();
      else if (k === 'KeyE' && !e.repeat && document.pointerLockElement === this.canvas) this.agir();
      else if (k === 'KeyF' || k === 'KeyP') return;   // mesures et plein écran : main.js
      else if (!['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown', 'Space', 'KeyC', 'ShiftLeft', 'ShiftRight'].includes(k)) return;
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    window.addEventListener('keyup', e => {
      if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(e.code)) this.regard.clavier = 0;
    }, true);
    window.addEventListener('blur', () => (this.regard.clavier = 0));
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) { this._quitterFocusPentium(); }
      else if (this.mode === 'assis') { this.tDeverrou = performance.now(); this.regard.clavier = 0; }
      this._majInterface();
    });
    this.machine.surChangement(() => this._majInterface());
  }
  _majInterface() {
    const assis = this.mode !== 'debout';
    const libre = this.mode === 'assis' && document.pointerLockElement === this.canvas;
    this.bandeau.hidden = !assis || this.occupe();
    this.bandeau.classList.toggle('regard-libre', libre);
    this.bandeau.querySelector('.bp-ecran').textContent = this.mode === 'ecran' ? '👀 Regarder autour' : '🖵 Utiliser l’écran';
    this.bandeau.querySelector('.bp-regard').hidden = this.mode !== 'assis' || libre;
    this.bandeau.querySelector('.bp-centre').hidden = this.mode !== 'assis';
    this.bandeau.querySelector('.bp-aide').innerHTML = libre
      ? '<kbd>Souris</kbd> regarder · <kbd>Clic</kbd> sur l’écran ou la chaîne hi-fi : l’utiliser · <kbd>Q</kbd>/<kbd>D</kbd> tourner la chaise · <kbd>R</kbd> face au bureau · <kbd>Échap</kbd> libérer la souris'
      : this.mode === 'assis' ? '<kbd>Clic</kbd> dans la vue : regarder autour · <kbd>Échap</kbd> se lever'
      : '<kbd>Échap</kbd> revenir d’un cran';
    document.body.classList.toggle('regard-libre', libre && !this.trans);
    this.bandeau.querySelector('.bp-agrandir').textContent = this.mode === 'agrandi' ? '⤡ Vue normale' : '⤢ Agrandir';
    this.bandeau.querySelector('.bp-marche').textContent = this.machine.allume ? '⏻ Bouton marche (éteindre)' : '⏻ Bouton marche (allumer)';
    this.voile.hidden = this.mode !== 'agrandi' || !!this.trans;
    document.body.classList.toggle('mode-poste', assis);
  }
  // après rendu : cadre du voile sombre du mode agrandi
  apresRendu() {
    if (this.mode === 'agrandi' && !this.trans) {
      this.voile.hidden = !this.machine.allume;
      const c = this.ecran.cadre; Object.assign(this.voile.style, { left: c.x + 'px', top: c.y + 'px', width: c.l + 'px', height: c.h + 'px' });
    }
  }
  hauteurDebout() { return 1.65; }
}
