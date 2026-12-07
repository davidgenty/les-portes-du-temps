// ROOM 1990–2000 · P001.2 — Internet du Pentium : cycle de vie du moteur moderne et politique d'économie.
// Un seul moteur (MoteurInternet) pour toute la visite : fermer Internet Explorer, éteindre le PC ou se
// lever ne le détruit pas ; la session (cookies, connexions) est conservée dans son profil dédié.
//  - cadence d'image selon la situation : utilisation directe (écran, agrandi) > assis > debout et proche
//    > hors de vue / moniteur éteint / fenêtre réduite (capture arrêtée) ;
//  - finesse de l'image (échelle) selon la taille réelle de l'écran du Pentium à l'écran du PC ;
//  - volume du son du navigateur = réglage de la visite × éloignement des enceintes du bureau.
// Désactivable : "moteur_moderne": false dans app/pentium.json (retour à l'iframe de P001.1).
import { MoteurInternet } from './moteur.js';
import { SonInternet } from './son_internet.js';

export class InternetPentium {
  constructor(config) {
    this.cfg = config.navigateur || {};
    this.active = this.cfg.moteur_moderne !== false;
    this.moteur = null; this.navigateur = null; this.indisponible = '';
    // P001.3 : son d'Internet par les enceintes 3D du bureau ("son_spatialise": false → son direct de Windows)
    this.spatial = this.cfg.son_spatialise !== false; this.son = null; this.modeSon = 'direct'; this.sonEchec = ''; this.etatAudio = null;
    this.sons = null;   // sons du Pentium (contexte audio, enceintes du bureau), fourni par la visite
  }

  // moteur prêt (connecté) ou null ; le premier appel démarre le moteur (quelques secondes)
  async obtenir() {
    if (!this.active) { this.indisponible = 'moteur moderne désactivé (pentium.json)'; return null; }
    if (!this.moteur) {
      this.moteur = new MoteurInternet();
      this.moteur.qualite = this.cfg.qualite_image ?? 72;
      this.moteur.on('indisponible', r => { this.indisponible = r || 'moteur indisponible'; });
      this.moteur.on('son', b => this.son?.bloc(b));
      this.moteur.on('audio_etat', m => this._etatAudio(m));
      this.moteur.on('connecte', () => { this.modeSon = 'direct'; });
      // tous les événements du moteur vont à la fenêtre Internet Explorer ouverte
      for (const t of ['etat', 'chargement', 'termine', 'bloque', 'certificat', 'telechargement', 'permission', 'dialogue', 'nouvelle_fenetre', 'panne', 'ferme', 'donnees_effacees', 'liste'])
        this.moteur.on(t, m => this.navigateur?.surMoteur(t, m));
    }
    return (await this.moteur.connecter()) ? this.moteur : null;
  }

  // Internet Explorer fermé, Windows arrêté ou PC éteint : page vide (plus de vidéo ni de son), capture arrêtée
  liberer(nav) {
    if (nav && this.navigateur !== nav) return;
    this.navigateur = null;
    if (this.moteur?.pret) { this.moteur.cadence(0); this.moteur.vider(); }
    this._sonDirect();
  }

  // ------------------------------------------------------------------ son spatialisé (P001.3)
  async _activerSon() {
    this._activation = true;
    try {
      this.son ||= new SonInternet(this.sons, this.cfg);
      if (!(await this.son.preparer())) { this._echecSon(this.son.erreur || 'lecteur audio indisponible'); return; }
      if (this.moteur?.audio(true, this.sons.ctx.sampleRate, true, this.cfg?.son_attenuation_native_db ?? 80)) { this.modeSon = 'spatial'; this.etatAudio = null; }
    } finally { this._activation = false; }
  }
  _sonDirect() {
    if (this.modeSon === 'spatial') this.moteur?.audio(false);
    this.modeSon = 'direct'; this.son?.vider();
  }
  _echecSon(raison) {
    this.sonEchec = raison; this._sonDirect();
    this.navigateur?.noteSon?.(`son direct de Windows (enceintes 3D indisponibles : ${raison})`);
  }
  _etatAudio(m) {
    this.etatAudio = m;
    if (!m.actif && m.erreur) this._echecSon(m.erreur);
  }

  // Échap pendant une vidéo en plein écran sur le CRT : la vidéo quitte le plein écran (true = Échap consommé)
  quitterPleinEcran() { return !!this.navigateur?.quitterPleinEcran?.(); }

  // appelé par la boucle de la visite quelques fois par seconde
  regler({ mode, allume, moniteur, distance, visible, echelleEcran, volume }) {
    const m = this.moteur; if (!m?.pret) return;
    const nav = this.navigateur, ouvert = nav && !nav.f.reduite && allume;
    let ips = 0;
    if (ouvert && moniteur && visible) {
      if (mode === 'ecran' || mode === 'agrandi') ips = this.cfg.ips_utilisation ?? 30;
      else if (mode === 'assis') ips = this.cfg.ips_assis ?? 15;
      else if (distance < (this.cfg.distance_vue ?? 4.5)) ips = this.cfg.ips_debout ?? 6;
    }
    m.cadence(ips);
    // son : par les enceintes 3D dès qu'Internet Explorer est ouvert sur un PC allumé ; sinon son direct (coupé)
    const veut = this.spatial && !this.sonEchec && nav && allume && this.sons?.ctx;
    if (veut && this.modeSon !== 'spatial' && !this._activation) this._activerSon();
    else if (!veut && this.modeSon === 'spatial') this._sonDirect();
    if (nav) {
      // finesse : 1 pixel d'image par pixel réel affiché (par paliers de 0,25, entre 1 et 2)
      const e = (mode === 'ecran' || mode === 'agrandi') ? Math.min(2, Math.max(1, Math.round(echelleEcran * 4) / 4)) : 1;
      nav.echelle = e; nav.redimensionner?.();
    }
    // son : même loi d'éloignement que les enceintes du bureau (distance de référence 0,7 m)
    const ref = 0.7, att = ref / (ref + 1.3 * Math.max(0, distance - ref));
    m.volume(ouvert ? volume * Math.min(1, att) : 0);
  }
}
