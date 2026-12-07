// ROOM 1990–2000 · P001.1 — Bureau de Windows 95 (simulation légère, en français).
// Fenêtres (déplacer, réduire, agrandir, fermer, premier plan), barre des tâches, menu Démarrer, horloge,
// icônes du bureau. Ce n'est pas une émulation : aucune commande n'atteint le Windows réel du PC hôte, et
// les « fichiers » sont un petit disque virtuel (les documents du Bloc-notes sont gardés dans le navigateur).
import { icone, FLECHE, DRAPEAU } from './icones.js';
import { Applications } from './applications.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

export class Bureau {
  constructor(conteneur, { ecran, config, sons, machine }) {
    this.ecran = ecran; this.config = config; this.sons = sons; this.machine = machine;
    this.el = h('div', 'w95'); this.el.hidden = true;
    conteneur.appendChild(this.el);
    this.fenetres = []; this.z = 10; this.active = null;
    this.apps = new Applications(this);
  }

  // ------------------------------------------------------------------ cycle de vie
  afficher() {
    this.el.innerHTML = '';
    this.el.hidden = false;
    this.fenetres = []; this.active = null;
    this.zone = h('div', 'w95-zone'); this.el.appendChild(this.zone);
    this._icones();
    this._barre();
    this.el.addEventListener('pointerdown', e => {
      if (!e.target.closest('.w95-menu, .w95-demarrer')) this.fermerMenus();
      if (e.target === this.zone) { this._deselectionner(); this.activer(null); }
    });
    this._horloge(); this._minuterie = setInterval(() => this._horloge(), 10000);
  }
  detruire() {
    clearInterval(this._minuterie);
    for (const f of [...this.fenetres]) f.fermer(true);
    this.el.innerHTML = ''; this.el.hidden = true;
  }
  sablier(ms = 700) {
    this.el.classList.add('occupe'); this.sons?.disque(0.7);
    clearTimeout(this._sab); this._sab = setTimeout(() => this.el.classList.remove('occupe'), ms);
  }

  // ------------------------------------------------------------------ icônes du bureau
  _icones() {
    const L = [['poste', 'Poste de travail', () => this.apps.explorateur('poste')],
               ['reseau', 'Voisinage réseau', () => this.apps.voisinage()],
               ['corbeille', 'Corbeille', () => this.apps.corbeille()],
               ['ie', 'Internet Explorer', () => this.apps.internet()],
               ['blocnotes', 'Bloc-notes', () => this.apps.blocnotes(), true]];
    L.forEach(([ic, nom, action, raccourci], i) => {
      const d = h('div', 'w95-icone', `<div class="w95-icone-img">${icone(ic)}${raccourci ? FLECHE : ''}</div><span>${nom}</span>`);
      d.style.left = '10px'; d.style.top = (8 + i * 74) + 'px';
      d.addEventListener('pointerdown', e => { e.stopPropagation(); this.fermerMenus(); this._deselectionner(); d.classList.add('sel'); });
      d.addEventListener('dblclick', () => { this.sablier(); action(); });
      this.zone.appendChild(d);
    });
  }
  _deselectionner() { this.zone.querySelectorAll('.w95-icone.sel').forEach(e => e.classList.remove('sel')); }

  // ------------------------------------------------------------------ barre des tâches
  _barre() {
    const b = this.barre = h('div', 'w95-barre');
    this.btnDemarrer = h('button', 'w95-demarrer w95-bouton', `${DRAPEAU}<b>Démarrer</b>`);
    this.btnDemarrer.addEventListener('pointerdown', e => { e.stopPropagation(); this.menuDemarrer(); });
    this.taches = h('div', 'w95-taches');
    this.zoneNotif = h('div', 'w95-notif', `<span class="w95-hp" title="Volume">🔈</span><span class="w95-heure"></span>`);
    b.append(this.btnDemarrer, this.taches, this.zoneNotif);
    this.el.appendChild(b);
  }
  _horloge() {
    const d = new Date(), e = this.el.querySelector('.w95-heure');
    if (e) e.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  // ------------------------------------------------------------------ menus
  fermerMenus() {
    this.el.querySelectorAll('.w95-menu').forEach(m => m.remove());
    this.btnDemarrer?.classList.remove('enfonce');
  }
  menuDemarrer() {
    if (this.btnDemarrer.classList.contains('enfonce')) { this.fermerMenus(); return; }
    this.fermerMenus(); this.btnDemarrer.classList.add('enfonce');
    const A = this.apps;
    const items = [
      { ic: 'programmes', t: 'Programmes', sous: [
        { ic: 'programmes', t: 'Accessoires', sous: [{ ic: 'blocnotes', t: 'Bloc-notes', a: () => A.blocnotes() }] },
        { ic: 'ie', t: 'Internet Explorer', a: () => A.internet() },
        { ic: 'dos', t: 'Commandes MS-DOS', a: () => A.indisponible('Commandes MS-DOS') },
        { ic: 'explorateur', t: 'Explorateur Windows', a: () => A.explorateur('C:') }] },
      { ic: 'document', t: 'Documents', sous: A.documentsRecents() },
      { ic: 'parametres', t: 'Paramètres', sous: [
        { ic: 'panneau', t: 'Panneau de configuration', a: () => A.explorateur('panneau') },
        { ic: 'imprimantes', t: 'Imprimantes', a: () => A.explorateur('imprimantes') },
        { ic: 'parametres', t: 'Barre des tâches...', a: () => A.indisponible('Propriétés de la barre des tâches') }] },
      { ic: 'rechercher', t: 'Rechercher', sous: [{ ic: 'rechercher', t: 'Fichiers ou dossiers...', a: () => A.rechercher() }] },
      { ic: 'aide', t: 'Aide', a: () => A.aide() },
      { ic: 'executer', t: 'Exécuter...', a: () => A.executer() },
      { sep: true },
      { ic: 'arreter', t: 'Arrêter...', a: () => this.dialogueArret() },
    ];
    const m = this._menu(items, true);
    m.style.left = '2px'; m.style.bottom = '27px';
    this.el.appendChild(m);
  }
  _menu(items, principal = false) {
    const m = h('div', 'w95-menu' + (principal ? ' principal' : ''));
    if (principal) m.appendChild(h('div', 'w95-bandeau', '<span><b>Windows</b>95</span>'));
    const liste = h('div', 'w95-menu-liste'); m.appendChild(liste);
    for (const it of items) {
      if (it.sep) { liste.appendChild(h('div', 'w95-sep')); continue; }
      const li = h('div', 'w95-item' + (it.sous ? ' parent' : '') + (it.inactif ? ' inactif' : ''), `${it.ic ? icone(it.ic, principal ? 24 : 16) : ''}<span>${it.t}</span>${it.sous ? '<i>▶</i>' : ''}`);
      li.addEventListener('pointerenter', () => {
        liste.querySelectorAll(':scope > .w95-item').forEach(x => x.classList.remove('survol'));
        li.classList.add('survol');
        m.querySelectorAll(':scope > .w95-menu').forEach(s => s.remove());
        if (it.sous && it.sous.length) {
          const s = this._menu(it.sous);
          s.style.left = (m.offsetWidth - 3) + 'px';
          s.style.top = Math.max(0, li.offsetTop - 3) + 'px';
          m.appendChild(s);
          // ne pas dépasser le bas de l'écran
          const depasse = m.offsetTop + s.offsetTop + s.offsetHeight - (this.el.offsetHeight - 28);
          if (depasse > 0) s.style.top = (s.offsetTop - depasse) + 'px';
        }
      });
      li.addEventListener('pointerup', e => {
        if (it.sous || it.inactif || !it.a) return;
        e.stopPropagation(); this.fermerMenus(); this.sablier(); it.a();
      });
      liste.appendChild(li);
    }
    return m;
  }

  // ------------------------------------------------------------------ fenêtres
  fenetre({ titre, ic = 'document', largeur = 420, hauteur = 300, x, y, menus = null, classe = '', redim = true, modale = false, unique = null }) {
    if (unique) { const f = this.fenetres.find(f => f.unique === unique); if (f) { f.restaurer(); return null; } }
    const n = this.fenetres.length;
    const el = h('div', 'w95-fen ' + classe);
    el.style.width = largeur + 'px'; el.style.height = hauteur + 'px';
    el.style.left = (x ?? 40 + (n % 6) * 26) + 'px'; el.style.top = (y ?? 24 + (n % 6) * 22) + 'px';
    el.innerHTML = `<div class="w95-titre">${icone(ic, 16)}<span>${titre}</span>
      ${modale ? '' : '<button class="w95-bt reduire" title="Réduire"><i></i></button><button class="w95-bt agrandir" title="Agrandir"><i></i></button>'}
      <button class="w95-bt fermer" title="Fermer">✕</button></div>`;
    if (menus) {
      const mb = h('div', 'w95-barre-menus');
      for (const [nom, sous] of menus) {
        const it = h('span', null, nom.replace(/&(.)/, '<u>$1</u>'));
        it.addEventListener('pointerdown', e => {
          e.stopPropagation(); this.fermerMenus();
          if (!sous) return;
          const m = this._menu(sous); m.classList.add('deroulant');
          m.style.left = (el.offsetLeft + it.offsetLeft) + 'px'; m.style.top = (el.offsetTop + it.offsetTop + it.offsetHeight) + 'px';
          this.el.appendChild(m);
        });
        mb.appendChild(it);
      }
      el.appendChild(mb);
    }
    const corps = h('div', 'w95-corps'); el.appendChild(corps);
    this.zone.appendChild(el);
    const f = {
      el, corps, titre, unique, ic, modale,
      bouton: null, reduite: false, agrandie: false, surFermeture: null,
      fermer: (silencieux) => {
        if (!silencieux && f.surFermeture && f.surFermeture() === false) return;
        el.remove(); f.bouton?.remove();
        this.fenetres = this.fenetres.filter(x => x !== f);
        if (this.active === f) this.activer(this.fenetres.filter(x => !x.reduite).at(-1) || null);
        f.surFermee?.();
      },
      reduire: () => { f.reduite = true; el.hidden = true; if (this.active === f) this.activer(this.fenetres.filter(x => !x.reduite && x !== f).at(-1) || null); this._majTaches(); },
      restaurer: () => { f.reduite = false; el.hidden = false; this.activer(f); },
      basculerAgrandie: () => {
        if (!redim) return;
        if (!f.agrandie) { f.avant = [el.style.left, el.style.top, el.style.width, el.style.height]; Object.assign(el.style, { left: '-2px', top: '-2px', width: '804px', height: '576px' }); }
        else [el.style.left, el.style.top, el.style.width, el.style.height] = f.avant;
        f.agrandie = !f.agrandie; el.classList.toggle('agrandie', f.agrandie);
      },
      definirTitre: t => { f.titre = t; el.querySelector('.w95-titre span').textContent = t; if (f.bouton) f.bouton.querySelector('span').textContent = t; },
    };
    el.querySelector('.fermer').addEventListener('click', () => f.fermer());
    el.querySelector('.reduire')?.addEventListener('click', e => { e.stopPropagation(); f.reduire(); });
    el.querySelector('.agrandir')?.addEventListener('click', e => { e.stopPropagation(); f.basculerAgrandie(); });
    el.querySelector('.w95-titre').addEventListener('dblclick', e => { if (!e.target.closest('button')) f.basculerAgrandie(); });
    el.addEventListener('pointerdown', () => this.activer(f));
    this._deplacable(f);
    if (!modale) {
      f.bouton = h('button', 'w95-tache w95-bouton', `${icone(ic, 16)}<span>${titre}</span>`);
      f.bouton.addEventListener('pointerdown', e => {
        e.stopPropagation(); this.fermerMenus();
        if (f.reduite) f.restaurer(); else if (this.active === f) f.reduire(); else this.activer(f);
      });
      this.taches.appendChild(f.bouton);
    }
    this.fenetres.push(f);
    this.activer(f);
    return f;
  }
  activer(f) {
    this.active = f;
    for (const x of this.fenetres) x.el.classList.toggle('inactive', x !== f);
    if (f) { f.el.style.zIndex = ++this.z; f.el.hidden = false; }
    this._majTaches();
  }
  _majTaches() { for (const x of this.fenetres) x.bouton?.classList.toggle('enfonce', x === this.active && !x.reduite); }

  // déplacement par la barre de titre ; les mouvements de la souris sont convertis de pixels de la fenêtre
  // du navigateur en pixels de l'écran 800 × 600 (l'écran est vu de face, à une échelle connue)
  _deplacable(f) {
    const barre = f.el.querySelector('.w95-titre');
    barre.addEventListener('pointerdown', e => {
      if (e.target.closest('button') || f.agrandie) return;
      e.preventDefault();
      barre.setPointerCapture(e.pointerId);
      const k = this.ecran.echelle();
      let x = f.el.offsetLeft, y = f.el.offsetTop;
      const bouger = ev => {
        x += ev.movementX / k; y += ev.movementY / k;
        f.el.style.left = Math.round(Math.max(-f.el.offsetWidth + 40, Math.min(760, x))) + 'px';
        f.el.style.top = Math.round(Math.max(0, Math.min(548, y))) + 'px';
      };
      const fin = () => { barre.removeEventListener('pointermove', bouger); barre.removeEventListener('pointerup', fin); barre.removeEventListener('pointercancel', fin); };
      barre.addEventListener('pointermove', bouger); barre.addEventListener('pointerup', fin); barre.addEventListener('pointercancel', fin);
    });
  }

  // ------------------------------------------------------------------ boîtes de dialogue
  message(titre, texte, ic = 'info', boutons = ['OK']) {
    return new Promise(resolve => {
      const f = this.fenetre({ titre, ic: 'aide', largeur: 380, hauteur: 140, x: 210, y: 210, modale: true, redim: false, classe: 'w95-dialogue' });
      const sym = { info: '<b class="w95-sym info">i</b>', erreur: '<b class="w95-sym erreur">✕</b>', question: '<b class="w95-sym question">?</b>', alerte: '<b class="w95-sym alerte">!</b>' }[ic] || '';
      f.corps.innerHTML = `<div class="w95-msg">${sym}<p>${texte}</p></div><div class="w95-boutons"></div>`;
      const zb = f.corps.querySelector('.w95-boutons');
      for (const b of boutons) {
        const bt = h('button', 'w95-bouton', b); bt.addEventListener('click', () => { f.fermer(true); resolve(b); }); zb.appendChild(bt);
      }
      f.surFermeture = () => { resolve(null); };
      f.el.style.height = 'auto';
    });
  }

  dialogueArret() {
    if (this.el.querySelector('.w95-voile')) return;
    const voile = h('div', 'w95-voile'); this.el.appendChild(voile);
    const d = h('div', 'w95-fen w95-dialogue w95-arret');
    d.style.left = '228px'; d.style.top = '200px'; d.style.width = '344px';
    d.innerHTML = `<div class="w95-titre"><span>Arrêter Windows</span><button class="w95-bt fermer">✕</button></div>
      <div class="w95-corps"><div class="w95-msg">${icone('arreter')}<div>
        <p>Voulez-vous :</p>
        <label><input type="radio" name="arret" value="arreter" checked> <u>A</u>rrêter l'ordinateur ?</label>
        <label><input type="radio" name="arret" value="redemarrer"> <u>R</u>edémarrer l'ordinateur ?</label>
        <label class="inactif"><input type="radio" name="arret" disabled> Redémarrer l'ordinateur en mode <u>M</u>S-DOS ?</label>
      </div></div>
      <div class="w95-boutons"><button class="w95-bouton oui"><u>O</u>ui</button><button class="w95-bouton non"><u>N</u>on</button><button class="w95-bouton"><u>A</u>ide</button></div></div>`;
    voile.appendChild(d);
    const fermer = () => voile.remove();
    d.querySelector('.fermer').addEventListener('click', fermer);
    d.querySelector('.non').addEventListener('click', fermer);
    d.querySelector('.oui').addEventListener('click', () => {
      const choix = d.querySelector('input[name=arret]:checked').value;
      fermer(); this.machine.arreterWindows(choix === 'redemarrer');
    });
  }
}
