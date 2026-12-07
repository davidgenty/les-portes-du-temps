// ROOM 1990–2000 · P001.1 — Le Pentium 166 virtuel : états d'alimentation et enchaînement des écrans.
//   OFF → POWER_ON → POST → WINDOWS_BOOT → DESKTOP → SHUTDOWN → (bouton) OFF
// Un seul enchaînement à la fois : chaque mise sous tension reçoit un numéro de « session » ; si la
// machine est éteinte entre-temps, l'ancien enchaînement s'arrête de lui-même (pas de double démarrage).
// Toutes ces actions concernent uniquement l'ordinateur virtuel.
import * as THREE from 'three';
import { Bios } from './bios.js';
import { Bureau } from './bureau.js';

const pause = ms => new Promise(r => setTimeout(r, ms));
export const ETATS = ['OFF', 'POWER_ON', 'POST', 'WINDOWS_BOOT', 'DESKTOP', 'SHUTDOWN'];

export class Machine {
  constructor({ ecran, config, sons, scene, voyants, base }) {
    this.ecran = ecran; this.config = config; this.sons = sons; this.base = base;
    this.etat = 'OFF'; this.session = 0; this.dernierAppui = 0; this.moniteurAllume = true;
    this.ecouteurs = [];
    const c = ecran.contenu;
    this.bios = new Bios(c, config, sons);
    this.splash = document.createElement('div'); this.splash.className = 'w95-splash'; this.splash.hidden = true;
    this.splash.innerHTML = `<img src="${base}assets/pentium/windows95_demarrage.webp" alt="" draggable="false"><div class="w95-splash-barre"></div><div class="w95-splash-texte"></div>`;
    this.fin = document.createElement('div'); this.fin.className = 'w95-fin'; this.fin.hidden = true;
    this.fin.innerHTML = '<p>Vous pouvez maintenant éteindre votre ordinateur.</p>';
    c.append(this.splash, this.fin);
    this.bureau = new Bureau(c, { ecran, config, sons, machine: this });
    this._voyants(scene, voyants);
    sons.onDisque = d => this._activiteDisque(d);
    ecran.definirEffets(config.ecran?.effets_crt !== false, config.ecran?.lignes_balayage !== false);
  }

  surChangement(fn) { this.ecouteurs.push(fn); }
  _etat(e) { this.etat = e; this._majVoyants(); for (const fn of this.ecouteurs) fn(e); }
  t(nom) { return (this.config.durees[nom] ?? 1) * (this.config.durees.facteur ?? 1) * 1000; }
  get allume() { return this.etat !== 'OFF'; }

  // ------------------------------------------------------------------ voyants (petits disques lumineux posés sur la façade)
  _voyants(scene, v) {
    const disque = (p, r, couleur) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 16), new THREE.MeshBasicMaterial({ color: couleur, toneMapped: false }));
      m.position.copy(p.position); m.lookAt(p.position.clone().add(p.normale)); m.visible = false; m.name = 'Pentium · voyant';
      m.renderOrder = 4; scene.add(m); return m;
    };
    this.vSysteme = disque(v.systeme, 0.0027, 0x46ff5a);
    this.vDisque = disque(v.disque, 0.0027, 0xffb020);
    this.vMoniteur = disque(v.moniteur, 0.0019, 0x46ff5a);
  }
  _majVoyants() {
    const on = this.etat !== 'OFF';
    this.vSysteme.visible = on;
    this.vMoniteur.visible = this.moniteurAllume;
    // moniteur sans signal (PC éteint) : voyant orangé de veille, comme les moniteurs de l'époque
    this.vMoniteur.material.color.set(on ? 0x46ff5a : 0xffa020);
  }
  _activiteDisque(duree) {
    if (this.etat === 'OFF') return;
    this.vDisque.visible = true;
    clearTimeout(this._tDisque); this._tDisque = setTimeout(() => (this.vDisque.visible = false), duree * 1000);
  }

  // ------------------------------------------------------------------ écran
  _ecran() {
    const montrer = this.moniteurAllume && this.etat !== 'OFF';
    this.ecran.allumer(montrer);
  }
  basculerMoniteur() {
    this.sons.activer(); this.sons.declic();
    this.moniteurAllume = !this.moniteurAllume;
    if (this.moniteurAllume) { this.ecran.element.classList.remove('chauffe'); void this.ecran.element.offsetWidth; this.ecran.element.classList.add('chauffe'); }
    this._ecran(); this._majVoyants();
    for (const fn of this.ecouteurs) fn(this.etat);
  }

  // ------------------------------------------------------------------ bouton marche de la tour
  appuyerAlimentation() {
    const t = performance.now();
    if (t - this.dernierAppui < 800) return;        // clics répétés : ignorés
    this.dernierAppui = t;
    this.sons.activer(); this.sons.declic();
    if (this.etat === 'OFF') this.demarrer();
    else this.eteindre();
  }

  async demarrer() {
    const s = ++this.session;
    const vivant = () => this.session === s && this.etat !== 'OFF';
    this._etat('POWER_ON');
    this.sons.demarrerVentilateur();
    this.sons.precharger('demarrage_windows'); this.sons.precharger('arret_windows');
    this.ecran.element.classList.remove('chauffe'); void this.ecran.element.offsetWidth; this.ecran.element.classList.add('chauffe');
    this._ecran();
    this._etat('POST');
    if (!(await this.bios.executer(vivant))) return;
    this.bios.cacher();
    this._etat('WINDOWS_BOOT');
    await this._ecranWindows(vivant, this.t('ecran_windows95'), '');
    if (!vivant()) return;
    this.splash.hidden = true;
    this.bureau.afficher();
    this.bureau.sablier(1800);
    this.sons.fichier('demarrage_windows');
    this._etat('DESKTOP');
  }

  async _ecranWindows(vivant, duree, texte) {
    this.splash.hidden = false;
    this.splash.querySelector('.w95-splash-texte').textContent = texte;
    this.splash.classList.toggle('arret', !!texte);
    const t0 = performance.now();
    while (performance.now() - t0 < duree) {
      await pause(250); if (!vivant()) return;
      if (Math.random() < 0.35) this.sons.disque(0.8);
    }
  }

  // Démarrer > Arrêter : « Veuillez patienter… » puis « Vous pouvez maintenant éteindre votre ordinateur. »
  async arreterWindows(redemarrer = false) {
    if (this.etat !== 'DESKTOP') return;
    this.internet?.liberer();          // P001.2 : plus de page, de vidéo ni de son dans le navigateur du Pentium
    const s = this.session;
    const vivant = () => this.session === s && this.etat !== 'OFF';
    this._etat('SHUTDOWN');
    this.sons.fichier('arret_windows');
    this.bureau.detruire();
    await this._ecranWindows(vivant, this.t('arret_windows'), 'Veuillez patienter pendant l’arrêt de l’ordinateur.');
    if (!vivant()) return;
    this.splash.hidden = true;
    if (redemarrer) { this.session++; this._etat('POWER_ON'); this._etat('POST'); this._relancer(); return; }
    this.fin.hidden = false;      // attend l'appui sur le bouton de la tour
  }
  async _relancer() {
    const s = this.session; const vivant = () => this.session === s && this.etat !== 'OFF';
    await pause(600); if (!vivant()) return;
    if (!(await this.bios.executer(vivant))) return;
    this.bios.cacher(); this._etat('WINDOWS_BOOT');
    await this._ecranWindows(vivant, this.t('ecran_windows95'), ''); if (!vivant()) return;
    this.splash.hidden = true; this.bureau.afficher(); this.bureau.sablier(1800); this.sons.fichier('demarrage_windows');
    this._etat('DESKTOP');
  }

  // coupure de l'alimentation (bouton de la tour) : tout s'arrête net, comme sur la vraie machine
  eteindre() {
    this.session++;
    this.bios.cacher(); this.splash.hidden = true; this.fin.hidden = true;
    this.bureau.detruire();
    this.internet?.liberer();
    this.sons.arreterVentilateur();
    this.vDisque.visible = false;
    this._etat('OFF');
    this._ecran();
  }
}
