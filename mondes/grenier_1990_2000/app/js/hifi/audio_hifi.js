// ROOM 1990–2000 · P001.4 — Son de la chaîne hi-fi du grenier.
//
// Trois lecteurs HTML <audio> (radio, cassette, platine), tous servis par le serveur local de la visite
// (radio : relais du flux officiel public ; cassette et disque : fichiers du dossier musique/). Chacun passe dans
// le même circuit Web Audio, comme dans un vrai ampli :
//   source → égaliseur graphique 6 bandes → couleur de la bande (AM : bande passante étroite) → volume
//          → canal gauche → enceinte hi-fi gauche (PannerNode)   ·   canal droit → enceinte hi-fi droite
// Bruits d'époque synthétisés (aucun fichier) : souffle entre deux stations, souffle de bande, craquements du
// vinyle, bobinage rapide, déclics des touches. Rien n'est enregistré.
// Le contexte audio est celui des sons du Pentium (même auditeur, qui suit la caméra).
export const BANDES_EQ = [60, 150, 400, 1000, 3000, 10000];

export class AudioHifi {
  constructor(sons, enceintes) {
    this.sons = sons; this.enceintes = enceintes;     // { gauche: Vector3, droite: Vector3 } (three.js)
    this.ctx = null; this.lecteurs = {}; this.effets = true;
  }
  get pret() { return !!this.ctx; }

  // dans un geste de l'utilisateur (clic) : règle d'autoplay des navigateurs
  activer() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return true; }
    this.sons.activer(); const ctx = this.ctx = this.sons.ctx; if (!ctx) return false;
    this.entree = ctx.createGain();
    this.eq = BANDES_EQ.map((f, i) => {
      const b = ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === BANDES_EQ.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f; b.Q.value = 1.1; b.gain.value = 0; return b;
    });
    this.couleurBas = ctx.createBiquadFilter(); this.couleurBas.type = 'highpass'; this.couleurBas.frequency.value = 20;
    this.couleurHaut = ctx.createBiquadFilter(); this.couleurHaut.type = 'lowpass'; this.couleurHaut.frequency.value = 20000;
    this.volume = ctx.createGain(); this.volume.gain.value = 0;
    let n = this.entree; for (const b of this.eq) { n.connect(b); n = b; }
    n.connect(this.couleurBas).connect(this.couleurHaut).connect(this.volume);
    const sep = ctx.createChannelSplitter(2); this.volume.connect(sep);
    const enceinte = p => new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 1.0, rolloffFactor: 1.2,
      maxDistance: 25, positionX: p.x, positionY: p.y, positionZ: p.z });
    this.hpG = enceinte(this.enceintes.gauche); this.hpD = enceinte(this.enceintes.droite);
    sep.connect(this.hpG, 0); sep.connect(this.hpD, 1);
    this.hpG.connect(ctx.destination); this.hpD.connect(ctx.destination);
    // bruits : un tampon de bruit blanc de 2 s en boucle, filtré différemment pour chaque usage
    const nb = ctx.sampleRate * 2, buf = ctx.createBuffer(2, nb, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < nb; i++) d[i] = Math.random() * 2 - 1; }
    this.bruitBlanc = buf;
    const bruit = (type, f, q) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = Math.random();
      const filtre = ctx.createBiquadFilter(); filtre.type = type; filtre.frequency.value = f; if (q) filtre.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0; s.connect(filtre).connect(g).connect(this.entree); s.start(); return { s, filtre, g };
    };
    this.souffleRadio = bruit('bandpass', 2600, 0.5);    // entre deux stations
    this.souffleBande = bruit('highpass', 4500);          // souffle de cassette
    this.bobinage = bruit('bandpass', 900, 2.5);          // avance / retour rapide
    this.grondement = bruit('lowpass', 70);               // moteur et sillon de la platine
    this.surActivation?.();
    return true;
  }

  // lecteur <audio> branché une fois pour toutes dans le circuit (createMediaElementSource)
  lecteur(nom) {
    if (this.lecteurs[nom]) return this.lecteurs[nom];
    const a = new Audio(); a.preload = 'auto'; a.crossOrigin = 'anonymous';
    const g = this.ctx.createGain(); g.gain.value = 0;
    this.ctx.createMediaElementSource(a).connect(g).connect(this.entree);
    return (this.lecteurs[nom] = { a, g });
  }
  niveau(param, v, t = 0.08) { if (this.ctx) param.setTargetAtTime(v, this.ctx.currentTime, t); }

  reglerVolume(v) { if (this.volume) this.niveau(this.volume.gain, v * v * 1.6, 0.05); }   // molette : courbe « audio »
  reglerEq(i, db) { if (this.eq) this.niveau(this.eq[i].gain, db, 0.03); }
  // AM : bande étroite, timbre de poste à ondes moyennes ; FM / cassette / disque : pleine bande
  couleur(type) {
    if (!this.ctx) return;
    const am = type === 'AM', cassette = type === 'cassette';
    this.niveau(this.couleurBas.frequency, am ? 180 : 20, 0.05);
    this.niveau(this.couleurHaut.frequency, am ? 4200 : cassette ? 14000 : 20000, 0.05);
  }

  // déclic mécanique d'une touche (plus grave pour les touches de cassette)
  declic(grave = false, fort = 1) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.bruitBlanc;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = grave ? 1300 : 2900; f.Q.value = 1.4;
    const g = c.createGain(); g.gain.setValueAtTime(0.35 * fort, t); g.gain.exponentialRampToValueAtTime(0.001, t + (grave ? 0.06 : 0.03));
    // les déclics viennent de la façade : même place que le son (deux enceintes, à mi-niveau)
    s.connect(f).connect(g).connect(this.hpG); g.connect(this.hpD);
    s.start(t, Math.random()); s.stop(t + 0.08);
  }
  // craquement isolé du vinyle
  craquement(fort = 1) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + Math.random() * 0.02;
    const s = c.createBufferSource(); s.buffer = this.bruitBlanc;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500 + Math.random() * 3000;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06 * fort, t + 0.0008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.004 + Math.random() * 0.006);
    s.connect(f).connect(g).connect(this.entree); s.start(t, Math.random() * 1.9); s.stop(t + 0.02);
  }
}
