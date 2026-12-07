// LES PORTES DU TEMPS · V001.0 — adaptateur du monde « Grenier — 1990–2000 » (ROOM 1990–2000 P001.5.1).
//
// Le code du grenier n'est pas modifié : l'adaptateur lit et règle ce que la visite expose déjà (window.__visite :
// joueur, grille, poste, machine, sons, hifi…). Il fournit à l'orchestrateur :
//   preparer   : position de départ écrite là où le grenier la lit lui-même au chargement (sessionStorage) ;
//   arriver    : point d'arrivée vérifié dans la grille de collisions, menu d'entrée masqué après un passage,
//                état laissé à la visite précédente restauré (Pentium, Bloc-notes, Internet Explorer, chaîne hi-fi) ;
//   surveiller : déclencheur « escalier » — descendre réellement les marches, debout, face à la descente ;
//   partir     : la descente se termine en douceur (le regard plonge vers l'escalier) pendant le fondu ;
//   sauver     : relevé de l'état utile, AVANT toute animation de départ.
import { poserDepart, pointSur, animer, relacherTouches, capturerSouris, auPremierGeste, lisse } from './commun.js';

const VITESSE_33 = 33.333 / 60 * 2 * Math.PI;      // mêmes valeurs que hifi/chaine.js (P001.4)
const SILLON = [0.146, 0.066];
const ETATS_DEMARRAGE = ['POWER_ON', 'POST', 'WINDOWS_BOOT'];

export default {
  preparer({ cfg, point }) { poserDepart(cfg.cle_position, point); },

  async arriver({ w, v, cfg, mode, point, etat, memoire }) {
    const bilan = {};
    if (mode === 'passage') {
      // le menu « Commencer la visite » n'a pas lieu d'être : on arrive en marchant
      const acc = w.document.getElementById('accueil'); if (acc) acc.hidden = true;
      const btn = w.document.getElementById('btn-entrer'); if (btn) btn.textContent = 'Reprendre la visite';
      if (point) {
        const p = pointSur(v.grille, point, v.grille.rayon, cfg.points.secours);
        Object.assign(v.joueur, { x: p.x, y: p.y, yaw: p.yaw, pitch: p.pitch });
        bilan.arrivee = { x: +p.x.toFixed(3), y: +p.y.toFixed(3), controle: p.controle };
      }
      if (v.etatAccroupi?.()) v.basculerAccroupi();      // on arrive debout
      v.joueur.yeux = v.cibleYeux();
    }
    if (etat) bilan.restauration = restaurer(w, v, etat);
    return bilan;
  },

  verrouiller({ w, v }) { return capturerSouris(w, v); },

  surveiller({ w, v, passages, declencher }) {
    const arrets = passages.filter(p => p.declencheur?.type === 'escalier').map(p => surveillerEscalier(w, v, p, declencher));
    return () => arrets.forEach(f => f());
  },

  async partir({ w, v, passage }) {
    relacherTouches(w);
    const d = passage.declencheur, j = v.joueur;
    if (d.type !== 'escalier') return;
    const x0 = j.x, p0 = j.pitch, x1 = Math.min(x0, d.animation?.x_cible ?? 0.80);
    await animer(w, d.animation?.duree ?? 1.0, k => {
      const s = lisse(k);
      j.x = x0 + (x1 - x0) * s;
      j.pitch = p0 + (Math.min(p0, -0.32) - p0) * s;     // le regard suit les marches
    });
  },

  sauver({ w, v, memoire }) {
    const e = { format: 1 };
    try { e.pentium = sauverPentium(v); } catch (err) { console.warn('[grenier] Pentium non relevé', err); }
    try { e.hifi = sauverHifi(v); } catch (err) { console.warn('[grenier] chaîne non relevée', err); }
    return e;
  },

  aide() {
    return `<table>
      <tr><td><kbd>Z</kbd><kbd>Q</kbd><kbd>S</kbd><kbd>D</kbd> / flèches</td><td>marcher · <kbd>Maj</kbd> courir</td></tr>
      <tr><td><kbd>C</kbd></td><td>s'accroupir / se relever</td></tr>
      <tr><td><kbd>Espace</kbd> maintenu</td><td>se hisser sur la pointe des pieds (Velux)</td></tr>
      <tr><td>clic / <kbd>E</kbd></td><td>s'asseoir au Pentium, utiliser la chaîne hi-fi</td></tr>
      <tr><td><kbd>P</kbd></td><td>plein écran · <kbd>F</kbd> mesures · <kbd>R</kbd> point de départ</td></tr>
    </table>
    <p>Pour rejoindre Bruxelles : sortir de la pièce vers le palier, puis descendre l'escalier, debout, en regardant les marches.</p>`;
  },
};

// ------------------------------------------------------------------ déclencheur « escalier »
// Conditions (toutes) : zone des marches (config), sol réellement descendu, déplacement réel dans le sens de la
// descente (vitesse minimale), regard tourné vers la descente, debout, souris capturée, ni assis ni à la chaîne.
// Réarmement : il faut d'abord être sorti de la zone, s'être éloigné du point d'arrivée et attendre le délai.
function surveillerEscalier(w, v, passage, declencher) {
  const d = passage.declencheur, z = d.zone, dir = d.direction_descente || [-1, 0];
  const j = v.joueur, toile = v.renderer.domElement;
  const t0 = w.performance.now(), depart = { x: j.x, y: j.y };
  let arme = false, fini = false, prec = { x: j.x, y: j.y, t: t0 }, vitesse = 0, id = 0;
  const dans = () => j.x <= z.x_max && j.y >= z.y_min && j.y <= z.y_max;
  const debout = () => !(v.poste?.actif) && !(v.hifi?.actif) && !(v.etatAccroupi?.());
  const pas = () => {
    if (fini) return;
    const t = w.performance.now(), dt = Math.max(1e-3, (t - prec.t) / 1000);
    const dx = j.x - prec.x, dy = j.y - prec.y;
    // un saut de position (touche R, rechargement) n'est pas une marche
    const vi = Math.hypot(dx, dy) > 0.2 ? 0 : (dx * dir[0] + dy * dir[1]) / dt;
    vitesse += (vi - vitesse) * Math.min(1, dt * 12);
    prec = { x: j.x, y: j.y, t };
    if (!arme) {
      const loin = Math.hypot(j.x - depart.x, j.y - depart.y) >= (d.rearmement?.distance ?? 0.25);
      if (!dans() && loin && t - t0 >= (d.rearmement?.delai ?? 1.2) * 1000) arme = true;
    } else if (dans()
      && v.grille.hauteurSol(j.x, j.y) <= (d.sol_max ?? -0.10)
      && vitesse >= (d.vitesse_min ?? 0.25)
      && (-Math.sin(j.yaw) * dir[0] + Math.cos(j.yaw) * dir[1]) >= (d.orientation_min ?? 0.2)
      && w.document.pointerLockElement === toile && debout()) {
      fini = true; declencher(passage); return;
    }
    id = w.requestAnimationFrame(pas);
  };
  id = w.requestAnimationFrame(pas);
  return () => { fini = true; try { w.cancelAnimationFrame(id); } catch (e) {} };
}

// ------------------------------------------------------------------ relevé de l'état
function sauverPentium(v) {
  const m = v.machine; if (!m) return null;
  const b = m.bureau, apps = b.apps, fen = m.etat === 'DESKTOP' ? b.fenetres : [];
  const docs = apps.docs || {};
  const blocnotes = fen.filter(f => f.el.classList.contains('w95-blocnotes')).map(f => {
    const zone = f.el.querySelector('textarea'), t = String(f.titre).replace(/ - Bloc-notes$/, '');
    const nom = t === 'Sans titre' ? null : (Object.keys(docs).find(k => k.replace(/\.txt$/i, '') === t) ?? t + '.txt');
    const texte = zone ? zone.value : '';
    return { nom, texte, modifie: texte !== (nom ? (docs[nom] ?? '') : ''), reduite: !!f.reduite, agrandie: !!f.agrandie,
             x: f.el.style.left, y: f.el.style.top };
  });
  const nav = apps.nav, ieOuvert = nav && nav.f && fen.includes(nav.f) && !nav.ferme;
  return { etat: m.etat, moniteur: m.moniteurAllume, blocnotes,
           ie: ieOuvert ? { url: nav.url || null, mode: nav.mode, reduite: !!nav.f.reduite } : null };
}
function sauverHifi(v) {
  const h = v.hifi; if (!h) return null;
  const dq = h.disque;
  return {
    marche: !!h.etat.marche,
    decks: h.decks.map(dk => ({ etat: dk.etat === 'lecture' || dk.etat === 'pause' ? dk.etat : 'arret', pos: dk.pos || 0,
                                album: dk.album !== null ? h.albums[dk.album]?.nom : null })),
    disque: { etat: dq.etat === 'lecture' || dq.etat === 'pose' ? 'lecture' : 'repos', pos: dq.pos || 0, capot: dq.capotCible ? 1 : 0,
              album: dq.album !== null ? h.albums[dq.album]?.nom : null },
  };
}

// ------------------------------------------------------------------ restauration
function restaurer(w, v, e) {
  const r = {};
  try { r.pentium = restaurerPentium(v, e.pentium); } catch (err) { r.pentium = 'échec : ' + err.message; console.warn(err); }
  try { r.hifi = restaurerHifi(w, v, e.hifi); } catch (err) { r.hifi = 'échec : ' + err.message; console.warn(err); }
  return r;
}

// Pentium : un bureau Windows laissé allumé est retrouvé allumé, sans repasser par le BIOS (le PC n'a pas été
// éteint : on était simplement descendu). Un démarrage interrompu reprend du début. Aucun son de démarrage rejoué.
function restaurerPentium(v, p) {
  const m = v.machine; if (!m || !p) return 'rien à restaurer';
  m.moniteurAllume = p.moniteur !== false;
  if (p.etat === 'OFF') { m._ecran(); m._majVoyants(); return 'éteint'; }
  v.sons.activer();
  if (ETATS_DEMARRAGE.includes(p.etat)) { m.demarrer(); return 'démarrage relancé (il avait été interrompu)'; }
  m.session++;
  m._etat('POWER_ON');
  v.sons.demarrerVentilateur();
  m.bios.cacher(); m.splash.hidden = true;
  m._ecran();
  if (p.etat === 'SHUTDOWN') { m.fin.hidden = false; m._etat('SHUTDOWN'); return 'arrêt de Windows terminé, tour encore sous tension'; }
  m.fin.hidden = true;
  m.bureau.afficher();
  m._etat('DESKTOP');
  const apps = m.bureau.apps, notes = [];
  for (const n of p.blocnotes || []) {
    apps.blocnotes(n.nom);
    const f = m.bureau.fenetres.at(-1), zone = f?.el.querySelector('textarea');
    if (!zone) continue;
    zone.value = n.texte;
    if (n.modifie) zone.dispatchEvent(new zone.ownerDocument.defaultView.Event('input'));
    if (n.x) f.el.style.left = n.x; if (n.y) f.el.style.top = n.y;
    if (n.agrandie && !f.agrandie) f.basculerAgrandie();
    if (n.reduite) f.reduire();
    notes.push(n.nom || 'Sans titre');
  }
  let ie = 'fermé';
  if (p.ie) { restaurerIE(apps, p.ie); ie = p.ie.url ? 'ouvert sur ' + p.ie.url.replace(/^https?:\/\//, '').slice(0, 60) : 'ouvert'; }
  return { etat: 'bureau Windows', blocnotes: notes, internet: ie };
}

// Internet Explorer : le moteur WebView2 est resté en veille (muet, médias en pause) pendant l'absence. S'il est
// encore là, la fenêtre s'y rattache sans recharger la page (connexions, défilement conservés) ; sinon la
// dernière adresse est rouverte.
async function restaurerIE(apps, ie) {
  let vivant = false;
  try { vivant = !!(await (await fetch('/api/portes', { cache: 'no-store' })).json()).moteur_internet; } catch (e) {}
  apps.internet(vivant ? undefined : (ie.url || undefined));
  const nav = apps.nav; if (!nav || !vivant) return;
  nav.aller = function (u) {
    delete nav.aller;                                   // une seule fois : ensuite, le comportement d'origine
    if (nav.mode !== 'moteur') return nav.aller(ie.url || u);
    nav.moteur.envoyer({ t: 'etat' });                  // adresse et titre de la page restée ouverte
    nav._chargement(false, 'Terminé');
    setTimeout(() => { if (!nav.url && !nav.ferme) nav.aller(ie.url || u); }, 1500);
  };
}

// Chaîne hi-fi : réglages déjà mémorisés par le grenier (sélecteur, fréquences, volume, égaliseur, cassettes,
// disque) ; l'univers y ajoute ce qui ne l'était pas : sous tension, cassette ou disque en lecture à la même
// position, capot de la platine. Pas de déclic d'interrupteur rejoué.
function restaurerHifi(w, v, s) {
  const h = v.hifi; if (!h || !s) return 'rien à restaurer';
  h.audio.activer();                                    // circuit audio (le navigateur peut le suspendre jusqu'au 1er geste)
  const dq = h.disque, r = [];
  dq.capot = dq.capotCible = s.disque?.capot ? 1 : 0; h.capot.poser(-lisse(dq.capot) * 1.2);
  if (dq.capot) r.push('capot ouvert');
  if (!s.marche) return r.length ? r : 'éteinte';
  const e = h.etat;
  e.marche = true;
  h.alim.poser(0, h.deplaceTouche);
  if (h.matAiguille) { h.matAiguille.emissive?.set(0xff3010); h.matAiguille.emissiveIntensity = 0.9; }
  h._poserVolume(); h._majInfo?.(true);
  r.push('sous tension');
  const lancer = [];
  s.decks?.forEach((sd, i) => {
    const dk = h.decks[i]; if (!dk || dk.album === null || h.albums[dk.album]?.nom !== sd.album) return;
    dk.pos = sd.pos;
    if (sd.etat === 'lecture') { dk.enfoncees = new Set([0]); lancer.push(() => h._lireDeck(dk)); r.push(`cassette ${i ? 'B' : 'A'} en lecture`); }
    else if (sd.etat === 'pause') { dk.etat = 'pause'; dk.enfoncees = new Set([0, 4]); h.deckLecteur = dk; h._poserTouches(i); r.push(`cassette ${i ? 'B' : 'A'} en pause`); }
  });
  if (s.disque?.etat === 'lecture' && dq.album !== null && h.albums[dq.album]?.nom === s.disque.album) {
    r.push('disque en lecture');
    lancer.push(async () => {
      const al = await h._durees(dq.album); if (!al.total) return;
      dq.pos = Math.min(s.disque.pos, al.total - 1);
      dq.theta = h._thetaPourRayon(SILLON[0] + (SILLON[1] - SILLON[0]) * Math.min(1, dq.pos / al.total));
      dq.levee = 0; dq.vitesse = dq.vitesseCible = VITESSE_33; dq.etat = 'lecture';
      await h._jouerPiste('platine', al, dq.pos, i => (h.pisteDisque = i), () => h._finPisteDisque());
    });
  }
  // lecture lancée sans attendre (le fondu d'arrivée est en cours) ; si le navigateur la refuse faute de geste,
  // elle repart au premier clic ou à la première touche
  for (const f of lancer) Promise.resolve().then(f).catch(err => console.warn('[grenier] reprise du son', err));
  auPremierGeste(w, () => {
    const L = h.audio.lecteurs;
    for (const dk of h.decks) if (dk.etat === 'lecture' && L.cassette?.a.paused) h._lireDeck(dk);
    if (dq.etat === 'lecture' && L.platine?.a.paused && h.albums[dq.album]) {
      const al = h.albums[dq.album]; h._jouerPiste('platine', al, dq.pos, i => (h.pisteDisque = i), () => h._finPisteDisque());
    }
  });
  return r;
}
