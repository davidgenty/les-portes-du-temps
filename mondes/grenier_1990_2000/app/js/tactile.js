// LES PORTES DU TEMPS · V001.5 — Commandes au doigt (téléphone, tablette sans souris).
//
// Le lieu est reconnu tout seul : écran tactile comme seul pointeur → commandes au doigt ; souris ou pavé tactile
// présents → rien ne change (ce fichier ne fait alors strictement rien). Essai sur ordinateur : ?tactile=1.
//
// Principe : le lieu a été écrit pour la souris capturée et le clavier. Plutôt que de le réécrire, ce module
// « joue » la souris et le clavier à partir des doigts, avec les mêmes événements que le lieu écoute déjà :
//   - capture de la souris : simulée (un téléphone ne sait pas capturer de souris) ;
//   - regarder : glisser un doigt sur la vue (on attrape le décor) → mouvements de souris ;
//   - marcher : joystick en bas à gauche → touches Z Q S D (Maj quand on le pousse au bout) ;
//   - agir : toucher la vue = le clic de la souris (sur ce que vise le point central) ;
//   - boutons propres au lieu (s'accroupir, musique…) → leurs touches ; ☰ → le menu (comme Échap).
// Les écrans qui se manient directement (Pentium, chaîne hi-fi, télécommande) reçoivent les doigts tels quels.
// Ce fichier est identique dans les deux lieux ; leurs réglages sont dans les attributs data-* de sa balise.
(function () {
  'use strict';
  const script = document.currentScript;
  const params = new URLSearchParams(location.search);
  // forçage pour essai : ?tactile=1 (ou 0) sur la page du lieu ou sur la page d'accueil des Portes du Temps
  let force = params.get('tactile');
  if (force === null) { try { force = new URLSearchParams(window.top.location.search).get('tactile'); } catch (e) {} }
  const mq = q => window.matchMedia && window.matchMedia(q).matches;
  const tactile = force === '1' || (force !== '0' && mq('(pointer: coarse)') && !mq('(any-pointer: fine)'));
  if (!tactile) return;

  const doc = document, html = doc.documentElement;
  html.classList.add('tactile');
  const canvas = doc.getElementById('scene') || doc.querySelector('canvas');
  const reglages = script ? script.dataset : {};
  const boutonsLieu = (() => { try { return JSON.parse(reglages.boutons || '[]'); } catch (e) { return []; } })();
  // regarder « en attrapant la vue », comme une photo à 360° ou une visite virtuelle : on fait glisser la pièce sous le
  // doigt (glisser vers la gauche fait tourner vers la droite) ; vitesse : le décor suit à peu près le doigt
  const SENS = -0.9;

  // qualité « faible » proposée d'office au premier passage sur un téléphone (le visiteur peut la changer)
  if (reglages.qualite) { try { if (!localStorage.getItem(reglages.qualite)) localStorage.setItem(reglages.qualite, 'faible'); } catch (e) {} }

  // ------------------------------------------------------------------ capture de la souris simulée
  let verrou = null;
  const changer = el => {
    if (verrou === el) return;
    verrou = el;
    setTimeout(() => { doc.dispatchEvent(new Event('pointerlockchange')); majInterface(); }, 0);
  };
  try { Object.defineProperty(doc, 'pointerLockElement', { configurable: true, get: () => verrou }); } catch (e) {}
  doc.exitPointerLock = () => changer(null);
  if (canvas) canvas.requestPointerLock = function () { changer(this); return Promise.resolve(); };

  // les vrais mouvements de souris émulés par le navigateur après un toucher ne doivent pas tourner la vue
  window.addEventListener('mousemove', e => { if (e.isTrusted && verrou) e.stopImmediatePropagation(); }, true);

  const souris = (dx, dy) => {
    const e = new MouseEvent('mousemove', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'movementX', { value: dx }); Object.defineProperty(e, 'movementY', { value: dy });
    doc.dispatchEvent(e);
  };
  const enfoncees = new Set();
  const touche = (code, bas) => {
    if (bas === enfoncees.has(code)) return;
    if (bas) enfoncees.add(code); else enfoncees.delete(code);
    const key = { Space: ' ', ShiftLeft: 'Shift', Escape: 'Escape' }[code] || code.replace(/^Key/, '').toLowerCase();
    window.dispatchEvent(new KeyboardEvent(bas ? 'keydown' : 'keyup', { code, key, bubbles: true, cancelable: true }));
  };
  const toutRelacher = () => { for (const c of [...enfoncees]) touche(c, false); };

  // ------------------------------------------------------------------ interface : joystick, boutons, aide
  const el = (tag, cls, txt) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
  const couche = el('div', 'tc-couche'); couche.hidden = true;
  const joy = el('div', 'tc-joystick'), bouton = el('div', 'tc-bouton'); joy.append(bouton);
  const droite = el('div', 'tc-boutons');
  const menu = el('button', 'tc-rond tc-menu', '☰'); menu.title = 'Menu';
  for (const b of boutonsLieu) {
    const x = el('button', 'tc-rond', b.t); x.title = b.l || ''; x.dataset.code = b.code; if (b.maintenir) x.dataset.maintenir = '1';
    droite.append(x);
  }
  couche.append(joy, droite, menu);
  const astuce = el('div', 'tc-astuce', 'Tournez le téléphone à l’horizontale pour mieux voir');
  doc.body.append(couche, astuce);

  function majInterface() {
    const enVisite = !!verrou;
    couche.hidden = !enVisite; html.classList.toggle('tc-visite', enVisite); suivreIndications();
    if (!enVisite) { toutRelacher(); relacherJoystick(); }
  }

  // aide du menu : le bloc « L'essentiel » (clavier, souris) est remplacé par son équivalent au doigt
  const essentiel = doc.querySelector('#accueil .essentiel');
  if (essentiel) {
    const bloc = el('div', 'essentiel tc-essentiel');
    const tuile = (icone, titre, detail) => {
      const t = el('div', 'tuile'); const i = el('div', 'touches-tuile'); i.append(el('span', 'tc-icone', icone));
      const p = el('p', null, titre); const s = el('small', null, detail); p.append(s); t.append(i, p); return t;
    };
    bloc.append(
      tuile('◎', 'Marcher', 'joystick en bas à gauche · poussé au bout : plus vite'),
      tuile('↔', 'Regarder autour de soi', 'glisser le doigt sur la vue'),
      tuile('●', 'Agir', 'toucher la vue : sur ce que vise le point central'),
      tuile('☰', 'Menu', 'bouton en haut à droite'),
      ...boutonsLieu.map(b => tuile(b.t, b.l, b.detail || '')));
    essentiel.after(bloc);
  }

  // indications à l'écran : « Clic ou E » devient « Toucher » (le reste des textes est inchangé)
  const adapter = racine => {
    for (const k of racine.querySelectorAll ? racine.querySelectorAll('kbd') : []) {
      if (k.textContent === 'Clic') {
        k.textContent = 'Toucher';
        const ou = k.nextSibling, e = ou && ou.nextSibling;
        if (ou && ou.nodeType === 3 && ou.textContent.trim() === 'ou' && e && e.nodeName === 'KBD' && e.textContent === 'E') { ou.remove(); e.remove(); }
      } else if (k.textContent === 'Souris') k.textContent = 'Glisser';
    }
    const t = racine.firstChild;   // « Cliquer pour allumer la télévision » → « Toucher pour… »
    if (t && t.nodeType === 3 && /^Cliquer /.test(t.textContent)) t.textContent = t.textContent.replace(/^Cliquer /, 'Toucher ');
  };
  const suivis = new Set();
  const suivreIndications = () => {   // certaines indications sont créées plus tard par le lieu
    for (const id of ['indication', 'tv-indice']) {
      const cible = doc.getElementById(id);
      if (!cible || suivis.has(cible)) continue;
      suivis.add(cible); adapter(cible);
      new MutationObserver(() => adapter(cible)).observe(cible, { childList: true, subtree: true, characterData: true });
    }
  };
  suivreIndications();
  const reprise = doc.getElementById('reprise-visite');   // Bruxelles, télécommande en main
  if (reprise) reprise.textContent = 'Toucher le salon pour reprendre la visite';

  // ------------------------------------------------------------------ joystick (marcher)
  let doigtJoy = null, centre = null;
  const R = 46;   // px : course du bouton
  function relacherJoystick() {
    doigtJoy = null; bouton.style.transform = '';
    for (const c of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) touche(c, false);
  }
  function placerJoystick(e) {
    let dx = e.clientX - centre.x, dy = e.clientY - centre.y; const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    bouton.style.transform = `translate(${dx}px, ${dy}px)`;
    const n = Math.min(1, d / R), seuil = 0.32;
    const ux = d ? dx / Math.hypot(dx, dy) : 0, uy = d ? dy / Math.hypot(dx, dy) : 0;
    touche('KeyW', n > seuil && uy < -0.38); touche('KeyS', n > seuil && uy > 0.38);
    touche('KeyA', n > seuil && ux < -0.38); touche('KeyD', n > seuil && ux > 0.38);
    touche('ShiftLeft', n > 0.96);
  }
  joy.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    doigtJoy = e.pointerId; try { joy.setPointerCapture(e.pointerId); } catch (x) {}
    const r = joy.getBoundingClientRect(); centre = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    placerJoystick(e);
  });
  joy.addEventListener('pointermove', e => { if (e.pointerId === doigtJoy) { e.preventDefault(); placerJoystick(e); } });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) joy.addEventListener(t, e => { if (e.pointerId === doigtJoy) relacherJoystick(); });

  // ------------------------------------------------------------------ boutons
  menu.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
  menu.addEventListener('click', e => { e.stopPropagation(); toutRelacher(); doc.exitPointerLock(); });
  for (const b of droite.querySelectorAll('[data-code]')) {
    const code = b.dataset.code;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); b.classList.add('appui');
      touche(code, true); if (!b.dataset.maintenir) setTimeout(() => touche(code, false), 60);
    });
    const fin = () => { b.classList.remove('appui'); if (b.dataset.maintenir) touche(code, false); };
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, fin);
    b.addEventListener('click', e => e.stopPropagation());
  }

  // ------------------------------------------------------------------ regarder (glisser) et agir (toucher)
  // Comme avec la souris capturée, pendant la visite tout toucher appartient à la vue, quel que soit l'élément sous le
  // doigt (l'écran du Pentium, une indication…) : glisser tourne le regard ; un toucher bref sans glisser est rendu à la
  // vue comme le clic de la souris, et le lieu agit sur ce que vise le point central.
  // Seuls échappent à cette règle les commandes au doigt et les boutons de la visite (Départ, lecteur de musique).
  const libres = '.tc-couche, #btn-reinit-hud, #lecteur-musique';
  const aLaVue = e => verrou && canvas && e.target instanceof Element && !e.target.closest(libres);
  let doigtVue = null, dernier = null;
  window.addEventListener('pointerdown', e => {
    if (!aLaVue(e) || e.pointerType === 'mouse' || doigtVue !== null) return;
    doigtVue = e.pointerId; dernier = { x: e.clientX, y: e.clientY };
    if (e.target !== canvas) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
  window.addEventListener('pointermove', e => {
    if (e.pointerId !== doigtVue || !verrou) return;
    const dx = e.clientX - dernier.x, dy = e.clientY - dernier.y; dernier = { x: e.clientX, y: e.clientY };
    if (dx || dy) souris(dx * SENS, dy * SENS);
  }, true);
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, e => { if (e.pointerId === doigtVue) doigtVue = null; }, true);
  for (const t of ['mousedown', 'mouseup', 'click']) {
    window.addEventListener(t, e => {
      if (!e.isTrusted || !aLaVue(e) || e.target === canvas) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (t !== 'click') return;   // le doigt posé hors de la vue n'a pas produit d'appui de souris : on rejoue les trois
      const r = canvas.getBoundingClientRect();
      for (const u of ['mousedown', 'mouseup', 'click']) canvas.dispatchEvent(new MouseEvent(u, { bubbles: true, cancelable: true, button: 0,
        buttons: u === 'mousedown' ? 1 : 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    }, true);
  }
  // double-toucher = double-clic (icônes de Windows 95…) : certains navigateurs de téléphone ne le produisent pas d'eux-
  // mêmes ; on le fabrique alors, sauf si le navigateur vient de le faire (jamais deux fois)
  let tapPrec = null, dblNatif = 0;
  window.addEventListener('dblclick', e => { if (e.isTrusted) dblNatif = performance.now(); }, true);
  window.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch' || verrou) { tapPrec = null; return; }
    const t = performance.now(), cible = e.target;
    if (tapPrec && t - tapPrec.t < 400 && Math.hypot(e.clientX - tapPrec.x, e.clientY - tapPrec.y) < 24 && tapPrec.cible === cible) {
      tapPrec = null;
      setTimeout(() => {
        if (performance.now() - dblNatif < 300 || !cible.isConnected) return;
        cible.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0, detail: 2, clientX: e.clientX, clientY: e.clientY }));
      }, 60);
    } else tapPrec = { t, x: e.clientX, y: e.clientY, cible };
  }, true);
  window.addEventListener('blur', () => { toutRelacher(); relacherJoystick(); });
})();
