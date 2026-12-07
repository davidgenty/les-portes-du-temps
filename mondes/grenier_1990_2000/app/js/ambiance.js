// ROOM 1990–2000 · P001.0 — Ambiance : lumière précalculée (lightmaps) et adaptations de matériaux.
// Repris de BRUSSELS APARTMENT 3D (P002.7, app/js/ambiance.js) : même principe de lightmap, mêmes réglages
// de métaux. Les adaptations propres au grenier (teintes des bois, reliefs, verre, ciel) sont décrites par
// export/metadonnees_export.json, produit par scripts/exporter_visite.py : rien n'est inventé ici.
import * as THREE from 'three';

const normaliser = s => (s || '').toLowerCase();
const assainir = n => THREE.PropertyBinding.sanitizeNodeName(n || '');

// Le maillage (ou son groupe parent, pour les maillages à plusieurs matériaux) appartient-il à l'ensemble ?
function nomNoeud(o) {
  return [o.name, o.parent && o.parent.name].filter(Boolean);
}

// ------------------------------------------------------------------ lumière précalculée
// La lightmap contient la lumière diffuse (directe + indirecte) calculée par Cycles, encodée en sRGB
// et multipliée par « echelle ». three.js calcule : albedo / π × lightMap × intensité.
export function appliquerLightmaps(racine, lightmaps, textures, exposition = 1.0) {
  const ensembles = Object.entries(lightmaps).filter(([, info]) => info.fichier).map(([cle, info]) => ({
    cle, info, tex: textures[cle], noms: new Set(info.objets.map(assainir)),
  }));
  for (const e of ensembles) {
    const t = e.tex;
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.channel = 1;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  }
  // Objets détaillés : lumière cuite dans les sommets (attribut glTF COLOR_0, linéaire, même échelle)
  const sommets = Object.values(lightmaps).filter(info => info.attribut).map(info => ({ info, noms: new Set(info.objets.map(assainir)) }));
  const clones = new Map(); let parSommets = 0;
  const materiaux = new Map(); let sansUV = 0, sansEnsemble = 0;
  racine.traverse(o => {
    if (!o.isMesh) return;
    const noms = nomNoeud(o);
    const s = sommets.find(x => noms.some(n => x.noms.has(n)));
    if (s && o.geometry.attributes.color) {
      const intensite = Math.PI / s.info.echelle * exposition;
      const remplacer = m => {
        if (!clones.has(m)) clones.set(m, materiauSommets(m, intensite));
        return clones.get(m);
      };
      o.material = Array.isArray(o.material) ? o.material.map(remplacer) : remplacer(o.material);
      o.userData.ensembleLumiere = 'sommets'; parSommets++; return;
    }
    const e = ensembles.find(x => noms.some(n => x.noms.has(n)));
    if (!e) { sansEnsemble++; return; }
    if (!o.geometry.attributes.uv1) { sansUV++; return; }
    o.userData.ensembleLumiere = e.cle;
    for (const m of [].concat(o.material)) {
      if (materiaux.has(m) && materiaux.get(m) !== e) console.warn('[visite] matériau partagé entre lightmaps', m.name);
      materiaux.set(m, e);
    }
  });
  for (const [m, e] of materiaux) {
    m.lightMap = e.tex;
    m.lightMapIntensity = Math.PI / e.info.echelle * exposition;
    m.userData.lightMapBase = m.lightMapIntensity;
    m.needsUpdate = true;
  }
  return { materiaux: [...materiaux.keys(), ...clones.values()], sansUV, sansEnsemble, parSommets };
}

// Copie du matériau qui lit la lumière précalculée dans les couleurs de sommets, exactement comme une
// lightmap : irradiance += couleur × intensité (three.js multiplie ensuite par albedo / π).
function materiauSommets(m, intensite) {
  const c = m.clone();
  c.vertexColors = false; c.lightMap = null;
  const u = { value: intensite };
  c.userData.lumiereSommets = u; c.userData.lightMapBase = intensite;
  c.onBeforeCompile = sh => {
    sh.uniforms.uLumiere = u;
    sh.vertexShader = 'attribute vec4 color;\nvarying vec3 vLumiere;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvLumiere = color.rgb;');
    sh.fragmentShader = 'uniform float uLumiere;\nvarying vec3 vLumiere;\n' +
      sh.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n\tirradiance += vLumiere * uLumiere;');
  };
  c.customProgramCacheKey = () => 'lumiere-sommets';
  return c;
}

// ------------------------------------------------------------------ matériaux
// meta : metadonnees_export.json ; base : dossier de l'export (reliefs)
export async function adapterMateriaux(racine, meta, base) {
  const journal = { teintes: [], reliefs: [], verres: [], ciel: [], metaux: [] };
  const teintes = meta.teintes || {}, reliefs = meta.reliefs || {};
  const chargeur = new THREE.TextureLoader();
  const cacheReliefs = {};
  const vus = new Set();
  const taches = [];
  racine.traverse(o => {
    if (!o.isMesh) return;
    const mats = [].concat(o.material);
    mats.forEach((m, idx) => {
      // Ciel : émission précalculée -> matériau non éclairé (aucun coût de lumière)
      if (m.emissiveMap && m.color && m.color.r + m.color.g + m.color.b < 0.01) {
        // double face : les normales du dôme regardent vers l'extérieur (vu de l'intérieur, il était éliminé
        // et l'on ne voyait que la couleur de fond, sans nuages)
        const b = new THREE.MeshBasicMaterial({ map: m.emissiveMap, name: m.name, fog: false, toneMapped: true, side: THREE.DoubleSide });
        b.map.colorSpace = THREE.SRGBColorSpace;
        if (Array.isArray(o.material)) o.material[idx] = b; else o.material = b;
        o.renderOrder = -10; o.userData.ciel = true;
        journal.ciel.push(m.name); return;
      }
      if (vus.has(m) || !m.isMeshStandardMaterial) return;
      vus.add(m);
      const n = normaliser(m.name);
      // Teinte multiplicative des bois (Mix « Multiplier » de Blender), en espace linéaire comme Cycles
      const t = teintes[m.name];
      if (t) { m.color.setRGB(t[0], t[1], t[2]); journal.teintes.push(m.name); }
      // Relief : image de relief dédiée (moquette, mur, grilles, tuiles) ou texture de couleur (bois)
      const r = reliefs[m.name];
      if (r && (r.fichier || m.map)) {
        const echelle = Math.min(1.2, 0.6 + r.force * 2.0);
        if (r.fichier) {
          taches.push((cacheReliefs[r.fichier] ||= chargeur.loadAsync(base + r.fichier)).then(tex => {
            tex.flipY = false; tex.colorSpace = THREE.NoColorSpace;
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            m.bumpMap = tex; m.bumpScale = echelle; m.needsUpdate = true;
          }).catch(e => console.warn('[visite] relief absent', r.fichier, e)));
        } else { m.bumpMap = m.map; m.bumpScale = echelle * 0.5; }
        journal.reliefs.push(m.name);
      }
      // Vitrages : verre très transparent sans écriture de profondeur (réglage Bruxelles) ;
      // capot de la platine : plexiglas fumé conservé avec son opacité.
      if (m.transparent || m.opacity < 1) {
        m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide;
        if (n.includes('verre')) { m.opacity = Math.max(0.10, Math.min(m.opacity, 0.20)); m.roughness = 0.05; m.metalness = 0.0; }
        else m.opacity = Math.max(0.25, Math.min(m.opacity, 0.6));
        journal.verres.push(`${m.name} (opacité ${m.opacity.toFixed(2)})`);
      }
      if (m.metalness >= 0.6) journal.metaux.push(m.name);
      m.needsUpdate = true;
    });
  });
  await Promise.all(taches);
  return journal;
}
