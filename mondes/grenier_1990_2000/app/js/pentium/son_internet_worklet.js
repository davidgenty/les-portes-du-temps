// ROOM 1990–2000 · P001.3 — Lecteur du son du navigateur (AudioWorklet, fil audio de la visite).
// Les blocs stéréo entrelacés reçus du moteur sont rangés dans un tampon circulaire et joués en continu.
// - démarrage (ou reprise après un silence) : on attend « cible » ms de son avant de jouer, pour absorber les
//   irrégularités du canal local ;
// - si le tampon dépasse « maximum » ms (retard qui s'accumulerait), on saute directement à « cible » ms :
//   le son ne prend jamais de retard durable sur l'image ;
// - au-dessus de « cible » + 15 ms (après un à-coup du canal) : lecture 0,5 % plus rapide, interpolée, jusqu'au
//   retour à la cible (écart de hauteur < 9 centièmes de demi-ton, inaudible ; aucune coupure) ;
// - tampon vide : silence (pause de la vidéo, page muette) ; aucun ancien bloc n'est rejoué.
class SonInternet extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    this.taille = sampleRate * 2;                       // 2 s de son stéréo (entrelacé : × 2 valeurs)
    this.tampon = new Float32Array(this.taille * 2);
    this.ecriture = 0; this.lecture = 0; this.dispo = 0; // en trames
    this.cible = Math.round(sampleRate * (o.cible_ms ?? 45) / 1000);
    this.maximum = Math.round(sampleRate * (o.maximum_ms ?? 150) / 1000);
    this.joue = false; this.frac = 0; this.moyen = 0;
    this.marge = Math.round(sampleRate * 0.015);
    this.stats = { sousCharges: 0, sauts: 0, trames: 0, rempliMoyen: 0, n: 0 };
    this.port.onmessage = e => {
      const d = e.data;
      if (d === 'vider') { this.dispo = 0; this.lecture = this.ecriture; this.joue = false; return; }
      this.ecrire(d);
    };
    this.prochainRapport = currentTime + 1;
  }
  ecrire(f) {                                           // f : Float32Array entrelacé G, D, G, D…
    const n = f.length >> 1, t = this.tampon, T = this.taille;
    for (let i = 0; i < n; i++) { const k = ((this.ecriture + i) % T) * 2; t[k] = f[2 * i]; t[k + 1] = f[2 * i + 1]; }
    let muet = true; for (let i = 0; i < f.length; i++) if (f[i] !== 0) { muet = false; break; }
    this.dernierMuet = muet; this.ecriture = (this.ecriture + n) % T; this.dispo = Math.min(T, this.dispo + n); this.stats.trames += n;
    if (this.dispo > this.maximum) {                    // retard accumulé : on rattrape
      const saut = this.dispo - this.cible; this.lecture = (this.lecture + saut) % T; this.dispo -= saut; this.stats.sauts++;
    }
  }
  process(_, sorties) {
    const g = sorties[0][0], d = sorties[0][1] || sorties[0][0], n = g.length, t = this.tampon, T = this.taille;
    if (!this.joue && this.dispo >= this.cible) {
      // reprise après un silence : si une rafale a apporté plus que la réserve prévue, on part directement à la
      // réserve cible (le surplus le plus ancien n'a pas encore été joué : aucune coupure audible, retard évité)
      this.stats.depart = Math.max(this.stats.depart || 0, this.dispo / sampleRate * 1000);
      if (this.dispo > this.cible + this.marge) { const saut = this.dispo - this.cible; this.lecture = (this.lecture + saut) % T; this.dispo -= saut; this.stats.rognes = (this.stats.rognes || 0) + 1; }
      this.joue = true; this.moyen = this.dispo;
    }
    if (this.joue && this.dispo < n + 2) {
      // dernier bloc reçu muet : fin normale du son (le moteur cesse d'envoyer le silence) ; sinon vraie sous-charge
      this.joue = false; this.frac = 0;
      if (!this.dernierMuet) this.stats.sousCharges++; else this.stats.fins = (this.stats.fins || 0) + 1;
    }
    if (this.joue) {
      this.moyen += (this.dispo - this.moyen) * 0.02;    // réserve lissée (~150 ms)
      const vitesse = this.moyen > this.cible + this.marge ? 1.005 : 1;
      if (vitesse === 1 && this.frac === 0) {
        for (let i = 0; i < n; i++) { const k = ((this.lecture + i) % T) * 2; g[i] = t[k]; d[i] = t[k + 1]; }
        this.lecture = (this.lecture + n) % T; this.dispo -= n;
      } else {
        let p = this.frac;
        for (let i = 0; i < n; i++, p += vitesse) {
          const e = Math.floor(p), a = p - e, k0 = ((this.lecture + e) % T) * 2, k1 = ((this.lecture + e + 1) % T) * 2;
          g[i] = t[k0] + (t[k1] - t[k0]) * a; d[i] = t[k0 + 1] + (t[k1 + 1] - t[k0 + 1]) * a;
        }
        const avance = Math.floor(p); this.frac = p - avance;
        if (vitesse === 1 && this.frac < 1e-6) this.frac = 0;
        this.lecture = (this.lecture + avance) % T; this.dispo -= avance;
      }
    } else { g.fill(0); d.fill(0); this.moyen = 0; }
    this.stats.rempliMoyen += this.dispo; this.stats.n++;
    if (currentTime >= this.prochainRapport) {
      const s = this.stats;
      this.port.postMessage({ rempli_ms: s.n ? s.rempliMoyen / s.n / sampleRate * 1000 : 0, sousCharges: s.sousCharges, sauts: s.sauts, trames: s.trames, joue: this.joue, depart_ms: s.depart || 0, rognes: s.rognes || 0, fins: s.fins || 0 });
      this.stats = { sousCharges: 0, sauts: 0, trames: 0, rempliMoyen: 0, n: 0 }; this.prochainRapport = currentTime + 1;
    }
    return true;
  }
}
registerProcessor('son-internet', SonInternet);
