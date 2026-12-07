// ROOM 1990–2000 · P001.1 — Applications simulées du Pentium (périmètre fermé).
// Poste de travail (disque virtuel), Corbeille, Voisinage réseau, Bloc-notes, Rechercher, Exécuter, Aide,
// Internet Explorer (navigateur.js). Aucune ne lit ni n'écrit de fichier du PC réel : les documents du
// Bloc-notes sont rangés dans le stockage local du navigateur (clé « pentium.documents »).
import { icone } from './icones.js';
import { Navigateur } from './navigateur.js';

const CLE_DOCS = 'pentium.documents';
const LISEZMOI = `Bienvenue sur le Pentium 166 du grenier !

Ce Windows 95 est une simulation, reconstituée pour la visite
ROOM 1990–2000 (P001.1). Il ne touche pas au Windows réel du PC.

Vous pouvez :
 - ouvrir le Poste de travail et parcourir le disque C: ;
 - écrire dans ce Bloc-notes et enregistrer vos textes
   (Fichier > Enregistrer : ils restent dans « Mes documents ») ;
 - naviguer avec Internet Explorer ;
 - arrêter l'ordinateur par Démarrer > Arrêter.
`;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Applications {
  constructor(bureau) {
    this.b = bureau;
    try { this.docs = JSON.parse(localStorage.getItem(CLE_DOCS)) || null; } catch (e) { this.docs = null; }
    if (!this.docs) this.docs = { 'Lisez-moi.txt': LISEZMOI };
  }
  _sauverDocs() { try { localStorage.setItem(CLE_DOCS, JSON.stringify(this.docs)); } catch (e) { /* stockage plein : sans conséquence */ } }

  indisponible(nom) { this.b.message(nom, 'Cette fonction n’est pas disponible dans cette simulation de Windows 95.', 'info'); }

  // ------------------------------------------------------------------ disque virtuel
  _arbre() {
    const docs = Object.keys(this.docs).sort().map(n => ({ n, ic: 'blocnotes', doc: n, taille: Math.max(1, Math.ceil(this.docs[n].length / 1024)) + ' Ko' }));
    return {
      poste: { titre: 'Poste de travail', ic: 'poste', items: [
        { n: 'Disquette 3½ (A:)', ic: 'disquette', erreur: 'A:\\ n’est pas accessible.<br><br>Le périphérique n’est pas prêt.' },
        { n: '(C:)', ic: 'disque', va: 'C:' },
        { n: '(D:)', ic: 'cdrom', erreur: 'D:\\ n’est pas accessible.<br><br>Le périphérique n’est pas prêt.' },
        { n: 'Panneau de configuration', ic: 'panneau', va: 'panneau' },
        { n: 'Imprimantes', ic: 'imprimantes', va: 'imprimantes' }] },
      'C:': { titre: '(C:)', ic: 'disque', items: [
        { n: 'Mes documents', ic: 'dossier', va: 'C:\\Mes documents' },
        { n: 'Program Files', ic: 'dossier', va: 'C:\\Program Files' },
        { n: 'Windows', ic: 'dossier', va: 'C:\\Windows' },
        { n: 'Autoexec.bat', ic: 'document', taille: '1 Ko' }, { n: 'Command.com', ic: 'dos', taille: '91 Ko' }, { n: 'Config.sys', ic: 'document', taille: '1 Ko' }] },
      'C:\\Mes documents': { titre: 'Mes documents', ic: 'dossier', items: docs },
      'C:\\Program Files': { titre: 'Program Files', ic: 'dossier', items: [
        { n: 'Accessoires', ic: 'dossier', va: 'C:\\Program Files\\Accessoires' }, { n: 'Internet Explorer', ic: 'dossier', va: 'C:\\Program Files\\Internet Explorer' }] },
      'C:\\Program Files\\Accessoires': { titre: 'Accessoires', ic: 'dossier', items: [{ n: 'Wordpad.exe', ic: 'document', taille: '178 Ko' }] },
      'C:\\Program Files\\Internet Explorer': { titre: 'Internet Explorer', ic: 'dossier', items: [{ n: 'Iexplore.exe', ic: 'ie', app: 'ie', taille: '22 Ko' }] },
      'C:\\Windows': { titre: 'Windows', ic: 'dossier', items: [
        { n: 'Bureau', ic: 'dossier' }, { n: 'Menu Démarrer', ic: 'dossier' }, { n: 'System', ic: 'dossier' },
        { n: 'Explorer.exe', ic: 'explorateur', app: 'explorateur', taille: '200 Ko' }, { n: 'Notepad.exe', ic: 'blocnotes', app: 'blocnotes', taille: '34 Ko' },
        { n: 'Win.ini', ic: 'document', taille: '9 Ko' }, { n: 'System.ini', ic: 'document', taille: '3 Ko' }] },
      panneau: { titre: 'Panneau de configuration', ic: 'panneau', items: ['Affichage', 'Ajout de matériel', 'Ajout/Suppression de programmes', 'Clavier', 'Date/Heure', 'Modems', 'Multimédia', 'Polices', 'Réseau', 'Souris', 'Son', 'Système'].map(n => ({ n, ic: 'parametres', indispo: true })) },
      imprimantes: { titre: 'Imprimantes', ic: 'imprimantes', items: [{ n: 'Ajout d’imprimante', ic: 'imprimantes', indispo: true }] },
    };
  }

  explorateur(cle = 'poste') {
    const arbre = this._arbre(); const n0 = arbre[cle] || arbre.poste;
    const f = this.b.fenetre({ titre: n0.titre, ic: n0.ic, largeur: 430, hauteur: 290,
      menus: [['&Fichier', [{ t: 'Fermer', a: () => f.fermer() }]], ['&Edition', null], ['&Affichage', null], ['&?', [{ t: 'À propos de Windows 95', a: () => this.aPropos() }]]] });
    if (!f) return;
    const vue = document.createElement('div'); vue.className = 'w95-vue-icones';
    const etat = document.createElement('div'); etat.className = 'w95-etat';
    f.corps.append(vue, etat);
    const aller = c => {
      const noeud = this._arbre()[c]; if (!noeud) return;
      f.definirTitre(noeud.titre);
      vue.innerHTML = '';
      for (const it of noeud.items) {
        const d = document.createElement('div'); d.className = 'w95-icone dans-fenetre';
        d.innerHTML = `<div class="w95-icone-img">${icone(it.ic)}</div><span>${esc(it.n)}</span>`;
        d.addEventListener('pointerdown', () => { vue.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); d.classList.add('sel'); etat.textContent = it.taille ? `${esc(it.n)} · ${it.taille}` : `1 objet(s) sélectionné(s)`; });
        d.addEventListener('dblclick', () => {
          if (it.va) { this.b.sablier(400); aller(it.va); }
          else if (it.erreur) this.b.message(noeud.titre, it.erreur, 'erreur', ['Réessayer', 'Annuler']);
          else if (it.doc) this.blocnotes(it.doc);
          else if (it.app === 'ie') this.internet();
          else if (it.app === 'blocnotes') this.blocnotes();
          else if (it.app === 'explorateur') this.explorateur('C:');
          else this.indisponible(it.n);
        });
        vue.appendChild(d);
      }
      etat.textContent = `${noeud.items.length} objet(s)`;
    };
    aller(cle);
  }

  corbeille() {
    const f = this.b.fenetre({ titre: 'Corbeille', ic: 'corbeille', largeur: 380, hauteur: 220, unique: 'corbeille',
      menus: [['&Fichier', [{ t: 'Vider la Corbeille', inactif: true }, { sep: true }, { t: 'Fermer', a: () => f.fermer() }]], ['&Edition', null], ['&Affichage', null], ['&?', null]] });
    if (!f) return;
    f.corps.innerHTML = '<div class="w95-vue-icones"></div><div class="w95-etat">0 objet(s)</div>';
  }

  voisinage() {
    const f = this.b.fenetre({ titre: 'Voisinage réseau', ic: 'reseau', largeur: 380, hauteur: 220, unique: 'reseau' });
    if (!f) return;
    f.corps.innerHTML = `<div class="w95-vue-icones"><div class="w95-icone dans-fenetre"><div class="w95-icone-img">${icone('reseau')}</div><span>Réseau global</span></div></div><div class="w95-etat">1 objet(s)</div>`;
    f.corps.querySelector('.w95-icone').addEventListener('dblclick', () => this.b.message('Voisinage réseau', 'Impossible de parcourir le réseau.<br><br>Le réseau n’est pas accessible.', 'erreur'));
  }

  // ------------------------------------------------------------------ Bloc-notes
  blocnotes(nomDoc = null) {
    let nom = nomDoc, modifie = false;
    const titre = () => `${nom ? nom.replace(/\.txt$/i, '') : 'Sans titre'} - Bloc-notes`;
    const enregistrer = async (sous = false) => {
      if (!nom || sous) {
        const n = await this._demanderNom(nom || 'Sans titre.txt'); if (!n) return false;
        nom = /\.txt$/i.test(n) ? n : n + '.txt';
      }
      this.docs[nom] = zone.value; this._sauverDocs(); modifie = false; f.definirTitre(titre());
      this.b.sablier(400); return true;
    };
    const f = this.b.fenetre({ titre: titre(), ic: 'blocnotes', largeur: 470, hauteur: 320, classe: 'w95-blocnotes',
      menus: [['&Fichier', [{ t: 'Nouveau', a: () => this.blocnotes() }, { t: 'Enregistrer', a: () => enregistrer() }, { t: 'Enregistrer sous...', a: () => enregistrer(true) }, { sep: true }, { t: 'Quitter', a: () => f.fermer() }]],
              ['&Edition', [{ t: 'Sélectionner tout', a: () => { zone.focus(); zone.select(); } }, { t: 'Heure/Date', a: () => { zone.setRangeText(new Date().toLocaleString('fr-FR'), zone.selectionStart, zone.selectionEnd, 'end'); zone.focus(); } }]],
              ['&Recherche', null], ['&?', [{ t: 'À propos du Bloc-notes', a: () => this.aPropos('Bloc-notes') }]]] });
    if (!f) return;
    const zone = document.createElement('textarea'); zone.spellcheck = false;
    zone.value = nom ? (this.docs[nom] ?? '') : '';
    zone.addEventListener('input', () => { modifie = true; });
    f.corps.appendChild(zone);
    f.surFermeture = () => {
      if (!modifie || !zone.value) return true;
      this.b.message('Bloc-notes', `Le texte du fichier ${nom || 'Sans titre'} a été modifié.<br><br>Voulez-vous enregistrer les modifications ?`, 'alerte', ['Oui', 'Non', 'Annuler'])
        .then(async r => { if (r === 'Oui') { if (await enregistrer()) f.fermer(true); } else if (r === 'Non') f.fermer(true); });
      return false;
    };
    setTimeout(() => zone.focus(), 50);
  }
  _demanderNom(defaut) {
    return new Promise(resolve => {
      const f = this.b.fenetre({ titre: 'Enregistrer sous', ic: 'blocnotes', largeur: 360, hauteur: 130, x: 220, y: 220, modale: true, redim: false, classe: 'w95-dialogue' });
      f.corps.innerHTML = `<div class="w95-champ"><label>Nom du fichier : <input type="text" value="${esc(defaut)}"></label></div>
        <p class="w95-note">Enregistré dans C:\\Mes documents</p><div class="w95-boutons"><button class="w95-bouton ok">Enregistrer</button><button class="w95-bouton annuler">Annuler</button></div>`;
      const ch = f.corps.querySelector('input');
      const fin = v => { f.fermer(true); resolve(v); };
      f.corps.querySelector('.ok').addEventListener('click', () => fin(ch.value.trim().replace(/[\\/:*?"<>|]/g, '') || null));
      f.corps.querySelector('.annuler').addEventListener('click', () => fin(null));
      ch.addEventListener('keydown', e => { if (e.key === 'Enter') fin(ch.value.trim().replace(/[\\/:*?"<>|]/g, '') || null); });
      f.surFermeture = () => { resolve(null); };
      setTimeout(() => { ch.focus(); ch.select(); }, 30);
    });
  }
  documentsRecents() {
    const n = Object.keys(this.docs).sort().slice(0, 8);
    return n.length ? n.map(d => ({ ic: 'blocnotes', t: esc(d), a: () => this.blocnotes(d) })) : [{ t: '(Vide)', inactif: true }];
  }

  // ------------------------------------------------------------------ Démarrer : Rechercher, Exécuter, Aide
  rechercher() {
    const f = this.b.fenetre({ titre: 'Rechercher : Tous les fichiers', ic: 'rechercher', largeur: 420, hauteur: 250, unique: 'rechercher' });
    if (!f) return;
    f.corps.innerHTML = `<div class="w95-champ"><label>Nommé : <input type="text"></label> <button class="w95-bouton go">Rechercher</button></div>
      <div class="w95-champ"><label>Rechercher dans : <b>(C:)</b></label></div><div class="w95-liste"></div><div class="w95-etat">Prêt</div>`;
    const ch = f.corps.querySelector('input'), liste = f.corps.querySelector('.w95-liste'), etat = f.corps.querySelector('.w95-etat');
    const go = () => {
      const q = ch.value.trim().toLowerCase(); const res = [];
      for (const [chemin, noeud] of Object.entries(this._arbre())) if (chemin.startsWith('C:'))
        for (const it of noeud.items) if (!q || it.n.toLowerCase().includes(q)) res.push([it, chemin]);
      liste.innerHTML = res.map(([it, c]) => `<div>${icone(it.ic, 16)} ${esc(it.n)} <i>${esc(c)}</i></div>`).join('');
      [...liste.children].forEach((d, i) => d.addEventListener('dblclick', () => { const it = res[i][0]; if (it.doc) this.blocnotes(it.doc); else if (it.va) this.explorateur(it.va); }));
      etat.textContent = `${res.length} fichier(s) trouvé(s)`; this.b.sablier(500);
    };
    f.corps.querySelector('.go').addEventListener('click', go);
    ch.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    setTimeout(() => ch.focus(), 30);
  }

  executer() {
    const f = this.b.fenetre({ titre: 'Exécuter', ic: 'executer', largeur: 360, hauteur: 150, x: 10, y: 400, modale: true, redim: false, classe: 'w95-dialogue', unique: 'executer' });
    if (!f) return;
    f.corps.innerHTML = `<div class="w95-msg">${icone('executer')}<p>Tapez le nom d’un programme, d’un dossier ou d’un document, et Windows l’ouvrira pour vous.</p></div>
      <div class="w95-champ"><label><u>O</u>uvrir : <input type="text" value="notepad"></label></div>
      <div class="w95-boutons"><button class="w95-bouton ok">OK</button><button class="w95-bouton annuler">Annuler</button></div>`;
    const ch = f.corps.querySelector('input');
    const lancer = () => {
      const v = ch.value.trim(); const [cmd, ...reste] = v.split(/\s+/); const c = (cmd || '').toLowerCase().replace(/\.exe$/, '');
      f.fermer(true);
      if (['notepad', 'bloc-notes', 'blocnotes'].includes(c)) this.blocnotes();
      else if (['iexplore', 'internet'].includes(c)) this.internet(reste.join(' ') || undefined);
      else if (/^https?:\/\//i.test(cmd) || /^www\./i.test(cmd)) this.internet(cmd);
      else if (['explorer', 'c:', 'c:\\'].includes(c)) this.explorateur('C:');
      else if (c === 'winver') this.aPropos();
      else if (c) this.b.message(v, `Impossible de trouver le fichier « ${esc(v)} » (ou l’un de ses composants). Vérifiez que le chemin d’accès et le nom de fichier sont corrects.`, 'erreur');
    };
    f.corps.querySelector('.ok').addEventListener('click', lancer);
    f.corps.querySelector('.annuler').addEventListener('click', () => f.fermer(true));
    ch.addEventListener('keydown', e => { if (e.key === 'Enter') lancer(); });
    setTimeout(() => { ch.focus(); ch.select(); }, 30);
  }

  aide() {
    const f = this.b.fenetre({ titre: 'Aide de Windows', ic: 'aide', largeur: 470, hauteur: 330, unique: 'aide' });
    if (!f) return;
    f.corps.innerHTML = `<div class="w95-texte">
      <h3>Pentium 166 du grenier — simulation de Windows 95</h3>
      <p>Cet ordinateur fait partie de la visite immersive ROOM 1990–2000. Son Windows 95 est une reconstitution
      en HTML : il ne s’agit ni d’une copie de Windows 95 ni d’un émulateur, et il n’a aucun accès au Windows réel du PC.</p>
      <p><b>Icônes</b> : double-cliquer pour ouvrir. <b>Fenêtres</b> : les déplacer par leur barre de titre ; boutons Réduire,
      Agrandir, Fermer en haut à droite ; la barre des tâches permet de les retrouver.</p>
      <p><b>Internet Explorer</b> : l’interface est celle de l’époque, le moteur est le navigateur moderne qui affiche la visite.
      Beaucoup de grands sites (moteurs de recherche, ChatGPT, réseaux sociaux…) refusent d’être affichés à l’intérieur d’une autre page ;
      le menu Fichier propose alors de les ouvrir dans le navigateur de Windows.</p>
      <p><b>Arrêter</b> : Démarrer &gt; Arrêter…, puis appuyer sur le bouton de la tour.</p>
      <p><b>Revenir dans le grenier</b> : touche Échap ou boutons sous l’écran. L’ordinateur reste allumé.</p></div>`;
  }

  aPropos(nom = 'Windows') {
    this.b.message(`À propos de ${nom}`, `<b>Microsoft Windows 95</b> — simulation<br>Reconstitution pour la visite ROOM 1990–2000 (P001.1).<br><br>Mémoire physique disponible pour Windows : ${this.b.config.bios.memoire_ko.toLocaleString('fr-FR')} Ko`, 'info');
  }

  // ------------------------------------------------------------------ Internet Explorer
  internet(adresse) {
    if (this.nav && this.nav.f && this.b.fenetres.includes(this.nav.f)) { this.nav.f.restaurer(); if (adresse) this.nav.aller(adresse); return; }
    this.nav = new Navigateur(this.b, this.b.config.navigateur, adresse);
  }
}
