// Banc d'essai de performance repris de BRUSSELS APARTMENT 3D (P002.2 → P002.7), parcours adapté au grenier.
// Parcours caméra identique à chaque fois (≈ 60 s) : palier → pièce → Velux principal → château/Rancor →
// chaîne hi-fi → palier → Velux du palier → arrivée de l'escalier → bande du rayonnage. Mesure en navigation réelle :
//  - intervalle entre images (FPS moyen, médian, 1 % low, pire image) ;
//  - temps CPU du rendu (appels renderer.render) ;
//  - temps GPU (si l'extension EXT_disjoint_timer_query_webgl2 est disponible) ;
//  - appels de dessin, triangles, mémoire graphique estimée, temps de chargement.
// Module autonome : il n'utilise que window.__visite (joueur, renderer, scene, camera), et peut donc
// être injecté dans une version précédente pour une comparaison à parcours identique.

const PARCOURS = [
  // [x, y, yaw, pitch, durée du segment en s] — coordonnées Blender (yaw 0 : vers la pièce principale, +Y)
  [0.0, -0.30, 0.0, -0.05, 0], [0.05, 0.40, 0.0, -0.05, 4], [0.15, 1.50, 0.15, -0.10, 5],
  [0.15, 2.10, 1.45, 0.45, 5], [0.15, 2.10, 1.75, 0.30, 4], [0.25, 3.30, 0.0, -0.45, 5],
  [0.35, 3.20, -1.3, -0.35, 4], [0.30, 2.40, -1.6, -0.25, 4], [0.10, 1.20, Math.PI, -0.05, 5],
  [0.00, -0.25, Math.PI, 0.05, 5], [0.00, -0.25, 2.2, 0.55, 5], [1.30, -0.40, -2.6, -0.1, 5],
  [1.35, -1.20, Math.PI, -0.05, 4], [0.20, -1.95, 2.4, 0.45, 5],
];
const TERRASSE = [9, 18];    // fenêtre temporelle (s) où la vue par le Velux principal est la plus présente

function interp(a, b, t) {
  const s = t * t * (3 - 2 * t);
  let dyaw = b[2] - a[2];
  while (dyaw > Math.PI) dyaw -= 2 * Math.PI;
  while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
  return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + dyaw * s, a[3] + (b[3] - a[3]) * s];
}

function stats(valeurs) {
  if (!valeurs.length) return null;
  const v = [...valeurs].sort((x, y) => x - y);
  const moy = v.reduce((a, b) => a + b, 0) / v.length;
  const pc = p => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  const pire1 = v.slice(Math.floor(v.length * 0.99));
  return { n: v.length, moyenne: moy, mediane: pc(0.5), p95: pc(0.95), p99: pc(0.99), max: v[v.length - 1],
           moyenne_1pc_pires: pire1.reduce((a, b) => a + b, 0) / Math.max(1, pire1.length) };
}

function memoireEstimee(renderer, scene) {
  let tex = 0, geo = 0; const vus = new Set();
  const compter = t => {
    if (!t || vus.has(t)) return; vus.add(t);
    const img = t.image; if (!img) return;
    const w = img.width || (img[0] && img[0].width) || 0, h = img.height || (img[0] && img[0].height) || 0;
    const faces = Array.isArray(img) ? 6 : 1;
    tex += w * h * 4 * faces * (t.generateMipmaps !== false ? 1.33 : 1);
  };
  scene.traverse(o => {
    if (o.geometry && !vus.has(o.geometry)) {
      vus.add(o.geometry);
      for (const a of Object.values(o.geometry.attributes)) geo += a.array.byteLength;
      if (o.geometry.index) geo += o.geometry.index.array.byteLength;
      if (o.isInstancedMesh) geo += o.instanceMatrix.array.byteLength;
    }
    if (o.material) for (const m of [].concat(o.material)) for (const k of ['map', 'lightMap', 'bumpMap', 'envMap', 'alphaMap', 'normalMap', 'roughnessMap'])
      compter(m[k]);
  });
  compter(scene.environment);
  return { textures_Mo: tex / 1048576, geometrie_Mo: geo / 1048576 };
}

export async function lancerBanc(options = {}) {
  const V = window.__visite;
  if (!V || !V.pret) throw new Error('Visite non chargée');
  const { renderer, scene, camera, joueur } = V;
  const gl = renderer.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const duree = PARCOURS.reduce((a, p) => a + p[4], 0);
  const frames = [], cpu = [], gpu = [], tempsCam = [], appels = [], tris = [];
  const requetes = [];
  // instrumentation du rendu
  const renderOrig = renderer.render.bind(renderer);
  let cpuImage = 0;
  renderer.render = (s, c) => {
    const t0 = performance.now();
    let q = null;
    if (ext && s === scene && c === camera) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
    renderOrig(s, c);
    if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); requetes.push(q); }
    cpuImage += performance.now() - t0;
  };
  const lireRequetes = () => {
    for (let i = requetes.length - 1; i >= 0; i--) {
      const q = requetes[i];
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q); requetes.splice(i, 1);
      }
    }
  };
  const avant = { ...joueur };
  const t0 = performance.now();
  let tPrec = t0;
  await new Promise(fin => {
    function pas(t) {
      const e = (t - t0) / 1000;
      if (e >= duree) return fin();
      let acc = 0, k = 1;
      while (k < PARCOURS.length && acc + PARCOURS[k][4] < e) { acc += PARCOURS[k][4]; k++; }
      const seg = PARCOURS[Math.min(k, PARCOURS.length - 1)];
      const p = interp(PARCOURS[k - 1], seg, Math.min(1, (e - acc) / seg[4]));
      joueur.x = p[0]; joueur.y = p[1]; joueur.yaw = p[2]; joueur.pitch = p[3];
      if (t > tPrec) { frames.push(t - tPrec); tempsCam.push(e); cpu.push(cpuImage); }
      cpuImage = 0; tPrec = t;
      appels.push(renderer.info.render.calls); tris.push(renderer.info.render.triangles);
      if (ext) lireRequetes();
      if (options.progression) options.progression(e / duree);
      requestAnimationFrame(pas);
    }
    requestAnimationFrame(pas);
  });
  await new Promise(r => setTimeout(r, 300));
  if (ext) lireRequetes();
  renderer.render = renderOrig;
  Object.assign(joueur, avant);
  const fenetreTerrasse = frames.filter((_, i) => tempsCam[i] >= TERRASSE[0] && tempsCam[i] <= TERRASSE[1]);
  const sF = stats(frames), sT = stats(fenetreTerrasse);
  const fps = ms => (ms ? 1000 / ms : 0);
  const nav = performance.getEntriesByType('navigation')[0];
  const rapport = {
    version: document.title, date: new Date().toISOString(), qualite: options.qualite || null,
    navigateur: navigator.userAgent,
    gpu_nom: (() => { const d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : null; })(),
    tampon: [renderer.domElement.width, renderer.domElement.height],
    duree_s: duree, images: frames.length,
    fps_moyen: fps(sF.moyenne), fps_median: fps(sF.mediane), fps_1pc_low: fps(sF.moyenne_1pc_pires),
    image_ms: sF, terrasse: sT ? { fps_moyen: fps(sT.moyenne), fps_1pc_low: fps(sT.moyenne_1pc_pires), image_ms: sT } : null,
    cpu_rendu_ms: stats(cpu), gpu_ms: ext ? stats(gpu) : 'extension de chronométrage GPU indisponible dans ce navigateur',
    appels_dessin: stats(appels), triangles: stats(tris),
    memoire: memoireEstimee(renderer, scene), textures_chargees: renderer.info.memory.textures,
    geometries_chargees: renderer.info.memory.geometries,
    chargement_s: V.tempsChargement ?? (nav ? null : null),
    page_affichee_s: nav ? nav.domContentLoadedEventEnd / 1000 : null,
    avertissement: document.hidden ? 'Page masquée pendant le test : le navigateur a bridé l’affichage, les FPS ne sont pas représentatifs.' : null,
  };
  return rapport;
}

export function resumeTexte(r) {
  const f = x => (typeof x === 'number' ? x.toFixed(1) : '—');
  return [
    `${r.version} · qualité ${r.qualite} · ${r.tampon[0]}×${r.tampon[1]} px`,
    `FPS moyen ${f(r.fps_moyen)} · médian ${f(r.fps_median)} · 1 % low ${f(r.fps_1pc_low)}`,
    `Image : moyenne ${f(r.image_ms.moyenne)} ms · p99 ${f(r.image_ms.p99)} ms · pire ${f(r.image_ms.max)} ms`,
    r.terrasse ? `Vue par le Velux principal : FPS ${f(r.terrasse.fps_moyen)} · 1 % low ${f(r.terrasse.fps_1pc_low)}` : '',
    `CPU rendu ${f(r.cpu_rendu_ms.moyenne)} ms · GPU ${typeof r.gpu_ms === 'object' && r.gpu_ms ? f(r.gpu_ms.moyenne) + ' ms' : 'non mesurable'}`,
    `Appels ${f(r.appels_dessin.moyenne)} · triangles ${(r.triangles.moyenne / 1000).toFixed(0)} k`,
    `Mémoire estimée : textures ${f(r.memoire.textures_Mo)} Mo · géométrie ${f(r.memoire.geometrie_Mo)} Mo`,
    r.chargement_s ? `Chargement ${f(r.chargement_s)} s` : '',
    r.avertissement || '',
  ].filter(Boolean).join('\n');
}
