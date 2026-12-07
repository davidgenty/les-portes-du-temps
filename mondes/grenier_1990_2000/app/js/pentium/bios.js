// ROOM 1990–2000 · P001.1 — POST (Power-On Self-Test) d'un BIOS Award Modular v4.51PG, reconstitué.
// Références : photographie d'un Pentium-MMX 166 / 16 Mo / Award 4.51PG (1997) fournie par le propriétaire,
// mise en page Award habituelle (dosdays.co.uk). Le BIOS exact du Fujitsu n'est PAS identifié : textes et
// mémoire sont des estimations plausibles, modifiables dans app/pentium.json.
// Écran texte 80 × 25 caractères (640 × 400 px), étiré au format 4:3 comme sur un moniteur VGA.

const LOGO_ENERGY = `<svg class="bios-energy" viewBox="0 0 170 120" aria-hidden="true">
  <g fill="none" stroke="#e8e04a" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M16 66 C 14 30, 60 8, 104 12 C 128 15, 146 26, 152 38"/>
  </g>
  <text x="14" y="82" font-family="'Segoe Script','Brush Script MT',cursive" font-style="italic" font-size="40" fill="none" stroke="#e8e04a" stroke-width="1.6">energy</text>
  <g fill="none" stroke="#e8e04a" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M138 36 l 7 18 h 19 l -15 11 l 6 19 l -17 -11 l -17 11 l 6 -19 l -15 -11 h 19 z"/>
  </g>
  <line x1="6" y1="98" x2="164" y2="98" stroke="#2fd04a" stroke-width="2"/>
  <text x="85" y="114" text-anchor="middle" fill="#2fd04a" font-family="Arial, sans-serif" font-size="12.5" font-weight="bold">EPA POLLUTION PREVENTER</text>
</svg>`;
const LOGO_AWARD = `<svg class="bios-award" viewBox="0 0 16 28" aria-hidden="true">
  <ellipse cx="8" cy="6.5" rx="5" ry="6" fill="#3d6ef0"/>
  <path d="M1 16 L15 16 L8 21 L15 27 L1 27 L5 21 Z" fill="#3d6ef0"/>
</svg>`;

const pause = ms => new Promise(r => setTimeout(r, ms));

export class Bios {
  constructor(conteneur, config, sons) {
    this.c = config.bios; this.d = config.durees; this.sons = sons;
    this.el = document.createElement('div'); this.el.className = 'bios';
    this.el.innerHTML = `<div class="bios-texte"><div class="bios-lignes"></div>${LOGO_ENERGY}<div class="bios-pied"></div></div>`;
    this.lignes = this.el.querySelector('.bios-lignes');
    this.pied = this.el.querySelector('.bios-pied');
    this.logo = this.el.querySelector('.bios-energy');
    conteneur.appendChild(this.el);
    this.el.hidden = true;
  }
  t(nom) { return (this.d[nom] ?? 1) * (this.d.facteur ?? 1) * 1000; }

  _ligne(html = '') { const l = document.createElement('div'); l.innerHTML = html || '&nbsp;'; this.lignes.appendChild(l); return l; }
  effacer() { this.lignes.innerHTML = ''; this.pied.innerHTML = ''; this.logo.style.display = 'none'; }

  // vivant() : renvoie false si la machine a été éteinte entre-temps (la séquence s'arrête alors net)
  async executer(vivant) {
    const c = this.c;
    this.el.hidden = false; this.effacer();
    await pause(this.t('noir_initial')); if (!vivant()) return false;
    this.logo.style.display = '';
    this._ligne(`${LOGO_AWARD}<span class="b">${c.ligne1}</span>`).classList.add('avec-logo');
    this._ligne(`<span class="b">${c.ligne2}</span>`).classList.add('decale-logo');
    this._ligne();
    this._ligne(c.version);
    this._ligne();
    this._ligne(c.processeur);
    const mem = this._ligne('Memory Test :      0K');
    this.pied.innerHTML = `<div>Press <span class="b">DEL</span> to enter SETUP</div><div>${c.pied_de_page}</div>`;
    // compteur de mémoire : il progresse réellement, par paquets de 64 Ko, comme sur la machine d'origine
    const total = c.memoire_ko, duree = this.t('comptage_memoire'), t0 = performance.now();
    let n = 0;
    while (n < total) {
      await pause(16); if (!vivant()) return false;
      n = Math.min(total, Math.floor(((performance.now() - t0) / duree) * total / 64) * 64);
      mem.textContent = `Memory Test : ${String(n).padStart(6, ' ')}K`;
      if (Math.random() < 0.05) this.sons?.disque(0.4);
    }
    mem.textContent = `Memory Test : ${String(total).padStart(6, ' ')}K OK`;
    await pause(500); if (!vivant()) return false;
    this._ligne();
    this._ligne('Award Plug and Play BIOS Extension  v1.0A');
    this._ligne('Copyright (C) 1997, Award Software, Inc.');
    const detecter = [['Detecting HDD Primary Master  ', c.disque_maitre], ['Detecting HDD Primary Slave   ', c.disque_esclave],
                      ['Detecting HDD Secondary Master', c.cd_rom], ['Detecting HDD Secondary Slave ', 'None']];
    for (const [txt, res] of detecter) {
      const l = this._ligne(`  ${txt} ...`);
      this.sons?.disque(1);
      await pause(this.t('detection_disque')); if (!vivant()) return false;
      l.textContent = `  ${txt} ... ${res}`;
    }
    await pause(700); if (!vivant()) return false;
    await this._resume(vivant);
    return vivant();
  }

  // Tableau récapitulatif de la configuration (écran Award qui suit le POST)
  async _resume(vivant) {
    const c = this.c;
    this.effacer();
    const base = 640, etendue = c.memoire_ko - 1024;
    const col = (a, b) => (a.padEnd(41, ' ') + b).padEnd(74, ' ');
    const L = [
      '',
      '                 Award Software, Inc.',
      '                 System Configurations',
      '╔══════════════════════════════════════════════════════════════════════════╗',
      '║' + col(` CPU Type          : ${c.type_processeur}`, `Base Memory       : ${String(base).padStart(6)}K`) + '║',
      '║' + col(' Co-Processor      : Installed', `Extended Memory   : ${String(etendue).padStart(6)}K`) + '║',
      '║' + col(` CPU Clock         : ${c.frequence}`, `Cache Memory      : ${String(c.memoire_cache_ko).padStart(6)}K`) + '║',
      '╟──────────────────────────────────────────────────────────────────────────╢',
      '║' + col(` Diskette Drive  A : ${c.disquette}`, 'Display Type      : EGA/VGA') + '║',
      '║' + col(' Diskette Drive  B : None', 'Serial Port(s)    : 3F8 2F8') + '║',
      '║' + col(` Pri. Master  Disk : ${c.disque_maitre_resume}`, 'Parallel Port(s)  : 378') + '║',
      '║' + col(' Pri. Slave   Disk : None', 'SDRAM at Row(s)   : 0 1') + '║',
      '║' + col(' Sec. Master  Disk : CDROM,Mode 4', '') + '║',
      '║' + col(' Sec. Slave   Disk : None', '') + '║',
      '╚══════════════════════════════════════════════════════════════════════════╝',
      '',
      'PCI device listing.....',
      'Bus No. Device No. Func No. Vendor ID Device ID Device Class          IRQ',
      '-------------------------------------------------------------------------------',
      '   0        7         1       8086      7111    IDE Controller        14',
      '   0        7         2       8086      7112    Serial bus controller 11',
      '   0       17         0       1013      00B8    Display controller    NA',
    ];
    for (const l of L) this._ligne(l.replace(/ /g, ' '));
    this.sons?.bip();
    await pause(this.t('resume_configuration') * 0.6); if (!vivant()) return;
    const v = this._ligne('Verifying DMI Pool Data ');
    for (let i = 0; i < 8; i++) { await pause(this.t('resume_configuration') * 0.05); if (!vivant()) return; v.textContent += '.'; }
    this.sons?.disque(1);
    await pause(400); if (!vivant()) return;
    this._ligne();
    this._ligne('Starting Windows 95...');
    for (let i = 0; i < 4; i++) { this.sons?.disque(0.8); await pause(this.t('demarrage_windows_texte') / 4); if (!vivant()) return; }
  }

  cacher() { this.el.hidden = true; this.effacer(); }
}
