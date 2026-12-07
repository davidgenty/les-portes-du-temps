// P002.4 — Lecteur musical de la visite (HTML5 <audio> natif, interface HTML/CSS indépendante du rendu 3D).
//
// - Liste de lecture extensible : assets/audio/playlist.json (fichiers lus tels quels, jamais recompressés).
// - Démarrage seulement après une interaction explicite (clic « Commencer la visite », bouton lecture, touche M).
// - Le fichier est chargé une fois en mémoire (Blob) : le déplacement dans la chanson fonctionne avec
//   n'importe quel serveur local, même sans prise en charge des requêtes partielles.
// - La progression se met à jour sur l'événement « timeupdate » (≈ 4 fois par seconde) : aucun calcul
//   par image, aucune animation permanente, rien n'est dessiné par la carte graphique en dehors des fondus CSS.
// - Changement de qualité avec rechargement de la page : position et état sauvegardés, reprise au même endroit.

const DOSSIER = 'assets/audio/';
const CLE_PREFS = 'visite.musique.prefs';
const CLE_REPRISE = 'visite.musique.reprise';
const DELAI_SOMMEIL = 4000;   // ms d'inactivité avant que l'interface ne s'efface (la musique continue)

const SVG = {
  lecture: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>',
  prec: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM19 5.5v13L9.5 12z"/></svg>',
  suiv: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM5 5.5v13L14.5 12z"/></svg>',
  boucle: '<svg viewBox="0 0 24 24"><path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z"/></svg>',
  volume: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>',
  reduire: '<svg viewBox="0 0 24 24"><path d="M5 11h14v2H5z"/></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M12 3v10.3A4 4 0 1 0 14 17V7h4V3z"/></svg>',
};

const fmt = s => (!isFinite(s) || s < 0) ? '0:00' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class LecteurMusical {
  constructor() {
    this.prefs = { active: true, visible: true, reduit: false, volume: 70, repetition: 'tout' };
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem(CLE_PREFS) || '{}')); } catch (e) {}
    this.morceaux = [];
    this.index = 0;
    this.urls = new Map();            // fichier → URL Blob
    this.enVisite = false;            // souris capturée (déplacement en cours)
    this.attenteInteraction = false;  // lecture demandée mais refusée par le navigateur : on attend un clic / une touche
    this.audio = new Audio();
    // V001.6 : sur téléphone ou tablette (commandes au doigt), le morceau n'est téléchargé qu'au moment de l'écouter,
    // pour laisser toute la connexion à la maquette pendant le chargement
    this.audio.preload = document.documentElement.classList.contains('tactile') ? 'none' : 'auto';
    this.construireInterface();
    this.brancherMenu();
    this.appliquerVolume();
    this.audio.addEventListener('timeupdate', () => this.majProgression());
    this.audio.addEventListener('loadedmetadata', () => this.majProgression());
    this.audio.addEventListener('play', () => this.majEtat());
    this.audio.addEventListener('pause', () => this.majEtat());
    this.audio.addEventListener('ended', () => this.finDeMorceau());
    this.audio.addEventListener('error', () => this.message('Lecture impossible : ' + (this.morceau()?.fichier || 'fichier absent')));
    this.pret = this.chargerListe();
    // Une interaction quelconque débloque une reprise refusée (après rechargement de la page notamment).
    const debloquer = e => { if (this.attenteInteraction && this.prefs.active && e.code !== 'KeyM') this.jouer(); };
    window.addEventListener('pointerdown', debloquer, true);
    window.addEventListener('keydown', debloquer, true);
    window.addEventListener('pagehide', () => this.sauverReprise());
  }

  // ---------------------------------------------------------------- liste de lecture
  async chargerListe() {
    let liste = [];
    try {
      const rep = await fetch(DOSSIER + 'playlist.json', { cache: 'no-cache' });
      liste = (await rep.json()).morceaux || [];
    } catch (e) { console.warn('[musique] playlist.json illisible', e); }
    // On ne garde que les morceaux dont le fichier existe vraiment (aucun fichier n'est inventé).
    const verifies = await Promise.all(liste.map(async m => {
      const url = DOSSIER + encodeURIComponent(m.fichier);
      try { const r = await fetch(url, { method: 'HEAD', cache: 'no-cache' }); if (r.ok) return m; } catch (e) {}
      // Serveur de secours PowerShell : il ne répond qu'aux GET. On lit seulement les en-têtes puis on coupe.
      try {
        const ctl = new AbortController(), r = await fetch(url, { cache: 'no-cache', signal: ctl.signal });
        ctl.abort(); return r.ok ? m : null;
      } catch (e) { return null; }
    }));
    this.morceaux = verifies.filter(Boolean);
    console.info('[musique] morceaux disponibles :', this.morceaux.map(m => m.titre));
    if (!this.morceaux.length) { this.message('Aucune musique trouvée dans assets/audio/'); return; }
    let reprise = null;
    try { reprise = JSON.parse(sessionStorage.getItem(CLE_REPRISE) || 'null'); } catch (e) {}
    sessionStorage.removeItem(CLE_REPRISE);
    if (reprise && reprise.index < this.morceaux.length) this.index = reprise.index;
    await this.preparer(this.index, reprise ? reprise.temps : 0);
    this.el.classList.toggle('plusieurs', this.morceaux.length > 1);
    if (reprise) this.dejaLance = true;
    if (reprise && reprise.enLecture && this.prefs.active) this.jouer();   // reprise après rechargement
  }

  morceau() { return this.morceaux[this.index]; }

  async urlDe(m) {
    if (this.urls.has(m.fichier)) return this.urls.get(m.fichier);
    const brut = DOSSIER + encodeURIComponent(m.fichier);
    let url = brut;
    try { const r = await fetch(brut); if (r.ok) url = URL.createObjectURL(await r.blob()); } catch (e) {}
    this.urls.set(m.fichier, url);
    return url;
  }

  async preparer(i, temps = 0) {
    this.index = (i + this.morceaux.length) % this.morceaux.length;
    const m = this.morceau();
    this.el.querySelector('.mus-titre').textContent = m.titre;
    this.el.querySelector('.mus-artiste').textContent = m.artiste || '';
    this.el.querySelector('.mus-icone').title = `${m.titre} — ${m.artiste || ''}`;
    const url = await this.urlDe(m);
    if (this.audio.src !== url) this.audio.src = url;
    this.appliquerBoucle();
    if (temps > 0) {
      const poser = () => { try { this.audio.currentTime = temps; } catch (e) {} };
      if (this.audio.readyState >= 1) poser(); else this.audio.addEventListener('loadedmetadata', poser, { once: true });
    }
    this.majProgression();
  }

  // ---------------------------------------------------------------- lecture
  async jouer() {
    await this.pret;
    if (!this.morceaux.length) return;
    try {
      await this.audio.play();
      this.attenteInteraction = false;
    } catch (e) {
      // Restriction de lecture automatique : on reprendra au prochain clic ou à la prochaine touche.
      this.attenteInteraction = true;
      this.message('Cliquer ou appuyer sur une touche pour reprendre la musique');
    }
  }
  pause() { this.attenteInteraction = false; this.audio.pause(); }
  basculer() { if (this.audio.paused) { this.activer(true); this.jouer(); } else this.pause(); this.reveiller(); }

  // Appelé par le clic « Commencer la visite » : démarre si la bande originale est activée.
  // Seulement la première fois : une pause choisie par le propriétaire est ensuite respectée.
  premiereInteraction() {
    if (this.dejaLance) return;
    this.dejaLance = true;
    if (this.prefs.active && this.audio.paused) this.jouer();
  }

  activer(oui) {
    this.prefs.active = !!oui; this.sauverPrefs();
    const c = document.getElementById('mus-active'); if (c) c.checked = this.prefs.active;
    if (!oui) this.pause();
  }

  finDeMorceau() {
    const n = this.morceaux.length, mode = this.prefs.repetition;
    if (mode === 'aucun' && this.index === n - 1) { this.majEtat(); return; }
    this.preparer(this.index + 1).then(() => this.jouer());
  }
  appliquerBoucle() {
    // Une seule chanson (ou « répéter ce morceau ») : boucle native, sans coupure.
    const mode = this.prefs.repetition;
    this.audio.loop = mode === 'un' || (mode === 'tout' && this.morceaux.length <= 1);
  }
  changerRepetition() {
    const ordre = this.morceaux.length > 1 ? ['tout', 'un', 'aucun'] : ['tout', 'aucun'];
    const i = ordre.indexOf(this.prefs.repetition);
    this.prefs.repetition = ordre[(i + 1) % ordre.length];
    this.sauverPrefs(); this.appliquerBoucle(); this.majEtat();
  }

  appliquerVolume() {
    const v = Math.max(0, Math.min(100, this.prefs.volume)) / 100;
    this.audio.volume = v * v * (this.facteur ?? 1);   // courbe perceptive ; facteur = atténuation demandée par la télévision (P002.6)
    for (const r of [this.el.querySelector('.mus-volume'), document.getElementById('mus-volume')]) if (r) r.value = this.prefs.volume;
  }
  reglerVolume(v) { this.prefs.volume = +v; this.appliquerVolume(); this.sauverPrefs(); }

  // ---------------------------------------------------------------- P002.6 : coordination avec la télévision
  // Fondus doux (≈ 0,8 s) : aucune variation brutale de volume. Le volume réglé par le propriétaire n'est jamais modifié.
  fondu(cible, ms, fin) {
    clearInterval(this.tFondu);
    const depart = this.facteur ?? 1, t0 = performance.now();
    this.tFondu = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      this.facteur = depart + (cible - depart) * k * k * (3 - 2 * k);
      this.appliquerVolume();
      if (k >= 1) { clearInterval(this.tFondu); if (fin) fin(); }
    }, 30);
  }
  pauseEnFondu() { this.fondu(0, 800, () => { this.pause(); this.facteur = 1; this.appliquerVolume(); }); }
  reprendreEnFondu() { this.facteur = 0; this.appliquerVolume(); this.jouer(); this.fondu(1, 1200); }
  attenuer(f) { this.fondu(f, 900); }

  // ---------------------------------------------------------------- interface
  construireInterface() {
    const el = document.createElement('div');
    el.id = 'lecteur-musique';
    el.innerHTML = `
      <button class="mus-icone" title="Ouvrir le lecteur">${SVG.note}</button>
      <div class="mus-panneau">
        <div class="mus-entete">
          <div class="mus-infos"><div class="mus-titre">…</div><div class="mus-artiste"></div></div>
          <button class="mus-reduire" title="Réduire le lecteur">${SVG.reduire}</button>
        </div>
        <div class="mus-temps"><span class="mus-ecoule">0:00</span>
          <input type="range" class="mus-progression" min="0" max="1" step="0.1" value="0" aria-label="Position dans la chanson">
          <span class="mus-duree">0:00</span></div>
        <div class="mus-commandes">
          <button class="mus-prec" title="Morceau précédent">${SVG.prec}</button>
          <button class="mus-lecture" title="Lecture / pause (M)">${SVG.lecture}</button>
          <button class="mus-suiv" title="Morceau suivant">${SVG.suiv}</button>
          <button class="mus-boucle" title="Répétition">${SVG.boucle}<span class="mus-un">1</span></button>
          <span class="mus-vol">${SVG.volume}<input type="range" class="mus-volume" min="0" max="100" step="1" aria-label="Volume"></span>
        </div>
        <div class="mus-message"></div>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    const $ = s => el.querySelector(s);
    $('.mus-lecture').addEventListener('click', () => this.basculer());
    $('.mus-prec').addEventListener('click', () => this.sauter(-1));
    $('.mus-suiv').addEventListener('click', () => this.sauter(1));
    $('.mus-boucle').addEventListener('click', () => this.changerRepetition());
    $('.mus-reduire').addEventListener('click', () => this.reduire(true));
    $('.mus-icone').addEventListener('click', () => this.reduire(false));
    const prog = $('.mus-progression');
    prog.addEventListener('input', () => { this.glisse = true; $('.mus-ecoule').textContent = fmt(+prog.value); });
    prog.addEventListener('change', () => { this.audio.currentTime = +prog.value; this.glisse = false; });
    $('.mus-volume').addEventListener('input', e => this.reglerVolume(e.target.value));
    // Toute interaction avec le lecteur le garde visible ; elle ne doit jamais atteindre la scène.
    for (const ev of ['pointerdown', 'click', 'wheel']) el.addEventListener(ev, e => e.stopPropagation());
    el.addEventListener('pointerenter', () => { this.survol = true; this.reveiller(); });
    el.addEventListener('pointerleave', () => { this.survol = false; this.reveiller(); });
    // Menu ouvert : un mouvement de souris fait réapparaître le lecteur.
    document.addEventListener('mousemove', () => { if (!this.enVisite) this.reveiller(); });
    this.majAffichage();
    this.majEtat();
    this.reveiller();
  }

  brancherMenu() {
    const cActive = document.getElementById('mus-active'), cVisible = document.getElementById('mus-lecteur'), rVol = document.getElementById('mus-volume');
    if (cActive) { cActive.checked = this.prefs.active; cActive.addEventListener('change', () => { this.activer(cActive.checked); if (cActive.checked) this.jouer(); }); }
    if (cVisible) { cVisible.checked = this.prefs.visible; cVisible.addEventListener('change', () => { this.prefs.visible = cVisible.checked; this.sauverPrefs(); this.majAffichage(); this.reveiller(); }); }
    if (rVol) rVol.addEventListener('input', () => this.reglerVolume(rVol.value));
  }

  async sauter(d) {
    if (this.morceaux.length < 2) return;
    const enLecture = !this.audio.paused;
    await this.preparer(this.index + d);
    if (enLecture) this.jouer();
  }

  reduire(oui) { this.prefs.reduit = oui; this.sauverPrefs(); this.majAffichage(); this.reveiller(); }

  majAffichage() {
    this.el.hidden = !this.prefs.visible;
    this.el.classList.toggle('reduit', this.prefs.reduit);
  }

  majEtat() {
    const lecture = !this.audio.paused;
    const b = this.el.querySelector('.mus-lecture');
    b.innerHTML = lecture ? SVG.pause : SVG.lecture;
    b.title = (lecture ? 'Pause' : 'Lecture') + ' (M)';
    this.el.classList.toggle('en-lecture', lecture);
    const mode = this.prefs.repetition, bb = this.el.querySelector('.mus-boucle');
    bb.classList.toggle('actif', mode !== 'aucun');
    bb.classList.toggle('un', mode === 'un');
    bb.title = { tout: this.morceaux.length > 1 ? 'Répéter la liste' : 'Lecture en boucle : activée', un: 'Répéter ce morceau', aucun: 'Lecture en boucle : désactivée' }[mode];
  }

  majProgression() {
    const d = this.audio.duration, t = this.audio.currentTime, $ = s => this.el.querySelector(s);
    const prog = $('.mus-progression');
    if (isFinite(d)) { prog.max = d; $('.mus-duree').textContent = fmt(d); }
    if (!this.glisse) { prog.value = t; $('.mus-ecoule').textContent = fmt(t); }
    prog.style.setProperty('--p', isFinite(d) && d > 0 ? (t / d * 100).toFixed(2) + '%' : '0%');
  }

  message(txt) {
    const m = this.el.querySelector('.mus-message');
    m.textContent = txt; this.reveiller(6000);
    clearTimeout(this.tMessage); this.tMessage = setTimeout(() => (m.textContent = ''), 6000);
  }

  // Disparition automatique après quelques secondes d'inactivité (la musique continue).
  reveiller(delai = DELAI_SOMMEIL) {
    this.el.classList.remove('endormi');
    clearTimeout(this.tSommeil);
    this.tSommeil = setTimeout(() => { if (!this.survol) this.el.classList.add('endormi'); }, delai);
  }

  // Souris capturée (visite) ou libérée (menu Échap).
  modeVisite(v) {
    this.enVisite = v;
    if (v && this.el.contains(document.activeElement)) document.activeElement.blur();   // Espace / flèches restent à la visite
    this.el.classList.toggle('en-visite', v);
    this.reveiller(v ? 2500 : DELAI_SOMMEIL);
  }

  // ---------------------------------------------------------------- mémorisation
  sauverPrefs() { localStorage.setItem(CLE_PREFS, JSON.stringify(this.prefs)); }
  sauverReprise() {
    if (!this.morceaux.length) return;
    sessionStorage.setItem(CLE_REPRISE, JSON.stringify({
      index: this.index, temps: this.audio.currentTime || 0, enLecture: !this.audio.paused || this.attenteInteraction }));
  }
}
