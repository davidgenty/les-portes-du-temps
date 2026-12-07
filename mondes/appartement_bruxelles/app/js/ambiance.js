// P002.1 — Ambiance : éclairage précalculé (lightmap) et matériaux affinés.
// Tout est appliqué au chargement, dans le navigateur. Le modèle GLB et ses couleurs validées
// ne sont pas modifiés : on ajoute seulement de la lumière précalculée, un grain très discret,
// un léger relief tiré des textures existantes et des réglages de brillance.
import * as THREE from 'three';

const normaliser = s => (s || '').toLowerCase();

// ------------------------------------------------------------------ lumière précalculée
// La lightmap contient la lumière diffuse (directe + indirecte) calculée par Cycles, encodée en sRGB
// et multipliée par « echelle ». three.js calcule : albedo / π × lightMap × intensité.
export function appliquerLightmap(racine, texture, echelle, exposition = 1.0) {
  texture.flipY = false;                       // convention glTF, comme les autres textures du modèle
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.channel = 1;                         // second jeu d'UV (TEXCOORD_1)
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  const intensite = Math.PI / echelle * exposition;
  const materiaux = new Set();
  let sansUV = 0;
  racine.traverse(o => {
    if (!o.isMesh) return;
    if (!o.geometry.attributes.uv1) { sansUV++; return; }
    for (const m of [].concat(o.material)) materiaux.add(m);
  });
  for (const m of materiaux) {
    m.lightMap = texture;
    m.lightMapIntensity = intensite;
    m.userData.lightMapBase = intensite;
    m.needsUpdate = true;
  }
  return { materiaux: [...materiaux], sansUV, intensite };
}

// ------------------------------------------------------------------ grain de peinture
// Bruit procédural en coordonnées monde (pas besoin d'UV) : ±3 % de variation, trois échelles.
const GLSL_BRUIT = /* glsl */`
varying vec3 vPosMonde;
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vbruit(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

function ajouterGrain(m, force) {
  m.onBeforeCompile = sh => {
    sh.uniforms.forceGrain = { value: force };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPosMonde;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPosMonde = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float forceGrain;\n' + GLSL_BRUIT)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float grain = (vbruit(vPosMonde * 0.7) - 0.5) * 0.9 + (vbruit(vPosMonde * 7.0) - 0.5) * 0.6 + (vbruit(vPosMonde * 45.0) - 0.5) * 0.5;
        diffuseColor.rgb *= 1.0 + grain * forceGrain;`);
  };
  m.customProgramCacheKey = () => 'grain' + force;
  m.needsUpdate = true;
}

// ------------------------------------------------------------------ matériaux
export function affinerMateriaux(racine) {
  const vus = new Set(), journal = {};
  const note = (cle, nom) => { (journal[cle] = journal[cle] || []).push(nom); };
  racine.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (vus.has(m) || !m.isMeshStandardMaterial) continue;
      vus.add(m);
      const n = normaliser(m.name);
      // Peintures murales et plafonds : grain discret, mat
      if (n.includes('rouge framboise') || n.includes('rouge terre cuite') || n.includes('plafonds blanc')
          || n.includes('séparatif') || n.includes('aplat (visite)')) {
        ajouterGrain(m, n.includes('plafond') ? 0.035 : 0.05);
        m.roughness = Math.max(m.roughness, 0.85);
        note('grain de peinture', m.name);
      }
      // Sols et carrelages : relief léger à partir de la texture existante, brillance dosée
      const relief = [
        ['parquet', 0.9, 0.55], ['sol clair', 0.6, 0.45], ['terre cuite', 1.0, 0.7],
        ['faïence', -1.2, 0.32], ['crédence', -1.0, 0.36], ['béton', 1.2, 0.9], ['brique', 1.4, 0.85],
      ];
      for (const [cle, bosse, rugo] of relief) {
        if (n.includes(cle) && m.map && !n.includes('aplat')) {
          m.bumpMap = m.map; m.bumpScale = bosse; m.roughness = rugo;
          note('relief et brillance', m.name);
        }
      }
      // Métaux : aluminium satiné, chromes, inox
      if (n.includes('alumin') || n.includes('quincaillerie')) { m.metalness = 0.75; m.roughness = 0.38; note('aluminium satiné', m.name); }
      if (n.includes('chrome')) { m.metalness = 1.0; m.roughness = 0.14; note('chrome', m.name); }
      if (n.includes('inox') || n.includes('acier')) { m.metalness = 0.85; m.roughness = 0.32; note('inox / acier', m.name); }
      // P002.2 — bois précalculés depuis Blender (veinage réel) : finition satinée, relief très léger
      if (m.map && (n.includes('chêne') || n.includes('noyer') || n.includes('placage') || n.includes('bois brun') || n.includes('étagères'))) {
        m.roughness = 0.52; m.bumpMap = m.map; m.bumpScale = 0.35; note('bois précalculé satiné', m.name);
      }
      // P002.2 — retouches : éviter l'aspect plastique
      if (n.includes('papier floral') && m.map) { m.roughness = 0.9; m.bumpMap = m.map; m.bumpScale = 0.15; note('papier peint mat', m.name); }
      if (n.includes('toile turquoise') || n.includes('ourlet turquoise')) { m.roughness = 0.85; note('toile mate', m.name); }
      if (n.includes('toile blanche ajourée') || n.includes('volant')) { m.roughness = 0.6; note('nappe', m.name); }
      // Plinthes : nettes, satinées
      if (n.includes('plinthes')) { m.roughness = 0.5; note('plinthes satinées', m.name); }
      // Émail sanitaire et plan de travail : légère brillance
      if (n.includes('émail')) { m.roughness = 0.24; note('brillance émail', m.name); }
      if (n.includes('plan de travail')) { m.roughness = 0.38; note('plan de travail satiné', m.name); }
      m.needsUpdate = true;
    }
  });
  return journal;
}

// ------------------------------------------------------------------ reflets des vitres
// Une seule capture de la vue extérieure (cube de 128 px) sert de reflet discret aux vitrages.
export function refletsVitres(renderer, scene, racine, positionThree) {
  const rt = new THREE.WebGLCubeRenderTarget(128);
  const cam = new THREE.CubeCamera(0.5, 4000, rt);
  cam.position.copy(positionThree);
  const visible = racine.visible;
  racine.visible = false;
  cam.update(renderer, scene);
  racine.visible = visible;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromCubemap(rt.texture).texture;
  pmrem.dispose(); rt.dispose();
  let nb = 0;
  racine.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!normaliser(m.name).includes('verre') || m.userData.reflet) continue;
      m.userData.reflet = true;
      m.envMap = env; m.envMapIntensity = 1.6;
      m.roughness = 0.04; m.metalness = 0.0;
      m.opacity = Math.max(m.opacity, 0.18);
      m.needsUpdate = true; nb++;
    }
  });
  return { texture: env, nb };
}

// ------------------------------------------------------------------ verre fumé du garde-corps (P002.5)
// Panneaux en verre / plexi légèrement fumé : on voit la rue au travers quand on regarde de face ou
// vers le bas depuis la terrasse ; vus en biais (depuis la rue, en contre-plongée) ils deviennent plus
// couvrants et reflètent le ciel (effet de Fresnel). Un seul calcul par pixel, sans rendu supplémentaire.
export const VERRE_FUME = {
  couleur: 0x1d2321,      // gris fumé à peine vert
  opacite: 0.30,          // regard de face : 70 % de la rue passe au travers
  opaciteRasante: 0.88,   // regard très rasant : surtout le reflet du ciel
  rugosite: 0.06,
};
export function panneauxFumes(racine) {
  const mats = new Set();
  racine.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (normaliser(m.name).includes('plexi fumé')) mats.add(m);
  });
  for (const m of mats) {
    m.color.setHex(VERRE_FUME.couleur);
    m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide;
    m.opacity = VERRE_FUME.opacite; m.roughness = VERRE_FUME.rugosite; m.metalness = 0.0;
    if (m.map) m.map = null;
    m.onBeforeCompile = sh => {
      sh.uniforms.opaciteRasante = { value: VERRE_FUME.opaciteRasante };
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float opaciteRasante;')
        .replace('#include <opaque_fragment>', `
          float cosV = clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 );
          diffuseColor.a = mix( diffuseColor.a, opaciteRasante, pow( 1.0 - cosV, 3.0 ) );
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'plexiFume';
    m.needsUpdate = true;
  }
  return [...mats];
}

// ------------------------------------------------------------------ respiration de la lumière
// Variation très lente (±3 %) de la lumière du jour, comme des nuages qui passent.
export function respiration(t) {
  return 1 + 0.022 * Math.sin(t * 0.083) + 0.012 * Math.sin(t * 0.029 + 1.3);
}

// ------------------------------------------------------------------ miroirs (P002.2)
// Reflet STATIQUE : la pièce est capturée une fois au chargement depuis le miroir (cube de 256 px),
// puis l'image est corrigée en parallaxe à l'aide de la boîte de la pièce (« box projection »).
// Ce n'est pas un miroir dynamique : le visiteur ne s'y voit pas et les objets ne bougent pas dedans.
const PARALLAXE = /* glsl */`
uniform vec3 boiteMin; uniform vec3 boiteMax; uniform vec3 boiteCapture;
varying vec3 vPosMondeM;
vec3 boiteProjetee( vec3 v ) {
  vec3 d = normalize( v );
  vec3 t1 = ( boiteMax - vPosMondeM ) / d, t2 = ( boiteMin - vPosMondeM ) / d;
  vec3 tm = max( t1, t2 );
  float t = min( min( tm.x, tm.y ), tm.z );
  return ( vPosMondeM + d * t ) - boiteCapture;
}`;

export function refletsMiroirs(renderer, scene, racine, specs, avantCapture) {
  const miroirs = [];
  racine.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (normaliser(m.name).includes('miroir')) miroirs.push(m); });
  const etat = [];
  for (const sp of specs) {
    const cibles = miroirs.filter(m => normaliser(m.name).includes(sp.materiau));
    if (!cibles.length) continue;
    const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const cam = new THREE.CubeCamera(0.05, 4000, rt);
    cam.position.copy(sp.capture);
    miroirs.forEach(m => (m.visible = false));
    if (avantCapture) avantCapture(sp.capture);
    cam.update(renderer, scene);
    miroirs.forEach(m => (m.visible = true));
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromCubemap(rt.texture).texture; pmrem.dispose(); rt.dispose();
    for (const m of cibles) {
      const sauve = { color: m.color.clone(), metalness: m.metalness, roughness: m.roughness, map: m.map, envMap: m.envMap };
      const appliquer = actif => {
        if (actif) {
          m.envMap = env; m.envMapIntensity = 1.0; m.metalness = 1.0; m.roughness = 0.03; m.map = null;
          m.color.setRGB(0.92, 0.93, 0.94);
          m.onBeforeCompile = sh => {
            sh.uniforms.boiteMin = { value: sp.boite.min }; sh.uniforms.boiteMax = { value: sp.boite.max };
            sh.uniforms.boiteCapture = { value: sp.capture };
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPosMondeM;')
              .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPosMondeM = (modelMatrix * vec4(transformed, 1.0)).xyz;');
            const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
              'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
              'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );\n\t\t\treflectVec = boiteProjetee( reflectVec );');
            sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARALLAXE)
              .replace('#include <envmap_physical_pars_fragment>', chunk);
          };
          m.customProgramCacheKey = () => 'miroir-' + sp.materiau;
          m.userData.reflet = true;
        } else {
          Object.assign(m, { metalness: 0.25, roughness: 0.18, map: null, envMap: null });
          m.color.setHex(0xaeb8bf); m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'miroir-gris';
        }
        m.needsUpdate = true;
      };
      etat.push(appliquer);
    }
  }
  return { reglerMiroirs: actif => etat.forEach(f => f(actif)), nb: etat.length };
}
