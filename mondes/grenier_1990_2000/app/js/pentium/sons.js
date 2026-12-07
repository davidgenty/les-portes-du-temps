// ROOM 1990–2000 · P001.1 — Sons du Pentium, spatialisés à l'emplacement de la tour.
// Bruits mécaniques synthétisés à la volée (Web Audio, aucun fichier) : déclic de l'interrupteur,
// souffle du ventilateur, têtes du disque dur, bip du haut-parleur interne au POST.
// Les sons de Windows (fichiers facultatifs déclarés dans app/pentium.json, ex. le carillon de démarrage)
// sortent des deux enceintes multimédias du bureau, en stéréo, chacune spatialisée à sa place ;
// s'ils sont absents, la séquence continue en silence.
// Même principe de spatialisation que la télévision de BRUSSELS APARTMENT 3D (P002.6) : un PannerNode
// placé sur l'appareil, l'auditeur suit la caméra ; le son baisse quand on s'éloigne.
export class SonsPentium {
  constructor(config, position, base) {
    this.cfg = config.sons || {}; this.pos = position; this.base = base;
    this.ctx = null; this.volume = this.cfg.volume ?? 0.6; this.ventilo = null; this.fichiers = {};
  }
  // à appeler dans un geste de l'utilisateur (clic sur le bouton marche) : règle d'autoplay des navigateurs
  activer() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    this.general = ctx.createGain(); this.general.gain.value = this.volume;
    this.panner = new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 0.7, rolloffFactor: 1.3, maxDistance: 20,
      positionX: this.pos.x, positionY: this.pos.y, positionZ: this.pos.z });
    this.general.connect(this.panner).connect(ctx.destination);
    // enceintes multimédias : un PannerNode par enceinte (gauche / droite), même volume général
    const hp = this.cfg.haut_parleurs || {};
    const placer = (b, repli) => { const v = b || repli; return new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse',
      refDistance: 0.7, rolloffFactor: 1.3, maxDistance: 20, positionX: v[0], positionY: v[2], positionZ: -v[1] }); };
    const ici = [this.pos.x, -this.pos.z, this.pos.y];
    this.hpG = placer(hp.gauche, ici); this.hpD = placer(hp.droite, ici);
    this.volG = ctx.createGain(); this.volD = ctx.createGain(); this.volG.gain.value = this.volD.gain.value = this.volume;
    this.volG.connect(this.hpG).connect(ctx.destination); this.volD.connect(this.hpD).connect(ctx.destination);
    // bruit brun réutilisé par tous les effets
    const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let dernier = 0; for (let i = 0; i < n; i++) { dernier = (dernier + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = dernier * 3.5; }
    this.bruit = b;
    const blanc = ctx.createBuffer(1, ctx.sampleRate / 10, ctx.sampleRate), w = blanc.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    this.blanc = blanc;
  }
  regler(v) { this.volume = v; if (this.general) { this.general.gain.value = v; this.volG.gain.value = this.volD.gain.value = v; } }

  // l'auditeur suit la caméra (appelé à chaque image, seulement si le son est actif)
  suivre(camera) {
    // P001.4 : aussi quand la chaîne hi-fi est allumée (suiviForce)
    if (!this.ctx || (!this.ventilo && !this.suiviForce)) return;
    const l = this.ctx.listener, p = camera.position, t = this.ctx.currentTime;
    const av = camera.getWorldDirection(this._av || (this._av = camera.position.clone()));
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.05); l.positionY.setTargetAtTime(p.y, t, 0.05); l.positionZ.setTargetAtTime(p.z, t, 0.05);
      l.forwardX.setTargetAtTime(av.x, t, 0.05); l.forwardY.setTargetAtTime(av.y, t, 0.05); l.forwardZ.setTargetAtTime(av.z, t, 0.05);
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(av.x, av.y, av.z, 0, 1, 0); }
  }

  declic() {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.blanc;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 1.2;
    const g = c.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    s.connect(f).connect(g).connect(this.general); s.start(t); s.stop(t + 0.05);
  }

  demarrerVentilateur() {
    if (!this.ctx || this.ventilo) return; const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.bruit; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11, t + 1.6);
    // ronflement du moteur du disque (rotation 5400 tr/min ≈ 90 Hz), très discret, qui monte en régime
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(20, t); o.frequency.exponentialRampToValueAtTime(90, t + 3.5);
    const go = c.createGain(); go.gain.setValueAtTime(0.0001, t); go.gain.exponentialRampToValueAtTime(0.018, t + 3.5);
    s.connect(f).connect(g).connect(this.general); o.connect(go).connect(this.general);
    s.start(t); o.start(t);
    this.ventilo = { s, g, o, go };
  }
  arreterVentilateur() {
    if (!this.ventilo) return; const { s, g, o, go } = this.ventilo, t = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t); go.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    go.gain.setValueAtTime(go.gain.value, t); go.gain.exponentialRampToValueAtTime(0.0001, t + 2.0);
    o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.exponentialRampToValueAtTime(15, t + 2.0);
    s.stop(t + 2.1); o.stop(t + 2.1); this.ventilo = null;
  }

  // têtes de lecture : quelques déplacements brefs et secs
  disque(intensite = 1) {
    if (!this.ctx || !this.ventilo) return; const c = this.ctx;
    const n = 1 + Math.floor(Math.random() * 4 * intensite);
    let t = c.currentTime;
    for (let i = 0; i < n; i++) {
      t += 0.03 + Math.random() * 0.09;
      const s = c.createBufferSource(); s.buffer = this.blanc;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500 + Math.random() * 1800; f.Q.value = 3;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * intensite, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      s.connect(f).connect(g).connect(this.general); s.start(t, Math.random() * 0.05); s.stop(t + 0.03);
    }
    this.onDisque?.(n * 0.06 + 0.05);
  }

  // bip unique du haut-parleur interne : POST réussi
  bip() {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 940;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + 0.005);
    g.gain.setValueAtTime(0.05, t + 0.16); g.gain.linearRampToValueAtTime(0.0001, t + 0.17);
    o.connect(g).connect(this.general); o.start(t); o.stop(t + 0.2);
  }

  // fichier facultatif (carillon de Windows 95) : joué s'il existe, sinon rien
  // chargement (une seule fois par fichier) : lancé dès la mise sous tension pour que le son soit prêt à temps
  precharger(cle) {
    if (!this.ctx || !this.cfg[cle]) return Promise.resolve(null);
    if (!(cle in this.fichiers))
      this.fichiers[cle] = fetch(this.base + this.cfg[cle], { cache: 'no-cache' })
        .then(r => r.ok ? r.arrayBuffer().then(a => this.ctx.decodeAudioData(a)) : null).catch(() => null);
    return this.fichiers[cle];
  }
  async fichier(cle) {
    if (!this.ctx || !this.cfg[cle]) return false;
    try {
      const b = await this.precharger(cle); if (!b) return false;
      // mono : le même signal dans les deux enceintes (à mi-niveau) ; stéréo : canal gauche / canal droit
      const c = this.ctx, s = c.createBufferSource(); s.buffer = b;
      if (b.numberOfChannels >= 2) {
        const sep = c.createChannelSplitter(2); s.connect(sep);
        sep.connect(this.volG, 0); sep.connect(this.volD, 1);
      } else {
        const m = c.createGain(); m.gain.value = 0.6; s.connect(m); m.connect(this.volG); m.connect(this.volD);
      }
      s.start();
      return true;
    } catch (e) { return false; }
  }

  toutArreter() { this.arreterVentilateur(); }
}
