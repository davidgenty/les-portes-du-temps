// ROOM 1990–2000 · P001.1 — Affichage du Pentium sur la dalle du moniteur CRT.
//
// Principe : l'écran du Pentium est une vraie page HTML (800 × 600 px, 4:3) placée en 3D exactement sur la
// dalle du moniteur (projection CSS 3D calculée avec la caméra three.js, comme CSS3DRenderer). Cette page
// est DERRIÈRE la toile WebGL ; un rectangle « trou » dessiné dans la scène, au même endroit, écrit une
// transparence totale dans la toile. On voit donc la page à travers la dalle, et tout objet placé devant
// l'écran la masque normalement (le trou obéit au tampon de profondeur).
// Avantages : un seul et même bureau Windows 95 pour toutes les vues (aucune copie, aucune capture
// d'image), texte net, souris et clavier natifs, et le navigateur rétro peut contenir une vraie page web.
// La page n'est recalculée par le navigateur que lorsque son contenu change.
import * as THREE from 'three';

const K = 1000;   // les matrices CSS sont exprimées en millimètres (meilleure précision qu'en mètres)

export class EcranCRT {
  // dalle : { centre: THREE.Vector3, normale: THREE.Vector3, largeur, hauteur } en coordonnées three.js
  constructor({ scene, camera, dalle, largeurPx = 800, hauteurPx = 600 }) {
    this.camera = camera; this.dalle = dalle;
    this.largeurPx = largeurPx; this.hauteurPx = hauteurPx;
    this.allume = false;

    // couche CSS 3D (sous la toile WebGL)
    this.couche = document.createElement('div'); this.couche.id = 'couche-crt';
    this.vue = document.createElement('div'); this.vue.className = 'crt-camera';
    this.couche.appendChild(this.vue);
    // la page occupe toute la dalle ; l'image utile (800 × 600) est entourée d'une bordure noire,
    // comme sur un tube cathodique réglé normalement (5 % de marge)
    this.margeX = Math.round(largeurPx * 0.025); this.margeY = Math.round(hauteurPx * 0.025);
    this.largeurTotale = largeurPx + 2 * this.margeX;
    this.element = document.createElement('div'); this.element.id = 'ecran-pentium';
    this.element.style.width = this.largeurTotale + 'px'; this.element.style.height = (hauteurPx + 2 * this.margeY) + 'px';
    this.vue.appendChild(this.element);
    // contenu (BIOS, Windows…) et effets cathodiques par-dessus (sans intercepter la souris)
    this.contenu = document.createElement('div'); this.contenu.className = 'ecran-contenu';
    Object.assign(this.contenu.style, { left: this.margeX + 'px', top: this.margeY + 'px', width: largeurPx + 'px', height: hauteurPx + 'px' });
    this.effets = document.createElement('div'); this.effets.className = 'ecran-effets';
    this.element.append(this.contenu, this.effets);
    document.body.insertBefore(this.couche, document.body.firstChild);

    // trou dans la toile WebGL, à la place exacte de la page
    const geo = new THREE.PlaneGeometry(dalle.largeur, dalle.hauteur);
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, blending: THREE.NoBlending, depthWrite: true, toneMapped: false });
    this.trou = new THREE.Mesh(geo, mat);
    this.trou.name = 'Pentium · ouverture de la dalle (affichage HTML)';
    this.trou.position.copy(dalle.centre);
    this.trou.lookAt(dalle.centre.clone().add(dalle.normale));
    this.trou.renderOrder = 5;
    this.trou.visible = false;
    this.trou.updateMatrixWorld(true);
    scene.add(this.trou);

    // matrice CSS de l'objet : échelle mètres -> pixels de la page
    const s = dalle.largeur / this.largeurTotale;
    const m = this.trou.matrixWorld.clone().multiply(new THREE.Matrix4().makeScale(s, s, s));
    this.cssObjet = 'translate(-50%,-50%)' + matriceObjet(m);
    this.element.style.transform = this.cssObjet;

    this._derniere = '';
    this._v = new THREE.Vector3(); this._n = new THREE.Vector3();
    this.cadre = { x: 0, y: 0, l: 0, h: 0 };
  }

  definirEffets(actifs, lignes) {
    this.element.classList.toggle('sans-effets', !actifs);
    this.element.classList.toggle('sans-lignes', !lignes);
  }

  allumer(oui) {
    this.allume = oui;
    this.trou.visible = oui;
    this.couche.style.visibility = oui ? 'visible' : 'hidden';
  }

  // À appeler après renderer.render : aligne la page sur la dalle vue par la caméra.
  rendre(largeur, hauteur) {
    if (!this.allume) return;
    const cam = this.camera;
    // la dalle est-elle devant nous et tournée vers nous ? sinon, on la cache (le trou n'est pas visible)
    this._v.copy(cam.position).sub(this.dalle.centre);
    const face = this._v.dot(this.dalle.normale) > 0.005;
    const visible = this.visible = face && this._dansChamp();
    this.couche.style.visibility = visible ? 'visible' : 'hidden';
    if (!visible) return;
    const f = cam.projectionMatrix.elements[5] * hauteur / 2;
    const css = `${f}px|${matriceCamera(cam.matrixWorldInverse)}|${largeur}|${hauteur}`;
    if (css === this._derniere) return;      // rien à refaire si la caméra n'a pas bougé
    this._derniere = css;
    this._calculerCadre(largeur, hauteur);
    // Vue de face (assis penché vers l'écran, mode agrandi) : la projection de la dalle est un simple
    // agrandissement ; on emploie alors une transformation 2D exactement équivalente. Le navigateur sait
    // y diriger la souris (clics, saisie, cadres web), ce qu'il ne fait pas de façon fiable à travers une
    // perspective CSS 3D, et le texte y est plus net. Vue de biais : projection 3D (affichage seul).
    cam.getWorldDirection(this._v);
    this.deFace = this._v.dot(this.dalle.normale) < -0.99995 && Math.abs(cam.rotation.z) < 1e-6;
    if (this.deFace) {
      const c = this.cadre, k = c.l / this.largeurTotale;
      this.couche.style.perspective = 'none';
      this.vue.style.transform = 'none';
      this.element.style.transformOrigin = '0 0';
      this.element.style.transform = `translate(${c.x}px,${c.y}px) scale(${k})`;
    } else {
      this.couche.style.perspective = f + 'px';
      this.vue.style.width = largeur + 'px'; this.vue.style.height = hauteur + 'px';
      this.vue.style.transform = `translateZ(${f}px)` + matriceCamera(cam.matrixWorldInverse) + `translate(${largeur / 2}px,${hauteur / 2}px)`;
      this.element.style.transformOrigin = '';
      this.element.style.transform = this.cssObjet;
    }
  }

  _dansChamp() {
    const p = this._n.copy(this.dalle.centre).project(this.camera);
    return p.z < 1 && Math.abs(p.x) < 1.6 && Math.abs(p.y) < 1.6;
  }

  // Rectangle (pixels de la fenêtre) occupé par la dalle : sert au mode agrandi et aux conversions de la souris.
  _calculerCadre(w, h) {
    const d = this.dalle, cam = this.camera;
    const droite = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), d.normale).normalize();
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = d.centre.clone().addScaledVector(droite, a * d.largeur / 2).add(new THREE.Vector3(0, b * d.hauteur / 2, 0)).project(cam);
      const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    this.cadre = { x: x0, y: y0, l: x1 - x0, h: y1 - y0 };
  }

  // Facteur pixels-fenêtre par pixel-page (pour déplacer les fenêtres Windows à la souris).
  echelle() { return Math.max(0.05, this.cadre.l / this.largeurTotale); }
}

const ep = v => (Math.abs(v) < 1e-10 ? 0 : +v.toFixed(8));
function matriceCamera(m) {
  const e = m.elements.map(ep);
  return `matrix3d(${e[0]},${-e[1]},${e[2]},${e[3]},${e[4]},${-e[5]},${e[6]},${e[7]},${e[8]},${-e[9]},${e[10]},${e[11]},${e[12] * K},${-e[13] * K},${e[14] * K},${e[15]})`;
}
function matriceObjet(m) {
  const e = m.elements.map(ep);
  return `matrix3d(${e[0] * K},${e[1] * K},${e[2] * K},${e[3]},${-e[4] * K},${-e[5] * K},${-e[6] * K},${-e[7]},${e[8] * K},${e[9] * K},${e[10] * K},${e[11]},${e[12] * K},${e[13] * K},${e[14] * K},${e[15]})`;
}
