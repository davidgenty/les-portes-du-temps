// ROOM 1990–2000 · P001.2 — Liaison avec le moteur Internet du Pentium (vrai navigateur Edge WebView2 invisible).
// - connexion : /api/moteur (serveur local) donne le port et le jeton ; WebSocket sur 127.0.0.1 ;
// - images : le moteur n'envoie une image JPEG que lorsque la page change ; elle est décodée hors du fil
//   principal (createImageBitmap) puis peinte dans UNE toile réutilisée ; l'accusé « image_ok » règle le débit ;
// - interactions : souris, molette et clavier sur la toile sont convertis en coordonnées de la page web et
//   transmis tels quels ; rien n'est mémorisé ni journalisé.
// Échap n'est jamais transmis : il reste la touche de sortie de la visite.

// AltGr : sous Windows, la touche AltGr du clavier AZERTY arrive comme Ctrl+Alt (@, #, €, {, [ …)
const ALTGR = e => e.getModifierState?.('AltGraph') || (e.ctrlKey && e.altKey);
const MODS = e => ALTGR(e) ? (e.shiftKey ? 8 : 0) : (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
const BOUTON = ['left', 'middle', 'right'];
const COMMANDES = { c: 'copy', x: 'cut', v: 'paste', a: 'selectAll', z: 'undo', y: 'redo' };

export class MoteurInternet {
  constructor() {
    this.ws = null; this.pret = false; this.ecouteurs = {}; this.etat = {};
    this.toile = null; this.ctx = null; this.taille = { l: 800, h: 600, echelle: 1 }; this.ips = 0; this.qualite = 72; this.vol = -1;
    this.stats = { images: 0, octets: 0, debut: performance.now(), derniere: 0, decodage: 0 };
    this._clics = { t: 0, x: 0, y: 0, n: 0 }; this._mouvement = null; this._raf = 0; this._connexion = null;
  }
  on(type, fn) { (this.ecouteurs[type] ||= []).push(fn); return this; }
  _emettre(type, m) { for (const fn of this.ecouteurs[type] || []) { try { fn(m); } catch (e) { console.error(e); } } }

  // ------------------------------------------------------------------ connexion
  connecter() {
    if (this.pret) return Promise.resolve(true);
    if (this._connexion) return this._connexion;
    this._connexion = (async () => {
      let d;
      try {
        const r = await fetch('/api/moteur', { headers: { 'X-Visite': '1' }, cache: 'no-store' });
        if (!r.ok) throw new Error('serveur');
        d = await r.json();
      } catch (e) { d = { disponible: false, raison: 'version en ligne : la vraie navigation demande la version complète, installée sur PC' }; }
      if (!d.disponible) { this._connexion = null; this._emettre('indisponible', d.raison); return false; }
      return await new Promise(resolve => {
        const ws = new WebSocket(`ws://127.0.0.1:${d.port}/?jeton=${encodeURIComponent(d.jeton)}`);
        ws.binaryType = 'arraybuffer';   // P001.3 : 1 octet de type ('I' image, 'A' son) puis les données
        ws.onopen = () => {
          this.ws = ws; this.pret = true; this._connexion = null;
          this.envoyer({ t: 'taille', l: this.taille.l, h: this.taille.h, echelle100: Math.round(this.taille.echelle * 100) });
          if (this.vol >= 0) this.envoyer({ t: 'volume', v100: Math.round(this.vol * 100) });
          this.envoyer({ t: 'capture', ips: this.ips, qualite: this.qualite }); if (this.ips > 0) this._depuis = performance.now();
          this.envoyer({ t: 'audio', actif: false });   // nouvelle visite : le son repart du mode direct
          this._emettre('connecte'); resolve(true);
        };
        ws.onmessage = ev => {
          if (typeof ev.data !== 'string') {
            const type = new Uint8Array(ev.data, 0, 1)[0];
            if (type === 73) this._image(new Blob([new Uint8Array(ev.data, 1)], { type: 'image/jpeg' }));
            else if (type === 65) this._emettre('son', ev.data);
            return;
          }
          let m; try { m = JSON.parse(ev.data); } catch { return; }
          if (m.t === 'etat') this.etat = m;
          this._emettre(m.t, m);
        };
        ws.onclose = () => {
          const etait = this.pret; this.pret = false; this.ws = null; this._connexion = null;
          if (etait) this._emettre('ferme'); else this._emettre('indisponible', 'connexion au moteur refusée');
          resolve(false);
        };
      });
    })();
    return this._connexion;
  }
  envoyer(o) { if (this.pret && this.ws.readyState === 1) { this.ws.send(JSON.stringify(o)); return true; } return false; }

  // ------------------------------------------------------------------ navigation (liste fermée)
  aller(url) { return this.envoyer({ t: 'aller', url }); }
  precedent() { this.envoyer({ t: 'precedent' }); }
  suivant() { this.envoyer({ t: 'suivant' }); }
  actualiser() { this.envoyer({ t: 'actualiser' }); }
  arreter() { this.envoyer({ t: 'arreter' }); }
  vider() { this.envoyer({ t: 'vider' }); }
  muet(oui) { this.envoyer({ t: 'muet', oui: !!oui }); }
  effacerDonnees() { this.envoyer({ t: 'effacer_donnees' }); }
  quitterPleinEcran() { this.envoyer({ t: 'quitter_plein_ecran' }); }
  // P001.3 : son du navigateur capté et envoyé à la visite (enceintes 3D) ; couper = sourdine de la sortie directe
  audio(actif, frequence = 48000, couper = true, attenuation_db = 80) { return this.envoyer({ t: 'audio', actif: !!actif, frequence, couper_sortie_native: !!couper, attenuation_db }); }
  choisirListe(i) { this.envoyer({ t: 'liste_choix', i }); }   // P001.4
  repondreDialogue(id, ok, texte = '') { this.envoyer({ t: 'dialogue', id, ok, texte }); }
  // taille de la page en pixels CSS (mise en page) ; échelle = finesse de l'image (mode agrandi), sans nouvelle mise en page
  definirTaille(l, h, echelle = this.taille.echelle) {
    l = Math.round(l); h = Math.round(h); echelle = Math.round(echelle * 100) / 100;
    if (l === this.taille.l && h === this.taille.h && echelle === this.taille.echelle) return;
    this.taille = { l, h, echelle }; this.envoyer({ t: 'taille', l, h, echelle100: Math.round(echelle * 100) });
  }
  // niveau du son du navigateur (0 à 1) : réglage de volume de la visite × éloignement des enceintes
  volume(v) {
    v = Math.max(0, Math.min(1, Math.round(v * 50) / 50));
    if (v === this.vol) return; this.vol = v; this.envoyer({ t: 'volume', v100: Math.round(v * 100) });
  }
  // cadence maximale d'images (0 = capture arrêtée) ; qualité JPEG
  cadence(ips, qualite = this.qualite) {
    // P001.3 — garde-fou : capture demandée mais aucune image depuis 4 s (Chromium envoie toujours une première
    // image au démarrage) → on relance la capture une fois toutes les 4 s, sans rien changer d'autre
    const now = performance.now();
    if (ips > 0 && this.ips > 0 && this._depuis && this.stats.derniere < this._depuis && now - this._depuis > 4000) {
      this._depuis = now; this.envoyer({ t: 'capture', ips: 0 }); this.envoyer({ t: 'capture', ips, qualite }); this.relances = (this.relances || 0) + 1;
    }
    if (ips === this.ips && qualite === this.qualite) return;
    if (ips > 0 && !(this.ips > 0)) this._depuis = now;
    this.ips = ips; this.qualite = qualite; this.envoyer({ t: 'capture', ips, qualite });
  }

  // ------------------------------------------------------------------ images
  async _image(blob) {
    const t0 = performance.now();
    try {
      const bmp = await createImageBitmap(blob);
      if (this.toile) {
        if (this.toile.width !== bmp.width || this.toile.height !== bmp.height) { this.toile.width = bmp.width; this.toile.height = bmp.height; }
        this.ctx.drawImage(bmp, 0, 0);
      }
      bmp.close();
    } catch (e) { /* image illisible : on passe à la suivante */ }
    this.envoyer({ t: 'image_ok' });
    const s = this.stats; s.images++; s.octets += blob.size; s.derniere = performance.now(); s.decodage = s.decodage * 0.9 + (s.derniere - t0) * 0.1;
    this._emettre('image', s);
  }
  // images/s et débit sur la dernière période de mesure
  mesure() {
    const s = this.stats, t = performance.now(), dt = (t - s.debut) / 1000;
    const r = { ips: s.images / dt, kops: s.octets / 1024 / dt, decodage_ms: s.decodage };
    s.images = 0; s.octets = 0; s.debut = t; return r;
  }

  // ------------------------------------------------------------------ interactions sur la toile
  attacher(toile) {
    this.toile = toile; this.ctx = toile.getContext('2d', { alpha: false });
    toile.tabIndex = 0;
    const pos = e => {
      const r = toile.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width * this.taille.l, y: (e.clientY - r.top) / r.height * this.taille.h };
    };
    toile.addEventListener('pointerdown', e => {
      e.preventDefault(); toile.focus({ preventScroll: true });
      try { toile.setPointerCapture(e.pointerId); } catch {}
      const p = pos(e), c = this._clics, t = performance.now();
      c.n = (t - c.t < 450 && Math.abs(p.x - c.x) < 5 && Math.abs(p.y - c.y) < 5) ? Math.min(c.n + 1, 3) : 1;
      c.t = t; c.x = p.x; c.y = p.y;
      this.envoyer({ t: 'souris', type: 'mousePressed', x: p.x, y: p.y, bouton: BOUTON[e.button] || 'left', boutons: e.buttons, clics: c.n, mods: MODS(e) });
      this.premierPlan = t;
    });
    toile.addEventListener('pointerup', e => {
      e.preventDefault(); e.stopPropagation();
      const p = pos(e);
      this.envoyer({ t: 'souris', type: 'mouseReleased', x: p.x, y: p.y, bouton: BOUTON[e.button] || 'left', boutons: e.buttons, clics: this._clics.n, mods: MODS(e) });
    });
    // mouvements : au plus un message par image affichée
    toile.addEventListener('pointermove', e => {
      const p = pos(e);
      this._mouvement = { t: 'souris', type: 'mouseMoved', x: p.x, y: p.y, bouton: e.buttons & 1 ? 'left' : 'none', boutons: e.buttons, clics: 0, mods: MODS(e) };
      if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; if (this._mouvement) this.envoyer(this._mouvement); this._mouvement = null; });
    });
    toile.addEventListener('wheel', e => {
      e.preventDefault(); e.stopPropagation();
      const p = pos(e), k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? this.taille.h : 1;
      this.envoyer({ t: 'molette', x: p.x, y: p.y, dx: e.deltaX * k, dy: e.deltaY * k, mods: MODS(e) });
    }, { passive: false });
    toile.addEventListener('contextmenu', e => e.preventDefault());
    toile.addEventListener('dblclick', e => e.stopPropagation());
    toile.addEventListener('keydown', e => this._touche(e, true));
    toile.addEventListener('keyup', e => this._touche(e, false));
  }

  _touche(e, bas) {
    if (e.key === 'Escape') return;                 // la visite garde Échap
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Dead' || e.isComposing) return;  // accent mort : le caractère composé (ê, ü…) arrive à la touche suivante
    const altgr = ALTGR(e);
    const imprimable = [...e.key].length === 1 && (altgr || (!e.ctrlKey && !e.metaKey && !e.altKey));
    const base = { t: 'touche', key: e.key, code: e.code, vk: e.keyCode };
    if (!bas) { this.envoyer({ ...base, type: 'keyUp', mods: imprimable ? MODS(e) & 8 : MODS(e) }); return; }
    if (imprimable) {
      // caractère produit par le clavier (AZERTY, accents, AltGr compris) : envoyé tel quel
      this.envoyer({ ...base, type: 'keyDown', texte: e.key, mods: MODS(e) & 8 }); return;
    }
    const m = { ...base, type: 'rawKeyDown', mods: MODS(e) };
    if (e.key === 'Enter') { m.type = 'keyDown'; m.texte = '\r'; }
    if ((e.ctrlKey || e.metaKey) && COMMANDES[e.key.toLowerCase()]) m.commandes = [COMMANDES[e.key.toLowerCase()]];
    this.envoyer(m);
  }
}
