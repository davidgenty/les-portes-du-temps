// LES PORTES DU TEMPS · V001.0 — orchestrateur de l'univers (page hôte).
//
// Principe : chaque monde reste l'application validée, intacte, servie depuis mondes/… et affichée dans UN cadre
// (iframe de même origine). Un seul monde est chargé à la fois : au départ, l'orchestrateur sauve l'état utile du
// monde, éteint ses sons, libère sa mémoire vidéo (contextes WebGL perdus) puis DÉTRUIT son cadre ; ensuite
// seulement il crée le cadre du monde suivant. La page hôte, elle, ne change jamais : le plein écran, le
// voile du passage et l'état des mondes y survivent.
//
// Les mondes sont décrits par config/mondes.json, les passages par config/passages.json. Ce qui dépend du code
// d'un monde (où est le joueur, comment se déclenche son passage, que sauver) est dans moteur_commun/adaptateurs/.

const $ = id => document.getElementById(id);
const attendre = ms => new Promise(r => setTimeout(r, ms));
const ADAPTATEURS = {};
const FORMAT_ETAT = 1;           // version du format des états conservés (sessionStorage « portes.etats »)

const U = {
  mondes: {}, passages: [],
  courant: null,                 // { id, cfg, ad, iframe, w, stop }
  precedent: null,               // id du monde quitté (retour en cas d'échec)
  enPassage: false,
  etats: {},                     // état laissé dans chaque monde (session en cours)
  memoire: {},                   // objets non sérialisables gardés par l'hôte (fichiers vidéo choisis…)
  mesures: [],                   // journal des chargements et passages (tests, rapport)
  derniereDemande: null,
};
window.__portes = {
  basculerPleinEcran,
  get univers() { return U; },
};

// ------------------------------------------------------------------ outils
async function json(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url} : ${r.status}`);
  return r.json();
}
function basculerPleinEcran() {
  if (document.fullscreenElement) return document.exitFullscreen().catch(() => {});
  return document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}
// Copie dans la page de l'univers de ce qu'un monde a produit : l'univers ne doit garder AUCUN objet créé dans la
// page d'un monde (un seul suffirait à garder en mémoire toute la page quittée, sa scène 3D comprise).
const copieHote = x => (x == null ? x : JSON.parse(JSON.stringify(x)));
// V001.5/V001.6 : appareil sans souris (téléphone, tablette) ; ?tactile=1 ou 0 pour forcer
const TACTILE = new URLSearchParams(location.search).get('tactile') === '1' || (new URLSearchParams(location.search).get('tactile') !== '0'
  && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
document.documentElement.classList.toggle('tactile', TACTILE);
const memoireJS = () => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null);

// États conservés pendant la session (onglet) : version, validation, valeurs par défaut.
function chargerEtats() {
  try {
    const d = JSON.parse(sessionStorage.getItem('portes.etats') || 'null');
    if (d && d.format === FORMAT_ETAT && d.mondes && typeof d.mondes === 'object') return d.mondes;
  } catch (e) { console.warn('[portes] états illisibles : ignorés'); }
  return {};
}
function sauverEtats() {
  try { sessionStorage.setItem('portes.etats', JSON.stringify({ format: FORMAT_ETAT, date: Date.now(), mondes: U.etats })); }
  catch (e) { console.warn('[portes] états non enregistrés', e); }
}

// ------------------------------------------------------------------ voile (fondu au noir)
const voile = $('voile');
function voileNoir(ms, lieu) {
  voile.style.setProperty('--duree-voile', ms + 'ms');
  const noms = localStorage.getItem('portes.noms_lieux') !== '0';
  voile.classList.toggle('sans-nom', !noms);
  $('voile-lieu').textContent = lieu || '';
  $('voile-progression').style.width = '0';
  $('voile-etat').textContent = '';
  voile.classList.remove('cache');
  return attendre(ms);
}
function voileTexte(oui) { voile.classList.toggle('texte', oui); }
function voileClair(ms) {
  voile.style.setProperty('--duree-voile', ms + 'ms');
  voileTexte(false);
  voile.classList.add('cache');
  return attendre(ms);
}

// ------------------------------------------------------------------ chargement d'un monde
async function adaptateur(nom) {
  if (!ADAPTATEURS[nom]) ADAPTATEURS[nom] = (await import(`./adaptateurs/${nom}.js`)).default;
  return ADAPTATEURS[nom];
}

// mode : 'initial' (choisi à l'accueil : point de départ validé du monde, son menu d'entrée habituel)
//        'passage' (arrivée par une porte du temps : point d'arrivée, entrée directe)
async function entrer(id, { mode, point = null, passage = null } = {}) {
  const cfg = U.mondes[id]; if (!cfg) throw new Error('monde inconnu : ' + id);
  const ad = await adaptateur(cfg.adaptateur);
  U.derniereDemande = { id, mode, point, passage };
  const t0 = performance.now(), mem0 = memoireJS();
  const pointCfg = point ? cfg.points[point] : null;
  ad.preparer?.({ cfg, point: pointCfg, etat: U.etats[id] || null });
  const iframe = document.createElement('iframe');
  iframe.title = cfg.nom;
  iframe.allow = 'fullscreen; autoplay';
  iframe.src = `${cfg.repertoire}/${cfg.page}?portes=${mode}`;
  $('scene-monde').appendChild(iframe);
  let w;
  try { w = await attendrePret(iframe, cfg); }
  catch (e) { iframe.src = 'about:blank'; iframe.remove(); throw e; }      // jamais de cadre orphelin
  const tPret = performance.now();
  U.courant = { id, cfg, ad, iframe, w, stop: null };
  $('barre-lieu').textContent = cfg.nom;
  document.title = `LES PORTES DU TEMPS · ${cfg.nom}`;
  // arrivée : position vérifiée, états restaurés, posture debout
  let bilan = {};
  try {
    bilan = copieHote(await ad.arriver({ w, v: w.__visite, cfg, mode, point: pointCfg, etat: U.etats[id] || null, memoire: (U.memoire[id] ||= {}) })) || {};
  } catch (e) { console.error('[portes] restauration partielle', e); bilan = { erreur: String(e) }; }
  await imagesRendues(w, 3);
  U.mesures.push({ type: mode, monde: id, chargement_s: +((tPret - t0) / 1000).toFixed(2), total_s: +((performance.now() - t0) / 1000).toFixed(2),
                   memoireJS_avant_Mo: mem0, memoireJS_apres_Mo: memoireJS(), bilan, date: new Date().toISOString() });
  console.info('[portes] monde prêt :', id, U.mesures.at(-1));
  return { w, cfg, ad, bilan };
}

// attend que le monde ait chargé sa scène, ses collisions et ses matériaux (window.__visite.pret) ;
// recopie l'avancement réel du chargement sur le voile ; délai de surveillance : jamais d'écran noir sans fin
// V001.6 : au doigt, l'attente se voit (texte plus lisible, secondes écoulées, conseil de patience après 25 s, délai
// porté à 4 minutes) et une panne du lieu (erreur de script, mémoire graphique perdue) s'affiche au lieu d'un écran figé.
// Sur ordinateur, rien ne change.
function ecouterPannes(w, noter) {
  try {
    w.addEventListener('error', e => noter(e.message || 'erreur de script'));
    w.addEventListener('unhandledrejection', e => noter(String(e.reason?.message || e.reason || 'erreur')));
    w.addEventListener('webglcontextlost', () => noter(null, true), true);
  } catch (e) {}
}
function attendrePret(iframe, cfg) {
  return new Promise((ok, ko) => {
    const t0 = performance.now();
    let ecoute = null, panne = null, graphismePerdu = false;
    const minuterie = setInterval(() => {
      let w = null; try { w = iframe.contentWindow; } catch (e) {}
      const d = w && w.document;
      if (w && w.__visite && w.__visite.pret) { clearInterval(minuterie); ok(w); return; }
      const etat = d && d.getElementById('etat-chargement'), barre = d && d.getElementById('barre-progression');
      if (etat && /^Erreur/.test(etat.textContent)) { clearInterval(minuterie); ko(new Error(etat.textContent)); return; }
      // page chargée mais ce n'est pas un monde (fichier absent, erreur du serveur) : inutile d'attendre
      if (d && d.readyState === 'complete' && !etat && d.URL !== 'about:blank' && performance.now() - t0 > 1500) {
        clearInterval(minuterie); ko(new Error(`La page de « ${cfg.nom} » est introuvable ou illisible (${cfg.repertoire}/${cfg.page}).`)); return;
      }
      if (barre && barre.style.width) $('voile-progression').style.width = barre.style.width;
      const ecoule = (performance.now() - t0) / 1000;
      if (TACTILE) {
        if (d && d.URL !== 'about:blank' && ecoute !== d) { ecoute = d; ecouterPannes(w, (m, perdu) => { if (perdu) graphismePerdu = true; else panne ||= m; }); }
        if (graphismePerdu) {
          clearInterval(minuterie);
          ko(new Error(`Le téléphone a manqué de mémoire graphique en préparant « ${cfg.nom} ». Fermer les autres onglets et applications, puis réessayer.`)); return;
        }
        const s = Math.round(ecoule), texte = etat ? etat.textContent : 'Préparation…';
        $('voile-etat').textContent = panne ? `${texte} · ${s} s — problème rencontré : ${panne}`
          : ecoule > 25 ? `${texte} · ${s} s — un téléphone peut mettre une à deux minutes, merci de patienter`
          : `${texte} · ${s} s`;
        if (ecoule > 240) { clearInterval(minuterie); ko(new Error(`${cfg.nom} ne s'est pas chargé en 4 minutes`
          + (panne ? ` (problème : ${panne}).` : '. Le téléphone manque peut-être de mémoire : fermer les autres onglets et réessayer.'))); }
        return;
      }
      $('voile-etat').textContent = ecoule > 25 ? 'Chargement plus long que d’habitude (disque occupé ?)…' : (etat ? etat.textContent : '');
      if (ecoule > 150) { clearInterval(minuterie); ko(new Error(`${cfg.nom} ne s'est pas chargé en 150 secondes.`)); }
    }, 120);
  });
}
// quelques images réellement dessinées par le monde (la destination n'est montrée qu'une fois affichée)
function imagesRendues(w, n) {
  return new Promise(ok => { let k = 0; const f = () => (++k >= n ? ok() : w.requestAnimationFrame(f)); w.requestAnimationFrame(f); setTimeout(ok, 1500); });
}

// départ : états sauvés, sons éteints, mémoire vidéo rendue, cadre détruit
// (sauver = false quand l'état vient d'être relevé au début d'un passage, avant les animations)
async function decharger({ sauver = true } = {}) {
  const c = U.courant; if (!c) return null;
  U.courant = null;
  c.stop?.();
  $('indice-passage').hidden = true;
  let bilan = null;
  if (sauver) {
    try { U.etats[c.id] = copieHote(c.ad.sauver({ w: c.w, v: c.w.__visite, memoire: (U.memoire[c.id] ||= {}) })); sauverEtats(); }
    catch (e) { console.warn('[portes] état non sauvé', e); }
  }
  try { bilan = copieHote(await c.w.__pontMonde?.liberer()); } catch (e) { console.warn('[portes] libération', e); }
  c.iframe.src = 'about:blank';
  c.iframe.remove();
  await attendre(60);
  U.precedent = c.id;
  return bilan;
}

// ------------------------------------------------------------------ passages
async function passer(passage) {
  if (U.enPassage || !U.courant || U.courant.id !== passage.source) return;     // un seul passage à la fois
  U.enPassage = true;
  const t0 = performance.now(), c = U.courant, dest = U.mondes[passage.destination];
  const tr = passage.transition || {};
  console.info('[portes] passage', passage.id);
  try {
    c.stop?.(); c.stop = null;
    const pont = c.w.__pontMonde;
    pont?.bloquer(true);
    $('reprise').hidden = true; $('barre').hidden = true; $('indice-passage').hidden = true;
    // l'état est relevé AVANT toute animation (lecture en cours, position des médias)
    try { U.etats[c.id] = copieHote(c.ad.sauver({ w: c.w, v: c.w.__visite, memoire: (U.memoire[c.id] ||= {}) })); sauverEtats(); } catch (e) { console.warn(e); }
    const anim = c.ad.partir?.({ w: c.w, v: c.w.__visite, passage }) || Promise.resolve();
    pont?.fondre(0, tr.fondu_sortie_ms ?? 900);
    await Promise.all([anim, voileNoir(tr.fondu_sortie_ms ?? 900, dest.nom)]);
    voileTexte(true);
    const bilan = await decharger({ sauver: false });
    const tDecharge = performance.now();
    await entrer(passage.destination, { mode: 'passage', point: passage.arrivee, passage });
    await revelerMonde(tr.fondu_entree_ms ?? 1100, true);
    U.mesures.push({ type: 'passage', id: passage.id, depart_s: +((tDecharge - t0) / 1000).toFixed(2), total_s: +((performance.now() - t0) / 1000).toFixed(2), liberation: bilan });
  } catch (e) {
    console.error('[portes] échec du passage', e);
    afficherErreur(e.message || String(e));
  } finally {
    U.enPassage = false;
  }
}

// fin d'un chargement : fondu d'apparition, son rendu, commandes rendues, surveillance des passages armée
async function revelerMonde(ms, direct) {
  const c = U.courant; if (!c) return;
  const pont = c.w.__pontMonde;
  pont?.bloquer(false);
  const apparition = voileClair(ms);
  pont?.fondre(1, ms + 200);
  if (direct) await tenterVerrou(c);
  await apparition;
  c.w.focus();
  c.stop = c.ad.surveiller({ w: c.w, v: c.w.__visite, cfg: c.cfg, passages: U.passages.filter(p => p.source === c.id), declencher: passer });
}

// entrée directe après un passage : la capture de la souris est demandée ; si le navigateur exige un geste,
// une invitation discrète « Cliquer pour entrer » s'affiche (le clic reprend la visite, rien n'est contourné)
async function tenterVerrou(c) {
  const ok = await c.ad.verrouiller({ w: c.w, v: c.w.__visite }).catch(() => false);
  if (!ok) { $('reprise').textContent = `Cliquer pour entrer · ${c.cfg.nom}`; $('reprise').hidden = false; }
}

// ------------------------------------------------------------------ accueil, commandes communes
async function choisirLieu(id) {
  if (U.enPassage) return;
  U.enPassage = true;
  try {
    await voileNoir(500, U.mondes[id].nom);
    voileTexte(true);
    $('accueil').classList.add('cache');
    await decharger();
    await entrer(id, { mode: 'initial' });
    await revelerMonde(900, false);
  } catch (e) { console.error(e); afficherErreur(e.message || String(e)); }
  finally { U.enPassage = false; }
}
async function retourAccueil() {
  if (U.enPassage) return;
  U.enPassage = true;
  try {
    U.courant?.w.__pontMonde?.fondre(0, 500);
    await voileNoir(500, '');
    await decharger();
    document.title = 'LES PORTES DU TEMPS';
    $('accueil').classList.remove('cache');
    $('barre').hidden = true; $('reprise').hidden = true;
    await voileClair(400);
  } finally { U.enPassage = false; }
}
function afficherErreur(msg) {
  $('erreur-texte').textContent = msg + ' Les états laissés dans les lieux sont conservés.';
  $('btn-revenir').hidden = !U.precedent;
  $('erreur').hidden = false;
  voileTexte(false);
}
async function reessayer(versId, mode, point) {
  $('erreur').hidden = true;
  if (U.enPassage) return;
  U.enPassage = true;
  try {
    await voileNoir(300, U.mondes[versId].nom); voileTexte(true);
    await decharger();
    await entrer(versId, { mode, point });
    await revelerMonde(900, mode === 'passage');
  } catch (e) { afficherErreur(e.message || String(e)); }
  finally { U.enPassage = false; }
}

function brancherInterface() {
  const choix = $('choix-lieux');
  for (const [id, m] of Object.entries(U.mondes)) {
    const b = document.createElement('button'); b.className = 'lieu';
    b.innerHTML = `<img src="${m.image}" alt=""><div class="texte"><div class="nom"></div><div class="sous-titre"></div><div class="desc"></div></div>`;
    b.querySelector('.nom').textContent = m.nom_accueil; b.querySelector('.sous-titre').textContent = m.sous_titre; b.querySelector('.desc').textContent = m.description;
    b.addEventListener('click', () => choisirLieu(id));
    choix.appendChild(b);
  }
  const noms = $('opt-noms');
  noms.checked = localStorage.getItem('portes.noms_lieux') !== '0';
  noms.addEventListener('change', () => localStorage.setItem('portes.noms_lieux', noms.checked ? '1' : '0'));
  for (const id of ['btn-pe', 'btn-pe-accueil']) $(id).addEventListener('click', basculerPleinEcran);
  $('btn-lieux').addEventListener('click', retourAccueil);
  const aide = () => {
    const c = U.courant;
    $('aide-lieu').textContent = c ? c.cfg.nom : 'Accueil';
    $('aide-texte').innerHTML = c?.ad.aide ? c.ad.aide() : '<p>Choisir un lieu de départ. Les deux lieux gardent leurs commandes habituelles.</p>';
    // V001.5 : sur un appareil sans souris (téléphone, tablette), les commandes au doigt d'abord
    if (TACTILE) $('aide-texte').insertAdjacentHTML('afterbegin', '<p><b>Au doigt</b> : joystick en bas à gauche pour marcher (poussé au bout : plus vite) · '
      + 'glisser le doigt sur la vue pour regarder · toucher la vue pour agir sur ce que vise le point central · ☰ pour le menu. '
      + 'Les touches citées ci-dessous ont leur bouton à l’écran.</p>');
    $('aide').hidden = false;
  };
  $('btn-aide').addEventListener('click', aide); $('btn-aide-accueil').addEventListener('click', aide);
  $('btn-fermer-aide').addEventListener('click', () => ($('aide').hidden = true));
  $('btn-oublier').addEventListener('click', () => {
    U.etats = {}; U.memoire = {}; sauverEtats();
    $('btn-oublier').textContent = 'États oubliés (le lieu actuel garde le sien jusqu’à son départ)';
  });
  const quitter = () => ($('confirmation').hidden = false);
  $('btn-quitter').addEventListener('click', quitter); $('btn-quitter-accueil').addEventListener('click', quitter);
  $('btn-quitter-non').addEventListener('click', () => ($('confirmation').hidden = true));
  $('btn-quitter-oui').addEventListener('click', async () => {
    $('confirmation').hidden = true;
    U.courant?.w.__pontMonde?.fondre(0, 400);
    await voileNoir(400, '');
    await decharger();
    try { await fetch('/api/quitter', { method: 'POST', headers: { 'X-Visite': '1' } }); } catch (e) {}
    $('fin').hidden = false;
    setTimeout(() => window.close(), 300);
  });
  $('btn-reessayer').addEventListener('click', () => { const d = U.derniereDemande; if (d) reessayer(d.id, d.mode, d.point); });
  // retour au lieu quitté, par le passage inverse s'il existe (ex. : devant la porte d'entrée de l'appartement)
  $('btn-revenir').addEventListener('click', () => {
    if (!U.precedent) return;
    const inverse = U.passages.find(p => p.destination === U.precedent && p.source === U.derniereDemande?.id);
    reessayer(U.precedent, inverse ? 'passage' : 'initial', inverse ? inverse.arrivee : null);
  });
  $('btn-erreur-accueil').addEventListener('click', async () => {
    $('erreur').hidden = true; await decharger(); $('accueil').classList.remove('cache'); await voileClair(300);
  });
  // barre commune : visible seulement quand le monde est en pause (souris libre), jamais pendant un passage
  setInterval(() => {
    const c = U.courant;
    let libre = false;
    try { libre = !!c && !U.enPassage && !c.w.document.pointerLockElement && c.w.__visite?.pret; } catch (e) {}
    $('barre').hidden = !libre;
    if (!libre && c && !U.enPassage) { try { if (c.w.document.pointerLockElement) $('reprise').hidden = true; } catch (e) {} }
  }, 250);
  // touche P (plein écran) et Échap sur l'accueil
  document.addEventListener('keydown', e => { if (e.code === 'KeyP' && !U.courant && !e.repeat) basculerPleinEcran(); });
}

// ------------------------------------------------------------------ démarrage
(async function () {
  try {
    const [m, p] = await Promise.all([json('config/mondes.json'), json('config/passages.json')]);
    U.mondes = m.mondes; U.passages = p.passages;
    // passages cohérents avec le registre des mondes (points d'arrivée existants)
    for (const x of U.passages) {
      if (!U.mondes[x.source] || !U.mondes[x.destination] || !U.mondes[x.destination].points[x.arrivee])
        console.error('[portes] passage mal déclaré :', x.id);
    }
    U.etats = chargerEtats();
    brancherInterface();
    const lieu = new URLSearchParams(location.search).get('lieu');     // essais : ?lieu=grenier_1990_2000
    if (lieu && U.mondes[lieu]) choisirLieu(lieu);
  } catch (e) {
    document.body.insertAdjacentHTML('beforeend', `<div class="panneau">Impossible de lire la configuration de l'univers : ${e.message}</div>`);
  }
})();
