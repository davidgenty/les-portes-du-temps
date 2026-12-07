// LES PORTES DU TEMPS · V001.0 — pont entre un monde et l'univers (script classique, chargé AVANT le code du monde).
//
// Ajouté par une seule ligne dans la page de chaque monde (mondes/…/app/index.html). Hors de l'univers (page
// ouverte seule), il ne fait rien : le monde fonctionne exactement comme sa version validée.
// Dans l'univers, il fournit à l'orchestrateur (window.parent.__portes) quatre services génériques, valables pour
// tout monde futur sans connaître son code :
//  1. un volume maître : chaque AudioContext du monde passe par un gain maître (branché devant sa sortie), et le
//     volume de chaque élément <audio>/<video> est multiplié par le même facteur. Il sert aux fondus des passages
//     (départ : le son s'éteint en douceur ; arrivée : il revient en douceur). Facteur 1 = son inchangé.
//  2. le plein écran de la page du monde (requestFullscreen sur la racine du document) est confié à la page de
//     l'univers : il survit ainsi aux changements de monde. Les autres pleins écrans (cinéma de la télévision…)
//     restent ceux du monde.
//  3. le blocage temporaire des commandes (clavier, souris) pendant un passage ;
//  4. la libération des ressources au départ : sons arrêtés, contextes audio fermés, contextes WebGL perdus
//     (la mémoire vidéo est rendue tout de suite, sans attendre le ramasse-miettes du navigateur).
(function () {
  'use strict';
  let hote = null;
  try { hote = window.parent !== window && window.parent.__portes ? window.parent.__portes : null; } catch (e) { hote = null; }
  if (!hote) return;
  // V001.1 : le menu du lieu montre alors les lignes propres à l'univers (« Vers Bruxelles », « Vers le grenier »)
  document.documentElement.classList.add('dans-portes');

  const params = new URLSearchParams(location.search);
  let facteur = params.get('portes') === 'passage' ? 0 : 1;     // arrivée par un passage : silence, puis fondu
  const contextes = new Set(), maitres = new WeakMap(), medias = new Set(), gl = new Set();

  // ------------------------------------------------------------------ 1. volume maître
  const AN = window.AudioNode && AudioNode.prototype;
  if (AN && window.AudioDestinationNode) {
    const connecter = AN.connect, deconnecter = AN.disconnect;
    const maitre = ctx => {
      let g = maitres.get(ctx);
      if (!g) {
        g = ctx.createGain(); g.gain.value = facteur;
        connecter.call(g, ctx.destination);
        maitres.set(ctx, g); contextes.add(ctx);
      }
      return g;
    };
    // sortie réelle seulement (un rendu hors ligne, OfflineAudioContext, n'est pas concerné)
    const sortie = d => d instanceof AudioDestinationNode && !(window.OfflineAudioContext && d.context instanceof OfflineAudioContext);
    AN.connect = function (dest, ...r) {
      if (sortie(dest)) { connecter.call(this, maitre(dest.context), ...r); return dest; }
      return connecter.call(this, dest, ...r);
    };
    AN.disconnect = function (...a) {
      if (sortie(a[0])) a[0] = maitre(a[0].context);
      return deconnecter.apply(this, a);
    };
  }
  const MP = HTMLMediaElement.prototype, dVol = Object.getOwnPropertyDescriptor(MP, 'volume');
  const voulu = new WeakMap();
  const appliquer = m => { try { dVol.set.call(m, Math.max(0, Math.min(1, (voulu.has(m) ? voulu.get(m) : 1) * facteur))); } catch (e) {} };
  Object.defineProperty(MP, 'volume', {
    configurable: true, enumerable: true,
    get() { return voulu.has(this) ? voulu.get(this) : dVol.get.call(this); },
    set(v) { voulu.set(this, +v); medias.add(this); appliquer(this); },
  });
  const jouer = MP.play;
  MP.play = function () { if (!medias.has(this)) { medias.add(this); appliquer(this); } return jouer.apply(this, arguments); };

  let tFondu = 0;
  function fondre(cible, ms = 800) {
    clearInterval(tFondu);
    const depart = facteur, t0 = performance.now();
    for (const ctx of contextes) {
      const g = maitres.get(ctx); if (!g) continue;
      try {
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        if (ctx.state === 'running' && ms > 0) { g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(cible, t + ms / 1000); }
        else g.gain.value = cible;
      } catch (e) {}
    }
    return new Promise(fin => {
      const pas = () => {
        const k = ms > 0 ? Math.min(1, (performance.now() - t0) / ms) : 1;
        facteur = depart + (cible - depart) * k;
        for (const m of medias) appliquer(m);
        if (k >= 1) { clearInterval(tFondu); facteur = cible; for (const ctx of contextes) { const g = maitres.get(ctx); if (g && ctx.state !== 'running') g.gain.value = cible; } fin(); }
      };
      tFondu = setInterval(pas, 30); pas();
    });
  }

  // ------------------------------------------------------------------ 2. plein écran confié à l'univers
  const demanderPE = Element.prototype.requestFullscreen;
  Element.prototype.requestFullscreen = function (...a) {
    if (this === document.documentElement) return hote.basculerPleinEcran();
    return demanderPE.apply(this, a);
  };

  // ------------------------------------------------------------------ 3. commandes bloquées pendant un passage
  const BLOQUES = ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'dblclick', 'mousemove', 'wheel', 'contextmenu', 'pointerdown', 'pointerup'];
  const arret = e => { e.stopImmediatePropagation(); if (e.type !== 'mousemove') e.preventDefault(); };
  let bloque = false;
  function bloquer(oui) {
    if (oui === bloque) return; bloque = oui;
    for (const t of BLOQUES) (oui ? window.addEventListener : window.removeEventListener).call(window, t, arret, { capture: true });
  }

  // ------------------------------------------------------------------ 4. libération au départ
  const obtenir = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...r) {
    const c = obtenir.call(this, type, ...r);
    if (c && /webgl/i.test(type)) gl.add(c);
    return c;
  };
  async function liberer() {
    bloquer(true);
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    for (const m of medias) { try { m.pause(); } catch (e) {} }
    document.querySelectorAll('audio,video').forEach(m => { try { m.pause(); } catch (e) {} });
    await Promise.all([...contextes].map(ctx => ctx.state !== 'closed' ? ctx.close().catch(() => {}) : null));
    const rendu = window.__visite && window.__visite.renderer;
    try { if (rendu) { rendu.setAnimationLoop?.(null); rendu.dispose(); } } catch (e) {}
    let perdus = 0;
    for (const c of gl) { try { const x = c.getExtension('WEBGL_lose_context'); if (x && !c.isContextLost()) { x.loseContext(); perdus++; } } catch (e) {} }
    return { contextesAudio: contextes.size, contextesWebGL: perdus, medias: medias.size };
  }

  // arrivée par un passage : le navigateur peut avoir suspendu les contextes audio créés sans geste ;
  // ils reprennent au premier clic ou à la première touche (la règle de lecture automatique est respectée)
  const reprendre = () => {
    for (const ctx of contextes) { try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) {} }
    window.removeEventListener('pointerdown', reprendre, true); window.removeEventListener('keydown', reprendre, true);
  };
  window.addEventListener('pointerdown', reprendre, true); window.addEventListener('keydown', reprendre, true);

  window.__pontMonde = {
    fondre, bloquer, liberer,
    get facteur() { return facteur; },
    bilan: () => ({ contextesAudio: [...contextes].map(c => c.state), medias: medias.size, contextesWebGL: gl.size }),
  };
})();
