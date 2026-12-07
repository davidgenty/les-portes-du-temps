// ROOM 1990–2000 · P001.3 — Le son d'Internet sort des deux enceintes multimédias du bureau.
// Le moteur capte le son du seul navigateur du Pentium (capture « par processus » de Windows) et l'envoie en
// blocs PCM stéréo ; ici, un AudioWorklet le rejoue et le canal gauche part dans l'enceinte gauche, le droit dans
// l'enceinte droite : exactement les deux sources 3D (PannerNode) et le volume du son de démarrage de Windows 95
// (sons.js). L'auditeur suit la caméra : distance, gauche/droite et orientation sont ceux de la scène.
// Pendant ce temps la sortie directe de Windows du navigateur est en sourdine (pas de double son).
// Si quoi que ce soit échoue, on revient au son direct de P001.2 (volume selon la distance).
export class SonInternet {
  constructor(sons, cfg = {}) {
    this.sons = sons; this.cfg = cfg; this.noeud = null; this.pret = null; this.stats = {}; this.erreur = '';
  }
  // prépare la chaîne audio (une seule fois) : worklet → séparation G/D → enceintes du bureau
  preparer() {
    if (this.pret) return this.pret;
    this.pret = (async () => {
      const c = this.sons.ctx; if (!c || !c.audioWorklet) throw new Error('Web Audio indisponible');
      if (!this.sons.volG) throw new Error('enceintes du bureau absentes');
      await c.audioWorklet.addModule(new URL('./son_internet_worklet.js', import.meta.url));
      this.noeud = new AudioWorkletNode(c, 'son-internet', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
        processorOptions: { cible_ms: this.cfg.son_tampon_ms ?? 45, maximum_ms: this.cfg.son_tampon_max_ms ?? 150 } });
      this.noeud.port.onmessage = e => { this.stats = e.data; };
      const sep = c.createChannelSplitter(2); this.noeud.connect(sep);
      sep.connect(this.sons.volG, 0); sep.connect(this.sons.volD, 1);
      return true;
    })().catch(e => { this.erreur = e.message; this.pret = null; return false; });
    return this.pret;
  }
  // bloc reçu du moteur : 1 octet de type puis float32 stéréo entrelacé
  bloc(tampon) {
    if (!this.noeud) return;
    const f = new Float32Array(tampon.slice(1));
    this.noeud.port.postMessage(f, [f.buffer]);
  }
  vider() { this.noeud?.port.postMessage('vider'); }
  // retard du son côté visite (tampon + sortie audio), en ms
  latence() {
    const c = this.sons.ctx; if (!c) return 0;
    return (this.stats.rempli_ms || 0) + ((c.outputLatency || 0) + (c.baseLatency || 0)) * 1000;
  }
}
