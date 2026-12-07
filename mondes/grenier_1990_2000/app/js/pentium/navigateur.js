// ROOM 1990–2000 · P001.1 / P001.2 — Internet Explorer rétro : interface de 1996, moteur moderne.
//
// P001.2 — mode « moteur » (par défaut) : la page est chargée par un vrai navigateur Edge (WebView2) qui tourne
// hors de l'écran (moteur/MoteurInternet.exe) ; son image est peinte dans la zone de page de cette fenêtre et
// les clics, la molette et la frappe faits sur cette image lui sont transmis (moteur.js, internet.js).
// Tous les sites s'ouvrent normalement (Google, YouTube, ChatGPT…), puisque c'est un navigateur ordinaire
// et non une page dans une page. Si le moteur est indisponible, retour automatique au mode « cadre » de P001.1.
//
// P001.1 — mode « cadre » (secours) : le contenu est un <iframe> du navigateur qui affiche la visite (Chrome / Edge à jour) : HTTPS, certificats
// et isolation des sites restent ceux du navigateur moderne. Sécurité :
//  - sandbox sans « allow-top-navigation » : une page ne peut pas remplacer la visite ;
//  - aucune permission sensible (caméra, micro, position…) n'est déléguée ;
//  - une page d'un autre site ne peut lire ni la visite, ni ses fichiers, ni ses réglages (même-origine) ;
//  - rien n'est contourné : un site qui interdit l'affichage dans un cadre (X-Frame-Options,
//    CSP frame-ancestors) est respecté, et l'on propose de l'ouvrir dans le navigateur de Windows.
// Limite connue : pour une page d'un autre site, le navigateur ne communique pas l'adresse des pages
// suivantes (liens cliqués) ; la barre d'adresse garde la dernière adresse saisie.
import { icone } from './icones.js';

const PERMISSIONS = { Microphone: 'microphone', Camera: 'caméra', Geolocation: 'position géographique', Notifications: 'notifications',
  ClipboardRead: 'lecture du presse-papiers', MultipleAutomaticDownloads: 'téléchargements', FileReadWrite: 'accès aux fichiers', OtherSensors: 'capteurs' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let sentinellePosee = false;

export class Navigateur {
  constructor(bureau, cfg, adresse) {
    this.b = bureau; this.cfg = cfg || {};
    this.internet = bureau.machine?.internet; this.mode = null; this.echelle = 1; this.ferme = false;
    this.pos = 0; this.long = 0; this.attendu = null; this.premier = true; this.premierAffichage = true;
    const f = this.f = bureau.fenetre({ titre: 'Microsoft Internet Explorer', ic: 'ie', largeur: 640, hauteur: 470, x: 70, y: 20, classe: 'w95-ie',
      menus: [['&Fichier', [{ t: 'Ouvrir dans le navigateur de Windows', a: () => this.ouvrirExterne() }, { sep: true },
                            { t: 'Effacer les données de navigation…', a: () => this.effacerDonnees() }, { sep: true }, { t: 'Fermer', a: () => f.fermer() }]],
              ['&Edition', null],
              ['&Affichage', [{ t: 'Actualiser', a: () => this.actualiser() }]],
              ['A&ller à', [{ t: 'Précédent', a: () => this.precedent() }, { t: 'Suivant', a: () => this.suivant() }, { sep: true },
                            { t: 'Page de démarrage', a: () => this.aller(this.cfg.accueil) }, { t: 'Rechercher sur Internet', a: () => this.chercherDialogue() }]],
              ['F&avoris', (this.cfg.favoris || []).map(([t, u]) => ({ ic: 'document', t: esc(t), a: () => this.aller(u) }))],
              ['&?', [{ t: 'À propos d’Internet Explorer', a: () => this.b.message('À propos d’Internet Explorer', this.mode === 'moteur'
                ? 'Interface évoquant Internet Explorer pour Windows 95.<br>Moteur : Microsoft Edge WebView2 (Chromium) de votre Windows, à jour, qui tourne hors de l’écran.'
                : 'Interface évoquant Internet Explorer pour Windows 95.<br>Moteur d’affichage : le navigateur moderne qui fait tourner la visite (affichage intégré).', 'info') }]]] });
    if (!f) return;
    const bt = (cls, titre, sym) => `<button class="w95-ie-bt ${cls}" title="${titre}"><span class="sym">${sym}</span><span>${titre}</span></button>`;
    f.corps.innerHTML = `
      <div class="w95-ie-outils">${bt('prec', 'Précédent', '⇦')}${bt('suiv', 'Suivant', '⇨')}${bt('stop', 'Arrêter', '⨯')}${bt('actu', 'Actualiser', '⟳')}${bt('accueil', 'Démarrage', '⌂')}${bt('cherche', 'Rechercher', '⌕')}${bt('externe', 'Ouvrir dans Windows', '⧉')}
        <div class="w95-ie-logo">${icone('ie', 28)}</div></div>
      <div class="w95-ie-adresse"><label>Adresse</label><input type="text" spellcheck="false"><button class="w95-bouton aller">OK</button></div>
      <div class="w95-ie-page"><iframe sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals"
        referrerpolicy="strict-origin-when-cross-origin" allow="" title="Page Internet"></iframe><canvas class="w95-ie-toile" hidden></canvas><div class="w95-ie-refus" hidden></div></div>
      <div class="w95-etat w95-ie-etat"><span class="txt">Terminé</span><span class="son" hidden>🔈</span><span class="zone">${icone('reseau', 14)} Internet</span></div>`;
    this.iframe = f.corps.querySelector('iframe');
    this.champ = f.corps.querySelector('.w95-ie-adresse input');
    this.etat = f.corps.querySelector('.w95-ie-etat .txt');
    this.refus = f.corps.querySelector('.w95-ie-refus');
    this.toile = f.corps.querySelector('.w95-ie-toile');
    this.page = f.corps.querySelector('.w95-ie-page');
    this.zoneSon = f.corps.querySelector('.w95-ie-etat .son');
    const q = s => f.corps.querySelector(s);
    q('.prec').addEventListener('click', () => this.precedent());
    q('.suiv').addEventListener('click', () => this.suivant());
    q('.stop').addEventListener('click', () => this.arreter());
    q('.actu').addEventListener('click', () => this.actualiser());
    q('.accueil').addEventListener('click', () => this.aller(this.cfg.accueil));
    q('.cherche').addEventListener('click', () => this.chercherDialogue());
    q('.externe').addEventListener('click', () => this.ouvrirExterne());
    q('.aller').addEventListener('click', () => this.aller(this.champ.value));
    this.champ.addEventListener('keydown', e => { if (e.key === 'Enter') this.aller(this.champ.value); });
    this.champ.addEventListener('focus', () => this.champ.select());
    // fermer la fenêtre décharge la page : aucun moteur web ne reste actif inutilement
    f.surFermee = () => {
      this.ferme = true; this.obs?.disconnect(); if (this.pleinEcran) { this.pleinEcran = false; this.toile.remove(); }
      if (this.mode === 'moteur') this.internet.liberer(this);
      else { this.iframe.src = 'about:blank'; this.iframe.remove(); }
    };
    this._demarrer(adresse || this.cfg.accueil);
  }

  async _demarrer(adresse) {
    if (this.internet?.active) {
      this._chargement(true, 'Démarrage du moteur Internet...');
      const m = await this.internet.obtenir();
      if (this.ferme) return;
      if (m) { this._modeMoteur(m); this.aller(adresse); return; }
    }
    this._modeCadre(); this.aller(adresse);
    // le mode de secours reste signalé dans la barre d'état après chaque chargement
    if (this.internet?.active) { this.secours = ` · moteur Internet indisponible (${this.internet.indisponible}) : affichage intégré limité`; this.etat.textContent = 'Terminé' + this.secours; }
  }

  _modeCadre() {
    this.mode = 'cadre'; this.toile.remove();
    this._sentinelle();
    this.iframe.addEventListener('load', () => this._charge());
  }

  _modeMoteur(m) {
    this.mode = 'moteur'; this.moteur = m; this.internet.navigateur = this;
    this.iframe.remove(); this.toile.hidden = false;
    m.attacher(this.toile);
    // un écran de 800 × 600 : Internet Explorer s'ouvre en plein écran, comme on le faisait sur le Pentium
    if (this.cfg.ie_plein_ecran !== false) this.f.basculerAgrandie();
    this.obs = new ResizeObserver(() => this.redimensionner()); this.obs.observe(this.page);
    this.redimensionner();
  }
  // la page web prend exactement la taille de la zone de page (pixels du bureau Windows 95) ;
  // en plein écran vidéo, celle de tout l'écran du Pentium
  redimensionner() {
    if (this.mode !== 'moteur' || this.f.reduite) return;
    const l = this.pleinEcran ? this.b.el.clientWidth : this.page.clientWidth - 2;   // toile posée à 1 px du cadre
    const h = this.pleinEcran ? this.b.el.clientHeight : this.page.clientHeight - 2;
    if (l > 100 && h > 80) this.moteur.definirTaille(l, h, this.echelle);
  }

  // P001.3 — plein écran vidéo À L'INTÉRIEUR du CRT (bouton plein écran d'un lecteur, touche F de YouTube…).
  // Le vrai navigateur signale l'état (ContainsFullScreenElement) ; la toile quitte alors la fenêtre
  // d'Internet Explorer et couvre tout l'écran de Windows 95, barre des tâches comprise ; la page est
  // redimensionnée à cette taille et le lecteur garde ses proportions (bandes noires). Rien ne change hors du CRT.
  _pleinEcran(oui) {
    oui = !!oui; if (oui === !!this.pleinEcran) return;
    this.pleinEcran = oui; clearTimeout(this._secoursPE);
    if (oui) { this.b.el.append(this.toile); this.toile.classList.add('w95-plein-ecran'); }
    else { this.toile.classList.remove('w95-plein-ecran'); this.page.prepend(this.toile); }
    this.toile.focus({ preventScroll: true });
    this.redimensionner();
  }
  // P001.3 — note discrète dans la barre d'état quand le son repasse en direct (enceintes 3D indisponibles)
  noteSon(t) {
    this.secours = (this.secours || '').replace(/ · son direct[^·]*$/, '') + ' · ' + t;
    if (this.etat) this.etat.textContent = 'Terminé' + this.secours;
  }
  // Échap : demande au navigateur de quitter le plein écran ; si l'état ne revient pas, la visite rend
  // quand même la fenêtre d'Internet Explorer (secours)
  quitterPleinEcran() {
    if (!this.pleinEcran) return false;
    this.moteur.quitterPleinEcran();
    clearTimeout(this._secoursPE); this._secoursPE = setTimeout(() => this._pleinEcran(false), 1500);
    return true;
  }

  // ------------------------------------------------------------------ événements du moteur
  surMoteur(t, m) {
    if (this.mode !== 'moteur' || this.ferme) return;
    switch (t) {
      case 'etat': {
        if (document.activeElement !== this.champ) this.champ.value = this._affichable(m.adresse);
        this.url = m.adresse;
        this._pleinEcran(m.pleinEcran);
        this.f.definirTitre(`${m.titre ? m.titre + ' - ' : ''}Microsoft Internet Explorer`);
        this.f.corps.querySelector('.prec').classList.toggle('inactif', !m.precedent);
        this.f.corps.querySelector('.suiv').classList.toggle('inactif', !m.suivant);
        this.zoneSon.hidden = !m.son;
        break; }
      case 'chargement': this.refus.hidden = true; this._chargement(true, `Ouverture de la page ${m.adresse}...`); break;
      case 'termine':
        if (m.ok) this._chargement(false, 'Terminé');
        else if (m.erreur === 'OperationCanceled') { if (performance.now() - (this.bloqueA || 0) > 1500) this._chargement(false, 'Arrêté'); } // garde le message « bloqué »
        else this._erreurPage(m.erreur);
        break;
      case 'certificat':
        this._messagePage('Connexion non sécurisée', `Le certificat de sécurité du site <b>${esc(this._hote(m.adresse))}</b> n’est pas valide (${esc(m.erreur)}).
          Le Pentium refuse toujours ces pages : la sécurité du navigateur moderne n’est jamais contournée.`);
        break;
      case 'bloque':
        this.bloqueA = performance.now();
        this._chargement(false, m.raison === 'adresse' ? 'Adresse non valide : seules les adresses http:// et https:// s’ouvrent ici'
          : `Lien vers une application de Windows bloqué (${this._hote(m.adresse) || m.adresse.split(':')[0]}) : le Pentium n’ouvre que des pages web`);
        break;
      case 'telechargement':
        this.b.message('Téléchargement de fichier', `Le Pentium n’enregistre aucun fichier sur votre ordinateur.<br><br>Fichier : <b>${esc(m.nom || 'sans nom')}</b><br>
          Vous pouvez le télécharger avec le navigateur de Windows, qui vous demandera confirmation.`, 'info', ['Ouvrir dans Windows', 'Annuler'])
          .then(r => { if (r === 'Ouvrir dans Windows') window.open(m.adresse, '_blank', 'noopener,noreferrer'); });
        break;
      case 'permission': this.etat.textContent = `Autorisation refusée par le Pentium : ${PERMISSIONS[m.genre] || m.genre}`; break;
      case 'nouvelle_fenetre': this.etat.textContent = 'Le site a demandé une nouvelle fenêtre : elle s’ouvre ici même'; break;
      case 'dialogue': this._dialogue(m); break;
      case 'liste': this._liste(m); break;
      case 'panne': this._messagePage('Le moteur Internet a rencontré un problème', `La page s’est arrêtée (${esc(m.genre)}). Cliquez sur « Actualiser » pour la recharger.`); break;
      case 'ferme':
        this._messagePage('Le moteur Internet s’est arrêté', 'Le navigateur moderne du Pentium s’est fermé (serveur de la visite arrêté ?). Votre session est conservée.', 'Redémarrer le moteur', async () => {
          this.refus.hidden = true; this._chargement(true, 'Démarrage du moteur Internet...');
          const r = await this.internet.obtenir();
          if (r) { this.internet.navigateur = this; this.redimensionner(); this.aller(this.url || this.cfg.accueil); }
          else this._messagePage('Moteur Internet indisponible', esc(this.internet.indisponible));
        });
        break;
      case 'donnees_effacees': this.b.message('Données de navigation', m.ok ? 'Cookies, historique et cache du Pentium effacés.' : 'L’effacement a échoué.', m.ok ? 'info' : 'erreur'); break;
    }
  }

  _hote(u) { try { return new URL(u).hostname; } catch (e) { return ''; } }
  _affichable(u) { return !u || u === 'about:blank' ? '' : (this.estLocale(u) ? u.replace(/^.*\/app\//, '') : u); }

  _messagePage(titre, texte, bouton = 'Ouvrir dans le navigateur de Windows', action = () => this.ouvrirExterne()) {
    this._chargement(false, titre);
    this.refus.hidden = false;
    this.refus.innerHTML = `<h2>${icone('ie', 32)} ${titre}</h2><p>${texte}</p><p><button class="w95-bouton ouvrir">${bouton}</button></p>`;
    this.refus.querySelector('.ouvrir').addEventListener('click', action);
  }
  _erreurPage(code) {
    const reseau = ['Disconnected', 'CannotConnect', 'ServerUnreachable', 'ConnectionAborted', 'ConnectionReset', 'Timeout', 'ErrorHttpInvalidServerResponse'];
    if (code === 'HostNameNotResolved') this._messagePage('Impossible d’afficher la page', 'Le nom du site est introuvable. Vérifiez l’adresse saisie, ou votre connexion à Internet.');
    else if (reseau.includes(code)) this._messagePage('Impossible d’afficher la page', `Le site ne répond pas ou la connexion Internet est indisponible (${esc(code)}).`);
    else if (/^Certificate/.test(code)) this._messagePage('Connexion non sécurisée', `Le certificat de sécurité du site n’est pas valide (${esc(code)}).`);
    else if (/Authentication/.test(code)) this._messagePage('Identification requise', 'Ce site demande une identification que le Pentium ne gère pas. Ouvrez-le dans le navigateur de Windows.');
    else this._messagePage('Impossible d’afficher la page', `La page n’a pas pu être affichée (${esc(code)}).`);
  }
  // alert / confirm / prompt des sites : boîtes de dialogue Windows 95
  // P001.4 — liste déroulante d'une page (<select>) : affichée ici, au style de Windows 95, juste sous la liste
  // de la page (ou au-dessus s'il manque de place) ; le choix est renvoyé au vrai navigateur
  _liste(m) {
    this._fermerListe();
    const t = this.toile, parent = t.offsetParent || t.parentElement; if (!parent || t.hidden) return;
    const k = t.clientWidth / (this.moteur.taille?.l || t.clientWidth), kh = t.clientHeight / (this.moteur.taille?.h || t.clientHeight);
    const [x, y, l, h] = m.rect || [0, 0, 120, 20];
    const el = document.createElement('div'); el.className = 'w95-liste'; el.tabIndex = -1;
    const hauteurLigne = 18, n = (m.options || []).length + (m.options || []).filter((o, i, a) => o.g && o.g !== (a[i - 1] || {}).g).length;
    const haut = Math.min(n, 12) * hauteurLigne + 4;
    const gauche = t.offsetLeft + x * k, dessous = t.offsetTop + (y + h) * kh, dessus = t.offsetTop + y * kh - haut;
    const place = t.offsetTop + t.clientHeight - dessous;
    Object.assign(el.style, { left: gauche + 'px', top: (place >= haut || dessus < t.offsetTop ? dessous : dessus) + 'px', minWidth: Math.max(60, l * k) + 'px', maxHeight: haut + 'px' });
    let groupe = '';
    (m.options || []).forEach((o, i) => {
      if (o.g && o.g !== groupe) { const g = document.createElement('div'); g.className = 'w95-liste-groupe'; g.textContent = o.g; el.appendChild(g); }
      groupe = o.g;
      const d = document.createElement('div'); d.className = 'w95-liste-option' + (i === m.i ? ' choisie' : '') + (o.d ? ' inactive' : '') + (o.g ? ' en-groupe' : '');
      d.textContent = o.t || '\u00a0';
      if (!o.d) d.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); this.moteur.choisirListe(i); this._fermerListe(); });
      el.appendChild(d);
    });
    parent.appendChild(el); this._listeOuverte = el;
    el.querySelector('.choisie')?.scrollIntoView({ block: 'nearest' });
    // un clic ailleurs ou Échap ferme la liste sans rien changer
    this._fermerListeSur = e => { if (!el.contains(e.target)) this._fermerListe(); };
    this._toucheListe = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); this._fermerListe(); } };
    setTimeout(() => { document.addEventListener('pointerdown', this._fermerListeSur, true); window.addEventListener('keydown', this._toucheListe, true); }, 0);
  }
  _fermerListe() {
    if (!this._listeOuverte) return;
    this._listeOuverte.remove(); this._listeOuverte = null;
    document.removeEventListener('pointerdown', this._fermerListeSur, true); window.removeEventListener('keydown', this._toucheListe, true);
  }
  async _dialogue(m) {
    const hote = this._hote(this.url) || 'La page';
    if (m.genre === 'Prompt') {
      const f = this.b.fenetre({ titre: `${hote}`, ic: 'ie', largeur: 380, hauteur: 150, x: 210, y: 200, modale: true, redim: false, classe: 'w95-dialogue' });
      f.corps.innerHTML = `<div class="w95-champ"><p>${esc(m.message)}</p><input type="text"></div><div class="w95-boutons"><button class="w95-bouton ok">OK</button><button class="w95-bouton annuler">Annuler</button></div>`;
      const ch = f.corps.querySelector('input'); ch.value = m.defaut || '';
      let repondu = false; const rep = (ok) => { if (repondu) return; repondu = true; this.moteur.repondreDialogue(m.id, ok, ch.value); f.fermer(true); };
      f.corps.querySelector('.ok').addEventListener('click', () => rep(true));
      f.corps.querySelector('.annuler').addEventListener('click', () => rep(false));
      ch.addEventListener('keydown', e => { if (e.key === 'Enter') rep(true); });
      f.surFermeture = () => { if (!repondu) { repondu = true; this.moteur.repondreDialogue(m.id, false); } };
      setTimeout(() => ch.focus(), 30); return;
    }
    const boutons = m.genre === 'Alert' ? ['OK'] : ['OK', 'Annuler'];
    const r = await this.b.message(hote, esc(m.message).replace(/\n/g, '<br>'), m.genre === 'Alert' ? 'alerte' : 'question', boutons);
    this.moteur.repondreDialogue(m.id, r === 'OK');
  }
  effacerDonnees() {
    if (this.mode !== 'moteur') { this.b.message('Données de navigation', 'Le navigateur du Pentium n’a pas de données propres dans ce mode.', 'info'); return; }
    this.b.message('Effacer les données de navigation', 'Effacer les cookies, connexions, historique et cache du navigateur du Pentium ?<br>Vos navigateurs Windows ne sont pas concernés.', 'question', ['Effacer', 'Annuler'])
      .then(r => { if (r === 'Effacer') this.moteur.effacerDonnees(); });
  }

  // Les pages du cadre s'inscrivent dans l'historique de l'onglet. Une entrée « sentinelle » propre à la
  // visite garantit qu'un « Précédent » de trop ne quitte jamais la visite.
  _sentinelle() {
    if (sentinellePosee) return; sentinellePosee = true;
    history.pushState({ visiteSentinelle: true }, '');
    window.addEventListener('popstate', e => { if (!e.state || !e.state.visiteSentinelle) history.pushState({ visiteSentinelle: true }, ''); });
  }

  normaliser(txt) {
    let t = (txt || '').trim();
    if (!t) return null;
    if (/^pages\//.test(t)) return new URL(t, location.href).href;
    if (/^https?:\/\//i.test(t)) return t;
    if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) && !/\s/.test(t)) return 'https://' + t;
    return ((this.mode === 'moteur' && this.cfg.recherche_moteur) || this.cfg.recherche || 'https://search.marginalia.nu/search?query=') + encodeURIComponent(t);
  }
  estLocale(u) { try { return new URL(u).origin === location.origin; } catch (e) { return false; } }

  async aller(txt) {
    if (this.mode === 'moteur') {
      const u = this.normaliser(txt); if (!u) return;
      this.url = u; this.refus.hidden = true; this.champ.value = this._affichable(u); this.champ.blur();
      this._chargement(true, `Ouverture de la page ${u}...`);
      if (!this.moteur.aller(u)) this.surMoteur('ferme', {});
      return;
    }
    if (this.mode !== 'cadre') return;
    const u = this.normaliser(txt); if (!u) return;
    this.url = u; this.refus.hidden = true;
    this.champ.value = this.estLocale(u) ? txt.replace(/^.*pages\//, 'pages/') : u;
    this._chargement(true, `Ouverture de la page ${u}...`);
    if (!this.estLocale(u)) {
      const v = await verifierCadre(u);
      if (v && v.autorise === false) { this._refuse(u, v.raison); return; }
      this.indetermine = !v || v.autorise == null;
    }
    this.attendu = 'nouveau'; this.champ.placeholder = '';
    this.iframe.src = u;
  }

  _charge() {
    if (this.iframe.src === 'about:blank' || !this.iframe.src) return;
    if (this.attendu === 'precedent') this.pos--;
    else if (this.attendu === 'suivant') this.pos++;
    else if (this.attendu === 'actualiser') { /* même page */ }
    else if (this.premier) this.premier = false;
    else { this.pos++; this.long = this.pos; }   // nouvelle page (adresse saisie ou lien cliqué)
    const parLien = this.attendu === null && !this.premierAffichage;
    this.attendu = null; this.premierAffichage = false;
    let titre = null;
    try { const d = this.iframe.contentDocument; if (d) { titre = d.title; this.champ.value = d.location.href.replace(/^.*\/app\//, ''); } } catch (e) { /* autre site : titre inaccessible, c'est normal */ }
    if (titre == null) {
      // page d'un autre site : le navigateur ne communique ni son titre ni son adresse
      if (parLien || this.estLocale(this.url)) { this.champ.value = ''; this.champ.placeholder = 'Adresse non communiquée par le site (lien suivi)'; titre = ''; }
      else try { titre = new URL(this.url).hostname; } catch (e) { titre = ''; }
    }
    this.f.definirTitre(`${titre ? titre + ' - ' : ''}Microsoft Internet Explorer`);
    this._chargement(false, this.indetermine ? 'Terminé · si la page reste blanche, le site refuse l’affichage intégré : bouton « Ouvrir dans Windows »' : 'Terminé' + (this.secours || ''));
    this.indetermine = false;
  }

  _chargement(oui, txt) {
    this.f.el.classList.toggle('charge', oui);
    this.etat.textContent = txt;
    if (oui) this.b.sons?.disque(0.5);
  }

  _refuse(u, raison) {
    this._chargement(false, 'Affichage intégré refusé par le site');
    this.iframe.src = 'about:blank';
    this.refus.hidden = false;
    let hote = u; try { hote = new URL(u).hostname; } catch (e) { /* adresse brute */ }
    this.refus.innerHTML = `<h2>${icone('ie', 32)} Cette page ne peut pas être affichée ici</h2>
      <p>Le site <b>${esc(hote)}</b> interdit son affichage à l’intérieur d’une autre page${raison ? ` (${esc(raison)})` : ''}.
      C’est une protection de sécurité du site ; la visite la respecte et ne la contourne pas.</p>
      <p><button class="w95-bouton ouvrir">Ouvrir dans le navigateur de Windows</button></p>
      <p class="petit">La page s’ouvrira dans un onglet du navigateur réel, hors du Pentium. Revenez ensuite à la visite.</p>`;
    this.refus.querySelector('.ouvrir').addEventListener('click', () => this.ouvrirExterne());
    this.f.definirTitre('Impossible d’afficher la page - Microsoft Internet Explorer');
  }

  precedent() { if (this.mode === 'moteur') { this.moteur.precedent(); return; } if (this.pos > 0) { this.attendu = 'precedent'; this._chargement(true, 'Page précédente...'); history.back(); } }
  suivant() { if (this.mode === 'moteur') { this.moteur.suivant(); return; } if (this.pos < this.long) { this.attendu = 'suivant'; this._chargement(true, 'Page suivante...'); history.forward(); } }
  arreter() { if (this.mode === 'moteur') { this.moteur.arreter(); return; } window.stop(); this._chargement(false, 'Arrêté'); }
  // un site tiers ne laisse pas relire sa page courante : on recharge la dernière adresse connue
  // (même adresse = remplacement dans l'historique, d'où « actualiser » qui ne compte pas de page)
  actualiser() { if (this.mode === 'moteur') { this.refus.hidden = true; this.moteur.actualiser(); return; } if (this.url) { this.attendu = 'actualiser'; this._chargement(true, `Actualisation de ${this.url}...`); this.iframe.src = this.url; } }
  ouvrirExterne() {
    const u = this.url && /^https?:/.test(this.url) && !this.estLocale(this.url) ? this.url : 'https://fr.wikipedia.org/wiki/Windows_95';
    window.open(u, '_blank', 'noopener,noreferrer');
    this.etat.textContent = 'Page ouverte dans le navigateur de Windows (hors du Pentium)';
  }
  chercherDialogue() {
    const f = this.b.fenetre({ titre: 'Rechercher sur Internet', ic: 'rechercher', largeur: 360, hauteur: 120, x: 220, y: 200, modale: true, redim: false, classe: 'w95-dialogue' });
    f.corps.innerHTML = `<div class="w95-champ"><label>Rechercher : <input type="text"></label></div><div class="w95-boutons"><button class="w95-bouton ok">Rechercher</button><button class="w95-bouton annuler">Annuler</button></div>`;
    const ch = f.corps.querySelector('input');
    const go = () => { const v = ch.value.trim(); f.fermer(true); if (v) this.aller(((this.mode === 'moteur' && this.cfg.recherche_moteur) || this.cfg.recherche) + encodeURIComponent(v)); };
    f.corps.querySelector('.ok').addEventListener('click', go);
    f.corps.querySelector('.annuler').addEventListener('click', () => f.fermer(true));
    ch.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    setTimeout(() => ch.focus(), 30);
  }
}

// Le serveur local lit seulement les en-têtes de la page (X-Frame-Options, CSP frame-ancestors) pour savoir
// à l'avance si le site accepte d'être affiché dans un cadre. Réponse null : inconnu (serveur PowerShell,
// site qui refuse les requêtes automatiques…) ; on tente alors l'affichage.
async function verifierCadre(u) {
  try {
    const r = await fetch('/api/cadre?url=' + encodeURIComponent(u), { headers: { 'X-Visite': '1' }, cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}
