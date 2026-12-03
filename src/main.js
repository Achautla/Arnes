// Arnés · Fase 1: escena, viñetas, maniquí posable, cámaras, luz, semirender y exportación
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { DEG, RAD, clamp, uid, clone, round, escapeHtml as esc, saveFile, kelvinToColor as kelvinColor, paint, TEXTURES, SKIN_TONES } from "./util.js";
import * as M from "./mannequin.js";
import { POSE_LIBRARY, POSE_CATS } from "./poses.js";
import { PRIMITIVES, PROPS, EXTRA_PROPS, TERRAIN, TERRAIN_TYPES, ALL_PROPS, buildProp } from "./props.js";
import { SET_PIECES } from "./props2.js";
import { LIGHT_TYPES, newLight, buildLight, buildLightIcon, presetNoir, presetDay, presetSunset, presetMoon, presetNeon, presetFire, presetBacklight, presetUnder, presetBlinds, PRESETS, GOBOS } from "./lights.js";
import { Composer, renderToBlob, MODES, LIGHT_NOTES, STYLE_KEYS, BASE_STYLES, FX } from "./render.js";
import { applyAtmosphere, aspectOf, sceneFor, disposeScene, sceneSpan } from "./scenes.js";
import { SCENARIOS, SCENARIO_GROUPS } from "./scenarios.js";
import { SPECIES } from "./plants.js";
import { SHAPES, OBJECT_PRESETS, newPart, myObjects, writeMyObjects } from "./objects.js";
import { ATMOS, applyAtmo } from "./atmos.js";
import { applyHolds } from "./scenes.js";
import { createPageEditor, styleView, FORMATS, newPage } from "./page.js";
import { detectLocal, detectAI, readingOrder, toPagePanels } from "./pageread.js";
import { readPanel, KP_LABELS } from "./scenebuild.js";
import { Store, ASPECTS, newVineta, defaultView, defaultCamera } from "./store.js";
import { buildExample } from "./example.js";
import { createHome } from "./home.js";
import * as share from "./share.js";
import { gatherObstacles, deformSkin, resetSkin } from "./contact.js";
import { dress, GARMENTS, MATERIALS, FOLD_TYPES, newGarment, HAIR_STYLES, CLOTH_TEX } from "./cloth.js";
import { equip, ACCESSORIES, MATERIALS as ACC_MATS, FINGER_NAMES, newAccessory } from "./accessories.js";
import * as cloud from "./cloud.js";
import { putModel, syncUp as modelSyncUp, MAX_MODEL, externalizeModels, inlineModels } from "./models.js";
import { optimizeGlb } from "./glbopt.js";
import { analyzeLocal, analyzeAI, AI_DEFAULT_MODEL } from "./calibrate.js";
import { drawStrokes, aiFinish, AI_IMAGE_MODEL, extractStrokes, loadBrushes } from "./strokes.js";
import { makeVideo } from "./video.js";
import { loadHuman, humanReady, attachHuman, humanDims, DEFAULT_HUMAN, yearsToAge, ageToYears, sculptAt, encodeSculpt } from "./human.js";
import { dressHuman, equipHuman, humanShellAcc } from "./humandress.js";
import * as T from "./taller.js";
import { learnStyle, drawInStyle, describeStyle, STYLE_PARAMS, getParam, setParam, mixStyles } from "./style.js";
import { aiReady, chain as aiChain, PROVIDERS } from "./ai.js";
import { openAiWindow } from "./aiwin.js";
import { PUB_KINDS } from "./cloud.js";
import { TEMPLATES as C_TPL, SURFACES as C_SURF, ARMORS as C_ARMOR, QUICK_POSES as C_POSES, newCreatureParams, buildCreature, setCreatureStyle, quickPose, creatureJoints, applyCreaturePose, creatureFromDrawing } from "./creature.js";

const PAPER = 0xf1f0ec, DARK = 0x111214, BLUE = 0x7cc0ea, BLUE_DEEP = 0x3e7fb0;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = matchMedia("(pointer: coarse)").matches;
const desktop = matchMedia("(min-width: 900px)");
const $ = s => document.querySelector(s);

// ---------------------------------------------------------------- Escena
const viewport = $("#viewport");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.75 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.prepend(renderer.domElement);
const composer = new Composer(renderer);

const scene = new THREE.Scene();
const overlay = new THREE.Scene();
const content = new THREE.Group(); scene.add(content);
const lightGroup = new THREE.Group(); scene.add(lightGroup);
const iconGroup = new THREE.Group(); overlay.add(iconGroup);

const camera = new THREE.PerspectiveCamera(40, 1, 0.03, 200);

const floorMat = new THREE.MeshStandardMaterial({ color: PAPER, roughness: 1 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), floorMat);
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.userData.floor = true;
scene.add(floor);

const grid = new THREE.Group();
const minor = new THREE.GridHelper(10, 100, BLUE, BLUE);
minor.material.transparent = true; minor.material.opacity = 0.28;
const major = new THREE.GridHelper(20, 20, BLUE_DEEP, BLUE);
major.material.transparent = true; major.material.opacity = 0.7;
minor.position.y = 0.001; major.position.y = 0.002;
grid.add(minor, major); scene.add(grid);

const ruler = new THREE.Group(); scene.add(ruler);

// Ayudas de pose (encima de todo)
const HANDLE_KIND = { wrist_L: "end", wrist_R: "end", ankle_L: "end", ankle_R: "end", hips: "core", chest: "core", head: "core", elbow_L: "pole", elbow_R: "pole", knee_L: "pole", knee_R: "pole" };
const hMat = c => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 0.92 });
const handleMats = { end: hMat(0x2f8fd8), core: hMat(0x8e5bd6), pole: hMat(0xe0873b), pin: hMat(0xd9443a) };
const handleRing = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true });
const handles = {};
for (const [n, kind] of Object.entries(HANDLE_KIND)) {
  const g = new THREE.Group();
  const s = new THREE.Mesh(new THREE.SphereGeometry(kind === "pole" ? 0.8 : 1, 16, 12), handleMats[kind]);
  const r = new THREE.Mesh(new THREE.SphereGeometry(kind === "pole" ? 1.05 : 1.25, 16, 12), handleRing);
  r.renderOrder = 19; s.renderOrder = 20;
  g.add(r, s); g.userData.handle = n; g.userData.core = s; g.userData.kind = kind; s.userData.handle = n; r.userData.handle = n;
  g.visible = false; overlay.add(g); handles[n] = g;
}
const actionLine = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xe0563b, depthTest: false, transparent: true, opacity: 0.85 }));
actionLine.renderOrder = 15; actionLine.visible = false; overlay.add(actionLine);
const comMarker = new THREE.Group();
const comDisc = new THREE.Mesh(new THREE.RingGeometry(0.03, 0.05, 32), new THREE.MeshBasicMaterial({ color: 0x2e9e5b, depthTest: false, transparent: true, side: THREE.DoubleSide }));
comDisc.rotation.x = -Math.PI / 2;
const comLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), new THREE.LineDashedMaterial({ color: 0x2e9e5b, dashSize: 0.03, gapSize: 0.02, depthTest: false, transparent: true }));
comMarker.add(comDisc, comLine); comMarker.renderOrder = 16; comMarker.visible = false; overlay.add(comMarker);

// Controles: primero los nuestros y el gizmo, al final la órbita (así pueden detenerla)
const tcontrols = new TransformControls(camera, renderer.domElement);
tcontrols.size = coarse ? 1.35 : 1;
overlay.add(tcontrols);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 0.15; controls.maxDistance = 30;
controls.maxPolarAngle = Math.PI * 0.96;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
// Rueda propia: OrbitControls da el mismo salto por cada evento, y los ratones de giro fino o los
// touchpads mandan decenas de eventos por muesca (medio giro = kilómetros). Aquí cuenta cuánto giró.
let wheelEnd = 0;
renderer.domElement.parentElement.addEventListener("wheel", e => {
  if (e.target !== renderer.domElement || ui.through) return;
  e.preventDefault(); e.stopPropagation();
  const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
  const f = Math.exp(clamp(px, -240, 240) * (e.ctrlKey ? 0.004 : 0.0012));
  const off = camera.position.clone().sub(controls.target);
  const dist = clamp(off.length() * f, controls.minDistance, controls.maxDistance);
  camera.position.copy(controls.target).addScaledVector(off.normalize(), dist);
  tween = null; markDirty();
  clearTimeout(wheelEnd); wheelEnd = setTimeout(() => { storeCamera(); store.touch(); }, 250);
}, { capture: true, passive: false });

// ---------------------------------------------------------------- Estado
const store = new Store();
const ui = {
  tab: "escena", sel: null, joint: null, tmode: "translate", pinFeet: true,
  clipboardPose: null, through: false, rings: false, sym: false, finger: "index", handSide: "L", dirty: 3, exportOpen: false, status: "",
};
const world = new Map();   // id → THREE.Group (objetos)
const figs = new Map();    // id → figura del maniquí
const lights = new Map();  // id → { light, icon }

const findObj = id => store.v.objects.find(o => o.id === id);
const findLight = id => store.v.lights.find(o => o.id === id);
const selObj = () => (ui.sel ? findObj(ui.sel) : null);
const selLight = () => (ui.sel ? findLight(ui.sel) : null);
const markDirty = (n = 2) => { ui.dirty = Math.max(ui.dirty, n); };

function hScale(fig) { return fig.d.H / 1.75; }

function buildObject(o) {
  let g;
  if (o.kind === "figure") {
    o.face ??= clone(M.DEFAULT_FACE); o.pins ??= {}; o.anchors ??= {};
    const real = o.human && humanReady();
    const fig = M.buildFigure(real ? { ...o.params, dims: humanDims(o.human) } : o.params);
    M.applyPose(fig, o.pose, o.relaxed);
    M.applyFace(fig, o.face);
    if (real) { attachHuman(fig, o.human, o.face); fig.human.setStyle(store.v.view.mode !== "clay", o.color, o.hair?.color); }
    else if (o.human) needHuman();
    figs.set(o.id, fig);
    g = fig.root;
    g.position.fromArray(o.pos); g.rotation.set(0, (o.rotY || 0) * DEG, 0);
    fig.root.userData.isFigure = true;
    if (fig.human || o.clothes?.length || hasHair(o) || o.tex === "piel") dressFig(o, fig);
    if (o.accessories?.length) fig.acc = fig.human ? equipHuman(fig, o.accessories, { useColor: store.v.view.mode !== "clay" }, equip) : equip(fig, o.accessories, { useColor: store.v.view.mode !== "clay" });
  } else if (o.kind === "creature") {
    g = buildCreature(o);
    g.position.fromArray(o.pos); g.rotation.set(...(o.rot || [0, 0, 0]).map(d => d * DEG)); g.scale.fromArray(o.scale || [1, 1, 1]);
    setCreatureStyle(g, !["clay", "grabado"].includes(store.v.view.mode), o.color);
  } else {
    g = buildProp(o.type, o.params);
    g.position.fromArray(o.pos);
    g.rotation.set(...(o.rot || [0, 0, 0]).map(d => d * DEG));
    g.scale.fromArray(o.scale || [1, 1, 1]);
  }
  g.userData.objId = o.id;
  g.traverse(c => { c.userData.objId = o.id; });
  if (o.kind !== "creature" && (o.color || o.tex || g.userData.parts)) paint(g, o.color || null, !["clay", "grabado"].includes(store.v.view.mode), o.tex);
  if (store.v.view.forms && o.kind === "figure") addForms(g);
  g.updateMatrixWorld(true);
  world.set(o.id, g); content.add(g);
  return g;
}
// El cuerpo realista se descarga la primera vez que hace falta; mientras tanto se ve el maniquí
let humanPending = false;
function needHuman() {
  if (humanPending) return; humanPending = true;
  loadHuman().then(() => {
    for (const o of store.v.objects) if (o.kind === "figure" && o.human) rebuildObject(o);
    buildRuler(); renderPanel(); markDirty(3); if (ui.tab === "pagina") pageEd.draw();
  }).catch(() => { humanPending = false; toast("No se pudo cargar el cuerpo realista. Revisa tu conexión; mientras tanto se usa el maniquí."); });
}
function dressFig(o, fig) {
  const v = store.v.view;
  if (fig.human) {
    fig.dress?.dispose();
    const sa = humanShellAcc(o.accessories);
    fig.dress = dressHuman(fig, o.clothes || [], { hair: o.hair, facial: o.human.facial, sleeves: o.human.sleeves, prosthesis: o.human.prosthesis, footwear: sa.footwear || o.human.footwear, footColor: sa.footColor, gloves: sa.gloves, useColor: v.mode !== "clay" });
    fig.root.traverse(c => { c.userData.objId = o.id; });
    return;
  }
  fig.root.updateMatrixWorld(true);
  resetSkin(fig); // la ropa se mide sobre el cuerpo sin aplastar
  fig.dress?.dispose();
  const skin = o.tex === "piel" ? [{ id: "piel", type: "piel", color: o.color || "#c99a76", mat: "piel", ease: 0.15 }] : [];
  const clothes = [...skin, ...(o.clothes || [])];
  fig.dress = clothes.length || hasHair(o) ? dress(fig, clothes, { obstacles: () => obstaclesFor(fig), hair: o.hair, quality: v.clothQ, useColor: v.mode !== "clay", map: !!v.tension, wind: v.wind || 0, windDir: v.windDir || 0 }) : null;
  fig.root.traverse(c => { c.userData.objId = o.id; });
}
// Tipos de cuerpo de partida: proporción, complexión y postura. Se ajustan después con los controles
const BODY_TYPES = {
  nino: { label: "Niño (8 años)", params: { height: 128, heads: 5.6, build: 0.3, shape: 0.35 } },
  joven: { label: "Joven", params: { height: 168, heads: 7.2, build: 0.4, shape: 0.15 } },
  adulto: { label: "Adulto", params: { height: 176, heads: 7.5, build: 0.5, shape: 0 } },
  mujer: { label: "Mujer", params: { height: 165, heads: 7.5, build: 0.4, shape: 1 } },
  viejo: { label: "Persona mayor", params: { height: 168, heads: 7.2, build: 0.38, shape: 0.15 }, posture: { spine2: [10, 0, 0], spine3: [8, 0, 0], neck1: [-6, 0, 0], head: [-6, 0, 0] } },
  heroico: { label: "Heroico (musculoso natural)", params: { height: 186, heads: 8, build: 1, shape: 0 } },
};
const hasHair = o => !!(o.hair && o.hair.style && o.hair.style !== "ninguno");
const defaultClothQ = matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency || 8) <= 4 ? "media" : "alta";
const OUTFITS = {
  noir: { label: "Detective noir", items: ["pantalon", "camisa", "gabardina"] },
  formal: { label: "Traje", items: ["pantalon", "camisa", "saco"] },
  casual: { label: "Camisa y pantalón", items: ["pantalon", "camisa"] },
  vestido: { label: "Vestido", items: ["vestido"] },
  heroe: { label: "Capa", items: ["pantalon", "camisa", "capa"] },
};
function rebuildObject(o) {
  const old = world.get(o.id);
  if (old) { content.remove(old); disposeTree(old); if (old.userData.isCreature) old.traverse(m => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose?.(); } }); }
  figs.delete(o.id);
  const g = buildObject(o);
  if (ui.sel === o.id) attachGizmo();
  return g;
}
function disposeTree() { /* las geometrías se comparten entre figuras: no se liberan */ }

function rebuildLights() {
  lightGroup.clear(); iconGroup.clear(); lights.clear();
  const low = coarse;
  if (!store.v.lights.length) { // sin luces todo se vería negro: luz de cortesía, no se guarda
    const amb = new THREE.HemisphereLight(0xffffff, 0x8a8070, 1.1), sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(3, 6, 4); lightGroup.add(amb, sun);
  }
  for (const def of store.v.lights) {
    const light = buildLight(def, low, sceneSpan(store.v.objects));
    lightGroup.add(light); if (light.target) lightGroup.add(light.target);
    const icon = buildLightIcon(def);
    icon.visible = def.type !== "ambiente";
    iconGroup.add(icon);
    lights.set(def.id, { light, icon });
  }
  // el gizmo no puede quedar pegado al icono viejo de una luz (avisaba en cada cuadro)
  if (tcontrols.object?.userData.lightId) attachGizmo();
}
function applyBackground() {
  const v = store.v.view, dark = v.background === "oscuro", span = sceneSpan(store.v.objects);
  applyAtmosphere(scene, v, span);
  floor.scale.setScalar(span); camera.far = 200 * span; camera.near = 0.03 * Math.sqrt(span); camera.updateProjectionMatrix(); controls.maxDistance = 30 * span;
  minor.material.opacity = dark ? 0.12 : 0.28; major.material.opacity = dark ? 0.3 : 0.7;
  grid.visible = !!v.grid;
  const terrain = [...world.values()].some(g => g.userData.hidesFloor);
  floor.visible = v.floor !== false && !terrain;
}
function repaintAll() {
  const useColor = !["clay", "grabado"].includes(store.v.view.mode);
  for (const f of figs.values()) { f.dress?.setStyle({ color: useColor, map: !!store.v.view.tension }); f.acc?.setStyle(useColor); }
  for (const o of store.v.objects) { const g = world.get(o.id); if (g && o.kind === "creature") { setCreatureStyle(g, useColor, o.color); continue; } if (g) paint(g, o.color || null, useColor, o.tex); figs.get(o.id)?.human?.setStyle(useColor, o.color, o.hair?.color); }
}
// Formas básicas: cajas de construcción sobre cada parte del cuerpo (ayuda para dibujar)
const formsMat = new THREE.LineBasicMaterial({ color: 0x3e7fb0, transparent: true, opacity: 0.85 });
function addForms(root) {
  root.traverse(m => {
    if (!m.isMesh || !m.userData.mass || m.userData.forms) return;
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox, size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)), formsMat);
    box.position.copy(c); box.userData.formsLine = true; box.raycast = () => {};
    m.add(box); m.userData.forms = box;
  });
}
function rebuildScene() {
  tcontrols.detach();
  for (const g of world.values()) { content.remove(g); disposeTree(g); }
  world.clear(); figs.clear();
  for (const o of store.v.objects) buildObject(o);
  rebuildLights();
  applyBackground();
  if (ui.sel && !findObj(ui.sel) && !findLight(ui.sel)) { ui.sel = null; ui.joint = null; }
  applyCameraState();
  attachGizmo();
  buildRuler();
  markDirty(3);
}

// ---------------------------------------------------------------- Cámara y marco
const frameEl = $("#frame"), svg = $("#guides");
let frameRect = { x: 0, y: 0, w: 1, h: 1 };
function frameAspect() { return aspectOf(store.v.camera, viewport.clientWidth / viewport.clientHeight); }
function fovFrame() { return 2 * Math.atan(12 / store.v.camera.mm); }
function layoutFrame() {
  const vw = viewport.clientWidth, vh = viewport.clientHeight, pad = ui.through ? 0 : 14;
  const A = frameAspect(), aw = vw - 2 * pad, ah = vh - 2 * pad;
  let fw, fh;
  if (A > aw / ah) { fw = aw; fh = aw / A; } else { fh = ah; fw = ah * A; }
  frameRect = { x: (vw - fw) / 2, y: (vh - fh) / 2, w: fw, h: fh };
  Object.assign(frameEl.style, { left: frameRect.x + "px", top: frameRect.y + "px", width: fw + "px", height: fh + "px" });
  camera.aspect = vw / vh;
  camera.fov = 2 * Math.atan(Math.tan(fovFrame() / 2) * vh / fh) * RAD;
  camera.updateProjectionMatrix();
}
function exportCamera() {
  const c = new THREE.PerspectiveCamera(fovFrame() * RAD, frameAspect(), camera.near, camera.far);
  c.position.copy(camera.position); c.quaternion.copy(camera.quaternion); c.updateMatrixWorld(true);
  return c;
}
function applyCameraState() {
  const c = store.v.camera;
  camera.position.fromArray(c.pos); controls.target.fromArray(c.target);
  layoutFrame(); syncLensUI();
}
function storeCamera() {
  const c = store.v.camera;
  c.pos = camera.position.toArray().map(v => round(v, 3));
  c.target = controls.target.toArray().map(v => round(v, 3));
}
let tween = null;
function goTo(pos, target, roll) {
  const c = store.v.camera;
  if (roll !== undefined) c.roll = roll;
  if (reduceMotion || ui.instant) { tween = null; camera.position.copy(pos); controls.target.copy(target); controls.update(); camera.updateMatrixWorld(true); storeCamera(); store.touch(); markDirty(); return; }
  tween = { t0: performance.now(), dur: 520, fromP: camera.position.clone(), fromT: controls.target.clone(), toP: pos.clone(), toT: target.clone() };
}
function stepTween(now) {
  if (!tween) return;
  const k = Math.min(1, (now - tween.t0) / tween.dur), e = 1 - Math.pow(1 - k, 3);
  camera.position.lerpVectors(tween.fromP, tween.toP, e);
  controls.target.lerpVectors(tween.fromT, tween.toT, e);
  markDirty();
  if (k === 1) { tween = null; storeCamera(); store.touch(); }
}
// Encuadrar: vuelve a mostrar lo seleccionado (o toda la escena) sin cambiar el lado desde donde se mira
function frameView() {
  const box = new THREE.Box3();
  const sel = ui.sel && world.get(ui.sel);
  if (sel) box.setFromObject(sel);
  else {
    // sin selección: primero los personajes (lo que se dibuja); si no hay, toda la escena
    const people = store.v.objects.filter(o => o.kind === "figure").map(o => world.get(o.id)).filter(Boolean);
    for (const g of people.length ? people : world.values()) if (!g.userData.hidesFloor) box.expandByObject(g);
  }
  if (box.isEmpty()) box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1.8, 1));
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.25, box.getSize(new THREE.Vector3()).length() / 2);
  // cabe a lo alto y a lo ancho (en el teléfono vertical lo que manda es el ancho)
  const half = Math.min(camera.fov * DEG / 2, Math.atan(Math.tan(camera.fov * DEG / 2) * Math.min(camera.aspect, frameAspect())));
  const dist = clamp(r / Math.sin(half) * 1.08, controls.minDistance, controls.maxDistance);
  const dir = camera.position.clone().sub(controls.target);
  if (dir.lengthSq() < 1e-6 || !isFinite(dir.x)) dir.set(0.4, 0.3, 1);
  dir.normalize(); if (dir.y < -0.2) dir.y = 0.15;
  goTo(c.clone().addScaledVector(dir.normalize(), dist), c);
}
controls.addEventListener("start", () => { tween = null; });
controls.addEventListener("change", () => markDirty());
controls.addEventListener("end", () => { storeCamera(); store.touch(); });
tcontrols.addEventListener("change", () => markDirty());

// Planos predefinidos: encuadran al personaje seleccionado (o al primero)
const SHOTS = {
  detalle: { label: "Detalle", ext: 0.28, at: 0.86 },
  primer: { label: "Primer plano", ext: 0.5, at: 0.9 },
  medio: { label: "Plano medio", ext: 0.9, at: 0.74 },
  americano: { label: "Americano", ext: 1.3, at: 0.62 },
  general: { label: "General", ext: 1.45, at: 0.5 },
};
const ANGLES = { normal: { label: "Normal", el: 4 }, picado: { label: "Picado", el: 38 }, contrapicado: { label: "Contrapicado", el: -28 }, ras: { label: "A ras de piso", el: null } };
function shotFigure() {
  const o = selObj();
  if (o?.kind === "figure") return o;
  return store.v.objects.find(x => x.kind === "figure");
}
function applyShot(shot, angle) {
  const c = store.v.camera;
  shot = shot || c.shot || "medio"; angle = angle || c.angle || "normal";
  c.shot = shot; c.angle = angle;
  const o = shotFigure();
  if (!o) { toast("Agrega un personaje para usar los planos."); return; }
  const fig = figs.get(o.id);
  const S = SHOTS[shot];
  fig.root.updateMatrixWorld(true);
  // Centro: la altura proporcional en el cuerpo real (sigue a la pelvis si está sentado o agachado)
  const head = fig.joints.head.getWorldPosition(new THREE.Vector3()); head.y += fig.d.hh * 0.5;
  const feet = fig.root.position.clone();
  const hips = fig.joints.hips.getWorldPosition(new THREE.Vector3());
  const top = head.y + fig.d.hh * 0.5, span = Math.max(0.3, top - feet.y);
  let center;
  if (shot === "detalle" || shot === "primer") center = head.clone().setY(head.y - (shot === "primer" ? fig.d.hh * 0.6 : 0));
  else center = new THREE.Vector3(hips.x, feet.y + span * S.at, hips.z);
  const ext = S.ext * hScale(fig) * (shot === "general" ? span / (fig.d.H) : 1);
  const dist = (ext / 2) / Math.tan(fovFrame() / 2) * (frameAspect() < 1 ? 1.15 : 1);
  const fwd = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), (o.rotY || 0) * DEG + 22 * DEG);
  let el = ANGLES[angle].el;
  let pos;
  if (angle === "ras") {
    pos = center.clone().addScaledVector(fwd, dist); pos.y = 0.05;
  } else {
    el *= DEG;
    pos = center.clone().addScaledVector(fwd, dist * Math.cos(el)); pos.y = center.y + dist * Math.sin(el);
    if (pos.y < 0.05) pos.y = 0.05;
  }
  goTo(pos, center);
  renderPanel();
}

// ---------------------------------------------------------------- Regla de cabezas
function spriteLabel(text, w = 0.3, color = "#3e7fb0") {
  const c = document.createElement("canvas"); c.width = 512; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = color; g.font = "600 66px 'JetBrains Mono', monospace";
  g.textAlign = "right"; g.textBaseline = "middle"; g.fillText(text, 500, 64);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(w, w / 4, 1); return s;
}
function buildRuler() {
  ruler.clear();
  const o = selObj();
  if (!store.v.view.ruler || o?.kind !== "figure") { ruler.visible = false; return; }
  const fig = figs.get(o.id), { H, hh } = fig.d, heads = o.params.heads;
  const x = -0.42 * hScale(fig);
  const pts = [new THREE.Vector3(x, 0, 0), new THREE.Vector3(x, H, 0)];
  const n = Math.floor(heads);
  for (let i = 0; i <= n; i++) { const y = H - i * hh; pts.push(new THREE.Vector3(x - 0.035, y, 0), new THREE.Vector3(x + 0.035, y, 0)); }
  pts.push(new THREE.Vector3(x - 0.035, 0.001, 0), new THREE.Vector3(x + 0.035, 0.001, 0));
  ruler.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: BLUE_DEEP })));
  for (let i = 1; i <= n; i++) { const s = spriteLabel(String(i), 0.36); s.position.set(x - 0.16, H - i * hh + hh / 2, 0); ruler.add(s); }
  if (heads > n) { const s = spriteLabel(String(round(heads - n, 2)).replace("0.", "."), 0.36); s.position.set(x - 0.16, (heads - n) * hh / 2, 0); ruler.add(s); }
  const top = spriteLabel(`${o.params.height} cm`, 0.5); top.position.set(x - 0.06, H + 0.07, 0); ruler.add(top);
  ruler.position.fromArray(o.pos); ruler.rotation.y = (o.rotY || 0) * DEG;
  ruler.visible = true;
}

// ---------------------------------------------------------------- Selección y gizmo
function select(id, joint = null) {
  ui.sel = id; ui.joint = joint;
  if (joint && /^(thumb|index|middle|ring|pinky)/.test(joint)) { ui.handSide = joint.slice(-1); ui.finger = joint.replace(/\d_[LR]$/, ""); ui.fingerOpen = true; }
  attachGizmo(); buildRuler(); renderPanel(); markDirty();
}
function attachGizmo() {
  tcontrols.detach();
  tcontrols.size = coarse ? 1.35 : 1;
  if (!ui.sel || ui.through) return;
  const o = selObj(), l = selLight();
  if (o?.kind === "figure" && ui.tab === "pose") {
    const j = ui.joint && figs.get(o.id)?.joints[ui.joint];
    if (j && ui.rings) {
      tcontrols.attach(j); tcontrols.setMode("rotate"); tcontrols.setSpace("local");
      tcontrols.showX = tcontrols.showY = tcontrols.showZ = true;
      tcontrols.size = coarse ? 0.95 : 0.65;
    }
    return;
  }
  if (o && ui.tmode) {
    tcontrols.attach(world.get(o.id));
    tcontrols.setMode(o.kind === "figure" && ui.tmode === "scale" ? "translate" : ui.tmode);
    const rotFig = o.kind === "figure" && tcontrols.mode === "rotate";
    tcontrols.showX = !rotFig; tcontrols.showZ = !rotFig; tcontrols.showY = true;
    tcontrols.setSpace(tcontrols.mode === "translate" ? "world" : "local");
  } else if (l && l.type !== "ambiente") {
    tcontrols.attach(lights.get(l.id).icon);
    tcontrols.setMode("translate"); tcontrols.showX = tcontrols.showY = tcontrols.showZ = true; tcontrols.setSpace("world");
  }
}
tcontrols.addEventListener("dragging-changed", e => { controls.enabled = !e.value; });
tcontrols.addEventListener("objectChange", () => {
  const obj = tcontrols.object; if (!obj) return;
  if (obj.userData.jointName) {
    const o = selObj(), fig = figs.get(o.id);
    M.clampJoint(fig, obj.userData.jointName, o.relaxed);
    if (ui.sym) symmetryFrom(o, fig, obj.userData.jointName);
    markDirty(); return;
  }
  if (obj.userData.lightId && !obj.userData.objId) {
    const L = lights.get(obj.userData.lightId); L.light.position.copy(obj.position);
  }
  if (ui.sel && ruler.visible && obj === world.get(ui.sel)) { ruler.position.copy(obj.position); ruler.rotation.y = obj.rotation.y; }
  markDirty();
});
tcontrols.addEventListener("mouseUp", () => {
  const obj = tcontrols.object; if (!obj) return;
  if (obj.userData.jointName) {
    const o = selObj(); o.pose = M.readPose(figs.get(o.id), o.pose);
    store.commit(); renderPanel(); return;
  }
  if (obj.userData.lightId && !obj.userData.objId) {
    const def = findLight(obj.userData.lightId); def.pos = obj.position.toArray().map(v => round(v, 3));
  } else {
    const o = findObj(obj.userData.objId); if (!o) return;
    if (obj.position.y < 0 && o.kind === "figure") obj.position.y = 0;
    o.pos = obj.position.toArray().map(v => round(v, 3));
    if (o.hold) setHold(o, `${o.hold.obj}|${o.hold.end}`); // moverlo con las flechas ajusta cómo lo sostiene
    if (o.kind === "figure") o.rotY = round(obj.rotation.y * RAD, 1);
    else { o.rot = [obj.rotation.x, obj.rotation.y, obj.rotation.z].map(v => round(v * RAD, 1)); o.scale = obj.scale.toArray().map(v => round(v, 3)); if (o.kind === "creature") { applyBackground(); rebuildLights(); } }
  }
  store.commit(); renderPanel();
});

// ---------------------------------------------------------------- Interacción en el visor
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let press = null, drag = null;
function setNdc(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
}
function handlesActive() { const o = selObj(); return ui.tab === "pose" && o?.kind === "figure" && !ui.through; }
// ---------------------------------------------------------------- Taller: esculpir con el dedo sobre el cuerpo
let sculpting = null;
const sculptOn = () => ui.tab === "taller" && ui.tsec === "escultura";
renderer.domElement.addEventListener("pointerdown", e => {
  if (!sculptOn()) return;
  const o = selObj(), fig = o && figs.get(o.id); if (!fig?.human) return;
  setNdc(e); const hit = ray.intersectObject(fig.human.mesh, false)[0]; if (!hit) return;
  e.stopImmediatePropagation(); e.preventDefault();
  sculpting = { o, fig, id: e.pointerId, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), hit.point), last: hit.point.clone(), t: 0 };
  renderer.domElement.setPointerCapture(e.pointerId); controls.enabled = false;
  ui.sculpt ??= { tool: "inflar", radius: 0.03, strength: 0.5, sym: true };
  if (ui.sculpt.tool !== "arrastrar") sculptAt(fig.human, hit, ui.sculpt); markDirty();
}, { capture: true });
renderer.domElement.addEventListener("pointermove", e => {
  if (!sculpting || e.pointerId !== sculpting.id) return;
  e.stopImmediatePropagation();
  const now = performance.now(); if (now - sculpting.t < 30) return; sculpting.t = now;
  setNdc(e);
  const { fig } = sculpting, hit = ray.intersectObject(fig.human.mesh, false)[0];
  const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(sculpting.plane, p)) return;
  if (ui.sculpt.tool === "arrastrar") { const h = hit || { face: null }; if (sculpting.hit0 ??= hit) sculptAt(fig.human, sculpting.hit0, ui.sculpt, p.clone().sub(sculpting.last)); }
  else if (hit) sculptAt(fig.human, hit, ui.sculpt);
  sculpting.last.copy(p); markDirty();
}, { capture: true });
function endSculpt(e) {
  if (!sculpting || (e && e.pointerId !== sculpting.id)) return false;
  const { o, fig } = sculpting; sculpting = null; controls.enabled = true;
  const enc = encodeSculpt(fig.human);
  if (enc) o.human.sculpt = enc; else delete o.human.sculpt;
  applyChar(o); store.commit();
  return true;
}
renderer.domElement.addEventListener("pointerup", e => { if (endSculpt(e)) { e.stopImmediatePropagation(); press = null; } }, { capture: true });
renderer.domElement.addEventListener("pointercancel", e => endSculpt(e), { capture: true });

renderer.domElement.addEventListener("pointerdown", e => {
  press = { x: e.clientX, y: e.clientY, t: performance.now() };
  if (!desktop.matches) document.body.classList.remove("sheet-open");
  if (!handlesActive()) return;
  setNdc(e);
  const hits = ray.intersectObjects(Object.values(handles).filter(h => h.visible), true);
  if (!hits.length) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const name = hits[0].object.userData.handle;
  const o = selObj(), fig = figs.get(o.id);
  const p = handles[name].position.clone();
  const n = camera.getWorldDirection(new THREE.Vector3());
  drag = { name, fig, o, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, p), last: p.clone(), id: e.pointerId };
  if (name === "head") o.gaze = null;
  renderer.domElement.setPointerCapture(e.pointerId);
  controls.enabled = false;
}, { capture: true });
renderer.domElement.addEventListener("pointermove", e => {
  if (!drag || e.pointerId !== drag.id) return;
  setNdc(e);
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(drag.plane, hit)) return;
  const { fig, o, name } = drag;
  const kind = HANDLE_KIND[name];
  if (name === "hips") { M.moveHips(fig, hit.clone().sub(drag.last)); resolvePins(o, fig, null); }
  else if (name === "chest") { M.solveIK(fig, "chest", hit, o.relaxed, 10); resolvePins(o, fig, null); }
  else if (name === "head") M.lookAt(fig, hit, o.relaxed);
  else if (kind === "pole") M.swingPole(fig, name, hit, o.relaxed);
  else {
    if (name.startsWith("ankle") && hit.y < 0.045 * hScale(fig)) hit.y = 0.045 * hScale(fig);
    M.solveIK(fig, name, hit, o.relaxed);
  }
  if (ui.sym && /_[LR]$/.test(name)) symmetryFrom(o, fig, name);
  drag.last.copy(hit);
  markDirty();
});
function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const { fig, o, name } = drag;
  if (o.pins?.[name]) pinHere(o, fig, name);
  o.pose = M.readPose(fig, o.pose);
  drag = null; controls.enabled = true;
  store.commit(); renderPanel();
}
renderer.domElement.addEventListener("pointerup", e => {
  if (drag) { endDrag(e); press = null; return; }
  if (!press) return;
  const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y), dt = performance.now() - press.t;
  press = null;
  if (moved > 8 || dt > 600 || tcontrols.dragging || ui.through) return;
  pick(e);
});
renderer.domElement.addEventListener("pointercancel", e => endDrag(e));

function pick(e) {
  setNdc(e);
  const iconHits = ray.intersectObjects(iconGroup.children.filter(c => c.visible), true);
  if (iconHits.length) { selectTab("luz", false); select(iconHits[0].object.userData.lightId); return; }
  const hits = ray.intersectObjects(content.children, true);
  const hit = hits.find(h => h.object.visible && h.object.userData.objId);
  if (!hit) { select(null); return; }
  const id = hit.object.userData.objId, o = findObj(id);
  const ud = hit.object.userData;
  const joint = o?.kind === "figure" && ui.tab === "pose" ? (ud.jointAt ? ud.jointAt(hit.face?.a ?? 0) : ud.joint) || null : null;
  select(id, joint);
}

// ---------------------------------------------------------------- Guías: horizonte y puntos de fuga
function project(dir) {
  const d = dir.clone().applyQuaternion(camera.quaternion.clone().invert());
  if (d.z > -1e-4) return null;
  const p = camera.position.clone().addScaledVector(dir, 1000).project(camera);
  return { x: (p.x + 1) / 2 * viewport.clientWidth, y: (1 - (p.y + 1) / 2) * viewport.clientHeight };
}
function drawGuides() {
  const v = store.v.view, W = viewport.clientWidth, H = viewport.clientHeight;
  let out = "";
  const eye = Math.round(camera.position.y * 100);
  if (v.horizon) {
    const f = new THREE.Vector3().subVectors(controls.target, camera.position); f.y = 0;
    if (f.lengthSq() > 1e-6) {
      f.normalize();
      const s = new THREE.Vector3(-f.z, 0, f.x);
      const a = project(f.clone().addScaledVector(s, -0.6).normalize()), b = project(f.clone().addScaledVector(s, 0.6).normalize());
      if (a && b) {
        const k = (b.y - a.y) / (b.x - a.x || 1e-6), y0 = a.y - k * a.x, y1 = y0 + k * W;
        if ((y0 > -H && y0 < 2 * H) || (y1 > -H && y1 < 2 * H)) {
          out += `<line x1="0" y1="${y0}" x2="${W}" y2="${y1}" class="hz"/>`;
          const ly = Math.min(H - 8, Math.max(16, y0 + k * (W - 120) - 8));
          out += `<text x="${W - 12}" y="${ly}" text-anchor="end" class="hzt">Horizonte · ojo a ${eye} cm</text>`;
        }
      }
    }
  }
  if (v.vp) {
    const dirs = [["X", new THREE.Vector3(1, 0, 0)], ["X", new THREE.Vector3(-1, 0, 0)], ["Z", new THREE.Vector3(0, 0, 1)], ["Z", new THREE.Vector3(0, 0, -1)], ["V", new THREE.Vector3(0, 1, 0)], ["V", new THREE.Vector3(0, -1, 0)]];
    const cx = frameRect.x + frameRect.w / 2, cy = frameRect.y + frameRect.h / 2;
    for (const [k, d] of dirs) {
      const p = project(d);
      if (!p || p.x < -W || p.x > 2 * W || p.y < -H || p.y > 2 * H) continue;
      const inside = p.x > 0 && p.x < W && p.y > 0 && p.y < H;
      out += `<line x1="${cx}" y1="${cy}" x2="${p.x}" y2="${p.y}" class="vpl"/>`;
      if (inside) out += `<circle cx="${p.x}" cy="${p.y}" r="7" class="vp"/><text x="${p.x + 11}" y="${p.y - 9}" class="vpt">PF ${k === "V" ? "vertical" : k}</text>`;
    }
  }
  if (v.folds) {
    const seen = [];
    for (const f of figs.values()) for (const L of f.dress?.labels() || []) {
      const q = L.at.clone().project(camera); if (q.z > 1 || Math.abs(q.x) > 1.05 || Math.abs(q.y) > 1.05) continue;
      let x = (q.x + 1) / 2 * W, y = (1 - (q.y + 1) / 2) * H;
      while (seen.some(([a, b]) => Math.abs(a - x) < 70 && Math.abs(b - y) < 22)) y += 24;
      seen.push([x, y]);
      const t = FOLD_TYPES[L.type], w = t.length * 7.4 + 16;
      out += `<g class="fold"><circle cx="${x}" cy="${y}" r="3.5"/><rect x="${x + 7}" y="${y - 11}" width="${w}" height="21" rx="10"/><text x="${x + 15}" y="${y + 4}">${t}</text></g>`;
    }
  }
  svg.innerHTML = out;
  $("#hud-eye").textContent = `Ojo ${eye} cm`;
  const re = $("#r-eye"), rd = $("#r-dist");
  if (re) re.textContent = `${eye} cm`;
  if (rd) rd.textContent = `${camera.position.distanceTo(controls.target).toFixed(1)} m`;
}

// ---------------------------------------------------------------- Ayudas por cuadro
const _v = new THREE.Vector3();
function updateHelpers() {
  const o = selObj();
  const fig = o?.kind === "figure" ? figs.get(o.id) : null;
  const showH = handlesActive();
  // Manos ancladas a otro personaje u objeto
  for (const ob of store.v.objects) {
    if (ob.kind !== "figure" || !ob.anchors) continue;
    const f = figs.get(ob.id); if (!f) continue;
    for (const [end, a] of Object.entries(ob.anchors)) {
      if (!a || (drag && drag.o === ob && drag.name === end)) continue;
      const t = anchorTarget(a); if (t) M.solveIK(f, end, t, ob.relaxed, 8);
    }
  }
  for (const f of figs.values()) f.human?.updateSupport?.(f);
  if (store.v.objects.some(x => x.hold)) applyHolds(store.v.objects, figs, world, tcontrols.dragging ? tcontrols.object?.userData.objId : null);
  for (const [n, h] of Object.entries(handles)) {
    h.visible = !!(showH && fig);
    if (!h.visible) continue;
    if (n === "head") fig.joints.head.localToWorld(h.position.set(0, fig.d.hh * 1.12, 0));
    else fig.joints[n].getWorldPosition(h.position);
    const dist = camera.position.distanceTo(h.position);
    h.scale.setScalar(Math.max(0.016, dist * (coarse ? 0.021 : 0.013)) * (h.userData.kind === "pole" ? 0.85 : 1));
    h.userData.core.material = o.pins?.[n] ? handleMats.pin : handleMats[h.userData.kind];
  }
  // Mirada (personajes que miran al lector o a otro personaje)
  for (const ob of store.v.objects) {
    if (ob.kind !== "figure" || !ob.gaze || ob.gazeHold) continue;
    const f = figs.get(ob.id); if (!f) continue;
    let t = null;
    if (ob.gaze === "camera") t = camera.position.clone();
    else { const other = figs.get(ob.gaze); if (other) { t = other.joints.head.getWorldPosition(new THREE.Vector3()); t.y += other.d.hh * 0.45; } }
    if (t) M.lookAt(f, t, ob.relaxed);
  }
  // Línea de acción y centro de masa
  const v = store.v.view;
  actionLine.visible = !!(fig && v.action && !ui.through);
  if (actionLine.visible) {
    const curve = new THREE.CatmullRomCurve3(M.actionPoints(fig));
    actionLine.geometry.dispose();
    actionLine.geometry = new THREE.TubeGeometry(curve, 40, 0.008 * hScale(fig), 6, false);
  }
  comMarker.visible = !!(fig && v.com && !ui.through && ui.tab === "pose");
  let off = false;
  if (comMarker.visible) {
    const c = M.centerOfMass(fig);
    comMarker.position.set(c.x, 0.004, c.z);
    comLine.scale.y = c.y; comLine.computeLineDistances();
    const sitting = (o.pose.hips?.[1] || 0) < -0.15 * hScale(fig);
    const poly = M.supportPolygon(fig);
    off = !sitting && poly.length >= 3 && !M.insidePolygon([c.x, c.z], poly);
    const col = sitting || poly.length < 3 ? 0x9aa1a8 : off ? 0xd9443a : 0x2e9e5b;
    comDisc.material.color.setHex(col); comLine.material.color.setHex(col);
  }
  $("#hud-balance").hidden = !off;
  for (const { icon } of lights.values()) {
    const d = camera.position.distanceTo(icon.position);
    icon.scale.setScalar(Math.max(0.5, d * 0.18));
    icon.visible = !ui.through && findLight(icon.userData.lightId)?.type !== "ambiente";
    icon.userData.ring.material.color.setHex(ui.sel === icon.userData.lightId ? 0x2f8fd8 : 0x1d2023);
  }
}

// ---------------------------------------------------------------- Bucle de render
function resize() {
  if (!store.project) return;
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setSize(w, h, false);
  const pr = renderer.getPixelRatio();
  composer.setSize(Math.floor(w * pr), Math.floor(h * pr));
  layoutFrame(); markDirty(3);
}
new ResizeObserver(resize).observe(viewport);

let lastFrame = 0;
let lastGazeKey = "";
// ---------------------------------------------------------------- Contactos: piel y ropa contra muebles, piso y otros cuerpos
let obsCache = null, obsKey = "", contactAt = 0, contactDone = true;
function sceneKey() {
  let k = "";
  for (const o of store.v.objects) {
    const g = world.get(o.id); if (!g) continue;
    if (o.kind === "figure") { const f = figs.get(o.id); for (const j of ["hips", "chest", "head", "wrist_L", "wrist_R", "elbow_L", "elbow_R", "knee_L", "knee_R", "ankle_L", "ankle_R"]) { const e = f.joints[j].matrixWorld.elements; k += (e[12] * 500 | 0) + "," + (e[13] * 500 | 0) + "," + (e[14] * 500 | 0) + ";"; } }
    else { const e = g.matrixWorld.elements; k += o.id + (e[12] * 500 | 0) + (e[13] * 500 | 0) + (e[14] * 500 | 0) + (e[0] * 100 | 0) + (e[2] * 100 | 0) + (e[5] * 100 | 0) + ";"; }
  }
  return k;
}
function obstaclesFor(fig) {
  if (!obsCache) obsCache = new Map();
  if (!obsCache.has(fig)) obsCache.set(fig, gatherObstacles([...world.values()], [...figs.values()], fig.root));
  return obsCache.get(fig);
}
function contactTick(now) {
  const k = sceneKey();
  if (k !== obsKey) {
    obsKey = k; obsCache = null; contactAt = now; contactDone = false;
    for (const f of figs.values()) f.dress?.touch();
    return;
  }
  if (!contactDone && now - contactAt > 200) {
    contactDone = true;
    const floorY = floor.visible ? 0 : -Infinity;
    for (const f of figs.values()) deformSkin(f, obstaclesFor(f), floorY);
    ui.dirty = Math.max(ui.dirty || 0, 1);
  }
}
const lnotes = $("#lnotes");
lnotes.innerHTML = LIGHT_NOTES.map(([l, c]) => `<li><i style="background:${c}"></i>${l}</li>`).join("");
renderer.setAnimationLoop(now => {
  if (!store.project || ui.tab === "pagina") return;
  stepTween(now);
  const changed = controls.update();
  if (changed) markDirty();
  const roll = store.v?.camera.roll || 0;
  if (roll) camera.rotateZ(roll * DEG);
  if (camera.position.y < 0.03) camera.position.y = 0.03;
  contactTick(now);
  for (const f of figs.values()) if (f.dress?.tick(now)) ui.dirty = Math.max(ui.dirty || 0, 1);
  // La mirada "al lector" solo obliga a redibujar cuando la cámara se movió (antes redibujaba sin parar)
  const camKey = camera.position.x.toFixed(4) + camera.position.y.toFixed(4) + camera.position.z.toFixed(4);
  const gazeCam = camKey !== lastGazeKey && store.v.objects.some(o => o.gaze === "camera");
  lastGazeKey = camKey;
  if (!ui.dirty && !gazeCam) return;
  lnotes.hidden = store.v.view.mode !== "luz";
  if (ui.dirty) ui.dirty--;
  updateHelpers();
  renderer.autoClear = true;
  composer.render(scene, camera, store.v.view, {}, [grid, ruler]);
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(overlay, camera);
  renderer.autoClear = true;
  drawGuides();
  lastFrame = now;
});

// ---------------------------------------------------------------- Operaciones del modelo
function addFigure(opts = {}) {
  const n = store.v.objects.filter(o => o.kind === "figure").length;
  const pose = M.emptyPose();
  Object.assign(pose.rot, clone(POSE_LIBRARY.de_pie.pose.rot), M.handPoseRot("relajada", "L"), M.handPoseRot("relajada", "R"));
  const o = {
    id: uid("f"), kind: "figure", name: `Personaje ${n + 1}`, pos: [n * 0.8, 0, 0], rotY: 0,
    params: { ...M.DEFAULT_PARAMS }, pose, hands: { L: "relajada", R: "relajada" },
    face: clone(M.DEFAULT_FACE), pins: {}, anchors: {}, gaze: null, relaxed: false,
  };
  if (!opts.mannequin) { T.applyPreset(o, opts.preset || "adulto", { newGarment, newAccessory }); if (!opts.preset) o.name = `Personaje ${n + 1}`; } // nace con cuerpo realista
  store.v.objects.push(o); const g = buildObject(o);
  const fig = figs.get(o.id);
  pinHere(o, fig, "ankle_L"); pinHere(o, fig, "ankle_R");
  void g; store.commit(); select(o.id);
}
function addCreature(tpl = "reptil", params = null) {
  const t = controls.target;
  const p = params || newCreatureParams(tpl);
  const o = { id: uid("c"), kind: "creature", name: store.nextName(C_TPL[p.template]?.label || "Criatura"), pos: [round(t.x, 2), 0, round(t.z, 2)], rot: [0, 0, 0], scale: [1, 1, 1], cparams: p, cpose: {} };
  store.v.objects.push(o); buildObject(o); applyBackground(); rebuildLights(); store.commit(); select(o.id);
  if (p.length > 8) toast("Criatura grande: el mundo se agrandó para que quepa. Usa un lente corto (8–18 mm) para verla entera.");
}
function addProp(type) {
  const def = ALL_PROPS()[type];
  const t = controls.target;
  const o = { id: uid("p"), kind: "prop", type, name: def.label, pos: [round(t.x, 2), 0, round(t.z, 2)], rot: [0, 0, 0], scale: [1, 1, 1], params: { ...def.params } };
  if (type === "vaso" || type === "lampara") o.pos[1] = 0;
  store.v.objects.push(o); buildObject(o); store.commit(); select(o.id);
}
async function importGlb(f) {
  if (!f) return;
  if (f.size > 200e6) { toast(`El modelo pesa ${Math.round(f.size / 1e6)} MB; Arnés acepta hasta 200 MB antes de comprimir.`); return; }
  // se comprime en el teléfono antes de guardarlo: texturas WebP y geometría Meshopt
  let blob = f, note = "";
  try {
    toast("Comprimiendo el modelo…");
    const r = await optimizeGlb(await f.arrayBuffer(), { onStep: m => toast(m) });
    if (!r.skipped && r.data.byteLength < f.size) { blob = new Blob([r.data], { type: "model/gltf-binary" }); note = ` Comprimido de ${(f.size / 1e6).toFixed(1)} a ${(blob.size / 1e6).toFixed(1)} MB.`; }
  } catch (e) { console.warn(e); note = " No se pudo comprimir; se guardó como venía."; }
  if (blob.size > MAX_MODEL) { toast(`Aun comprimido pesa ${Math.round(blob.size / 1e6)} MB; el máximo es ${MAX_MODEL / 1e6} MB.`); return; }
  let id;
  try { id = await putModel(blob); } catch { toast("Este navegador no dejó guardar el modelo. Libera espacio o prueba en otro navegador."); return; }
  const t = controls.target;
  const o = { id: uid("p"), kind: "prop", type: "modelo", name: f.name.replace(/\.(glb|gltf)$/i, ""), pos: [round(t.x, 2), 0, round(t.z, 2)], rot: [0, 0, 0], scale: [1, 1, 1], params: { src: "glb:" + id, owner: cloud.user()?.id || null, look: "original" } };
  store.v.objects.push(o); buildObject(o); store.commit(); select(o.id);
  const heavy = blob.size > 20e6 ? " Es pesado: en teléfonos puede tardar en abrir." : "";
  toast("Modelo importado con sus colores y texturas." + note + heavy + " Si se ve muy grande o pequeño, cambia su escala.");
  syncModel(id);
}
// Sube el .glb a la nube para abrirlo en otros dispositivos (el proyecto solo guarda su huella)
function syncModel(id) {
  modelSyncUp(id).then(up => { if (up === false && cloud.configured() && cloud.user()) toast("El modelo quedó solo en este dispositivo."); })
    .catch(() => toast("No se pudo subir el modelo a la nube; quedó guardado en este dispositivo."));
}
addEventListener("arnes-model", e => {
  const o = findObj(e.detail), g = world.get(e.detail);
  if (o && g && o.params?.look !== "arcilla" && !o.color && !o.tex) paint(g, null, true, null);
  markDirty(3); if (ui.tab === "pagina") pageEd.draw();
});
addEventListener("arnes-model-failed", e => toast(/dispositivo/.test(e.detail || "") ? "Un modelo importado no está en este dispositivo: entra con tu cuenta para bajarlo, o vuelve a importarlo." : "No se pudo leer ese modelo. Prueba exportarlo de nuevo como .glb."));
function deleteSelected() {
  const id = ui.sel; if (!id) return;
  const v = store.v;
  if (findObj(id)) {
    v.objects = v.objects.filter(o => o.id !== id);
    for (const o of v.objects) if (o.gaze === id) o.gaze = null;
    const g = world.get(id); content.remove(g); world.delete(id); figs.delete(id);
    applyBackground();
  } else if (findLight(id)) { v.lights = v.lights.filter(l => l.id !== id); rebuildLights(); }
  ui.sel = null; ui.joint = null; tcontrols.detach();
  store.commit(); buildRuler(); renderPanel(); markDirty();
}
function duplicateSelected() {
  const o = selObj(); if (!o) return;
  const c = clone(o); c.id = uid(o.kind === "figure" ? "f" : "p"); c.name = store.nextName(o.name);
  c.pos = [o.pos[0] + 0.5, o.pos[1], o.pos[2] + 0.3];
  store.v.objects.push(c); buildObject(c); store.commit(); select(c.id);
}
function setPose(o, lib) {
  const fig = figs.get(o.id), s = hScale(fig);
  const full = M.emptyPose();
  Object.assign(full.rot, clone(o.pose.rot));
  for (const j of M.BODY_JOINTS) full.rot[j] = [0, 0, 0];
  for (const [j, r] of Object.entries(lib.pose.rot)) full.rot[j] = r.slice();
  if (lib.hands) Object.assign(full.rot, M.handPoseRot(lib.hands[0], "L"), M.handPoseRot(lib.hands[1], "R"));
  full.hips = (lib.pose.hips || [0, 0, 0]).map(v => v * s);
  full.body = null;
  M.applyPose(fig, full, o.relaxed);
  if (lib.pose.ik) {
    fig.root.updateMatrixWorld(true);
    for (const [end, p] of Object.entries(lib.pose.ik)) {
      const target = new THREE.Vector3(p[0] * s, p[1] * s, p[2] * s).applyMatrix4(fig.root.matrixWorld);
      M.solveIK(fig, end, target, o.relaxed, 30);
    }
  }
  const pose = M.readPose(fig, full);
  pose.body = lib.pose.body ? lib.pose.body.slice() : null;
  M.applyPose(fig, pose, o.relaxed);
  if (lib.pose.ground !== false) groundFigure(fig);
  o.pose = M.readPose(fig, pose);
  if (lib.hands) o.hands = { L: lib.hands[0], R: lib.hands[1] };
  o.gaze = null;
  for (const end of Object.keys(o.pins || {})) if (o.pins[end]) pinHere(o, fig, end);
  markDirty(3);
}

// Apoya el punto más bajo de la figura sobre el piso
function groundFigure(fig) {
  const min = M.lowestPoint(fig) - fig.root.position.y;
  fig.joints.hips.position.y -= min;
  fig.root.updateMatrixWorld(true);
}
// Fijar manos y pies: el punto se guarda relativo a la figura, así viaja con ella al moverla
const ENDS = [["wrist_L", "Mano izq."], ["wrist_R", "Mano der."], ["ankle_L", "Pie izq."], ["ankle_R", "Pie der."]];
function pinHere(o, fig, end) {
  o.pins ??= {};
  const w = fig.joints[end].getWorldPosition(new THREE.Vector3());
  o.pins[end] = fig.root.worldToLocal(w).toArray().map(v => round(v, 4));
}
function resolvePins(o, fig, except) {
  for (const [end, p] of Object.entries(o.pins || {})) {
    if (!p || end === except || o.anchors?.[end]) continue;
    M.solveIK(fig, end, fig.root.localToWorld(new THREE.Vector3(...p)), o.relaxed, 10);
  }
}
// Simetría en vivo: copia el lado tocado al otro
function symmetryFrom(o, fig, jointOrEnd) {
  const side = jointOrEnd.match(/_([LR])$/)?.[1]; if (!side) return;
  const pose = M.readPose(fig, o.pose);
  M.symmetrize(pose, side);
  M.applyPose(fig, pose, o.relaxed);
}
// Anclas: punto de otro personaje (articulación) u objeto
function anchorTarget(a) {
  const t = a.part ? figs.get(a.obj)?.joints[a.part] : world.get(a.obj);
  if (!t) return null;
  t.updateMatrixWorld(true);
  return t.localToWorld(new THREE.Vector3(...a.off));
}
function setAnchor(o, end, value) {
  o.anchors ??= {};
  if (!value) { delete o.anchors[end]; return; }
  const [obj, part] = value.split("|");
  const t = part ? figs.get(obj)?.joints[part] : world.get(obj);
  if (!t) return;
  const w = figs.get(o.id).joints[end].getWorldPosition(new THREE.Vector3());
  t.updateMatrixWorld(true);
  o.anchors[end] = { obj, part: part || null, off: t.worldToLocal(w).toArray().map(v => round(v, 4)) };
}
// Migración de proyectos de la Fase 1 al esqueleto nuevo
function migrate(p) {
  if (p.version >= 2) return p;
  for (const v of p.vinetas) for (const o of v.objects) {
    if (o.kind !== "figure") continue;
    const pose = M.emptyPose();
    Object.assign(pose.rot, M.fromV1(o.pose?.rot || {}));
    const h = o.hands || { L: "relajada", R: "relajada" };
    Object.assign(pose.rot, M.handPoseRot(h.L, "L"), M.handPoseRot(h.R, "R"));
    pose.hips = o.pose?.hips || [0, 0, 0];
    o.pose = pose; o.face = clone(M.DEFAULT_FACE); o.pins = {}; o.anchors = {};
  }
  p.version = 2;
  return p;
}

// ---------------------------------------------------------------- Interfaz (paneles)
const panel = $("#panel-body");
const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(name, fromUser = true) {
  const same = name === ui.tab;
  if (name === "taller" && selObj()?.kind !== "figure") { const f = store.v.objects.find(x => x.kind === "figure"); if (f) ui.sel = f.id; }
  ui.tab = name;
  pageEd.show(name === "pagina");
  document.body.classList.toggle("page-mode", name === "pagina");
  for (const t of tabs) t.setAttribute("aria-selected", String(t.dataset.tab === name));
  if (!desktop.matches && fromUser) document.body.classList.toggle("sheet-open", !(same && document.body.classList.contains("sheet-open")));
  if (!desktop.matches && !fromUser) document.body.classList.add("sheet-open");
  attachGizmo(); renderPanel(); markDirty();
}
tabs.forEach(t => t.addEventListener("click", () => selectTab(t.dataset.tab)));

const pill = (val, cur, label, act, extra = "") => `<button class="pill${val === cur ? " on" : ""}" data-act="${act}" data-val="${esc(val)}" ${extra}>${esc(label)}</button>`;
const slider = (id, label, val, min, max, step, unit = "", act = "set") =>
  `<div class="field"><label for="${id}">${esc(label)} <output id="${id}-o">${esc(fmt(val, step))}${unit}</output></label>
   <input type="range" id="${id}" data-act="${act}" data-key="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
const toggle = (key, label, sub, on, act = "view") =>
  `<label class="toggle"><span>${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ""}</span><input type="checkbox" data-act="${act}" data-key="${key}" ${on ? "checked" : ""}></label>`;
function fmt(v, step) { return step >= 1 ? Math.round(v) : step >= 0.1 ? Number(v).toFixed(1) : Number(v).toFixed(2); }
const num = (key, label, val, unit, step = 1) =>
  `<label class="num"><span>${esc(label)}</span><input type="number" inputmode="decimal" data-act="num" data-key="${key}" value="${val}" step="${step}"><em>${unit}</em></label>`;

function renderPanel() {
  const t = ui.tab;
  let h = "";
  if (t === "escena") h = panelEscena();
  else if (t === "pose") h = panelPose();
  else if (t === "taller") h = T.panelHtml(selObj(), ui, { pill, esc, slider, toggle, HAND_POSES: M.HAND_POSES, SKIN_TONES, GARMENTS, CLOTH_TEX, ACCESSORIES });
  else if (t === "camara") h = panelCamara();
  else if (t === "pagina") h = pageEd.panelHtml(pill) + `<div class="row"><button class="btn" data-act="share-page">Compartir esta página</button></div><h3>Página desde una foto</h3><p class="sub">Toma foto o escanea una página tuya: Arnés encuentra las viñetas, su orden de lectura y su proporción, y crea una página nueva con una viñeta vacía por cada recuadro.${aiConf().key ? " Con un servicio de IA, se corrigen los recuadros inclinados o sin marco y se describe cada viñeta." : ""}</p>
    <label class="btn wide filebtn">${ui.pageBusy ? "Leyendo la página…" : "Elegir foto de la página"}<input type="file" id="pagefile" accept="image/*" hidden ${ui.pageBusy ? "disabled" : ""}></label>
    ${ui.pageReport ? `<div class="card calrep">${ui.pageReport.map(l => `<p class="sub">${esc(l)}</p>`).join("")}</div>` : ""}`;
  else h = panelLuz();
  panel.innerHTML = h;
  $("#vchip").textContent = store.v.name;
  $("#undo").disabled = !store.past.length; $("#redo").disabled = !store.future.length;
  renderToolbar();
}

function panelEscena() {
  const v = store.v, P = store.project;
  let h = `<h2>Viñetas</h2><p class="sub">Cada viñeta es su propio cuarto 3D. Duplícala para armar la siguiente sin rehacer nada.</p>
  <div class="vlist">${P.vinetas.map((x, i) => `<button class="vitem${i === P.cur ? " on" : ""}" data-act="vineta" data-val="${i}"><b>${i + 1}</b><span>${esc(x.name)}</span></button>`).join("")}</div>
  <div class="row"><button class="btn" data-act="v-dup">Duplicar viñeta</button><button class="btn" data-act="v-new">Nueva vacía</button></div>
  <div class="row"><button class="btn" data-act="share-v" data-val="vineta">Compartir esta viñeta</button><button class="btn" data-act="share-v" data-val="escenario">Compartir su escenario</button></div>
  ${panelDibujo(v)}
  <div class="row"><input class="text" id="vname" value="${esc(v.name)}" aria-label="Nombre de la viñeta"><button class="btn" data-act="v-ren">Renombrar</button><button class="btn danger" data-act="v-del" ${P.vinetas.length < 2 ? "disabled" : ""}>Borrar</button></div>`;
  const chars = savedChars();
  if (chars.length) h += `<h2>Tus personajes</h2><div class="adds">${chars.map((c, i) => `<button class="btn" data-act="char-add" data-val="${i}">+ ${esc(c.name)}</button>`).join("")}</div>
    <details class="more"><summary>Administrar</summary><div class="adds">${chars.map((c, i) => `<button class="btn danger" data-act="char-del" data-val="${i}">Borrar ${esc(c.name)}</button>`).join("")}</div></details>`;
  h += `<h2>Agregar</h2><div class="adds"><button class="btn accent" data-act="add-fig">+ Personaje</button><button class="btn accent" data-act="add-creature">+ Criatura</button>
    ${Object.entries(PRIMITIVES).map(([k, d]) => `<button class="btn" data-act="add" data-val="${k}">${d.label}</button>`).join("")}</div>
    <details class="more"><summary>Utilería (${Object.keys(PROPS).length + Object.keys(EXTRA_PROPS).filter(k => !EXTRA_PROPS[k].hidden && !SET_PIECES.includes(k)).length})</summary><div class="adds">${Object.entries({ ...PROPS, ...EXTRA_PROPS }).filter(([k, d]) => !d.hidden && !SET_PIECES.includes(k)).map(([k, d]) => `<button class="btn" data-act="add" data-val="${k}">${d.label}</button>`).join("")}</div></details>
    <details class="more"><summary>Plantas y piezas de exteriores (${Object.keys(SPECIES).length + SET_PIECES.length - 1})</summary><p class="pl">Plantas</p><div class="adds">${Object.entries(SPECIES).map(([k, d]) => `<button class="btn" data-act="add-plant" data-val="${k}">${d.label}</button>`).join("")}</div>
      <p class="pl">Ciudad, pueblo y caminos</p><div class="adds">${SET_PIECES.filter(k => k !== "planta").map(k => `<button class="btn" data-act="add" data-val="${k}">${EXTRA_PROPS[k].label}</button>`).join("")}</div></details>
    <details class="more"><summary>Objetos propios y accesorios (${Object.keys(OBJECT_PRESETS).length + myObjects().length})</summary><p class="sub">Arma objetos con piezas simples: cada pieza con su forma, tamaño, giro, color y textura. Se guardan como datos, se comparten y se pueden sostener con la mano.</p>
      <div class="adds"><button class="btn accent" data-act="obj-new">+ Objeto en blanco</button>${Object.entries(OBJECT_PRESETS).map(([k, d]) => `<button class="btn" data-act="obj-preset" data-val="${k}">${d.label}</button>`).join("")}</div>
      ${myObjects().length ? `<p class="pl">Mis objetos</p><div class="adds">${myObjects().map((x, i) => `<span class="saved"><button class="btn" data-act="myobj-add" data-val="${i}">${esc(x.name)}</button><button class="x" data-act="myobj-del" data-val="${i}" aria-label="Borrar ${esc(x.name)}">×</button></span>`).join("")}</div>` : ""}</details>
    <div class="row"><button class="btn" data-act="import-glb">Importar modelo .glb</button><input type="file" id="glbfile" accept=".glb,.gltf,model/gltf-binary" hidden></div>
    <details class="more"><summary>Escenarios y terreno (${Object.keys(SCENARIOS).length})</summary><p class="sub">Se agregan a esta viñeta como objetos normales: puedes mover o borrar cualquier pieza. Los exteriores traen su atmósfera; cámbiala en Luz.</p>
      ${Object.entries(SCENARIO_GROUPS).map(([gk, gl]) => `<p class="pl">${gl}</p><div class="adds">${Object.entries(SCENARIOS).filter(([, d]) => (d.group || "interior") === gk).map(([k, d]) => `<button class="btn" data-act="scenario" data-val="${k}">${d.label}</button>`).join("")}</div>`).join("")}</details>`;
  h += `<h2>En esta viñeta</h2>`;
  h += v.objects.length ? `<div class="olist">${v.objects.map(o => `<button class="oitem${o.id === ui.sel ? " on" : ""}" data-act="sel" data-val="${o.id}"><span>${esc(o.name)}</span><small>${o.kind === "figure" ? `${o.params.height} cm · ${o.params.heads} cabezas` : o.kind === "creature" ? `${C_TPL[o.cparams.template]?.label || "Criatura"} · ${round(o.cparams.length * (o.scale?.[0] || 1), 1)} m` : (ALL_PROPS()[o.type]?.label || o.type)}</small></button>`).join("")}</div>`
    : `<p class="empty">Todavía no hay nada. Agrega un personaje o un objeto.</p>`;
  const o = selObj();
  if (o) h += propsOf(o);
  h += `<h2>Visor</h2><div class="toggles">${toggle("grid", "Grilla", "Líneas cada 10 cm y cada 1 m", v.view.grid)}${toggle("ruler", "Regla de cabezas", "Junto al personaje seleccionado", v.view.ruler)}
    ${toggle("floor", "Piso", "Apágalo para escenas en el aire o sobre terreno", v.view.floor !== false)}${toggle("forms", "Formas básicas", "Cajas de construcción sobre el cuerpo, para aprender a dibujarlo", !!v.view.forms)}
    ${toggle("tension", "Mapa de la tela", "Azul donde se comprime (pliegues), rojo donde se estira", !!v.view.tension)}${toggle("folds", "Tipos de pliegue", "Etiqueta tubo, zigzag, espiral, medio cierre, caída o inerte", !!v.view.folds)}</div>
    <h3>Calidad de la tela</h3><div class="pills">${[["baja", "Baja (rápida)"], ["media", "Media"], ["alta", "Alta"]].map(([k, l]) => pill(k, v.view.clothQ || defaultClothQ, l, "clothq")).join("")}</div>`;
  return h;
}
function propsOf(o) {
  const isFig = o.kind === "figure";
  let h = `<div class="card"><div class="card-h"><input class="text" data-act="rename" value="${esc(o.name)}" aria-label="Nombre"></div>
  <div class="nums">${num("px", "X", Math.round(o.pos[0] * 100), "cm")}${num("py", "Altura", Math.round(o.pos[1] * 100), "cm")}${num("pz", "Z", Math.round(o.pos[2] * 100), "cm")}</div>
  <div class="nums">${isFig ? num("ry", "Giro", Math.round(o.rotY || 0), "°") : num("rx", "Giro X", Math.round(o.rot[0]), "°") + num("ry", "Giro Y", Math.round(o.rot[1]), "°") + num("rz", "Giro Z", Math.round(o.rot[2]), "°")}</div>`;
  if (o.kind === "creature") h += creaturePanel(o);
  if (!isFig && o.kind !== "creature") {
    const pp = Object.entries(o.params || {}).filter(([k, val]) => typeof val === "number");
    if (o.type === "humo") h += `<div class="pills">${[["claro", "Humo claro"], ["oscuro", "Humo oscuro"]].map(([k, l]) => pill(k, o.params.tono || "claro", l, "smoke-tone")).join("")}</div><p class="sub">Ponlo sobre un cigarro, una taza o un cañón. Cambia la semilla para otra forma de voluta.</p>`;
    if (o.type === "terreno") h += `<div class="pills">${Object.entries(TERRAIN_TYPES).map(([k, l]) => pill(k, o.params.tipo, l, "terrain")).join("")}</div>`;
    if (o.type === "planta") h += plantPanel(o);
    if (o.type === "compuesto") h += compoundPanel(o);
    if (pp.length && o.type !== "planta") h += `<div class="nums">${pp.map(([k, val]) => num("param:" + k, k[0].toUpperCase() + k.slice(1), val, ["escalones", "pisos", "semilla"].includes(k) ? "" : k === "densidad" ? "%" : "cm")).join("")}</div>`;
    h += `<div class="nums">${num("scale", "Escala", Math.round((o.scale?.[0] ?? 1) * 100), "%")}</div>`;
  }
  if (isFig && o.human) h += `<h3>Cuerpo realista</h3><p class="sub">Cuerpo, rostro, piel, cabello y vestuario se editan en el Taller.</p><div class="row"><button class="btn accent" data-act="open-taller">Abrir el Taller</button></div>`;
  if (isFig && !o.human) h += clothesPanel(o);
  if (isFig && !o.human) h += `<h3>Superficie</h3><div class="pills">${pill("madera", o.tex === "piel" ? "piel" : "madera", "Madera (maniquí)", "fig-skin")}${pill("piel", o.tex === "piel" ? "piel" : "madera", "Piel", "fig-skin")}</div>`
    + (o.tex === "piel" ? `<div class="pills">${Object.entries(SKIN_TONES).map(([k, l]) => `<button class="pill${o.color === k ? " on" : ""}" data-act="fig-tone" data-val="${k}" aria-pressed="${o.color === k}"><span class="sw" style="background:${k}"></span>${l}</button>`).join("")}</div><p class="sub">Tronco, brazos y piernas quedan cubiertos por una piel continua que se dobla con las articulaciones; cabeza, manos y pies conservan la forma del maniquí con el mismo tono.</p>` : "");
  if (isFig) h += `<h3>Hojas de modelo</h3><p class="sub">Frente, perfil y espalda de este personaje dibujados por ti. El acabado con IA las usa para que se vea igual en todas las viñetas.</p>
    ${o.sheets?.length ? `<div class="strokestrip sheets">${o.sheets.map((u, i) => `<button class="sheetb" data-act="sheet-del" data-val="${i}" aria-label="Quitar hoja ${i + 1}"><img src="${u}" alt=""><span>×</span></button>`).join("")}</div>` : ""}
    <label class="btn wide filebtn">Subir hojas de modelo (hasta 3)<input type="file" id="sheetfile" accept="image/*" multiple hidden></label>`;
  if (o.type === "modelo") h += `<h3>Aspecto del modelo</h3><div class="pills">${pill("original", o.params?.look === "arcilla" ? "arcilla" : "original", "Sus colores y texturas", "model-look")}${pill("arcilla", o.params?.look === "arcilla" ? "arcilla" : "original", "Arcilla", "model-look")}</div>`;
  if (o.kind === "creature") h += `<div class="nums">${num("scale", "Escala", Math.round((o.scale?.[0] ?? 1) * 100), "%")}</div>`;
  if (o.kind === "prop" && !["terreno", "edificio", "casa", "carretera", "banqueta", "agua", "cerca", "poste_luz", "pared", "losa"].includes(o.type)) {
    const hands = store.v.objects.filter(x => x.kind === "figure");
    if (hands.length) h += `<h3>Sostener con la mano</h3><p class="sub">Acerca el objeto a la mano en la pose que quieras y elige la mano: desde ahí la sigue cuando cambias la pose.</p>
      <label class="sel"><span>Lo sostiene</span><select data-act="hold">${`<option value="">Nadie</option>` + hands.map(f => [["wrist_R", "mano derecha"], ["wrist_L", "mano izquierda"]].map(([e, l]) => `<option value="${f.id}|${e}"${o.hold?.obj === f.id && o.hold?.end === e ? " selected" : ""}>${esc(f.name)}: ${l}</option>`).join("")).join("")}</select></label>`;
  }
  if (!isFig && o.type !== "humo" && o.kind !== "creature") h += `<h3>Textura</h3><div class="pills">${Object.entries(TEXTURES).map(([k, l]) => pill(k, o.tex || "lisa", l, "obj-tex")).join("")}</div>`;
  h += `<div class="row colorrow"><label class="sel"><span>${isFig ? "Color de la piel o del maniquí" : "Color (para estilos de color y para separar planos)"}</span><input type="color" data-act="obj-color" value="${o.color || "#bdb6ac"}"></label>${o.color ? `<button class="btn" data-act="obj-nocolor">Quitar color</button>` : ""}</div>`;
  h += `<div class="row"><button class="btn" data-act="dup">Duplicar</button><button class="btn" data-act="fwd">Copiar a viñetas siguientes</button>${o.type === "modelo" ? "" : `<button class="btn" data-act="share-sel">Compartir</button>`}<button class="btn danger" data-act="del">Borrar</button></div></div>`;
  return h;
}

// Al abrir un exterior la cámara no debe quedar dentro de un árbol o una roca: se busca el ángulo libre más cercano
function clearView() {
  const t = controls.target.clone(), off = camera.position.clone().sub(t), dist = off.length(), ray = new THREE.Raycaster();
  const blockers = []; content.traverse(m => { if (m.isMesh && m.visible && !m.userData.water && m.userData.part) blockers.push(m); });
  const free = dir => { ray.set(t.clone().add(new THREE.Vector3(0, 0.3, 0)), dir.clone().normalize()); ray.far = dist; return !ray.intersectObjects(blockers, false).length; };
  if (free(off)) return;
  for (let i = 1; i <= 12; i++) for (const sgn of [1, -1]) {
    const d = off.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), sgn * i * Math.PI / 12);
    if (free(d)) { camera.position.copy(t).add(d); controls.update(); markDirty(3); return; }
  }
  // sin ángulo libre: se acerca hasta que no haya nada en medio
  ray.set(t, off.clone().normalize()); ray.far = dist; const hit = ray.intersectObjects(blockers, false)[0];
  if (hit) { camera.position.copy(t).addScaledVector(off.normalize(), Math.max(1.5, hit.distance * 0.85)); controls.update(); markDirty(3); }
}
// ---------------------------------------------------------------- Plantas, objetos propios y sostener (Fase 6, bloque 2)
function plantPanel(o) {
  const p = o.params;
  return `<h3>Especie</h3><div class="pills">${Object.entries(SPECIES).map(([k, d]) => pill(k, p.especie, d.label, "plant-sp")).join("")}</div>
    ${slider("p-alto", "Altura", p.alto, 20, 4000, 10, " cm", "plant")}${slider("p-grosor", "Grosor del tronco", p.grosor ?? 1, 0.2, 2.5, 0.05, "", "plant")}${slider("p-follaje", "Follaje (seco ↔ frondoso)", p.follaje ?? 0.8, 0, 1, 0.05, "", "plant")}
    ${p.especie === "flores" || p.especie === "cactus" ? `<div class="row colorrow"><label class="sel"><span>Color de las flores</span><input type="color" data-act="plant-flor" value="${p.flor || "#d8425a"}"></label></div>` : ""}
    <div class="row"><button class="btn" data-act="plant-seed">Otra planta de la misma especie</button></div>`;
}
function compoundPanel(o) {
  const parts = o.params.parts || [], q = parts.find(x => x.id === ui.cpart);
  let h = `<h3>Piezas (${parts.length})</h3><div class="olist">${parts.map(x => `<button class="oitem${x.id === ui.cpart ? " on" : ""}" data-act="cp-sel" data-val="${x.id}"><span><i class="swatch" style="background:${x.color}"></i>${SHAPES[x.shape]}</span><small>${Math.round(x.size[0] * 100)} × ${Math.round(x.size[1] * 100)} × ${Math.round(x.size[2] * 100)} cm${x.mirror ? " · en espejo" : ""}</small></button>`).join("")}</div>
    <p class="pl">Agregar pieza</p><div class="pills">${Object.entries(SHAPES).map(([k, l]) => pill(k, "", l, "cp-add")).join("")}</div>`;
  if (q) h += `<div class="card sub-card"><div class="pills">${Object.entries(SHAPES).map(([k, l]) => pill(k, q.shape, l, "cp-shape")).join("")}</div>
      ${["Ancho", "Alto", "Fondo"].map((l, i) => slider("cp-size" + i, l, Math.round(q.size[i] * 100), 0.5, 400, 0.5, " cm", "cpart")).join("")}
      ${["Izquierda ↔ derecha", "Altura", "Atrás ↔ adelante"].map((l, i) => slider("cp-pos" + i, l, Math.round(q.pos[i] * 100), i === 1 ? -50 : -300, 300, 0.5, " cm", "cpart")).join("")}
      ${["Giro X", "Giro Y", "Giro Z"].map((l, i) => slider("cp-rot" + i, l, q.rot[i], -180, 180, 1, "°", "cpart")).join("")}
      <div class="row colorrow"><label class="sel"><span>Color</span><input type="color" data-act="cp-color" value="${q.color}"></label></div>
      <div class="pills">${Object.entries(TEXTURES).map(([k, l]) => pill(k, q.tex || "lisa", l, "cp-tex")).join("")}</div>
      <div class="toggles">${toggle("mirror", "En espejo", "Repite la pieza del otro lado (izquierda y derecha)", !!q.mirror, "cp-mirror")}</div>
      <div class="row"><button class="btn" data-act="cp-dup">Duplicar pieza</button><button class="btn danger" data-act="cp-del">Quitar pieza</button></div></div>`;
  h += `<div class="row"><button class="btn accent" data-act="cp-save">Guardar en mis objetos</button></div>`;
  return h;
}
function saveMyObject(o) {
  const L = myObjects().filter(x => x.name !== o.name); L.push({ name: o.name, parts: clone(o.params.parts || []) });
  if (!writeMyObjects(L)) toast("No cupo el objeto en este dispositivo."); syncProfile();
}
// Sostener: guarda dónde queda el objeto respecto a la muñeca en este momento
function setHold(o, value) {
  if (!o) return;
  if (!value) { const g = world.get(o.id); if (g) { o.pos = g.position.toArray().map(x => round(x, 3)); const e = new THREE.Euler().setFromQuaternion(g.quaternion); o.rot = [e.x, e.y, e.z].map(x => round(x * RAD, 1)); } delete o.hold; return; }
  const [fid, end] = value.split("|"), f = figs.get(fid), g = world.get(o.id); if (!f || !g) return;
  const j = f.joints[end]; j.updateMatrixWorld(true); g.updateMatrixWorld(true);
  // si el objeto está lejos de la mano, primero se lleva a la palma
  const wp = j.getWorldPosition(new THREE.Vector3());
  if (g.position.distanceTo(wp) > 0.35) { g.position.copy(wp); g.updateMatrixWorld(true); }
  const local = new THREE.Matrix4().copy(j.matrixWorld).invert().multiply(new THREE.Matrix4().compose(g.position, g.quaternion, new THREE.Vector3(1, 1, 1)));
  const p = new THREE.Vector3(), q = new THREE.Quaternion(); local.decompose(p, q, new THREE.Vector3());
  o.hold = { obj: fid, end, off: p.toArray().map(x => round(x, 4)), q: q.toArray().map(x => round(x, 5)) };
  toast("Listo: el objeto sigue a esa mano. Para soltarlo elige «Nadie».");
}

// ---------------------------------------------------------------- Compartir y publicar (Fase 6, bloque 3)
const noModels = list => list.filter(o => o.type !== "modelo");
function vinetaData(V) { V.objects = noModels(V.objects); delete V.ref; delete V.read; return V; }
function scenarioData(V) {
  const keep = ["background", "fog", "atmo", "wind", "windDir", "floor"], view = {};
  for (const k of keep) if (V.view[k] !== undefined) view[k] = V.view[k];
  return { objects: noModels(V.objects.filter(o => o.kind !== "figure")), lights: V.lights, view };
}
function shareSelected() {
  const o = selObj(); if (!o) { toast("Elige algo en la viñeta para compartirlo."); return; }
  if (o.kind === "figure") { const d = { name: o.name }; for (const k of CHAR_KEYS) if (o[k] !== undefined) d[k] = clone(o[k]); openPublish("personaje", o.name, d, o.remixOf); }
  else if (o.kind === "creature") openPublish("criatura", o.name, { name: o.name, cparams: clone(o.cparams), cpose: clone(o.cpose || {}), color: o.color || null, scale: o.scale }, o.remixOf);
  else if (o.type === "modelo") toast("Los modelos .glb importados no se comparten: pesan demasiado y pueden tener derechos de otros.");
  else openPublish("objeto", o.name, { name: o.name, type: o.type, params: clone(o.params), tex: o.tex || null, color: o.color || null, rot: o.rot, scale: o.scale }, o.remixOf);
}
async function thumbNow() {
  try {
    const A = frameAspect(), w = A >= 1 ? 480 : Math.round(480 * A), h = A >= 1 ? Math.round(480 / A) : 480;
    const { canvas } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), store.v.view, w, h, { noBlob: true }, [grid, ruler]));
    return canvas.toDataURL("image/jpeg", 0.78);
  } catch { return null; }
}
let pubWin = null;
async function openPublish(kind, title, data, remixOf = null) {
  pubWin ??= Object.assign(document.createElement("div"), { id: "pubwin", className: "modal" });
  document.body.appendChild(pubWin);
  const st = { thumb: await thumbNow(), msg: "", busy: false, link: "" };
  const logged = cloud.configured() && cloud.user();
  const draw = () => {
    pubWin.innerHTML = `<div class="sheetbox" role="dialog" aria-modal="true" aria-label="Compartir">
      <div class="row between"><h2>Compartir ${esc(PUB_KINDS[kind].toLowerCase().replace(/s$/, ""))}</h2><button class="btn" data-p="close">Cerrar</button></div>
      ${st.thumb ? `<img class="thumbprev" src="${st.thumb}" alt="Miniatura: lo que se ve ahora en la cámara">` : ""}
      <p class="sub">La miniatura es lo que se ve ahora en la cámara. ${remixOf ? "Es una mezcla: se publica con crédito a la original." : ""}</p>
      <label class="fld"><span>Título</span><input class="text" id="p-title" maxlength="80" value="${esc(title)}"></label>
      <label class="fld"><span>Descripción (opcional)</span><textarea class="text" id="p-desc" maxlength="600"></textarea></label>
      <h3>Enlace sin cuenta</h3><p class="sub">La pieza viaja dentro del enlace; quien lo abra la agrega a su Arnés. No queda en la galería.</p>
      <div class="row"><button class="btn" data-p="link">Crear enlace</button></div>
      ${st.link ? `<div class="row"><input class="text" id="p-link" readonly value="${esc(st.link)}"><button class="btn" data-p="copy">Copiar</button></div>` : ""}
      <h3>Publicar en la galería</h3>
      ${logged ? `<label class="chk"><input type="checkbox" id="p-public" checked> Mostrar en la galería (si lo quitas, solo la ve quien tenga el enlace)</label>
        <label class="chk"><input type="checkbox" id="p-remix"> Permitir que otros la mezclen y publiquen su versión (con tu crédito)</label>
        <div class="row"><button class="btn accent" data-p="publish" ${st.busy ? "disabled" : ""}>${st.busy ? "Publicando…" : "Publicar"}</button></div>`
        : `<p class="sub">${cloud.configured() ? "Entra a tu cuenta (Proyectos → Entrar a la nube) y crea tu perfil para publicar." : "La galería funciona en la versión de GitHub Pages."}</p>`}
      <p class="hmsg" role="status">${esc(st.msg)}</p></div>`;
  };
  const title_ = () => pubWin.querySelector("#p-title").value.trim() || title;
  pubWin.onclick = async e => {
    if (e.target === pubWin) { pubWin.remove(); return; }
    const b = e.target.closest("[data-p]"); if (!b) return;
    const k = b.dataset.p;
    if (k === "close") { pubWin.remove(); return; }
    if (k === "copy") { try { await navigator.clipboard.writeText(st.link); st.msg = "Enlace copiado."; } catch { st.msg = "Mantén presionado el enlace para copiarlo."; } draw(); return; }
    if (k === "link") {
      st.link = await share.encodeItem({ kind, title: title_(), data });
      st.msg = st.link.length > 60000 ? "El enlace es largo: compártelo por correo o WhatsApp; algunos chats lo cortan." : "Enlace listo."; draw(); return;
    }
    if (k === "publish") {
      const vis = pubWin.querySelector("#p-public").checked ? "publico" : "enlace", remix = pubWin.querySelector("#p-remix").checked, desc = pubWin.querySelector("#p-desc").value, ttl = title_();
      st.busy = true; draw();
      try {
        const me = await cloud.myPublic();
        if (!me) { st.busy = false; st.msg = "Antes crea tu perfil público (nombre de usuario): Proyectos → Mi perfil."; draw(); return; }
        const id = await cloud.publish({ kind, title: ttl, description: desc, data, thumb: st.thumb, visibility: vis, remix, remix_of: remixOf });
        st.link = `${share.shareBase()}#pub=${id}`; st.msg = vis === "publico" ? "Publicado en la galería. Este es su enlace:" : "Publicado solo con enlace:";
      } catch (err) { st.msg = err.message || "No se pudo publicar."; }
      st.busy = false; draw();
    }
  };
  draw();
}
// Usar en Arnés lo que llega de la galería o de un enlace
async function importItem(pub, mode = "use") {
  const { kind } = pub, d = clone(pub.data || {}), remixOf = mode === "remix" ? pub.id || null : null;
  if (!store.project) openProject(blankProject());
  const v = store.v, fresh = list => list.map(o => ({ ...clone(o), id: uid(o.kind === "figure" ? "f" : o.kind === "creature" ? "c" : "p") }));
  if (kind === "estilo") {
    if (d.type === "aprendido") { const L = learnedStyles(); const p = { ...d.profile, name: uniqueName(L, d.profile.name || pub.title), remixOf }; L.push(p); writeLearned(L); ui.learnedSel = L.length - 1; selectTab("luz", false); toast(`Estilo «${p.name}» agregado a tus estilos aprendidos (Luz → Render final).`); }
    else { const L = savedStyles(); const nm = uniqueName(L, pub.title); L.push({ name: nm, view: d.view, remixOf }); writeStyles(L); Object.assign(v.view, clone(d.view)); applyBackground(); repaintAll(); store.commit(); selectTab("luz", false); toast(`Estilo «${nm}» guardado y aplicado a esta viñeta.`); }
    return;
  }
  if (kind === "personaje") {
    const c = { ...d, name: uniqueName(savedChars(), d.name || pub.title), remixOf }; const list = savedChars(); list.push(c); writeChars(list);
    addFigure(); const f = store.v.objects.at(-1);
    for (const k of CHAR_KEYS) { if (c[k] !== undefined) f[k] = clone(c[k]); else delete f[k]; }
    for (const g of f.clothes || []) g.id = newGarment(g.type).id;
    for (const a of f.accessories || []) a.id = newAccessory(a.type).id;
    f.name = c.name; if (remixOf) f.remixOf = remixOf; delete f.charId;
    rebuildObject(f); groundFigure(figs.get(f.id)); f.pose = M.readPose(figs.get(f.id), f.pose); store.commit(); select(f.id); selectTab("escena", false);
    toast(`«${c.name}» quedó en tus personajes y en esta viñeta.`); return;
  }
  if (kind === "criatura") {
    addCreature(d.cparams?.template, d.cparams); const o = store.v.objects.at(-1);
    o.name = d.name || pub.title; o.cpose = d.cpose || {}; if (d.color) o.color = d.color; if (d.scale) o.scale = d.scale; if (remixOf) o.remixOf = remixOf;
    rebuildObject(o); applyBackground(); store.commit(); renderPanel(); selectTab("escena", false); toast(`Criatura «${o.name}» en tu viñeta.`); return;
  }
  if (kind === "objeto") {
    const t = controls.target;
    const o = { id: uid("p"), kind: "prop", type: d.type, name: d.name || pub.title, pos: [round(t.x, 2), 0, round(t.z, 2)], rot: d.rot || [0, 0, 0], scale: d.scale || [1, 1, 1], params: d.params || {}, ...(d.tex ? { tex: d.tex } : {}), ...(d.color ? { color: d.color } : {}), ...(remixOf ? { remixOf } : {}) };
    if (!ALL_PROPS()[o.type] && o.type !== "compuesto" && o.type !== "planta") { toast("Ese objeto necesita una versión más nueva de Arnés."); return; }
    v.objects.push(o); buildObject(o); if (o.type === "compuesto") saveMyObject(o); store.commit(); select(o.id); selectTab("escena", false); toast(`«${o.name}» en tu viñeta${o.type === "compuesto" ? " y en tus objetos" : ""}.`); return;
  }
  if (kind === "escenario") {
    const objs = fresh(d.objects || []); v.objects.push(...objs); for (const ob of objs) buildObject(ob);
    if (d.lights?.length) v.lights = clone(d.lights).map(l => ({ ...l, id: uid("l") }));
    Object.assign(v.view, d.view || {}); rebuildLights(); applyBackground(); store.commit(); renderPanel(); markDirty(3); selectTab("escena", false); toast(`Escenario «${pub.title}» agregado a esta viñeta.`); return;
  }
  if (kind === "vineta") {
    storeCamera(); const V = { ...clone(d), id: uid("v"), name: pub.title }; V.objects = fresh(V.objects || []);
    store.project.vinetas.splice(store.project.cur + 1, 0, V); store.project.cur++; store.commit(); rebuildScene(); selectTab("camara", false); toast(`Viñeta «${pub.title}» agregada después de la actual.`); return;
  }
  if (kind === "pagina") {
    const ids = {}; const vins = (d.vinetas || []).map(x => { const nid = uid("v"); ids[x.id] = nid; return { ...x, id: nid, objects: fresh(x.objects || []) }; });
    const pg = { ...clone(d.page), id: uid("pg") }; for (const pn of pg.panels || []) pn.v = ids[pn.v] || null;
    openProject({ version: 2, name: pub.title, cur: 0, vinetas: vins.length ? vins : blankProject().vinetas, pages: [pg], curPage: 0 }, "pagina");
    toast(`Página «${pub.title}» abierta como proyecto nuevo.`);
  }
}
function uniqueName(list, base) { let nm = base, i = 2; while (list.some(x => x.name === nm)) nm = `${base} ${i++}`; return nm; }

// ---------------------------------------------------------------- Criaturas
async function creatureDraw(o) {
  if (!ui.crSide) return;
  ui.crBusy = true; renderPanel();
  try {
    const r = await creatureFromDrawing(ui.crSide, ui.crFront || null), R = r.report;
    const keep = { color: o.cparams.color, seed: o.cparams.seed };
    o.cparams = { ...r.params, ...keep, fromDrawing: `${C_TPL[R.template].label.toLowerCase()}, cabeza a la ${R.head}, cola ${R.tail}% del largo, ${R.legsSeen} patas vistas${ui.crFront ? ", ancho medido de frente" : ""}` };
    o.cpose = {}; creatureRebuild(o, true); store.commit();
    toast("Criatura propuesta desde tu dibujo. Afina proporciones, coraza y pose abajo.");
  } catch (e) { console.warn(e); toast(e.message?.includes("silueta") ? e.message + " Prueba con una foto más contrastada, de perfil." : "No se pudo leer ese dibujo."); }
  ui.crBusy = false; renderPanel();
}
const C_SLIDERS = [
  ["Tamaño y cuerpo", [["length", "Largo total", 0.1, 60, 0.1, " m"], ["bodyLen", "Torso", 0.2, 3, 0.01], ["bodyH", "Alto del torso", 0.05, 1.2, 0.01], ["bodyW", "Ancho del torso", 0.05, 1.5, 0.01], ["belly", "Panza (plana ↔ redonda)", 0.4, 1.3, 0.01], ["bulk", "Masa en hombros y cadera", 0, 1.5, 0.01], ["hump", "Joroba de los hombros", -0.5, 1.5, 0.01]]],
  ["Cuello, cabeza y cola", [["neckLen", "Cuello", 0, 1.2, 0.01], ["neckW", "Grosor del cuello", 0.2, 1.2, 0.01], ["neckAng", "Inclinación del cuello", -30, 90, 1, "°"], ["headLen", "Cabeza", 0.05, 0.8, 0.01], ["headW", "Ancho de la cabeza", 0.3, 1.6, 0.01], ["snout", "Hocico", 0, 1.5, 0.01], ["brow", "Cejas óseas", 0, 1.5, 0.01], ["teeth", "Dientes", 0, 1.5, 0.01], ["horns", "Cuernos", 0, 3, 1, ""], ["hornLen", "Largo de cuernos", 0.05, 1, 0.01], ["ears", "Orejas", 0, 2, 0.1], ["tailLen", "Cola", 0, 3, 0.01], ["tailW", "Grosor de la cola", 0.1, 1.6, 0.01]]],
  ["Extremidades", [["legLen", "Largo de patas", 0.1, 1.5, 0.01], ["legW", "Grosor de patas", 0.05, 1, 0.01], ["sprawl", "Patas abiertas (de lado)", 0, 1, 0.01], ["frontLeg", "Patas delanteras: largo", 0.5, 1.8, 0.01], ["frontLegW", "Patas delanteras: grosor", 0.5, 2, 0.01], ["footLen", "Pie", 0.03, 0.5, 0.01], ["claws", "Garras", 0, 6, 1, ""]]],
  ["Superficie", [["armorSize", "Tamaño de la coraza", 0, 1.5, 0.01], ["spikes", "Púas en el lomo", 0, 1.5, 0.01], ["folds", "Pliegues de piel", 0, 1.5, 0.01], ["seed", "Variación", 1, 99, 1, ""]]],
];
function creaturePanel(o) {
  const p = o.cparams;
  let h = `<h3>Criatura</h3><div class="pills">${Object.entries(C_TPL).map(([k, d]) => pill(k, p.template, d.label, "c-tpl")).join("")}</div>
    <p class="sub">Cambiar la plantilla reinicia sus proporciones. Después ajusta todo abajo.</p>
    <h3>Pares de patas</h3><div class="pills">${[0, 1, 2, 3, 4].map(n => pill(String(n), String(p.legPairs), n ? String(n) : "Sin patas", "c-legs")).join("")}</div>
    <div class="toggles">${toggle("upright", "Erguida", "Camina en dos patas; el par delantero son brazos", !!p.upright, "c-flag")}${toggle("wings", "Alas", "Un par de alas en el pecho", !!p.wings, "c-flag")}${toggle("fins", "Aletas", "Dorsal y de cola", !!p.fins, "c-flag")}</div>
    <h3>Piel</h3><div class="pills">${Object.entries(C_SURF).map(([k, l]) => pill(k, p.surface, l, "c-surf")).join("")}</div>
    <h3>Coraza</h3><div class="pills">${Object.entries(C_ARMOR).map(([k, l]) => pill(k, p.armor, l, "c-armor")).join("")}</div>`;
  for (const [title, list] of C_SLIDERS) h += `<details class="more"${title === "Tamaño y cuerpo" ? " open" : ""}><summary>${title}</summary>${list.map(([k, l, a, b, st, u = ""]) => slider("c-" + k, l, p[k] ?? 0, a, b, st, u, "creature")).join("")}</details>`;
  h += `<h3>Pose</h3><div class="pills">${Object.entries(C_POSES).map(([k, l]) => pill(k, "", l, "c-pose")).join("")}</div>`;
  const g = world.get(o.id), joints = g ? creatureJoints(g) : [], j = joints.includes(ui.cjoint) ? ui.cjoint : null;
  h += `<details class="more"${j ? " open" : ""}><summary>Articulaciones (${joints.length})</summary><div class="pills small">${joints.map(n => pill(n, j, n.replace(/_/g, " "), "c-joint")).join("")}</div>
    ${j ? ["Arriba ↔ abajo", "Izquierda ↔ derecha", "Torcer"].map((l, i) => slider("cj" + i, `${j}: ${l}`, o.cpose?.[j]?.[i] || 0, -120, 120, 1, "°", "cjoint")).join("") : `<p class="sub">Elige una articulación para girarla.</p>`}</details>`;
  h += `<h3>Desde tu dibujo</h3><p class="sub">Una vista de lado (y, si la tienes, una de frente). Arnés separa la silueta del papel, mide largo, alto, grosor a lo largo del cuerpo, cola, cabeza y patas, y propone plantilla y proporciones. Funciona mejor con la criatura completa, de perfil, sin otras figuras cerca.</p>
    <div class="row"><label class="btn filebtn">Vista de lado<input type="file" id="crside" accept="image/*" hidden></label><label class="btn filebtn">Vista de frente (opcional)<input type="file" id="crfront" accept="image/*" hidden></label></div>
    ${ui.crSide ? `<p class="sub">Lado: listo${ui.crFront ? " · Frente: listo" : ""}.</p><div class="row"><button class="btn accent" data-act="c-draw"${ui.crBusy ? " disabled" : ""}>${ui.crBusy ? "Midiendo…" : "Proponer criatura"}</button></div>` : ""}
    ${p.fromDrawing ? `<p class="sub">Propuesta desde tu dibujo: ${esc(p.fromDrawing)}</p>` : ""}`;
  return h;
}
let cTimer = 0;
function creatureRebuild(o, now = false) {
  clearTimeout(cTimer);
  const go = () => { rebuildObject(o); applyBackground(); markDirty(3); };
  if (now) go(); else cTimer = setTimeout(go, 120);
}
function clothesPanel(o) {
  const list = o.clothes || [];
  let h = `<h3>Ropa</h3>`;
  if (!list.length) h += `<p class="sub">Viste al personaje para ver cómo se dobla y cae la tela en cada pose.</p><div class="pills">${Object.entries(OUTFITS).map(([k, d]) => pill(k, "", d.label, "outfit")).join("")}</div>`;
  h += `<div class="adds">${Object.entries(GARMENTS).filter(([, d]) => !d.hidden).map(([k, d]) => `<button class="btn" data-act="garment-add" data-val="${k}">+ ${d.label}</button>`).join("")}</div>`;
  if (list.length) h += `<div class="olist">${list.map(g => `<button class="oitem${g.id === ui.garment ? " on" : ""}" data-act="garment-sel" data-val="${g.id}"><span><i class="swatch" style="background:${g.color}"></i>${GARMENTS[g.type].label}</span><small>${MATERIALS[g.mat].label.split(" (")[0]}</small></button>`).join("")}</div>`;
  const g = list.find(x => x.id === ui.garment);
  if (g) {
    const def = GARMENTS[g.type];
    h += `<div class="card sub-card">
      <div class="row colorrow"><label class="sel"><span>Color de ${def.label.toLowerCase()}</span><input type="color" data-act="garment-color" value="${g.color}"></label></div>
      <h3>Tela</h3><div class="pills">${Object.entries(MATERIALS).filter(([, m]) => !m.hidden).map(([k, m]) => pill(k, g.mat, m.label, "garment-mat")).join("")}</div>
      <h3>Textura de la tela</h3><div class="pills">${Object.entries(CLOTH_TEX).map(([k, l]) => pill(k, g.tex || "lisa", l, "garment-tex")).join("")}</div>
      ${slider("ease", "Holgura", g.ease ?? 1.2, 0.3, 5, 0.1, " cm", "garment")}
      ${g.length !== undefined ? slider("length", g.type === "pantalon" ? "Largo (corto ↔ al tobillo)" : "Largo (cadera ↔ tobillo)", g.length, g.type === "pantalon" ? 0.3 : 0.15, 1, 0.01, "", "garment") : ""}
      ${g.sleeve !== undefined ? slider("sleeve", "Manga (sin manga ↔ larga)", g.sleeve, 0, 1, 0.01, "", "garment") : ""}
      ${g.collar !== undefined ? `<h3>Cuello</h3><div class="pills">${[["bajo", "Normal"], ["alzado", "Alzado"], ["no", "Sin cuello"]].map(([k, l]) => pill(k, g.collar, l, "garment-collar")).join("")}</div>` : ""}
      <div class="toggles">${g.belt !== undefined ? toggle("belt", "Cinturón", "", g.belt, "garment-t") : ""}${g.open !== undefined ? toggle("open", "Abierta al frente", "Deja ver lo que lleva debajo", g.open, "garment-t") : ""}${g.lapels !== undefined ? toggle("lapels", "Solapas", "", g.lapels, "garment-t") : ""}${g.buttons !== undefined ? toggle("buttons", "Botones", "Solo cuando va cerrada", g.buttons, "garment-t") : ""}${g.cuffs !== undefined ? toggle("cuffs", "Puños", "Con manga larga", g.cuffs, "garment-t") : ""}${g.hem !== undefined ? toggle("hem", "Bastilla doblada", "", g.hem, "garment-t") : ""}</div>
      <div class="row"><button class="btn" data-act="garment-up">Subir de capa</button><button class="btn danger" data-act="garment-del">Quitar ${def.label.toLowerCase()}</button></div></div>`;
  }
  if (list.length) h += `<div class="row"><button class="btn" data-act="garment-copy">Copiar ropa a los demás personajes</button></div>`;
  // Cabello
  const hr = o.hair || { style: "ninguno" };
  h += `<h3>Cabello</h3><div class="pills">${Object.entries(HAIR_STYLES).map(([k, l]) => pill(k, hr.style, l, "hair-style")).join("")}</div>`;
  if (hasHair(o)) h += `<div class="row colorrow"><label class="sel"><span>Color del cabello</span><input type="color" data-act="hair-color" value="${hr.color || "#2b2522"}"></label></div>
    ${slider("volume", "Volumen", hr.volume ?? 0.5, 0, 1, 0.05, "", "hair")}${["largo", "melena", "cola", "trenza"].includes(hr.style) ? slider("length", "Largo", hr.length ?? 0.5, 0, 1, 0.05, "", "hair") : ""}`;
  // Accesorios y joyería
  const acc = o.accessories || [];
  const cats = [...new Set(Object.values(ACCESSORIES).map(a => a.cat))];
  h += `<h3>Accesorios y joyería</h3><details class="more"><summary>Catálogo (${Object.keys(ACCESSORIES).length})</summary>${cats.map(c => `<p class="pl">${c}</p><div class="adds">${Object.entries(ACCESSORIES).filter(([, a]) => a.cat === c).map(([k, a]) => `<button class="btn" data-act="acc-add" data-val="${k}">+ ${a.label}</button>`).join("")}</div>`).join("")}</details>`;
  if (acc.length) h += `<div class="olist">${acc.map(a => `<button class="oitem${a.id === ui.acc ? " on" : ""}" data-act="acc-sel" data-val="${a.id}"><span><i class="swatch" style="background:${a.color}"></i>${ACCESSORIES[a.type].label}</span><small>${ACC_MATS[a.mat]?.label || ""}${a.side ? " · " + ({ ambos: "ambos lados", L: "izquierda", R: "derecha" })[a.side] : ""}</small></button>`).join("")}</div>`;
  const a = acc.find(x => x.id === ui.acc);
  if (a) {
    const def = ACCESSORIES[a.type];
    h += `<div class="card sub-card"><div class="row colorrow"><label class="sel"><span>Color</span><input type="color" data-act="acc-color" value="${a.color}"></label></div>
      <h3>Material</h3><div class="pills">${Object.entries(ACC_MATS).map(([k, m]) => pill(k, a.mat, m.label, "acc-mat")).join("")}</div>
      ${def.side ? `<h3>Lado</h3><div class="pills">${[["ambos", "Ambos"], ["L", "Izquierda"], ["R", "Derecha"]].map(([k, l]) => pill(k, a.side, l, "acc-side")).join("")}</div>` : ""}
      ${def.finger ? `<h3>Dedo</h3><div class="pills">${Object.entries(FINGER_NAMES).map(([k, l]) => pill(k, a.finger, l, "acc-finger")).join("")}</div>` : ""}
      ${slider("size", "Tamaño", a.size ?? 1, 0.6, 1.6, 0.05, "×", "acc")}
      <div class="row"><button class="btn danger" data-act="acc-del">Quitar ${def.label.toLowerCase()}</button></div></div>`;
  }
  // Personaje guardado
  h += `<h3>Personaje</h3><p class="sub">Guarda cuerpo, rostro, cabello, ropa y accesorios para usar este personaje en cualquier viñeta${cloud.user() ? "; viaja con tu cuenta" : ""}.</p>
    <div class="row"><button class="btn" data-act="char-save">Guardar como personaje</button></div>`;
  return h;
}
// ---------------------------------------------------------------- Práctica cronometrada
let drill = null;
function startDrill(o) {
  const cat = ui.drillCat || "todas", keys = Object.entries(POSE_LIBRARY).filter(([, d]) => cat === "todas" ? d.cat !== "paginas" : d.cat === cat).map(([k]) => k);
  const order = keys.sort(() => Math.random() - 0.5).slice(0, ui.drillN || 10);
  drill = { o, before: clone(o.pose), hands: clone(o.hands), cam: [camera.position.clone(), controls.target.clone()], order, i: -1, secs: ui.drillSecs || 60, left: 0, paused: false, timer: 0 };
  document.body.classList.add("drilling"); document.body.classList.remove("sheet-open");
  $("#drill").hidden = false; nextDrill();
  drill.timer = setInterval(() => { if (!drill || drill.paused) return; drill.left--; drawDrill(); if (drill.left <= 0) nextDrill(); }, 1000);
}
function nextDrill() {
  drill.i++;
  if (drill.i >= drill.order.length) return endDrill(true);
  const key = drill.order[drill.i], o = drill.o;
  setPose(o, POSE_LIBRARY[key]);
  // ángulo al azar: alrededor del personaje, a veces desde abajo
  const fig = figs.get(o.id), c = fig.joints.chest.getWorldPosition(new THREE.Vector3());
  const az = Math.random() * Math.PI * 2, el = (Math.random() < 0.25 ? -12 : 5 + Math.random() * 40) * DEG, dist = fig.d.H * 1.7;
  const pos = c.clone().add(new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el) + 0.05, Math.cos(az) * Math.cos(el)).multiplyScalar(dist));
  pos.y = Math.max(0.1, pos.y);
  goTo(pos, c); drill.left = drill.secs; markDirty(3); drawDrill();
}
function drawDrill() {
  if (!drill) return;
  const m = Math.floor(drill.left / 60), sec = drill.left % 60;
  $("#drill-t").textContent = `${m}:${String(sec).padStart(2, "0")}`;
  $("#drill-n").textContent = `Pose ${drill.i + 1} de ${drill.order.length} · ${POSE_LIBRARY[drill.order[drill.i]]?.label || ""}`;
  $("#drill-pause").textContent = drill.paused ? "Seguir" : "Pausa";
  $("#drill").classList.toggle("urgent", drill.left <= 5);
}
function endDrill(done, keep = false) {
  if (!drill) return;
  clearInterval(drill.timer);
  if (!keep) { drill.o.pose = drill.before; drill.o.hands = drill.hands; rebuildObject(drill.o); goTo(...drill.cam); }
  store.commit();
  $("#drill").hidden = true; document.body.classList.remove("drilling");
  if (done) toast(`Práctica terminada: ${drill.order.length} poses.`);
  drill = null; renderPanel(); markDirty(3);
}
$("#drill-next").addEventListener("click", () => drill && nextDrill());
$("#drill-pause").addEventListener("click", () => { if (drill) { drill.paused = !drill.paused; drawDrill(); } });
$("#drill-end").addEventListener("click", () => endDrill(false));
$("#drill-keep").addEventListener("click", () => endDrill(false, true));

// ---------------------------------------------------------------- Viñeta → escena (Fase 5)
const SKIN_KEYS = Object.fromEntries(Object.entries(SKIN_TONES).map(([hex, l]) => [l.toLowerCase().replace(/\s+/g, "_").normalize("NFD").replace(/[\u0300-\u036f]/g, ""), { label: l, hex }]));
function buildCatalog() {
  return {
    poses: Object.fromEntries(Object.entries(POSE_LIBRARY).map(([k, p]) => [k, p.label || k])),
    expressions: Object.fromEntries(Object.entries(M.EXPRESSIONS).map(([k, e]) => [k, e.label])),
    bodies: Object.fromEntries(Object.entries(BODY_TYPES).map(([k, b]) => [k, b.label])),
    skins: Object.fromEntries(Object.entries(SKIN_KEYS).map(([k, s2]) => [k, s2.label])),
    garments: Object.fromEntries(Object.entries(GARMENTS).filter(([, g]) => !g.hidden).map(([k, g]) => [k, g.label])),
    props: Object.fromEntries(Object.entries(ALL_PROPS()).filter(([k]) => !TERRAIN[k]).map(([k, d]) => [k, d.label])),
    scenarios: Object.fromEntries(Object.entries(SCENARIOS).map(([k, d]) => [k, d.label])),
    lights: { ...PRESETS },
  };
}
async function cropToDataUrl(file, quad, max = 900) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const xs = quad.map(p => p[0] * img.width), ys = quad.map(p => p[1] * img.height);
    const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), w = Math.min(img.width, Math.max(...xs)) - x0, h = Math.min(img.height, Math.max(...ys)) - y0;
    const k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext("2d").drawImage(img, x0, y0, w, h, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}
async function readVineta(v) {
  const ai = aiConf();
  if (!ai.key) throw new Error("Agrega un servicio que lea en «Servicios de IA» (Luz).");
  if (!cloud.reachable()) throw new Error("La lectura con IA funciona en la versión de GitHub Pages.");
  if (!v.ref) throw new Error("Esta viñeta no tiene dibujo. Crea la página desde una foto o sube la viñeta.");
  v.read = { ...(v.read || {}), scene: await readPanel(v.ref, { key: ai.key, model: ai.model || AI_DEFAULT_MODEL }, buildCatalog()) };
  store.commit();
}
// Arma la escena de la viñeta actual a partir de lo leído (y revisado)
function buildScene(sc) {
  const v = store.v;
  ui.instant = true;
  try {
    v.objects = []; v.lights = [];
    rebuildScene();
    if (sc.escenario) { const S = SCENARIOS[sc.escenario]; const objs = S.build(); v.objects.push(...objs); for (const ob of objs) buildObject(ob); applyPreset(sc.luz || S.preset); }
    else applyPreset(sc.luz || "day");
    const made = [];
    sc.personajes.forEach((p, i) => {
      addFigure(); const o = v.objects.at(-1); const fig0 = figs.get(o.id);
      o.name = p.nombre || `Personaje ${i + 1}`;
      const bt = BODY_TYPES[p.cuerpo]; if (bt) { Object.assign(o.params, bt.params); o.bodyType = p.cuerpo; }
      // con cuerpo realista, el tipo de cuerpo leído se aplica como su ficha del Taller (antes solo cambiaba al maniquí)
      if (o.human && T.PRESETS[p.cuerpo]) T.applyPreset(o, p.cuerpo, { newGarment, newAccessory });
      o.tex = "piel"; o.color = SKIN_KEYS[p.piel]?.hex || "#c99a76";
      o.clothes = p.ropa.map(g => { const gg = newGarment(g.tipo); if (g.color) gg.color = g.color; return gg; });
      o.face.expr = clone(M.EXPRESSIONS[p.expresion] || M.EXPRESSIONS.neutral); o.face.mode = "realista"; o.face.guides = false;
      o.pos = [(p.x - 0.5) * 2.4, 0, -(1 - Math.min(1, p.piesY)) * 3];
      o.pins = {}; void fig0;
      rebuildObject(o);
      const lib = POSE_LIBRARY[p.pose]; if (lib) setPose(o, lib);
      if (bt?.posture) { for (const [j, r] of Object.entries(bt.posture)) o.pose.rot[j] = r.slice(); rebuildObject(o); }
      groundFigure(figs.get(o.id));
      made.push({ o, p });
    });
    for (const b of sc.objetos) {
      const def = ALL_PROPS()[b.tipo]; if (!def) continue;
      const ob = { id: uid("p"), kind: "prop", type: b.tipo, name: def.label, pos: [(b.x - 0.5) * 2.4, 0, -(1 - Math.min(1, b.baseY)) * 3], rot: [0, 0, 0], scale: [b.escala, b.escala, b.escala], params: { ...def.params } };
      v.objects.push(ob); buildObject(ob);
    }
    // cámara: lente, plano y ángulo sobre el personaje principal
    v.camera.mm = sc.lente; layoutFrame();
    const main = made.find(m => m.p.principal) || made[0];
    if (main) select(main.o.id);
    if (main) applyShot(sc.plano, sc.angulo);
    // con la cámara puesta, cada cosa va donde la dibujaste: los pies sobre el piso, bajo su punto en la viñeta
    const cam = exportCamera(), ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
    const onFloor = (x, y) => { ray.setFromCamera(new THREE.Vector2(x * 2 - 1, -(Math.min(1.05, y) * 2 - 1)), cam); return ray.ray.intersectPlane(floor, hit) ? hit.clone() : null; };
    for (const { o, p } of made) {
      if (main && o === main.o) continue;
      const q = onFloor(p.x, p.piesY); if (q && q.distanceTo(cam.position) < 40) { o.pos = [round(q.x, 2), 0, round(q.z, 2)]; rebuildObject(o); groundFigure(figs.get(o.id)); }
    }
    for (const b of v.objects.filter(x => x.kind === "prop" && sc.objetos.some(s2 => s2.tipo === x.type))) {
      const s2 = sc.objetos.find(z => z.tipo === b.type && !z.used); if (!s2) continue; s2.used = true;
      const q = onFloor(s2.x, s2.baseY); if (q && q.distanceTo(cam.position) < 40) { b.pos = [round(q.x, 2), b.pos[1], round(q.z, 2)]; rebuildObject(b); }
    }
    // giro respecto a la cámara y pose fina con los puntos del dibujo (Fase 5, entrega 3)
    const camPos = cam.position, right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion).setY(0).normalize();
    for (const { o, p } of made) {
      const fp = new THREE.Vector3(...o.pos), toCam = camPos.clone().sub(fp).setY(0).normalize();
      const g = p.giro * DEG, dir = toCam.clone().multiplyScalar(Math.cos(g)).addScaledVector(right, Math.sin(g));
      o.rotY = round(Math.atan2(dir.x, dir.z) / DEG, 1); rebuildObject(o);
      fitKeypoints(o, p.puntos, cam);
    }
    // nadie queda dentro de un mueble: se sale por el lado más cercano a la cámara
    for (const { o } of made) separateFromProps(o, camPos);
    if (sc.roll) v.camera.roll = sc.roll;
    v.view.fx = sc.efecto; v.view.ruler = false;
    applyCameraState(); applyBackground(); repaintAll();
    if (main) applyShot(sc.plano, sc.angulo);
    store.commit(); renderPanel(); markDirty(3);
  } finally { ui.instant = false; }
}
// ------------------------------------------------------------- Calcar la pose sobre el dibujo
const BONES = [["cabeza", "cuello"], ["cuello", "hombro_i"], ["cuello", "hombro_d"], ["hombro_i", "codo_i"], ["codo_i", "muneca_i"], ["hombro_d", "codo_d"], ["codo_d", "muneca_d"], ["cuello", "cadera"], ["cadera", "rodilla_i"], ["rodilla_i", "tobillo_i"], ["cadera", "rodilla_d"], ["rodilla_d", "tobillo_d"]];
const KP_JOINT = { cabeza: "head", cuello: "neck1", hombro_i: "shoulder_L", hombro_d: "shoulder_R", codo_i: "elbow_L", codo_d: "elbow_R", muneca_i: "wrist_L", muneca_d: "wrist_R", cadera: "hips", rodilla_i: "knee_L", rodilla_d: "knee_R", tobillo_i: "ankle_L", tobillo_d: "ankle_R" };
let trace = null;
function openTrace() {
  const o = selObj();
  if (!o || o.kind !== "figure") { toast("Primero elige un personaje de esta viñeta."); return; }
  if (!store.v.ref) { toast("Esta viñeta no tiene dibujo."); return; }
  const fig = figs.get(o.id), cam = exportCamera(); fig.root.updateMatrixWorld(true);
  // de inicio: los puntos de Gemini para ese personaje, o donde está el personaje ahora
  const fromRead = store.v.read?.scene?.personajes?.find(p => p.nombre === o.name)?.puntos || {};
  const pts = {};
  for (const [k, j] of Object.entries(KP_JOINT)) {
    if (fromRead[k]) { pts[k] = fromRead[k].slice(); continue; }
    const q = fig.joints[j].getWorldPosition(new THREE.Vector3()).project(cam);
    pts[k] = [(q.x + 1) / 2, (1 - q.y) / 2];
  }
  trace = { id: o.id, pts };
  const T = $("#trace"); $("#trace-img").src = store.v.ref;
  Object.assign(T.style, { left: frameRect.x + "px", top: frameRect.y + "px", width: frameRect.w + "px", height: frameRect.h + "px" });
  T.hidden = false; drawTrace();
}
function drawTrace() {
  if (!trace) return;
  const W = frameRect.w, H = frameRect.h, P = trace.pts;
  $("#trace-svg").innerHTML = BONES.map(([a, b]) => P[a] && P[b] ? `<line class="bone" x1="${P[a][0] * W}" y1="${P[a][1] * H}" x2="${P[b][0] * W}" y2="${P[b][1] * H}"/>` : "").join("")
    + Object.entries(P).map(([k, [x, y]]) => `<circle class="kp${k.endsWith("_d") ? " side-d" : ""}" data-k="${k}" cx="${x * W}" cy="${y * H}" r="9"><title>${KP_LABELS[k]}</title></circle>`).join("");
}
{
  const S = $("#trace-svg"); let drag = null;
  S.addEventListener("pointerdown", e => { const k = e.target.dataset?.k; if (!k) return; drag = k; S.setPointerCapture(e.pointerId); e.preventDefault(); });
  S.addEventListener("pointermove", e => { if (!drag) return; const r = S.getBoundingClientRect(); trace.pts[drag] = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; drawTrace(); });
  S.addEventListener("pointerup", () => { drag = null; });
  $("#trace-close").onclick = () => { $("#trace").hidden = true; trace = null; };
  $("#trace-fit").onclick = () => {
    const o = store.v.objects.find(x => x.id === trace?.id); if (!o) return;
    const cam = exportCamera(), P = trace.pts;
    // la cadera dibujada mueve al personaje sobre el piso; después brazos y piernas van a sus puntos
    if (P.cadera) {
      const fig = figs.get(o.id), hipsY = fig.joints.hips.getWorldPosition(new THREE.Vector3()).y;
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(P.cadera[0] * 2 - 1, -(P.cadera[1] * 2 - 1)), cam);
      const hit = new THREE.Vector3();
      if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -hipsY), hit) && hit.distanceTo(cam.position) < 30) {
        const cur = fig.joints.hips.getWorldPosition(new THREE.Vector3());
        o.pos = [round(o.pos[0] + hit.x - cur.x, 2), o.pos[1], round(o.pos[2] + hit.z - cur.z, 2)]; rebuildObject(o);
      }
    }
    fitKeypoints(o, P, cam);
    store.commit(); renderPanel(); markDirty(3); toast("Pose ajustada a tus puntos. Muévelos y ajusta otra vez si hace falta.");
  };
}
const BIG_PROPS = new Set(["pared", "losa", "terreno", "muro", "piso", "techo"]);
function separateFromProps(o, camPos) {
  const fp = new THREE.Vector3(...o.pos), r = 0.22;
  for (let iter = 0; iter < 4; iter++) {
    let moved = false;
    for (const b of store.v.objects) {
      if (b.kind !== "prop" || BIG_PROPS.has(b.type) || /^muro|^pared/.test(b.type)) continue;
      const g = world.get(b.id); if (!g) continue;
      const box = new THREE.Box3().setFromObject(g); if (box.isEmpty() || box.max.y < 0.25 || box.min.y > 1.2) continue;
      if (box.max.x - box.min.x > 4 || box.max.z - box.min.z > 4) continue;
      if (fp.x > box.min.x - r && fp.x < box.max.x + r && fp.z > box.min.z - r && fp.z < box.max.z + r) {
        // salidas posibles: los cuatro lados; gana la más corta, con preferencia hacia la cámara
        const opts = [[box.min.x - r - fp.x, 0], [box.max.x + r - fp.x, 0], [0, box.min.z - r - fp.z], [0, box.max.z + r - fp.z]];
        let best = null, bs = Infinity;
        for (const [dx, dz] of opts) { const toward = camPos ? (camPos.x - fp.x) * dx + (camPos.z - fp.z) * dz : 0; const sc2 = Math.hypot(dx, dz) - Math.sign(toward) * 0.08; if (sc2 < bs) { bs = sc2; best = [dx, dz]; } }
        fp.x += best[0]; fp.z += best[1]; moved = true;
      }
    }
    if (!moved) break;
  }
  if (fp.x !== o.pos[0] || fp.z !== o.pos[2]) { o.pos = [round(fp.x, 2), o.pos[1], round(fp.z, 2)]; rebuildObject(o); groundFigure(figs.get(o.id)); }
}
// Pose fina: cada muñeca y tobillo va hacia su punto en el dibujo, en un plano que pasa por la cadera del personaje
function fitKeypoints(o, pts, cam) {
  const fig = figs.get(o.id); if (!fig || !pts) return;
  fig.root.updateMatrixWorld(true);
  const hips = fig.joints.hips.getWorldPosition(new THREE.Vector3());
  const n = new THREE.Vector3(); cam.getWorldDirection(n);
  // las manos casi siempre van un poco por delante del cuerpo: el plano se adelanta hacia la cámara
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, hips.clone().addScaledVector(n, -0.12)), ray = new THREE.Raycaster(), hit = new THREE.Vector3();
  const at = ([x, y]) => { ray.setFromCamera(new THREE.Vector2(x * 2 - 1, -(y * 2 - 1)), cam); return ray.ray.intersectPlane(plane, hit) ? hit.clone() : null; };
  // izquierda y derecha del personaje: si en pantalla quedan al revés de como está girado, se intercambian
  const scr = j => fig.joints[j].getWorldPosition(new THREE.Vector3()).project(cam).x;
  const lOnRight = scr("shoulder_L") > scr("shoulder_R");
  const pair = (a, b) => (pts[a] && pts[b] && (pts[a][0] > pts[b][0]) !== lOnRight) ? [b, a] : [a, b];
  const [wi, wd] = pair("muneca_i", "muneca_d"), [ti, td] = pair("tobillo_i", "tobillo_d");
  const map = { [wi]: "wrist_L", [wd]: "wrist_R", [ti]: "ankle_L", [td]: "ankle_R" };
  const before = M.readPose(fig, o.pose);
  let used = 0;
  for (const [k, end] of Object.entries(map)) {
    if (!pts[k] || pts[k][1] > 1.02 || pts[k][1] < -0.02) continue;
    const t = at(pts[k]); if (!t || t.distanceTo(hips) > fig.d.H) continue;
    M.solveIK(fig, end, t, o.relaxed, 20); used++;
  }
  // si una mano terminó detrás de la espalda (respecto a la cámara), se descarta el ajuste de ese brazo
  for (const s2 of ["L", "R"]) {
    const w = fig.joints["wrist_" + s2].getWorldPosition(new THREE.Vector3()), c = fig.joints.chest.getWorldPosition(new THREE.Vector3());
    if (w.clone().sub(c).dot(n) > 0.12) for (const j of ["shoulder_" + s2, "elbow_" + s2]) M.setJoint(fig, j, before.rot[j], o.relaxed);
  }
  if (used) { o.pose = M.readPose(fig, o.pose); rebuildObject(o); groundFigure(figs.get(o.id)); }
}
function sceneSummary(sc) {
  const r = [`${SHOTS[sc.plano]?.label || sc.plano}, ${ANGLES[sc.angulo]?.label.toLowerCase() || sc.angulo}, lente de ${Math.round(sc.lente)} mm${sc.roll ? `, inclinada ${Math.round(sc.roll)}°` : ""}.`];
  if (sc.escenario) r.push(`Escenario: ${SCENARIOS[sc.escenario].label}.`);
  if (sc.luz) r.push(`Luz: ${PRESETS[sc.luz]}.`);
  if (sc.efecto !== "ninguno") r.push(`Efecto: ${FX[sc.efecto]}.`);
  if (sc.objetos.length) r.push(`Objetos: ${sc.objetos.map(b => ALL_PROPS()[b.tipo]?.label || b.tipo).join(", ")}.`);
  return r;
}
function panelDibujo(v) {
  const sc = v.read?.scene;
  let h = `<h3>Desde tu dibujo</h3>`;
  if (v.ref) h += `<img class="refthumb" src="${v.ref}" alt="Dibujo de esta viñeta">`;
  else h += `<p class="sub">Sube el dibujo de una sola viñeta, o crea una página desde una foto (pestaña Página) y cada viñeta tendrá su dibujo.</p>`;
  h += `<label class="btn wide filebtn">${v.ref ? "Cambiar dibujo de la viñeta" : "Subir dibujo de la viñeta"}<input type="file" id="vinfile" accept="image/*" hidden></label>`;
  if (v.read?.descripcion) h += `<p class="sub">${esc(v.read.descripcion)}</p>`;
  if (v.ref) h += `<button class="btn wide" data-act="trace-open">Calcar la pose sobre el dibujo (sin IA)</button><p class="sub">Elige un personaje y arrastra sus puntos (cabeza, manos, pies…) sobre tu dibujo; la pose se ajusta sola.</p>`;
  if (v.ref) h += `<button class="btn wide" data-act="vin-read" ${ui.readBusy ? "disabled" : ""}>${ui.readBusy ? "La IA está leyendo el dibujo…" : sc ? "Volver a leer el dibujo" : "Leer el dibujo con IA"}</button>`;
  if (sc) {
    h += `<div class="card calrep"><p class="sub"><strong>Revisa antes de armar.</strong></p>${sceneSummary(sc).map(l => `<p class="sub">${esc(l)}</p>`).join("")}`;
    sc.personajes.forEach((p, i) => {
      h += `<div class="readp"><p class="sub"><strong>${esc(p.nombre)}</strong>${p.principal ? " · principal" : ""} · ${Object.keys(p.puntos).length} puntos del esqueleto</p>
        <label class="sel"><span>Pose</span><select data-act="read-pose" data-key="${i}">${Object.entries(POSE_LIBRARY).map(([k, pl]) => `<option value="${k}"${k === p.pose ? " selected" : ""}>${esc(pl.label || k)}</option>`).join("")}</select></label>
        <label class="sel"><span>Cuerpo</span><select data-act="read-body" data-key="${i}">${Object.entries(BODY_TYPES).map(([k, b]) => `<option value="${k}"${k === p.cuerpo ? " selected" : ""}>${esc(b.label)}</option>`).join("")}</select></label>
        <label class="sel"><span>Expresión</span><select data-act="read-expr" data-key="${i}">${Object.entries(M.EXPRESSIONS).map(([k, e]) => `<option value="${k}"${k === p.expresion ? " selected" : ""}>${esc(e.label)}</option>`).join("")}</select></label>
        <button class="btn" data-act="read-drop" data-val="${i}">Quitar este personaje</button></div>`;
    });
    if (sc.notas) h += `<p class="sub">IA: ${esc(sc.notas)}</p>`;
    h += `<button class="btn wide accent" data-act="vin-build">Armar la escena</button><p class="sub">Reemplaza lo que haya en esta viñeta. Puedes deshacer.</p></div>`;
  }
  return h;
}
async function pageFromPhoto(file) {
  ui.pageBusy = true; ui.pageReport = null; renderPanel();
  const P = store.project, rep = [];
  try {
    const { panels: found, canvas, aspect } = await detectLocal(file);
    let panels = found, reading = pageEd.page()?.read || "occidental", via = "local";
    const ai = aiConf();
    if (ai.key && cloud.reachable()) {
      try {
        const r = await detectAI(canvas, { key: ai.key, model: ai.model || AI_DEFAULT_MODEL }, reading); panels = r.panels; reading = r.reading; via = "ia";
        // si el teléfono encontró las mismas viñetas, se conservan sus esquinas inclinadas con el orden y la descripción de Gemini
        if (found.length === panels.length) {
          const cen = q => [q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length], used = new Set();
          for (const pnl of panels) {
            const c = cen(pnl.quad); let best = -1, bd = Infinity;
            found.forEach((f, i) => { if (used.has(i)) return; const fc = cen(f.quad), dd = Math.hypot(fc[0] - c[0], fc[1] - c[1]); if (dd < bd) { bd = dd; best = i; } });
            if (best >= 0 && bd < 0.15) { used.add(best); pnl.quad = found[best].quad; }
          }
        }
      }
      catch (e) { rep.push(e.message); }
    }
    if (!panels.length) panels = [{ rect: [0.05, 0.05, 0.9, 0.9], quad: [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]] }];
    const order = via === "ia" ? panels.map((_, i) => i) : readingOrder(panels.map(p => p.rect), reading);
    panels = order.map(i => panels[i]);
    // el formato de papel más parecido a la foto
    const fmt = Object.entries(FORMATS).sort((a, b) => Math.abs(a[1].w / a[1].h - aspect) - Math.abs(b[1].w / b[1].h - aspect))[0][0];
    const pg = newPage(P.pages.length + 1, fmt), F = FORMATS[fmt];
    pg.name = `Página ${P.pages.length + 1} · ${file.name.replace(/\.[^.]+$/, "").slice(0, 20)}`; pg.read = reading; pg.balloons = [];
    const polys = toPagePanels(panels.map(p => p.quad), F);
    pg.panels = polys.map((pts, i) => {
      const v = newVineta(`Pág. ${P.pages.length + 1} · viñeta ${i + 1}`);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      v.camera.aspect = Math.round((w / h) * 1000) / 1000;
      const m = panels[i];
      if (m.descripcion) v.read = { plano: m.plano || "", angulo: m.angulo || "", personajes: m.personajes ?? null, descripcion: m.descripcion };
      v._quad = m.quad;
      P.vinetas.push(v);
      return { id: uid("pn"), v: v.id, border: true, pts };
    });
    for (const pn of pg.panels) { const v = P.vinetas.find(x => x.id === pn.v); if (v?._quad) { v.ref = await cropToDataUrl(file, v._quad); delete v._quad; } }
    P.pages.push(pg); P.curPage = P.pages.length - 1;
    store.commit(); pageEd.draw(); renderPanel();
    rep.unshift(`${pg.panels.length} viñetas encontradas${via === "ia" ? " con IA" : " en el teléfono"}, en orden de lectura ${reading === "manga" ? "manga (de derecha a izquierda)" : "occidental"}. Página en formato ${F.label}.`);
    if (via === "ia") panels.slice(0, 8).forEach((m, i) => m.descripcion && rep.push(`${i + 1}. ${m.plano ? m.plano + ", " : ""}${m.descripcion}`));
    rep.push("Cada viñeta quedó vacía con su proporción y su dibujo. Abre una viñeta y en Escena → «Desde tu dibujo» la IA la lee y la arma, o la calcas sin IA.");
    if (via === "local" && pg.panels.length < 2) rep.push("Solo se encontró un recuadro. Si tu página tiene viñetas inclinadas o sin marco, agrega un servicio en «Servicios de IA» para que las encuentre.");
  } catch (e) { console.error(e); rep.push("No se pudo leer esa foto. Prueba con JPG o PNG, con la página entera y derecha."); }
  ui.pageBusy = false; ui.pageReport = rep; renderPanel();
}
function learnedStyles() { try { return JSON.parse(localStorage.getItem("arnes-learned") || "[]"); } catch { return []; } }
function writeLearned(a) { try { localStorage.setItem("arnes-learned", JSON.stringify(a)); } catch { toast("No cupo el estilo en este dispositivo."); } syncProfile(); }
// Render con un estilo aprendido de los dibujos de un artista
async function finalLearned() {
  const list = learnedStyles(), prof = list[ui.learnedSel ?? 0];
  if (!prof) { toast("Primero sube dibujos para aprender un estilo."); return; }
  ui.finalBusy = "learned"; renderPanel();
  try {
    const v = store.v.view, [w, h] = finalSize(1800);
    const lineView = { ...clone(v), mode: "clay", outline: true, contourOnly: true, thick: 1.1, fx: "ninguno" };
    const toneView = { ...clone(v), mode: "clay", outline: false, fx: "ninguno" };
    const { canvas: line } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), lineView, w, h, { clearBg: true, noBlob: true }, [grid, ruler]));
    const { canvas: tone } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), toneView, Math.round(w / 2), Math.round(h / 2), { noBlob: true }, [grid, ruler]));
    const { canvas: feat } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), { ...clone(v), mode: "color", outline: false, fx: "ninguno" }, w, h, { noBlob: true }, [grid, ruler]));
    let under = null;
    if (prof.engine === "grabado") under = (await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), { ...clone(v), mode: "grabado", outline: false, paper: prof.paper, sepia: prof.ink }, w, h, { noBlob: true }, [grid, ruler]))).canvas;
    const canvas = await drawInStyle(line, tone, prof, { features: feat, under });
    showFinal(canvas.toDataURL("image/png"), `Dibujado con el estilo «${prof.name}», aprendido de ${prof.pages} dibujo${prof.pages > 1 ? "s" : ""}. ${describeStyle(prof).slice(2, 4).join(" ")}`);
  } catch (e) { console.error(e); toast("No se pudo dibujar con ese estilo. Intenta con menos objetos o en una computadora."); }
  ui.finalBusy = null; renderPanel();
}
function myStrokes() { try { return JSON.parse(localStorage.getItem("arnes-strokes") || "[]"); } catch { return []; } }
function writeStrokes(a) { try { localStorage.setItem("arnes-strokes", JSON.stringify(a)); } catch { toast("No cupieron los trazos en este dispositivo."); } syncProfile(); }
function refImage() { try { return localStorage.getItem("arnes-ref") || ""; } catch { return ""; } }
async function setRefImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 1024 / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    try { localStorage.setItem("arnes-ref", c.toDataURL("image/jpeg", 0.82)); } catch { toast("No cupo la referencia en este dispositivo. Prueba una imagen más pequeña."); }
    renderPanel(); toast("Página de referencia lista.");
  } catch { toast("No se pudo abrir esa imagen. Prueba con JPG o PNG."); } finally { URL.revokeObjectURL(url); }
}
let finalBlobUrl = "";
function showFinal(src, note) {
  $("#final-img").src = src; $("#final-s").textContent = note; $("#final").hidden = false; $("#final-close").focus();
}
$("#final-close").onclick = () => { $("#final").hidden = true; };
$("#final-save").onclick = async () => {
  const src = $("#final-img").src; if (!src) return;
  const blob = await (await fetch(src)).blob();
  toast(await resultMsg(saveFile(`${slug(store.v.name)}-final.png`, blob)));
};
function finalSize(max = 1800) { const A = frameAspect(); return A >= 1 ? [max, Math.round(max / A)] : [Math.round(max * A), max]; }
async function finalStrokes() {
  ui.finalBusy = "strokes"; renderPanel();
  try {
    const v = store.v.view, [w, h] = finalSize(1800);
    const sv = { ...clone(v), mode: "grabado", outline: v.outline !== false, fx: v.fx };
    if (v.mode !== "grabado") Object.assign(sv, { paper: v.paper || "#ebdfc6", sepia: v.sepia || "#1e1610", grain: v.grain ?? 0.5 });
    const toneView = { ...clone(v), mode: "clay", outline: false, fx: "ninguno" };
    const { canvas: base } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), sv, w, h, { noHatch: true }, [grid, ruler]));
    const { canvas: tone } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), toneView, Math.round(w / 2), Math.round(h / 2), {}, [grid, ruler]));
    // el umbral del estilo desplaza el tono: más sombra → más trazos
    const shift = ((sv.th ?? 0.5) - 0.5) * 0.5;
    if (shift) { const g = tone.getContext("2d"), d = g.getImageData(0, 0, tone.width, tone.height); for (let i = 0; i < d.data.length; i += 4) for (let k = 0; k < 3; k++) d.data[i + k] = Math.max(0, Math.min(255, d.data[i + k] * (1 - shift * 1.6))); g.putImageData(d, 0, 0); }
    const mine = ui.useMine !== false ? myStrokes() : [];
    const brushes = mine.length ? await loadBrushes(mine, sv.sepia || "#2a1d12") : null;
    const { canvas, strokes } = await drawStrokes(base, tone, { ink: sv.sepia || "#2a1d12", spacing: Math.max(3, (sv.hatch || 5) * 0.8), lineVar: sv.lineVar ?? 0.7, seed: 7, brushes });
    showFinal(canvas.toDataURL("image/png"), `${strokes.toLocaleString("es-MX")} trazos a ${w} × ${h} px, con la tinta y el papel de tu estilo${brushes?.length ? `, dibujados con ${brushes.length} trazos de tu mano` : ""}.`);
  } catch (e) { toast("No se pudo hacer el render de trazos. Intenta con menos objetos o en una computadora."); console.error(e); }
  ui.finalBusy = null; renderPanel();
}
async function finalAI() {
  const ai = aiConf();
  if (!ai.draw) { toast("Agrega un servicio que dibuje en «Servicios de IA» (Luz)."); return; }
  if (!cloud.reachable()) { toast("El acabado con IA funciona en la versión de GitHub Pages."); return; }
  ui.finalBusy = "ai"; renderPanel();
  try {
    const [w, h] = finalSize(1280);
    const { canvas } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), store.v.view, w, h, {}, [grid, ruler]));
    const sheets = store.v.objects.filter(o => o.kind === "figure" && o.sheets?.length).map(o => ({ name: o.name, urls: o.sheets }));
    const src = await aiFinish(canvas, refImage(), ai, "", sheets);
    showFinal(src, refImage() ? "Acabado con IA usando tu página de referencia. Si no te convence, vuelve a intentarlo: cada intento sale distinto." : "Acabado con IA sin referencia. Elige una página tuya para que copie tu estilo.");
  } catch (e) { toast(e.message || "La IA no pudo hacer el acabado."); }
  ui.finalBusy = null; renderPanel();
}
// Compatibilidad: «key» indica que hay algún servicio listo para leer; la cadena real vive en ai.js
function aiConf() { return { key: aiReady("leer") ? "ok" : "", draw: aiReady("dibujar"), model: "", imageModel: "" }; }
function writeAi(o) { try { localStorage.setItem("arnes-ai", JSON.stringify(o)); } catch {} }
async function calibrate(file) {
  ui.calBusy = true; ui.calReport = null; renderPanel();
  const v = store.v.view;
  try {
    const { view, report, canvas } = await analyzeLocal(file);
    let name = "", rep = [...report], final = view;
    const ai = aiConf();
    if (ai.key && cloud.reachable()) {
      try { const r = await analyzeAI(canvas, ai, view); final = r.view; name = r.name; if (r.notes) rep.push((r.via || "IA") + ": " + r.notes); else rep.push((r.via || "La IA") + " afinó los parámetros."); }
      catch (e) { rep.push(e.message); }
    }
    Object.assign(v, clone(final)); applyBackground(); repaintAll(); store.commit(); markDirty(3);
    const base = name || `Calibrado · ${file.name.replace(/\.[^.]+$/, "").slice(0, 24)}`;
    const list = savedStyles(); let nm = base, i = 2; while (list.some(x => x.name === nm)) nm = `${base} ${i++}`;
    const sv = {}; for (const k of STYLE_KEYS) if (final[k] !== undefined) sv[k] = clone(final[k]);
    list.push({ name: nm, view: sv }); writeStyles(list);
    rep.push(`Se guardó como «${nm}» en tus estilos y ya está aplicado a esta viñeta. Ajusta los controles si algo no te convence.`);
    ui.calReport = rep;
  } catch { ui.calReport = ["No se pudo leer esa imagen. Prueba con una foto JPG o PNG."]; }
  ui.calBusy = false; renderPanel();
}
function savedStyles() { try { return JSON.parse(localStorage.getItem("arnes-styles") || "[]"); } catch { return []; } }
function writeStyles(a) { try { localStorage.setItem("arnes-styles", JSON.stringify(a)); } catch { toast("Este navegador no permite guardar estilos aquí."); } syncProfile(); }
function savedChars() { try { return JSON.parse(localStorage.getItem("arnes-chars") || "[]"); } catch { return []; } }
function writeChars(a) { try { localStorage.setItem("arnes-chars", JSON.stringify(a)); } catch { toast("Este navegador no permite guardar personajes aquí."); } syncProfile(); }
const CHAR_KEYS = ["params", "face", "clothes", "hair", "accessories", "color", "hands", "tex", "bodyType", "sheets", "human"];

// ---------------------------------------------------------------- Taller: fichas enlazadas entre viñetas
const LINK_KEYS = ["human", "hair", "clothes", "accessories", "color", "params", "tex", "bodyType", "sheets", "name"];
function syncChar(o) {
  if (!o || o.kind !== "figure" || o.localChar) return;
  const P = store.project;
  o.charId ??= uid("c");
  P.chars ??= {};
  const snap = {}; for (const k of LINK_KEYS) if (o[k] !== undefined) snap[k] = clone(o[k]);
  snap.feat = clone(o.face?.feat || null);
  P.chars[o.charId] = snap;
  for (const vin of P.vinetas) for (const f of vin.objects) {
    if (f === o || f.kind !== "figure" || f.charId !== o.charId || f.localChar) continue;
    for (const k of LINK_KEYS) { if (snap[k] === undefined) delete f[k]; else f[k] = clone(snap[k]); }
    if (snap.feat) { f.face ??= clone(M.DEFAULT_FACE); f.face.feat = clone(snap.feat); }
    if (vin === store.v) rebuildObject(f);
  }
}
// Al cambiar de cuerpo se conserva cómo estaba apoyado: sentado a la misma altura y con los pies donde estaban;
// de pie, con los pies en el piso
function bodySnapshot(o) {
  const f = figs.get(o.id); if (!f || o.kind !== "figure") return null;
  f.root.updateMatrixWorld(true);
  const P = n => new THREE.Vector3().setFromMatrixPosition(f.joints[n].matrixWorld);
  const thigh = P("knee_L").sub(P("hip_L")).normalize().add(P("knee_R").sub(P("hip_R")).normalize()).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  return { hips: P("hips"), ankles: { L: P("ankle_L"), R: P("ankle_R") }, seated: thigh.dot(up) > -0.55, seat: f.d.seat ?? 0.09 * f.d.H, lowest: M.lowestPoint(f) };
}
function refitBody(o, before) {
  const f = figs.get(o.id); if (!f || !before) return;
  f.root.updateMatrixWorld(true);
  if (before.seated) {
    const now = new THREE.Vector3().setFromMatrixPosition(f.joints.hips.matrixWorld), seat = f.d.seat ?? 0.09 * f.d.H;
    M.moveHips(f, new THREE.Vector3(0, (before.hips.y - before.seat) - (now.y - seat), 0));
    for (const S of ["L", "R"]) { const t = before.ankles[S].clone(); t.y = Math.max(t.y, 0.045 * hScale(f)); M.solveIK(f, `ankle_${S}`, t, o.relaxed); }
  } else if (before.lowest < 0.05) groundFigure(f);
  o.pose = M.readPose(f, o.pose);
  rebuildObject(o);
}
function applyChar(o, keepContact = true) {
  const before = keepContact ? bodySnapshot(o) : null;
  rebuildObject(o);
  if (before && o.kind === "figure" && figs.get(o.id)?.human) refitBody(o, before);
  syncChar(o); buildRuler(); markDirty(3);
}
let tallerTimer = 0;
function tallerClick(act, val, el) {
  if (act === "t-add") {
    addFigure({ preset: val }); const f = store.v.objects.at(-1); rebuildObject(f); groundFigure(figs.get(f.id)); f.pose = M.readPose(figs.get(f.id), f.pose);
    syncChar(f); store.commit(); renderPanel(); markDirty(3); return;
  }
  const o = selObj(); if (!o || o.kind !== "figure") return;
  const r = T.click(o, act, val, el, ui, { newGarment, newAccessory, handPoseRot: M.handPoseRot });
  if (r.rebuild) applyChar(o);
  if (r.sync) syncChar(o);
  if (r.save) {
    const c = { name: o.name }; for (const k of CHAR_KEYS) if (o[k] !== undefined) c[k] = clone(o[k]);
    const list = savedChars().filter(x => x.name !== c.name); list.push(c); writeChars(list);
    toast(`«${c.name}» guardado en tus personajes (Escena → Tus personajes).`);
  }
  if (r.dup) { duplicateSelected(); const c = selObj(); if (c) { c.charId = uid("c"); c.name = o.name + " (variante)"; syncChar(c); } toast("Variante creada con su propia ficha."); }
  if (r.toast) toast(r.toast);
  if (r.rebuild || r.sync || r.ground || r.dup) store.commit();
  if (r.render !== false) renderPanel();
}
function tallerInput(el) {
  const o = selObj(); if (!o) return;
  const out = document.getElementById(el.id + "-o");
  if (el.type === "range") {
    if (out) out.textContent = fmt(+el.value, +el.step);
    if (el.dataset.act === "t-sc") { ui.sculpt[el.dataset.key] = el.dataset.key === "radius" ? +el.value / 100 : +el.value; return; }
    if (T.input(o, el.dataset.act, el.dataset.key, +el.value)) {
      clearTimeout(tallerTimer);
      tallerTimer = setTimeout(() => { rebuildObject(o); markDirty(3); }, 90);
    }
  }
}
function tallerChange(el) {
  const o = selObj(); if (!o) return;
  const act = el.dataset.act, key = el.dataset.key;
  if (act === "t-tone-c") o.color = el.value;
  else if (act === "t-hair-c") { o.hair ??= { style: "corto" }; o.hair.color = el.value; }
  else if (act === "t-gcolor") { const gm = o.clothes?.find(x => x.id === key); if (gm) gm.color = el.value; }
  else if (act === "t-local") { o.localChar = el.checked; if (!el.checked) syncChar(o); store.commit(); return; }
  else if (act === "t-lr") { ui.tLR = el.checked; renderPanel(); return; }
  else if (act === "t-sym") { ui.sculpt.sym = el.checked; return; }
  else if (act === "t-sc") { ui.sculpt[key] = key === "radius" ? +el.value / 100 : +el.value; return; }
  clearTimeout(tallerTimer);
  applyChar(o); store.commit();
  if (el.type === "range" && /age|headScale/.test(key || "")) renderPanel();
}

function panelPose() {
  const o = selObj();
  if (o?.kind !== "figure") {
    const firsts = store.v.objects.filter(x => x.kind === "figure");
    return `<h2>Pose</h2><p class="empty">Toca un personaje en el visor para posarlo${firsts.length ? ", o elige uno:" : "."}</p>
    <div class="olist">${firsts.map(f => `<button class="oitem" data-act="sel" data-val="${f.id}"><span>${esc(f.name)}</span></button>`).join("")}</div>
    <button class="btn accent" data-act="add-fig">+ Personaje</button>`;
  }
  const p = o.params;
  const lib = Object.entries(POSE_LIBRARY);
  let h = `<h2>${esc(o.name)}</h2>
  <p class="sub">Arrastra los puntos: <b class="k-end">azules</b> manos y pies, <b class="k-core">morados</b> pelvis, pecho y cabeza, <b class="k-pole">naranjas</b> codos y rodillas. Toca el cuerpo para girar una parte.</p>
  <div class="row"><button class="btn accent" data-act="ground">Apoyar en el piso</button><button class="btn${ui.sym ? " on" : ""}" data-act="sym">Simetría ${ui.sym ? "activa" : "apagada"}</button><button class="btn" data-act="mirror">Espejo</button></div>
  <h3>Fijar en su lugar</h3><div class="pills">${ENDS.map(([e, l]) => pill(e, o.pins?.[e] ? e : "", l, "pin")).join("")}</div>
  <p class="sub">Lo fijado (en rojo) no se mueve cuando mueves la pelvis, el pecho o el resto del cuerpo.</p>`;
  ui.poseCat ??= "pie";
  h += `<h3>Poses (${lib.length})</h3><div class="pills">${Object.entries(POSE_CATS).map(([k, l]) => pill(k, ui.poseCat, `${l} · ${lib.filter(([, d]) => d.cat === k).length}`, "pose-cat")).join("")}</div>
  <div class="lib">${lib.filter(([, d]) => d.cat === ui.poseCat).map(([k, d]) => `<button class="btn" data-act="pose" data-val="${k}">${d.label}</button>`).join("")}</div>
  <h3>Práctica cronometrada</h3><p class="sub">Poses al azar de la biblioteca, vistas desde ángulos al azar. Dibuja hasta que suene el tiempo.</p>
  <div class="pills"><span class="pl">Categoría</span>${pill("todas", ui.drillCat || "todas", "Todas", "drill-cat")}${Object.entries(POSE_CATS).filter(([k]) => k !== "paginas").map(([k, l]) => pill(k, ui.drillCat || "todas", l, "drill-cat")).join("")}</div>
  <div class="pills"><span class="pl">Tiempo</span>${[[30, "30 s"], [60, "1 min"], [120, "2 min"], [300, "5 min"]].map(([k, l]) => pill(String(k), String(ui.drillSecs || 60), l, "drill-secs")).join("")}</div>
  <div class="pills"><span class="pl">Poses</span>${[5, 10, 20].map(n => pill(String(n), String(ui.drillN || 10), String(n), "drill-n")).join("")}</div>
  <div class="row"><button class="btn accent" data-act="drill-start">Empezar práctica</button></div>`;
  const saved = savedPoses();
  h += `<details class="more"><summary>Mis poses (${saved.length})</summary>
    <div class="row"><input class="text" id="posename" placeholder="Nombre de la pose" aria-label="Nombre de la pose"><button class="btn" data-act="pose-save">Guardar actual</button></div>
    ${saved.length ? `<div class="lib">${saved.map((x, i) => `<span class="saved"><button class="btn" data-act="pose-mine" data-val="${i}">${esc(x.name)}</button><button class="x" data-act="pose-del" data-val="${i}" aria-label="Borrar ${esc(x.name)}">×</button></span>`).join("")}</div>` : ""}</details>`;
  // Articulación
  const j = ui.joint;
  const opt = n => `<option value="${n}" ${n === (j || "") ? "selected" : ""}>${PSEUDO[n]?.label || M.jointLabel(n)}</option>`;
  const grp = (label, list) => `<optgroup label="${label}">${list.map(opt).join("")}</optgroup>`;
  h += `<h3>Articulación</h3><select class="text" data-act="joint" aria-label="Articulación"><option value="">Toca el cuerpo o elige…</option>
    ${grp("Tronco y cabeza", ["hips", "spine_all", "spine1", "spine2", "spine3", "chest", "neck_all", "neck1", "neck2", "head", "jaw"])}
    ${grp("Brazo izquierdo", ["clavicle_L", "shoulder_L", "elbow_L", "wrist_L"])}${grp("Brazo derecho", ["clavicle_R", "shoulder_R", "elbow_R", "wrist_R"])}
    ${grp("Pierna izquierda", ["hip_L", "knee_L", "ankle_L", "toes_L"])}${grp("Pierna derecha", ["hip_R", "knee_R", "ankle_R", "toes_R"])}
    ${j && /^(thumb|index|middle|ring|pinky)/.test(j) ? grp("Dedo", [j]) : ""}</select>`;
  if (j) {
    h += jointSliders(o, j);
    h += `<div class="row"><button class="btn" data-act="joint-reset">Restablecer</button>${PSEUDO[j] ? "" : `<button class="btn${ui.rings ? " on" : ""}" data-act="rings">${ui.rings ? "Ocultar anillos" : "Girar con anillos"}</button>`}</div>`;
  }
  // Manos
  h += `<h3>Manos</h3>`;
  for (const sd of ["L", "R"]) h += `<div class="pills"><span class="pl">${sd === "L" ? "Izq." : "Der."}</span>${Object.entries(M.HAND_POSES).map(([k, d]) => pill(k, o.hands?.[sd], d.label, "hand", `data-side="${sd}"`)).join("")}</div>`;
  const fs = ui.handSide, fn = ui.finger;
  h += `<details class="more"${ui.fingerOpen ? " open" : ""} data-det="finger"><summary>Dedo por dedo</summary>
    <div class="pills">${pill("L", fs, "Mano izquierda", "hand-side")}${pill("R", fs, "Mano derecha", "hand-side")}</div>
    <div class="pills">${Object.entries(M.FINGER_LABEL).map(([k, l]) => pill(k, fn, l, "finger")).join("")}</div>
    ${fingerSliders(o, fs, fn)}</details>`;
  // Rostro
  const f = o.face || M.DEFAULT_FACE, e = f.expr;
  h += `<h3>Rostro</h3><div class="pills">${pill("simple", f.mode, "Guías de construcción", "face-mode")}${pill("detallado", f.mode, "Detallado", "face-mode")}${pill("realista", f.mode, "Realista", "face-mode")}${pill("guides", f.guides ? "guides" : "", "Mostrar guías", "face-guides")}</div>
  <div class="pills">${Object.entries(M.EXPRESSIONS).map(([k, d]) => pill(k, f.exprName, d.label, "expr")).join("")}${savedExpr().map((x, i) => pill("mine:" + i, f.exprName, x.name, "expr")).join("")}</div>
  ${f.mode === "realista" ? `<details class="more" open><summary>Rasgos</summary>${Object.entries(M.FACE_FEATURES).map(([k, l]) => slider(k, l, f.feat?.[k] ?? 0, k === "age" ? 0 : -1, 1, 0.05, "", "face-feat")).join("")}<p class="sub">Con la piel puesta, el rostro toma el mismo tono.</p></details>` : ""}
  <details class="more"${ui.faceOpen ? " open" : ""} data-det="face"><summary>Ajustar expresión</summary>
    ${faceSlider("brow.0", "Ceja izquierda (baja ↔ sube)", e.brow[0], -1, 1, 0.05)}${faceSlider("brow.1", "Ceja derecha (baja ↔ sube)", e.brow[1], -1, 1, 0.05)}
    ${faceSlider("brow.2", "Ceja izquierda (enojo ↔ tristeza)", e.brow[2], -30, 30, 1)}${faceSlider("brow.3", "Ceja derecha (enojo ↔ tristeza)", e.brow[3], -30, 30, 1)}
    ${faceSlider("lid.0", "Párpado izquierdo (cerrado ↔ muy abierto)", e.lid[0], 0, 1.3, 0.05)}${faceSlider("lid.1", "Párpado derecho", e.lid[1], 0, 1.3, 0.05)}
    ${faceSlider("open", "Boca abierta", e.open, 0, 1, 0.05)}${faceSlider("wide", "Boca (estrecha ↔ ancha)", e.wide, 0.6, 1.4, 0.05)}
    ${faceSlider("smile.0", "Comisura izquierda (abajo ↔ arriba)", e.smile[0], -1, 1, 0.05)}${faceSlider("smile.1", "Comisura derecha", e.smile[1], -1, 1, 0.05)}
    ${faceSlider("jaw", "Mandíbula", e.jaw, 0, 28, 1)}
    <div class="row"><input class="text" id="exprname" placeholder="Nombre de la expresión" aria-label="Nombre de la expresión"><button class="btn" data-act="expr-save">Guardar expresión</button></div>
    ${savedExpr().length ? `<div class="lib">${savedExpr().map((x, i) => `<span class="saved"><span class="pl">${esc(x.name)}</span><button class="x" data-act="expr-del" data-val="${i}" aria-label="Borrar ${esc(x.name)}">×</button></span>`).join("")}</div>` : ""}
  </details>`;
  // Mirada y anclas
  const others = store.v.objects.filter(x => x.kind === "figure" && x.id !== o.id);
  h += `<h3>Mirada</h3><div class="pills">${pill("", o.gaze || "", "Libre", "gaze")}${pill("camera", o.gaze || "", "Al lector", "gaze")}${others.map(x => pill(x.id, o.gaze || "", "A " + x.name, "gaze")).join("")}</div>`;
  const anchorOpts = cur => {
    let r = `<option value="">Sin anclar</option>`;
    for (const x of others) r += `<optgroup label="${esc(x.name)}">${ANCHOR_PARTS.map(([pt, l]) => `<option value="${x.id}|${pt}" ${cur === x.id + "|" + pt ? "selected" : ""}>${l}</option>`).join("")}</optgroup>`;
    const props = store.v.objects.filter(x => x.kind !== "figure");
    if (props.length) r += `<optgroup label="Objetos">${props.map(x => `<option value="${x.id}" ${cur === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</optgroup>`;
    return r;
  };
  h += `<h3>Anclar las manos</h3><p class="sub">Acerca la mano al lugar y luego ánclala: si el otro personaje u objeto se mueve, la mano lo sigue.</p>`;
  for (const [end, l] of ENDS.slice(0, 2)) {
    const a = o.anchors?.[end], cur = a ? (a.part ? `${a.obj}|${a.part}` : a.obj) : "";
    h += `<label class="sel"><span>${l}</span><select data-act="anchor" data-end="${end}">${anchorOpts(cur)}</select></label>`;
  }
  h += `<h3>Herramientas</h3><div class="row"><button class="btn" data-act="copy-pose">Copiar pose</button><button class="btn" data-act="paste-pose" ${ui.clipboardPose ? "" : "disabled"}>Pegar pose</button></div>`;
  h += `<div class="toggles">${toggle("relaxed", "Relajar límites articulares", "Para estilos caricaturescos", o.relaxed, "fig")}
    ${toggle("action", "Línea de acción", "Curva de cabeza a pie de apoyo", store.v.view.action)}
    ${toggle("com", "Centro de masa", "Avisa si la figura de pie pierde el equilibrio", store.v.view.com)}</div>`;
  if (o.human) {
    h += `<h3>Cuerpo realista</h3><div class="pills">${["nino", "joven", "adulto", "mujer", "viejo", "heroico"].map(k => pill(k, o.presetKey || "", T.PRESETS[k].label, "t-preset")).join("")}</div>
      <div class="row"><button class="btn accent" data-act="open-taller">Abrir el Taller de personajes</button></div>`;
    return h;
  }
  h += `<div class="row"><button class="btn accent" data-act="t-real" data-val="on">Usar cuerpo realista</button><button class="btn" data-act="open-taller">Taller</button></div>`;
  h += `<h3>Tipo de cuerpo</h3><div class="pills">${Object.entries(BODY_TYPES).map(([k, b]) => pill(k, o.bodyType || "", b.label, "body-type")).join("")}</div>`;
  h += `<details class="more"><summary>Cuerpo</summary>${slider("height", "Altura", p.height, 100, 210, 1, " cm", "param")}${slider("heads", "Proporción", p.heads, 5, 8.5, 0.1, " cabezas", "param")}
  ${slider("build", "Complexión", p.build, 0, 1, 0.05, "", "param")}${slider("shape", "Forma (masculina ↔ femenina)", p.shape, 0, 1, 0.05, "", "param")}
  <p class="sub">${p.height} cm · ${p.heads} cabezas · una cabeza mide ${round(p.height / p.heads, 1)} cm</p></details>`;
  return h;
}

// Articulaciones que se mueven en conjunto
const PSEUDO = {
  spine_all: { label: "Columna completa", joints: ["spine1", "spine2", "spine3", "chest"] },
  neck_all: { label: "Cuello completo", joints: ["neck1", "neck2"] },
};
const ANCHOR_PARTS = [["head", "Cabeza"], ["jaw", "Cara (boca)"], ["chest", "Pecho"], ["shoulder_L", "Hombro izquierdo"], ["shoulder_R", "Hombro derecho"], ["hips", "Cintura"], ["wrist_L", "Mano izquierda"], ["wrist_R", "Mano derecha"]];
function jointSliders(o, j) {
  const refs = PSEUDO[j]?.joints || [j];
  const L = M.limitsFor(refs[0], o.relaxed), labels = M.axisLabels(refs[0]);
  let h = "";
  ["x", "y", "z"].forEach((ax, i) => {
    if (L[ax][0] === L[ax][1]) return;
    const sg = M.sideSign(refs[0], ax), n = refs.length;
    const raw = refs.reduce((a, k) => a + (o.pose.rot[k]?.[i] || 0), 0);
    let lo = L[ax][0] * n, hi = L[ax][1] * n; if (sg < 0) [lo, hi] = [-hi, -lo];
    const id = `j-${j}-${ax}`;
    h += `<div class="field"><label for="${id}">${esc(labels[ax] || ax.toUpperCase())} <output id="${id}-o">${Math.round(raw * sg)}°</output></label>
      <input type="range" id="${id}" data-act="joint-rot" data-joint="${j}" data-ax="${i}" min="${lo}" max="${hi}" step="1" value="${round(raw * sg, 1)}"></div>`;
  });
  return h;
}
function fingerSliders(o, side, finger) {
  const names = finger === "thumb" ? ["thumb1", "thumb2", "thumb3"] : [finger + "1", finger + "2", finger + "3"];
  return names.map((n, i) => `<p class="sub">${["Base", "Medio", "Punta"][i]}</p>${jointSliders(o, `${n}_${side}`)}`).join("");
}
const faceSlider = (key, label, val, min, max, step) => {
  const id = "fc-" + key.replace(".", "-");
  return `<div class="field"><label for="${id}">${esc(label)} <output id="${id}-o">${fmt(val, step)}</output></label>
  <input type="range" id="${id}" data-act="face" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
};
function savedExpr() { try { return JSON.parse(localStorage.getItem("arnes-expr") || "[]"); } catch { return []; } }
function writeExpr(a) { try { localStorage.setItem("arnes-expr", JSON.stringify(a)); } catch { toast("Este navegador no permite guardar expresiones aquí."); } syncProfile(); }
function setFace(o) {
  const fig = figs.get(o.id);
  o.pose.rot.jaw = [o.face.expr.jaw || 0, 0, 0];
  M.setJoint(fig, "jaw", o.pose.rot.jaw, o.relaxed);
  M.applyFace(fig, o.face);
  fig.human?.setExpression(o.face.expr);
  markDirty();
}

function panelCamara() {
  const c = store.v.camera, v = store.v.view;
  const fig = shotFigure();
  let h = `<h2>Cámara</h2><div class="readouts"><div class="readout"><b id="r-eye">${Math.round(camera.position.y * 100)} cm</b><small>Altura del ojo</small></div>
  <div class="readout"><b id="r-dist">${camera.position.distanceTo(controls.target).toFixed(1)} m</b><small>Distancia</small></div>
  <div class="readout"><b>${c.mm} mm</b><small>Lente</small></div></div>`;
  h += `<h3>Plano ${fig ? `<span class="sub-in">sobre ${esc(fig.name)}</span>` : ""}</h3><div class="pills">${Object.entries(SHOTS).map(([k, d]) => pill(k, c.shot, d.label, "shot")).join("")}</div>
  <h3>Ángulo</h3><div class="pills">${Object.entries(ANGLES).map(([k, d]) => pill(k, c.angle, d.label, "angle")).join("")}</div>
  ${slider("roll", "Holandés (inclinar la cámara)", c.roll || 0, -45, 45, 1, "°", "roll")}
  <p class="sub">También puedes girar la cámara con dos dedos en el visor mientras esta pestaña está abierta.</p>
  ${tipFor(c)}`;
  h += `<div class="field"><label for="lens">Lente <output id="lens-o">${c.mm} mm</output></label><input type="range" id="lens" data-act="lens" min="8" max="200" step="1" value="${c.mm}">
  <div class="scale"><span>8 extremo</span><span>50 normal</span><span>200 tele</span></div></div>`;
  h += `<h3>Composición dinámica</h3>
  ${slider("fisheye", "Ojo de pez (curva la imagen)", v.fisheye || 0, 0, 1, 0.05, "", "view-r")}
  <p class="sub">Para un escorzo extremo (el puño que se agranda hacia el lector), baja el lente a 8–14 mm y acerca la cámara a la mano.</p>
  <h3>Efecto de viñeta</h3><div class="pills">${Object.entries(FX).map(([k, l]) => pill(k, v.fx || "ninguno", l, "fx")).join("")}</div>`;
  if (v.fx && v.fx !== "ninguno") h += slider("fxAmt", "Intensidad", v.fxAmt ?? 0.6, 0.1, 1, 0.05, "", "view-r")
    + (v.fx === "velocidad" || v.fx === "lluvia" ? slider("fxAng", v.fx === "lluvia" ? "Viento (inclina la lluvia)" : "Dirección del movimiento", v.fxAng || 0, -180, 180, 5, "°", "view-r") : "")
    + (v.fx === "lluvia" ? "" : slider("focusX", "Centro (izquierda ↔ derecha)", v.focusX ?? 0.5, 0, 1, 0.01, "", "view-r") + slider("focusY", "Centro (abajo ↔ arriba)", v.focusY ?? 0.55, 0, 1, 0.01, "", "view-r"))
    + `<p class="sub">${{ velocidad: "Las líneas despejan el centro y se cargan hacia los bordes: el centro va sobre lo que se mueve.", enfoque: "Rayos que apuntan al centro: llevan la mirada al gesto o al objeto clave.", impacto: "Invierte la viñeta en negro y blanco con rayos: para el instante del golpe.", lluvia: "Trazos cortos e inclinados; en zonas oscuras la lluvia se ve clara, como en el noir." }[v.fx]}</p>`;
  h += `<h3>Proporción de la viñeta</h3><div class="pills">${Object.keys(ASPECTS).map(k => pill(k, c.aspect, k === "libre" ? "Libre" : k, "aspect")).join("")}${typeof c.aspect === "number" ? pill("page", "page", `De su recuadro (${round(c.aspect, 2)}:1)`, "noop") : ""}</div>`;
  h += `<h3>Vistas libres</h3><div class="pills">${[["front", "Frente"], ["side", "Lado"], ["top", "Arriba"], ["persp", "Tres cuartos"]].map(([k, l]) => pill(k, "", l, "view-free")).join("")}</div>`;
  h += `<div class="toggles">${toggle("horizon", "Línea de horizonte", "Siempre a la altura del ojo de la cámara", v.horizon)}${toggle("vp", "Puntos de fuga", "De la grilla del piso y de las verticales", v.vp)}</div>`;
  h += `<button class="btn accent wide" data-act="through">Ver a través de la cámara</button>`;
  return h;
}

function panelLuz() {
  const v = store.v.view;
  let h = `<h2>Luz</h2><div class="pills">${Object.entries(PRESETS).map(([k, l]) => pill(k, "", l, "preset")).join("")}</div>`;
  h += `<h3>Luces (${store.v.lights.length} de 4)</h3><div class="olist">${store.v.lights.map(l => `<button class="oitem${l.id === ui.sel ? " on" : ""}" data-act="sel-light" data-val="${l.id}"><span>${esc(l.name)}</span><small>${LIGHT_TYPES[l.type].label.split(" (")[0]} · ${l.color ? "color propio" : l.kelvin + " K"}${l.gobo && l.gobo !== "ninguno" ? " · " + GOBOS[l.gobo] : ""}</small></button>`).join("") || `<p class="empty">Sin luces: la escena se ve negra.</p>`}</div>`;
  if (store.v.lights.length < 4) h += `<div class="adds">${Object.entries(LIGHT_TYPES).map(([k, d]) => `<button class="btn" data-act="add-light" data-val="${k}">+ ${d.label.split(" (")[0]}</button>`).join("")}</div>`;
  const l = selLight();
  if (l) {
    h += `<div class="card"><div class="card-h"><input class="text" data-act="rename-light" value="${esc(l.name)}" aria-label="Nombre de la luz"></div>
    ${slider("intensity", "Intensidad", l.intensity, 0, LIGHT_TYPES[l.type].max, LIGHT_TYPES[l.type].max > 10 ? 1 : 0.05, "", "light")}
    ${l.color ? "" : slider("kelvin", "Temperatura (cálida ↔ fría)", l.kelvin, 1800, 10000, 100, " K", "light")}
    <div class="row colorrow"><label class="sel"><span>Color de la luz</span><input type="color" data-act="light-color" value="${l.color || "#ffffff"}"></label>${l.color ? `<button class="btn" data-act="light-nocolor">Usar temperatura</button>` : ""}</div>
    ${l.type === "foco" ? `<h3>Gobo (sombra proyectada)</h3><div class="pills">${Object.entries(GOBOS).map(([k, g]) => pill(k, l.gobo || "ninguno", g, "gobo")).join("")}</div>` : ""}
    ${l.type !== "ambiente" ? slider("softness", "Sombra (dura ↔ suave)", l.softness, 0, 1, 0.05, "", "light") + `<div class="toggles">${toggle("shadow", "Proyecta sombra", "", l.shadow, "light-t")}</div>` : ""}
    <p class="sub">${l.type !== "ambiente" ? "Mueve la luz con las flechas del visor." : "La luz ambiente ilumina todo por igual."}</p>
    <div class="row"><button class="btn" data-act="fwd">Copiar a viñetas siguientes</button><button class="btn danger" data-act="del">Borrar luz</button></div></div>`;
  }
  h += `<h2>Semirender</h2><div class="pills">${Object.entries(MODES).map(([k, l]) => pill(k, v.mode, l, "mode")).join("")}</div>`;
  const tips = { clay: "Volumen gris, sin color.", color: "Usa el color que le diste a cada objeto.", values: "Agrupa la luz en 2, 3 o 5 tonos.", noir: "Solo negro y blanco: decide dónde van las masas de negro.", manga: "Medios tonos como tramas de puntos.", cel: "Color plano en tres tonos.", grabado: "Plumilla sobre papel envejecido: rayado cruzado que sigue la forma, negros sólidos y línea que engorda en la sombra. Sale de tus páginas de The Elder's Apprentice.", dinamico: "Color plano saturado, negros de sombra, luz de contorno y cielo de estallido, como los reels de viñeta animada.", pintura: "Ilustración pintada: conserva color y luz, agrupa valores en manchas, tiñe sombras y luces con tu paleta y deja textura de pincel.", luz: "Cómo cae la luz principal sobre cada forma: así se decide dónde va cada tono al dibujar." };
  h += `<p class="sub">${tips[v.mode] || ""}</p>`;
  const mine = savedStyles();
  h += `<h3>Estilos de artista</h3><div class="olist">${[...BASE_STYLES, ...mine].map((st, i) => `<button class="oitem" data-act="style-apply" data-val="${i}"><span>${esc(st.name)}</span><small>${MODES[st.view.mode] || ""}${st.base ? " · de base" : " · tuyo"}</small></button>`).join("")}</div>
  ${mine.length ? `<div class="pills"><span class="pl">Borrar</span>${mine.map((st, i) => `<button class="pill" data-act="style-del" data-val="${i}">${esc(st.name)} ×</button>`).join("")}</div>` : ""}
  <div class="row"><input class="text" id="stylename" placeholder="Nombre del estilo" aria-label="Nombre del estilo"><button class="btn" data-act="style-save">Guardar este estilo</button></div>
  <p class="sub">Tus estilos viajan con tu cuenta. Puedes tener varios y aplicarlos a cualquier viñeta.</p>
  <div class="row"><button class="btn" data-act="share-style" data-val="vista">Compartir el estilo de esta viñeta</button></div>`;
  const ai = aiConf(), ref = refImage();
  h += `<h3>Render final</h3><p class="sub">El render de trazos dibuja la viñeta con trazos sueltos de plumilla que siguen la forma, se afinan en las puntas y se cruzan en la sombra. Tarda unos segundos.</p>
  ${(() => { const st = myStrokes(); return `<div class="card"><p class="sub"><strong>Tus trazos</strong> · ${st.length ? `${st.length} trazos tuyos guardados` : "todavía no hay"}. Sube una foto de una hoja con trazos sueltos (rayados, líneas, tus criaturas) y el render usará la forma de tu mano.</p>
    ${st.length ? `<div class="strokestrip">${st.slice(0, 12).map(u => `<img src="${u}" alt="">`).join("")}</div><div class="toggles">${toggle("useMine", "Usar mis trazos", "En el render de trazos", ui.useMine !== false, "ui-t")}</div>` : ""}
    <div class="row"><label class="btn filebtn">${ui.strokeBusy ? "Recortando trazos…" : "Subir hoja de trazos"}<input type="file" id="strokefile" accept="image/*" hidden></label>${st.length ? `<button class="btn danger" data-act="strokes-del">Borrar mis trazos</button>` : ""}</div></div>`; })()}
  ${(() => { const L = learnedStyles(), sel = L[ui.learnedSel ?? 0]; return `<div class="card"><p class="sub"><strong>Estilo aprendido</strong> · Sube de 1 a 6 páginas o dibujos de un mismo artista (tuyos o de quien quieras visualizar). Arnés mide su tinta, papel, grosor, rayado y contorno, y redibuja la viñeta así. No usa IA.</p>
    ${L.length ? `<div class="pills">${L.map((st, i) => pill(String(i), String(ui.learnedSel ?? 0), st.name, "learned-sel")).join("")}</div>${sel ? `<p class="sub">${describeStyle(sel).map(esc).join(" ")}</p>` : ""}` : ""}
    ${sel ? `<details class="more"${ui.lsOpen ? " open" : ""}><summary data-act="ls-open">Ajustar este estilo a mano</summary>
      <div class="row colorrow"><label class="sel"><span>Tinta</span><input type="color" data-act="ls-col" data-key="ink" value="${sel.ink}"></label><label class="sel"><span>Papel</span><input type="color" data-act="ls-col" data-key="paper" value="${sel.paper}"></label></div>
      <div class="pills"><span class="pl">Tono</span>${pill("pluma", sel.engine || "pluma", "Rayado de pluma", "ls-engine")}${pill("grabado", sel.engine || "pluma", "Grabado debajo", "ls-engine")}</div>
      <div class="pills"><span class="pl">Rayado</span>${pill("fijo", sel.follow ? "forma" : "fijo", "En un ángulo", "ls-follow")}${pill("forma", sel.follow ? "forma" : "fijo", "Sigue la forma", "ls-follow")}</div>
      ${STYLE_PARAMS.map(([k, l, a, b, st]) => slider("ls-" + k, l, +(getParam(sel, k) ?? a), a, b, st, "", "ls-num").replace(`data-key="ls-${k}"`, `data-key="${k}"`)).join("")}
      <div class="row"><button class="btn" data-act="ls-dup">Guardar como versión nueva</button><button class="btn" data-act="share-style" data-val="aprendido">Compartir este estilo</button></div>
      ${L.length > 1 ? `<p class="sub">Mezclar con otro estilo (la mezcla se guarda como estilo nuevo):</p><div class="pills">${L.map((x, i) => i === (ui.learnedSel ?? 0) ? "" : pill(String(i), String(ui.mixWith ?? ""), x.name, "ls-mixwith")).join("")}</div>
        ${ui.mixWith !== undefined ? slider("ls-mixt", "Cuánto del otro", ui.mixT ?? 0.5, 0, 1, 0.05, "", "ls-mixt") + `<button class="btn" data-act="ls-mix">Mezclar</button>` : ""}` : ""}
    </details>` : ""}
    <div class="row"><input class="text" id="learnname" placeholder="Nombre del artista o estilo" aria-label="Nombre del estilo"><label class="btn filebtn">${ui.learnBusy ? "Aprendiendo…" : "Aprender de dibujos"}<input type="file" id="learnfile" accept="image/*" multiple hidden></label>${L.length ? `<button class="btn danger" data-act="learned-del">Borrar este estilo</button>` : ""}</div>
    ${L.length ? `<button class="btn wide accent" data-act="final-learned" ${ui.finalBusy ? "disabled" : ""}>${ui.finalBusy === "learned" ? "Dibujando con su estilo…" : "Render con estilo aprendido"}</button>` : ""}</div>`; })()}
  <button class="btn wide" data-act="final-strokes" ${ui.finalBusy ? "disabled" : ""}>${ui.finalBusy === "strokes" ? "Dibujando trazos…" : "Render de trazos"}</button>
  <p class="sub">El acabado con IA redibuja la viñeta en tu estilo, con una página tuya de referencia y el servicio de IA que elijas. Conserva composición, poses y luz; cada imagen la paga tu cuenta y puede variar entre intentos.</p>
  <label class="btn wide filebtn">${ref ? "Cambiar página de referencia" : "Elegir página de referencia"}<input type="file" id="reffile" accept="image/*" hidden></label>
  ${ref ? `<img class="refthumb" src="${ref}" alt="Página de referencia">` : ""}
  <button class="btn wide accent" data-act="final-ai" ${ui.finalBusy || !ai.draw ? "disabled" : ""}>${ui.finalBusy === "ai" ? "La IA está dibujando…" : "Acabado con IA"}</button>
  ${ai.draw ? "" : `<p class="sub">Para el acabado con IA, agrega un servicio que dibuje en «Servicios de IA», abajo.</p>`}`;
  h += `<h3>Calibrar desde una página tuya</h3><p class="sub">Sube una foto o escaneo de una página entintada. Arnés lee el papel, la tinta, la mancha de negro y el rayado, y crea un estilo nuevo con eso.</p>
  <label class="btn wide filebtn">${ui.calBusy ? "Leyendo la página…" : "Elegir página"}<input type="file" id="calfile" accept="image/*" hidden ${ui.calBusy ? "disabled" : ""}></label>
  ${ui.calReport ? `<div class="card calrep">${ui.calReport.map(l => `<p class="sub">${esc(l)}</p>`).join("")}</div>` : ""}
  <h3>Servicios de IA</h3><p class="sub">${(() => { const r = aiChain("leer"), d = aiChain("dibujar"); return r.length || d.length ? `Leen: ${r.map(x => PROVIDERS[x.provider].label).join(", ") || "ninguno"}. Dibujan: ${d.map(x => PROVIDERS[x.provider].label).join(", ") || "ninguno"}.` : "Ninguno todavía. Con uno, la lectura de páginas y viñetas es más fina y puedes pedir el acabado."; })()}${cloud.reachable() ? "" : " La IA funciona en la versión de GitHub Pages."}</p>
  <button class="btn wide" data-act="ai-open">Abrir «Servicios de IA»</button>`;
  if (v.mode === "luz") h += `<ul class="legend">${LIGHT_NOTES.map(([l, c]) => `<li><i style="background:${c}"></i>${l}</li>`).join("")}</ul>
    <p class="sub">El terminador es la frontera entre luz y sombra propia: ahí la forma gira y el tono cambia más rápido. La luz reflejada es la que rebota del piso en la sombra.</p>`;
  if (v.mode === "values") h += `<div class="pills"><span class="pl">Tonos</span>${[2, 3, 5].map(n => pill(String(n), String(v.tones), String(n), "tones")).join("")}</div>`;
  if (!["clay", "color", "luz"].includes(v.mode)) h += slider("th", "Umbral (más luz ↔ más sombra)", v.th, 0, 1, 0.05, "", "view-r");
  const artist = v.mode === "grabado" || v.mode === "dinamico" || v.mode === "pintura";
  if (artist) h += slider("lineVar", "Variación de la línea (pareja ↔ viva)", v.lineVar ?? 0.6, 0, 1, 0.05, "", "view-r") + slider("detail", "Detalle de texturas (juntas, vetas, hojas)", v.detail ?? 0.6, 0, 1, 0.05, "", "view-r");
  if (v.mode === "grabado") h += slider("hatch", "Separación del rayado", v.hatch || 5, 3, 12, 0.5, " px", "view-r") + slider("grain", "Grano y envejecido del papel", v.grain ?? 0.6, 0, 1, 0.05, "", "view-r")
    + `<div class="row colorrow"><label class="sel"><span>Papel</span><input type="color" data-act="view-color" data-key="paper" value="${v.paper || "#e6d3ae"}"></label><label class="sel"><span>Tinta</span><input type="color" data-act="view-color" data-key="sepia" value="${v.sepia || "#2a1d12"}"></label></div>`;
  if (v.mode === "pintura") h += slider("grain", "Textura de pincel", v.grain ?? 0.6, 0, 1, 0.05, "", "view-r")
    + `<div class="row colorrow"><label class="sel"><span>Tinte de sombra</span><input type="color" data-act="view-color" data-key="shadeTint" value="${v.shadeTint || "#1f3550"}"></label><label class="sel"><span>Tinte de luz</span><input type="color" data-act="view-color" data-key="lightTint" value="${v.lightTint || "#d8ecff"}"></label></div>`;
  if (v.mode === "dinamico") h += `<div class="toggles">${toggle("burst", "Cielo de estallido", "Rayos desde el centro de la viñeta", v.burst !== false)}</div>`
    + (v.burst !== false ? `<div class="row colorrow"><label class="sel"><span>Centro</span><input type="color" data-act="view-color" data-key="burstA" value="${v.burstA || "#ffb36b"}"></label><label class="sel"><span>Orilla</span><input type="color" data-act="view-color" data-key="burstB" value="${v.burstB || "#d23c35"}"></label></div>` : "");
  if (v.mode === "manga") h += slider("dot", "Tamaño de la trama", v.dot || 7, 3, 16, 1, " px", "view-r");
  h += `<div class="toggles">${toggle("outline", artist ? "Línea interior" : "Contorno", artist ? "Pliegues y cambios de plano; la silueta siempre se entinta" : "Silueta y bordes marcados", v.outline)}</div>`;
  if (v.outline) h += slider("thick", "Grosor del contorno", v.thick, 0.5, 4, 0.25, " px", "view-r");
  h += `<h3>Atmósfera</h3><p class="sub">Luz, cielo, niebla y partículas juntas. Cambia las luces de esta viñeta; después ajusta todo a mano.</p><div class="pills">${Object.entries(ATMOS).map(([k, a]) => pill(k, v.atmo || "ninguna", a.label, "atmo")).join("")}</div>
  ${ATMOS[v.atmo]?.particles ? slider("atmoAmt", "Cantidad de partículas", v.atmoAmt ?? 0.6, 0, 1, 0.05, "", "atmo-r") : ""}
  ${v.fogColor ? `<div class="row colorrow"><label class="sel"><span>Color del cielo y la niebla</span><input type="color" data-act="fog-color" value="${v.fogColor}"></label></div>` : ""}`;
  h += `<h3>Fondo y atmósfera</h3><div class="pills">${pill("papel", v.background, "Papel", "bg")}${pill("oscuro", v.background, "Oscuro", "bg")}</div>
  ${slider("fog", "Niebla o humo (separa los planos)", v.fog || 0, 0, 1, 0.05, "", "fog")}
  <h3>Viento</h3><p class="sub">Mueve capas, faldones y faldas.</p>
  ${slider("wind", "Fuerza", v.wind || 0, 0, 1, 0.05, "", "wind")}${slider("windDir", "Dirección", v.windDir || 0, -180, 180, 5, "°", "wind")}`;
  return h;
}

// Consejos por plano y ángulo
const TIPS = {
  detalle: "El detalle obliga a mirar un objeto o un gesto: úsalo para pistas y tensión.",
  primer: "El primer plano es emoción: el lector lee la cara antes que el texto.",
  medio: "El plano medio sirve para diálogos: se ven gestos y manos.",
  americano: "El americano (corte en las rodillas) da presencia y acción contenida.",
  general: "El plano general ubica dónde estamos: úsalo al abrir una escena.",
  picado: "El picado empequeñece al personaje: vulnerable, vigilado.",
  contrapicado: "El contrapicado lo engrandece: poder, amenaza o heroísmo.",
  ras: "A ras de piso exagera la escala y el drama; ideal para pasos y caídas.",
  normal: "A la altura de los ojos es neutral: el lector está al mismo nivel.",
};
function tipFor(c) {
  const t = [TIPS[c.shot], TIPS[c.angle]].filter(Boolean);
  if (Math.abs(c.roll || 0) > 4) t.push("El holandés transmite inquietud o desequilibrio: úsalo con moderación.");
  return t.length ? `<p class="tip">${t.map(esc).join(" ")}</p>` : "";
}

// Barra flotante del visor: modo de transformación
function renderToolbar() {
  const o = selObj();
  const show = o && ui.tab !== "pose" && !ui.through;
  const tb = $("#tbar");
  tb.hidden = !show;
  if (!show) return;
  const modes = o.kind === "figure" ? [["translate", "Mover"], ["rotate", "Girar"]] : [["translate", "Mover"], ["rotate", "Girar"], ["scale", "Escalar"]];
  tb.innerHTML = modes.map(([m, l]) => `<button class="${ui.tmode === m ? "on" : ""}" data-tm="${m}">${l}</button>`).join("") +
    (o.kind === "figure" ? `<button data-go="pose">Posar</button>` : "");
}
$("#tbar").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.tm) { ui.tmode = b.dataset.tm; attachGizmo(); renderToolbar(); markDirty(); }
  if (b.dataset.go) selectTab("pose", false);
});

// Eventos del panel
panel.addEventListener("toggle", e => {
  const d = e.target; if (!d.dataset?.det) return;
  if (d.dataset.det === "finger") ui.fingerOpen = d.open; else if (d.dataset.det === "face") ui.faceOpen = d.open;
}, true);
panel.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b || b.tagName === "INPUT" || b.tagName === "SELECT" || b.tagName === "TEXTAREA") return;
  const act = b.dataset.act, val = b.dataset.val;
  if (/^(pg|pn|bl)-/.test(act)) { pageEd.onClick(act, val); return; }
  if (/^t-/.test(act)) { tallerClick(act, val, b); return; }
  if (act === "share-sel") { shareSelected(); return; }
  const o = selObj(), v = store.v;
  switch (act) {
    case "open-taller": selectTab("taller", false); break;
    case "vineta": storeCamera(); store.project.cur = +val; ui.sel = null; store.commit(); rebuildScene(); renderPanel(); break;
    case "v-dup": storeCamera(); store.duplicateVineta(); store.commit(); rebuildScene(); renderPanel(); toast("Viñeta duplicada con todo su contenido."); break;
    case "v-new": storeCamera(); store.addVineta(); store.commit(); rebuildScene(); renderPanel(); break;
    case "v-ren": { const n = $("#vname").value.trim(); if (n) { v.name = n; store.commit(); renderPanel(); } break; }
    case "v-del": if (store.deleteVineta()) { store.commit(); rebuildScene(); renderPanel(); } break;
    case "add-fig": addFigure(); break;
    case "add-creature": addCreature(); break;
    case "c-tpl": { const keep = { length: o.cparams.length }; o.cparams = newCreatureParams(val); if (C_TPL[val].length === keep.length) Object.assign(o.cparams, keep); o.cpose = {}; creatureRebuild(o, true); store.commit(); renderPanel(); break; }
    case "c-legs": o.cparams.legPairs = +val; o.cpose = {}; creatureRebuild(o, true); store.commit(); renderPanel(); break;
    case "c-surf": o.cparams.surface = val; creatureRebuild(o, true); store.commit(); renderPanel(); break;
    case "c-armor": o.cparams.armor = val; creatureRebuild(o, true); store.commit(); renderPanel(); break;
    case "c-pose": { const g = world.get(o.id); o.cpose = val === "reposo" ? {} : quickPose(g, val); applyCreaturePose(g, o.cpose); markDirty(3); store.commit(); break; }
    case "c-joint": ui.cjoint = val; renderPanel(); break;
    case "c-draw": creatureDraw(o); break;
    case "add": addProp(val); break;
    case "add-plant": { addProp("planta"); const p2 = selObj(); p2.params = { ...p2.params, especie: val, alto: SPECIES[val].alto, grosor: SPECIES[val].grosor, follaje: SPECIES[val].follaje }; p2.name = SPECIES[val].label.replace(/ \(.*\)$/, ""); rebuildObject(p2); store.commit(); renderPanel(); break; }
    case "plant-sp": { o.params.especie = val; Object.assign(o.params, { alto: SPECIES[val].alto, grosor: SPECIES[val].grosor, follaje: SPECIES[val].follaje }); rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "plant-seed": { o.params.semilla = 1 + Math.floor(Math.random() * 998); rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "obj-new": case "obj-preset": {
      addProp("compuesto"); const c = selObj(); const pr = OBJECT_PRESETS[val];
      c.params = { parts: pr ? pr.parts() : [newPart("caja")] }; c.name = pr ? pr.label : "Objeto propio"; ui.cpart = c.params.parts[0]?.id;
      rebuildObject(c); store.commit(); renderPanel(); markDirty(3); break;
    }
    case "myobj-add": { const m = myObjects()[+val]; if (!m) break; addProp("compuesto"); const c = selObj(); c.params = { parts: clone(m.parts).map(q => ({ ...q, id: uid("q") })) }; c.name = m.name; rebuildObject(c); store.commit(); renderPanel(); markDirty(3); break; }
    case "myobj-del": { const L = myObjects(); const [x] = L.splice(+val, 1); writeMyObjects(L); syncProfile(); renderPanel(); if (x) toast(`Se borró «${x.name}» de tus objetos.`); break; }
    case "cp-sel": ui.cpart = ui.cpart === val ? null : val; renderPanel(); break;
    case "cp-add": { const q = newPart(val); o.params.parts.push(q); ui.cpart = q.id; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "cp-shape": case "cp-tex": { const q = o.params.parts.find(x => x.id === ui.cpart); if (q) { q[act === "cp-shape" ? "shape" : "tex"] = val; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); } break; }
    case "cp-dup": { const q = o.params.parts.find(x => x.id === ui.cpart); if (q) { const c = { ...clone(q), id: uid("q") }; c.pos[0] += 0.1; o.params.parts.push(c); ui.cpart = c.id; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); } break; }
    case "cp-del": { o.params.parts = o.params.parts.filter(x => x.id !== ui.cpart); ui.cpart = null; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "cp-save": { saveMyObject(o); renderPanel(); toast(`«${o.name}» guardado en tus objetos (Agregar → Objetos propios).`); break; }
    case "atmo": { const lights2 = applyAtmo(v.view, val); if (lights2) v.lights = lights2; rebuildLights(); applyBackground(); repaintAll(); store.commit(); renderPanel(); markDirty(3); toast(`Atmósfera: ${ATMOS[val].label}. Ajusta niebla, color y partículas abajo.`); break; }
    case "sel": select(val); if (ui.tab === "pose") renderPanel(); break;
    case "sel-light": select(val); break;
    case "dup": duplicateSelected(); break;
    case "del": deleteSelected(); break;
    case "fwd": { const n = store.copyForward(ui.sel); store.commit(); toast(n ? `Copiado a ${n} viñeta${n > 1 ? "s" : ""} siguiente${n > 1 ? "s" : ""}.` : "No hay viñetas después de esta."); break; }
    case "pose": setPose(o, POSE_LIBRARY[val]); store.commit(); renderPanel(); markDirty(); break;
    case "pose-save": { const name = $("#posename").value.trim() || `Pose ${savedPoses().length + 1}`; savePose(name, o); renderPanel(); toast("Pose guardada en este dispositivo."); break; }
    case "pose-mine": { const sv = savedPoses()[+val]; setPose(o, { pose: sv.pose, hands: null }); o.hands = { ...sv.hands }; store.commit(); renderPanel(); break; }
    case "pose-del": { const all = savedPoses(); all.splice(+val, 1); writePoses(all); renderPanel(); break; }
    case "joint-reset": { for (const k of PSEUDO[ui.joint]?.joints || [ui.joint]) o.pose.rot[k] = [0, 0, 0]; M.applyPose(figs.get(o.id), o.pose, o.relaxed); store.commit(); renderPanel(); markDirty(); break; }
    case "hand": {
      const sd = b.dataset.side;
      o.hands[sd] = val; Object.assign(o.pose.rot, M.handPoseRot(val, sd));
      if (ui.sym) { const other = sd === "L" ? "R" : "L"; o.hands[other] = val; Object.assign(o.pose.rot, M.handPoseRot(val, other)); }
      M.applyPose(figs.get(o.id), o.pose, o.relaxed); store.commit(); renderPanel(); markDirty(); break;
    }
    case "hand-side": ui.handSide = val; ui.fingerOpen = true; renderPanel(); break;
    case "finger": ui.finger = val; ui.fingerOpen = true; renderPanel(); break;
    case "gaze": o.gaze = val || null; if (!o.gaze) { o.pose = M.readPose(figs.get(o.id), o.pose); } store.commit(); renderPanel(); markDirty(); break;
    case "mirror": { o.pose = M.mirrorPose(o.pose); o.hands = { L: o.hands.R, R: o.hands.L }; M.applyPose(figs.get(o.id), o.pose, o.relaxed); store.commit(); markDirty(); renderPanel(); break; }
    case "sym": ui.sym = !ui.sym; toast(ui.sym ? "Simetría activa: lo que muevas de un lado se copia al otro." : "Simetría apagada."); renderPanel(); break;
    case "ground": { const fig = figs.get(o.id); groundFigure(fig); resolvePins(o, fig, null); o.pose = M.readPose(fig, o.pose); store.commit(); markDirty(); toast("Figura apoyada en el piso."); break; }
    case "pin": {
      const fig = figs.get(o.id); o.pins ??= {};
      if (o.pins[val]) o.pins[val] = null; else pinHere(o, fig, val);
      store.commit(); renderPanel(); markDirty(); break;
    }
    case "rings": ui.rings = !ui.rings; attachGizmo(); renderPanel(); markDirty(); break;
    case "face-mode": o.face.mode = val; setFace(o); store.commit(); renderPanel(); markDirty(); break;
    case "face-guides": o.face.guides = !o.face.guides; setFace(o); store.commit(); renderPanel(); break;
    case "expr": {
      const src = val.startsWith("mine:") ? savedExpr()[+val.slice(5)]?.expr : M.EXPRESSIONS[val];
      if (!src) break;
      o.face.expr = clone(src); delete o.face.expr.label; o.face.exprName = val;
      if (o.face.mode !== "detallado" && o.face.mode !== "realista" && !val.startsWith("neutral")) o.face.mode = "detallado";
      setFace(o); store.commit(); renderPanel(); break;
    }
    case "expr-save": { const name = $("#exprname").value.trim() || `Expresión ${savedExpr().length + 1}`; const all = savedExpr(); all.push({ name, expr: clone(o.face.expr) }); writeExpr(all); o.face.exprName = "mine:" + (all.length - 1); ui.faceOpen = true; renderPanel(); toast("Expresión guardada en este dispositivo."); break; }
    case "expr-del": { const all = savedExpr(); all.splice(+val, 1); writeExpr(all); ui.faceOpen = true; renderPanel(); break; }
    case "copy-pose": ui.clipboardPose = { pose: clone(o.pose), hands: { ...o.hands }, H: figs.get(o.id).d.H }; toast("Pose copiada. Selecciona otro personaje y pégala."); renderPanel(); break;
    case "paste-pose": {
      const cp = ui.clipboardPose, k = figs.get(o.id).d.H / cp.H;
      o.pose = clone(cp.pose); o.pose.hips = o.pose.hips.map(x => x * k); o.hands = { ...cp.hands };
      rebuildObject(o); store.commit(); markDirty(); renderPanel(); break;
    }
    case "shot": applyShot(val, null); break;
    case "angle": applyShot(null, val); break;
    case "scenario": {
      const sc = SCENARIOS[val]; const objs = sc.build();
      v.objects.push(...objs); for (const ob of objs) buildObject(ob);
      if (sc.preset) applyPreset(sc.preset);
      if (sc.atmo) { const l2 = applyAtmo(v.view, sc.atmo); if (l2) v.lights = l2; rebuildLights(); }
      clearView();
      applyBackground(); store.commit(); renderPanel(); markDirty(3); toast(`Escenario agregado: ${sc.label}.`); break;
    }
    case "import-glb": $("#glbfile").click(); break;
    case "outfit": { o.clothes = OUTFITS[val].items.map(newGarment); ui.garment = o.clothes.at(-1).id; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); toast("Vestido. Cambia la pose y la tela se acomoda sola al soltar."); break; }
    case "garment-add": { o.clothes ??= []; const g = newGarment(val); o.clothes.push(g); ui.garment = g.id; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "garment-sel": ui.garment = ui.garment === val ? null : val; renderPanel(); break;
    case "body-type": {
      const o = selObj(), bt = BODY_TYPES[val]; if (!o || !bt) break;
      Object.assign(o.params, bt.params); o.bodyType = val;
      if (bt.posture) { o.pose.rot ??= {}; for (const [j, r] of Object.entries(bt.posture)) o.pose.rot[j] = r.slice(); }
      rebuildObject(o); groundFigure(figs.get(o.id)); o.pose = M.readPose(figs.get(o.id), o.pose); buildRuler(); store.commit(); renderPanel(); markDirty(3);
      toast(`Cuerpo «${bt.label}». Ajusta altura, proporción y complexión en «Cuerpo».`); break;
    }
    case "garment-tex": { const g = o.clothes.find(x => x.id === ui.garment); if (!g) break; if (val === "lisa") delete g.tex; else g.tex = val; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "garment-mat": case "garment-collar": {
      const g = o.clothes.find(x => x.id === ui.garment); g[act === "garment-mat" ? "mat" : "collar"] = val;
      rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break;
    }
    case "garment-del": { o.clothes = o.clothes.filter(x => x.id !== ui.garment); ui.garment = null; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "garment-up": { const i = o.clothes.findIndex(x => x.id === ui.garment); if (i < o.clothes.length - 1) { const [g] = o.clothes.splice(i, 1); o.clothes.splice(i + 1, 0, g); } rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "garment-copy": {
      for (const f of v.objects) if (f.kind === "figure" && f !== o) { f.clothes = clone(o.clothes).map(g => ({ ...g, id: newGarment(g.type).id })); rebuildObject(f); }
      store.commit(); markDirty(3); toast("Ropa copiada. Cambia los colores para distinguir a cada personaje."); break;
    }
    case "hair-style": { o.hair = { color: "#2b2522", volume: 0.5, length: 0.5, ...(o.hair || {}), style: val }; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "acc-add": { o.accessories ??= []; const a = newAccessory(val); o.accessories.push(a); ui.acc = a.id; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "acc-sel": ui.acc = ui.acc === val ? null : val; renderPanel(); break;
    case "acc-mat": case "acc-side": case "acc-finger": {
      const a = o.accessories.find(x => x.id === ui.acc); a[act.slice(4) === "mat" ? "mat" : act.slice(4)] = val;
      rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break;
    }
    case "acc-del": { o.accessories = o.accessories.filter(x => x.id !== ui.acc); ui.acc = null; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "char-save": {
      const name = prompt("Nombre del personaje", o.name); if (!name?.trim()) break;
      const c = { name: name.trim() }; for (const k of CHAR_KEYS) if (o[k] !== undefined) c[k] = clone(o[k]);
      const list = savedChars().filter(x => x.name !== c.name); list.push(c); writeChars(list);
      o.name = c.name; store.commit(); renderPanel(); toast(`Personaje «${c.name}» guardado. Aparece en Escena → Tus personajes.`); break;
    }
    case "char-add": {
      const c = savedChars()[+val]; if (!c) break;
      addFigure(); const f = store.v.objects.at(-1);
      for (const k of CHAR_KEYS) { if (c[k] !== undefined) f[k] = clone(c[k]); else delete f[k]; }
      for (const g of f.clothes || []) g.id = newGarment(g.type).id;
      for (const a of f.accessories || []) a.id = newAccessory(a.type).id;
      f.name = c.name; rebuildObject(f); store.commit(); renderPanel(); markDirty(3); break;
    }
    case "char-del": { const list = savedChars(); const [c] = list.splice(+val, 1); writeChars(list); renderPanel(); toast(`Se borró «${c.name}» de tus personajes.`); break; }
    case "pose-cat": ui.poseCat = val; renderPanel(); break;
    case "drill-cat": ui.drillCat = val; renderPanel(); break;
    case "drill-secs": ui.drillSecs = +val; renderPanel(); break;
    case "drill-n": ui.drillN = +val; renderPanel(); break;
    case "drill-start": startDrill(o); break;
    case "clothq": v.view.clothQ = val; rebuildScene(); store.commit(); renderPanel(); markDirty(3); break;
    case "terrain": { o.params.tipo = val; rebuildObject(o); applyBackground(); store.commit(); renderPanel(); markDirty(); break; }
    case "obj-nocolor": { delete o.color; if (o.kind === "figure" && o.human) { applyChar(o); store.commit(); renderPanel(); break; } if (o.kind === "creature") setCreatureStyle(world.get(o.id), store.v.view.mode !== "clay", null); else paint(world.get(o.id), null, true, o.tex); store.commit(); renderPanel(); markDirty(); break; }
    case "light-nocolor": { const l = selLight(); delete l.color; rebuildLights(); attachGizmo(); store.commit(); renderPanel(); markDirty(); break; }
    case "gobo": { const l = selLight(); l.gobo = val; if (val !== "ninguno") l.shadow = true; rebuildLights(); attachGizmo(); store.commit(); renderPanel(); markDirty(); break; }
    case "aspect": v.camera.aspect = val; layoutFrame(); store.commit(); renderPanel(); markDirty(); break;
    case "view-free": freeView(val); break;
    case "through": setThrough(true); break;
    case "preset": applyPreset(val); break;
    case "add-light": { const l = newLight(val); const t = controls.target; if (val !== "sol") l.pos = [round(t.x + 0.6, 2), round(t.y + 0.9, 2), round(t.z + 0.6, 2)]; v.lights.push(l); rebuildLights(); store.commit(); select(l.id); break; }
    case "mode": v.view.mode = val; repaintAll(); store.commit(); renderPanel(); markDirty(); break;
    case "style-apply": { const st = [...BASE_STYLES, ...savedStyles()][+val]; if (!st) break; Object.assign(v.view, clone(st.view)); applyBackground(); repaintAll(); store.commit(); renderPanel(); markDirty(); toast(`Estilo «${st.name}» aplicado a esta viñeta.`); break; }
    case "style-save": {
      const name = ($("#stylename")?.value || "").trim() || `Mi estilo ${savedStyles().length + 1}`;
      const view = {}; for (const k of STYLE_KEYS) if (v.view[k] !== undefined) view[k] = clone(v.view[k]);
      const list = savedStyles().filter(x => x.name !== name); list.push({ name, view }); writeStyles(list); renderPanel(); toast(`Se guardó «${name}» en tus estilos.`); break;
    }
    case "style-del": { const list = savedStyles(); const [st] = list.splice(+val, 1); writeStyles(list); renderPanel(); if (st) toast(`Se borró «${st.name}».`); break; }
    case "fig-skin": { const o = selObj(); if (!o) break; if (val === "piel") { o.tex = "piel"; if (!o.color || !SKIN_TONES[o.color]) o.color = "#c99a76"; } else { delete o.tex; } rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "fig-tone": { const o = selObj(); if (!o) break; o.color = val; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); break; }
    case "strokes-del": writeStrokes([]); renderPanel(); toast("Se borraron tus trazos."); break;
    case "sheet-del": { const o = selObj(); if (o?.sheets) { o.sheets.splice(+val, 1); store.commit(); renderPanel(); } break; }
    case "trace-open": openTrace(); break;
    case "vin-read": { ui.readBusy = true; renderPanel(); readVineta(store.v).then(() => toast("Listo: revisa lo que entendió y arma la escena.")).catch(e => toast(e.message)).finally(() => { ui.readBusy = false; renderPanel(); }); break; }
    case "vin-build": { const sc = store.v.read?.scene; if (sc) { buildScene(clone(sc)); toast("Escena armada desde tu dibujo. Ajusta lo que haga falta."); } break; }
    case "read-drop": { const sc = store.v.read?.scene; if (sc) { sc.personajes.splice(+val, 1); store.commit(); renderPanel(); } break; }
    case "final-strokes": finalStrokes(); break;
    case "final-learned": finalLearned(); break;
    case "learned-sel": ui.learnedSel = +val; ui.mixWith = undefined; renderPanel(); break;
    case "ls-open": ui.lsOpen = !ui.lsOpen; break;
    case "ls-engine": case "ls-follow": { const L = learnedStyles(), st = L[ui.learnedSel ?? 0]; if (st) { if (act === "ls-engine") st.engine = val; else st.follow = val === "forma"; writeLearned(L); renderPanel(); } break; }
    case "ls-dup": { const L = learnedStyles(), st = L[ui.learnedSel ?? 0]; if (st) { const n = { ...clone(st), name: st.name + " v" + (L.filter(x => x.name.startsWith(st.name)).length + 1), at: Date.now() }; L.push(n); writeLearned(L); ui.learnedSel = L.length - 1; renderPanel(); toast(`Versión «${n.name}» guardada.`); } break; }
    case "ls-mixwith": ui.mixWith = +val; renderPanel(); break;
    case "ls-mix": { const L = learnedStyles(), a = L[ui.learnedSel ?? 0], b = L[ui.mixWith]; if (a && b) { const m = mixStyles(a, b, ui.mixT ?? 0.5); L.push(m); writeLearned(L); ui.learnedSel = L.length - 1; ui.mixWith = undefined; renderPanel(); toast(`Mezcla «${m.name}» guardada.`); } break; }
    case "learned-del": { const L = learnedStyles(); const [st] = L.splice(ui.learnedSel ?? 0, 1); writeLearned(L); ui.learnedSel = 0; renderPanel(); if (st) toast(`Se borró el estilo «${st.name}».`); break; }
    case "final-ai": finalAI(); break;
    case "share-v": { const V = clone(v), name = v.name; if (val === "escenario") openPublish("escenario", `Escenario de ${name}`, scenarioData(V)); else openPublish("vineta", name, vinetaData(V)); break; }
    case "share-style": {
      if (val === "aprendido") { const st = learnedStyles()[ui.learnedSel ?? 0]; if (st) openPublish("estilo", st.name, { type: "aprendido", profile: clone(st) }, st.remixOf); }
      else { const view = {}; for (const k of STYLE_KEYS) if (v.view[k] !== undefined) view[k] = clone(v.view[k]); openPublish("estilo", `Estilo de ${v.name}`, { type: "vista", view }); }
      break;
    }
    case "share-page": { const pg = pageEd.page(); if (pg) openPublish("pagina", pg.name || "Página", { page: clone(pg), vinetas: store.project.vinetas.filter(x => pg.panels.some(p => p.v === x.id)).map(x => vinetaData(clone(x))) }); break; }
    case "ai-open": openAiWindow(() => renderPanel()); break;
    case "ai-forget": writeAi({ model: aiConf().model }); renderPanel(); toast("Se quitó la clave de este dispositivo."); break;
    case "model-look": { const o = selObj(); if (o) { o.params.look = val; rebuildObject(o); store.commit(); renderPanel(); markDirty(3); } break; }
    case "obj-tex": { const o = selObj(); if (o) { if (val === "lisa") delete o.tex; else o.tex = val; paint(world.get(o.id), o.color || null, !["clay", "grabado"].includes(v.view.mode), o.tex); store.commit(); renderPanel(); markDirty(); } break; }
    case "smoke-tone": { const o = selObj(); if (o) { o.params.tono = val; rebuildObject(o); store.commit(); renderPanel(); markDirty(); } break; }
    case "fx": v.view.fx = val; store.commit(); renderPanel(); markDirty(); break;
    case "tones": v.view.tones = +val; store.commit(); renderPanel(); markDirty(); break;
    case "bg": v.view.background = val; applyBackground(); store.commit(); renderPanel(); markDirty(); break;
  }
});
panel.addEventListener("input", e => {
  const el = e.target, act = el.dataset.act, key = el.dataset.key; if (!act) return;
  if (act === "bl-text") { pageEd.onInput(act, key, 0, el); return; }
  if (/^t-/.test(act)) { tallerInput(el); return; }
  if (act === "ls-num" || act === "ls-mixt") {
    const out2 = document.getElementById(el.id + "-o"); if (out2) out2.textContent = fmt(+el.value, +el.step);
    if (act === "ls-mixt") { ui.mixT = +el.value; return; }
    const L = learnedStyles(), st = L[ui.learnedSel ?? 0]; if (st) { setParam(st, key, +el.value); clearTimeout(ui.lsT); ui.lsT = setTimeout(() => writeLearned(L), 300); }
    return;
  }
  const val = +el.value, out = document.getElementById(el.id + "-o");
  const o = selObj();
  if (out && el.type === "range") out.textContent = fmt(val, +el.step) + (out.textContent.match(/[^\d.\-]+$/)?.[0] || "");
  if (act === "creature") { o.cparams[key.slice(2)] = val; creatureRebuild(o); return; }
  if (act === "cpart") { const q = o.params.parts.find(x => x.id === ui.cpart); if (q) { const [f, i] = [key.slice(3, -1), +key.slice(-1)]; q[f][i] = f === "rot" ? val : val / 100; creatureRebuild(o); } return; }
  if (act === "plant") { o.params[key.slice(2)] = val; creatureRebuild(o); return; }
  if (act === "atmo-r") { store.v.view[key] = val; applyBackground(); markDirty(); return; }
  if (act === "cjoint") { const j = ui.cjoint, i = +key.slice(2); o.cpose = o.cpose || {}; o.cpose[j] = o.cpose[j] || [0, 0, 0]; o.cpose[j][i] = val; applyCreaturePose(world.get(o.id), o.cpose); markDirty(); return; }
  if (act === "joint-rot") {
    const j = el.dataset.joint, i = +el.dataset.ax, refs = PSEUDO[j]?.joints || [j];
    const raw = val * M.sideSign(refs[0], "xyz"[i]);
    for (const k of refs) { o.pose.rot[k] = o.pose.rot[k] || [0, 0, 0]; o.pose.rot[k][i] = raw / refs.length; }
    if (/^(neck|head)/.test(j)) o.gaze = null;
    if (ui.sym && /_[LR]$/.test(j)) M.symmetrize(o.pose, j.slice(-1));
    if (out) out.textContent = Math.round(val) + "°";
    M.applyPose(figs.get(o.id), o.pose, o.relaxed); markDirty();
  } else if (act === "face-feat") {
    o.face.feat = { ...(o.face.feat || {}), [key]: val }; setFace(o);
  } else if (act === "face") {
    const [k, idx] = key.split(".");
    if (idx !== undefined) o.face.expr[k][+idx] = val; else o.face.expr[k] = val;
    o.face.exprName = null; setFace(o);
  } else if (act === "param") {
    o.params[key] = val; rebuildObject(o); groundFigure(figs.get(o.id)); o.pose = M.readPose(figs.get(o.id), o.pose); buildRuler(); markDirty();
  } else if (act === "lens") {
    store.v.camera.mm = val; $("#lens-o").textContent = val + " mm"; layoutFrame(); syncLensUI(); markDirty();
  } else if (act === "light") {
    const l = selLight(); l[key] = val;
    const L = lights.get(l.id).light;
    if (key === "intensity") L.intensity = val; else if (key === "kelvin") L.color.copy(kelvinColor(val));
    else if (key === "softness") { if (L.shadow) L.shadow.radius = 1 + val * 9; if (L.isSpotLight) L.penumbra = 0.15 + val * 0.7; }
    markDirty();
  } else if (act === "view-r") { store.v.view[key] = val; markDirty(); }
  else if (act === "fog") { store.v.view.fog = val; applyBackground(); markDirty(); }
  else if (act === "wind") { store.v.view[key] = val; }
  else if (act === "roll") { store.v.camera.roll = val; markDirty(); }
  else if (pageEd.onInput(act, key, val, el)) { /* página */ }
});
panel.addEventListener("change", e => {
  const el = e.target, act = el.dataset.act, key = el.dataset.key;
  if (/^t-/.test(act)) { tallerChange(el); return; }
  if (act === "ls-col") { const L = learnedStyles(), st = L[ui.learnedSel ?? 0]; if (st) { st[el.dataset.key] = el.value; writeLearned(L); } return; }
  if (el.id === "glbfile") { importGlb(el.files[0]); el.value = ""; return; }
  if (el.id === "crside" || el.id === "crfront") { const f = el.files[0]; el.value = ""; if (f) { ui[el.id === "crside" ? "crSide" : "crFront"] = f; renderPanel(); } return; }
  if (act === "creature" || act === "cjoint" || act === "cpart" || act === "plant" || act === "atmo-r") { store.commit(); return; }
  if (act === "cp-color") { const o2 = selObj(), q = o2?.params.parts?.find(x => x.id === ui.cpart); if (q) { q.color = el.value; rebuildObject(o2); store.commit(); renderPanel(); markDirty(3); } return; }
  if (act === "cp-mirror") { const o2 = selObj(), q = o2?.params.parts?.find(x => x.id === ui.cpart); if (q) { q.mirror = el.checked; rebuildObject(o2); store.commit(); markDirty(3); } return; }
  if (act === "plant-flor") { const o2 = selObj(); o2.params.flor = el.value; rebuildObject(o2); store.commit(); markDirty(3); return; }
  if (act === "fog-color") { store.v.view.fogColor = el.value; applyBackground(); store.commit(); markDirty(); return; }
  if (act === "hold") { const o2 = selObj(); setHold(o2, el.value); store.commit(); markDirty(3); return; }
  if (act === "c-flag") { const o2 = selObj(); o2.cparams[key] = el.checked; o2.cpose = {}; creatureRebuild(o2, true); store.commit(); return; }
  if (el.id === "calfile") { const f = el.files[0]; el.value = ""; if (f) calibrate(f); return; }
  if (el.dataset.act === "ui-t") { ui[el.dataset.key] = el.checked; return; }
  if (el.id === "learnfile") {
    const fs = [...el.files].slice(0, 6); el.value = ""; if (!fs.length) return;
    const name = $("#learnname")?.value.trim() || `Estilo ${learnedStyles().length + 1}`;
    ui.learnBusy = true; renderPanel();
    learnStyle(fs, name).then(p => { const L = learnedStyles().filter(x => x.name !== p.name); L.push(p); writeLearned(L); ui.learnedSel = L.length - 1; toast(`Estilo «${p.name}» aprendido de ${p.pages} dibujo${p.pages > 1 ? "s" : ""}.`); })
      .catch(e => { console.error(e); toast("No se pudieron leer esos dibujos."); }).finally(() => { ui.learnBusy = false; renderPanel(); });
    return;
  }
  if (el.id === "strokefile") { const f = el.files[0]; el.value = ""; if (f) { ui.strokeBusy = true; renderPanel(); extractStrokes(f).then(a => { if (!a.length) toast("No encontré trazos sueltos. Prueba con trazos separados entre sí, en tinta oscura sobre papel claro."); else { writeStrokes([...a, ...myStrokes()].slice(0, 96)); toast(`Se guardaron ${a.length} trazos tuyos.`); } }).catch(() => toast("No se pudo leer esa foto.")).finally(() => { ui.strokeBusy = false; renderPanel(); }); } return; }
  if (el.id === "sheetfile") { const o = selObj(); const fs = [...el.files].slice(0, 3); el.value = ""; if (o && fs.length) Promise.all(fs.map(f => cropToDataUrl(f, [[0, 0], [1, 0], [1, 1], [0, 1]], 640))).then(us => { o.sheets = [...(o.sheets || []), ...us].slice(-3); store.commit(); renderPanel(); toast("Hoja de modelo guardada en este personaje."); }); return; }
  if (el.id === "vinfile") { const f = el.files[0]; el.value = ""; if (f) cropToDataUrl(f, [[0, 0], [1, 0], [1, 1], [0, 1]]).then(u => { store.v.ref = u; delete store.v.read?.scene; store.commit(); renderPanel(); toast("Dibujo de la viñeta listo."); }); return; }
  if (["read-pose", "read-body", "read-expr"].includes(el.dataset.act)) { const p = store.v.read?.scene?.personajes[+el.dataset.key]; if (p) { p[{ "read-pose": "pose", "read-body": "cuerpo", "read-expr": "expresion" }[el.dataset.act]] = el.value; store.commit(); } return; }
  if (el.id === "pagefile") { const f = el.files[0]; el.value = ""; if (f) pageFromPhoto(f); return; }
  if (el.id === "reffile") { const f = el.files[0]; el.value = ""; if (f) setRefImage(f); return; }
  if (el.dataset.act === "ai-key" || el.dataset.act === "ai-model" || el.dataset.act === "ai-imodel") { const a = aiConf(); a[{ "ai-key": "key", "ai-model": "model", "ai-imodel": "imageModel" }[el.dataset.act]] = el.value.trim(); writeAi(a); renderPanel(); toast(el.dataset.act === "ai-key" ? "Clave guardada solo en este dispositivo." : "Modelo guardado."); return; }
  if (!act) return;
  const o = selObj(), v = store.v;
  if (pageEd.onChangeEl(act, el)) return;
  if (act === "obj-color" && o.kind === "creature") { o.color = el.value; setCreatureStyle(world.get(o.id), store.v.view.mode !== "clay", o.color); store.commit(); renderPanel(); markDirty(); return; }
  if (act === "obj-color" && o.kind === "figure" && o.human) { o.color = el.value; applyChar(o); store.commit(); renderPanel(); return; }
  if (act === "obj-color") { o.color = el.value; paint(world.get(o.id), o.color, store.v.view.mode !== "clay", o.tex); if (store.v.view.mode === "clay") toast("El color se ve en los estilos Color, Cel, Noir, Manga y Valores."); store.commit(); renderPanel(); markDirty(); return; }
  if (act === "garment-color" || act === "garment" || act === "garment-t") {
    const g = o.clothes.find(x => x.id === ui.garment); if (!g) return;
    if (act === "garment-color") g.color = el.value; else if (act === "garment") g[key] = +el.value; else g[key] = el.checked;
    rebuildObject(o); store.commit(); if (act === "garment-color") renderPanel(); markDirty(3); return;
  }
  if (act === "hair-color" || act === "hair") { o.hair[act === "hair" ? key : "color"] = act === "hair" ? +el.value : el.value; rebuildObject(o); store.commit(); markDirty(3); return; }
  if (act === "acc-color" || act === "acc") { const a = o.accessories.find(x => x.id === ui.acc); if (!a) return; if (act === "acc") a[key] = +el.value; else a.color = el.value; rebuildObject(o); store.commit(); if (act === "acc-color") renderPanel(); markDirty(3); return; }
  if (act === "wind") { for (const f of figs.values()) f.dress?.setWind(v.view.wind || 0, v.view.windDir || 0); store.commit(); markDirty(3); return; }
  if (act === "light-color") { const l = selLight(); l.color = el.value; rebuildLights(); attachGizmo(); store.commit(); renderPanel(); markDirty(); return; }
  if (["joint-rot", "param", "lens", "light", "view-r", "face", "fog", "roll"].includes(act)) {
    if (act === "joint-rot") o.pose = M.readPose(figs.get(o.id), o.pose);
    store.commit(); if (act === "param") renderPanel(); return;
  }
  if (act === "anchor") { setAnchor(o, el.dataset.end, el.value); store.commit(); markDirty(3); return; }
  if (act === "view") {
    v.view[key] = el.checked;
    if (key === "grid" || key === "floor") applyBackground();
    if (key === "ruler") buildRuler();
    if (key === "forms") rebuildScene();
    if (key === "tension") repaintAll();
    if (key === "burst") renderPanel();
    store.commit(); markDirty(); return;
  }
  if (act === "view-color") { v.view[key] = el.value; store.commit(); markDirty(); return;
  }
  if (act === "ui") { if (key === "pin") ui.pinFeet = el.checked; return; }
  if (act === "fig") { o.relaxed = el.checked; M.applyPose(figs.get(o.id), o.pose, o.relaxed); store.commit(); renderPanel(); markDirty(); return; }
  if (act === "light-t") { const l = selLight(); l.shadow = el.checked; lights.get(l.id).light.castShadow = el.checked; store.commit(); markDirty(); return; }
  if (act === "joint") { ui.joint = el.value || null; attachGizmo(); renderPanel(); markDirty(); return; }
  if (act === "rename") { if (o) { o.name = el.value.trim() || o.name; store.commit(); renderPanel(); } return; }
  if (act === "rename-light") { const l = selLight(); l.name = el.value.trim() || l.name; store.commit(); renderPanel(); return; }
  if (act === "num") {
    const val = parseFloat(el.value); if (Number.isNaN(val)) return;
    const g = world.get(o.id);
    if (key === "px" || key === "py" || key === "pz") { o.pos["xyz".indexOf(key[1])] = val / 100; g.position.fromArray(o.pos); if (ruler.visible) ruler.position.fromArray(o.pos); }
    else if (key === "ry" && o.kind === "figure") { o.rotY = val; g.rotation.y = val * DEG; buildRuler(); }
    else if (key[0] === "r") { o.rot["xyz".indexOf(key[1])] = val; g.rotation.set(...o.rot.map(d => d * DEG)); }
    else if (key === "scale") { const s = Math.max(1, val) / 100; o.scale = [s, s, s]; g.scale.setScalar(s); applyBackground(); rebuildLights(); }
    else if (key.startsWith("param:")) { o.params[key.slice(6)] = Math.max(1, val); rebuildObject(o); }
    store.commit(); markDirty();
  }
});

function freeView(k) {
  const t = controls.target.clone(), d = Math.max(2.5, camera.position.distanceTo(t));
  const map = { front: [0, 0.1, 1], side: [1, 0.1, 0], top: [0.001, 1, 0.001], persp: [0.62, 0.38, 0.69] };
  const dir = new THREE.Vector3(...map[k]).normalize();
  store.v.camera.roll = 0;
  goTo(t.clone().addScaledVector(dir, d), t);
}
function setThrough(on) {
  ui.through = on;
  document.body.classList.toggle("through", on);
  document.body.classList.remove("sheet-open");
  attachGizmo(); layoutFrame(); renderToolbar(); markDirty(3);
}
$("#exit-through").addEventListener("click", () => setThrough(false));
function syncLensUI() { $("#hud-lens").textContent = store.v.camera.mm + " mm"; }

function applyPreset(k) {
  const v = store.v;
  let lampPos = null;
  const lamp = v.objects.find(o => o.type === "lampara" || o.type === "colgante" || o.type === "farol");
  if (lamp) {
    const g = world.get(lamp.id), off = g.userData.lightOffset || [0, 0.3, 0];
    lampPos = new THREE.Vector3(...off).applyMatrix4(g.matrixWorld).toArray().map(x => round(x, 3));
  }
  const F = { noir: () => presetNoir(lampPos), day: presetDay, sunset: presetSunset, moon: presetMoon, neon: presetNeon, fire: presetFire, back: presetBacklight, under: presetUnder, blinds: presetBlinds };
  const p = (F[k] || presetDay)();
  v.lights = p.lights; v.view.background = p.background; v.view.fog = p.fog ?? v.view.fog ?? 0;
  rebuildLights(); applyBackground(); ui.sel = p.lights.find(l => l.type !== "ambiente")?.id || p.lights[0].id; attachGizmo();
  store.commit(); renderPanel(); markDirty();
  if (k === "noir" && !lamp) toast("Agrega una lámpara y vuelve a elegir el preset para que la luz salga de ella.");
}

// Poses guardadas en el dispositivo
function savedPoses() { try { return JSON.parse(localStorage.getItem("arnes-poses") || "[]"); } catch { return []; } }
function writePoses(a) { try { localStorage.setItem("arnes-poses", JSON.stringify(a)); } catch { toast("Este navegador no permite guardar poses aquí."); } syncProfile(); }
// Perfil en la nube: expresiones y poses propias. Al entrar se juntan las del dispositivo con las de la cuenta.
let profTimer = 0;
function syncProfile() {
  if (!cloud.user()) return;
  clearTimeout(profTimer);
  profTimer = setTimeout(() => cloud.pushProfile({ expr: savedExpr(), poses: savedPoses(), chars: savedChars(), styles: savedStyles(), strokes: myStrokes(), learned: learnedStyles(), objects: myObjects() }).catch(() => {}), 1500);
}
async function mergeProfile() {
  if (!cloud.user()) return;
  try {
    const d = await cloud.pullProfile() || {};
    const union = (a, b) => { const m = new Map(); for (const x of [...(b || []), ...(a || [])]) m.set(x.name || x.label || JSON.stringify(x), x); return [...m.values()]; };
    localStorage.setItem("arnes-expr", JSON.stringify(union(savedExpr(), d.expr)));
    localStorage.setItem("arnes-poses", JSON.stringify(union(savedPoses(), d.poses)));
    localStorage.setItem("arnes-chars", JSON.stringify(union(savedChars(), d.chars)));
    localStorage.setItem("arnes-styles", JSON.stringify(union(savedStyles(), d.styles)));
    if (Array.isArray(d.strokes) && !myStrokes().length) localStorage.setItem("arnes-strokes", JSON.stringify(d.strokes.slice(0, 96)));
    if (Array.isArray(d.learned)) { const L = learnedStyles(), names = new Set(L.map(x => x.name)); localStorage.setItem("arnes-learned", JSON.stringify([...L, ...d.learned.filter(x => !names.has(x.name))])); }
    if (Array.isArray(d.objects)) writeMyObjects(union(myObjects(), d.objects));
    await cloud.pushProfile({ expr: savedExpr(), poses: savedPoses(), chars: savedChars(), styles: savedStyles(), strokes: myStrokes(), learned: learnedStyles(), objects: myObjects() });
  } catch {}
}
function savePose(name, o) {
  const k = 1.75 / figs.get(o.id).d.H;
  const all = savedPoses();
  all.push({ name, pose: { rot: clone(o.pose.rot), hips: o.pose.hips.map(x => x * k), body: o.pose.body || null }, hands: { ...o.hands } });
  writePoses(all);
}

// ---------------------------------------------------------------- Editor de página
const pageEd = createPageEditor({
  store, renderer, composer, toast, renderPanel,
  onChange: () => store.commit(),
  editVineta: id => { const i = store.project.vinetas.findIndex(v => v.id === id); if (i < 0) { toast("Esa viñeta ya no existe. Asigna otra al recuadro."); return; } storeCamera(); store.project.cur = i; ui.sel = null; store.commit(); rebuildScene(); selectTab("camara", false); },
  newVinetaFor: () => { storeCamera(); const c = clone(store.v); c.id = uid("v"); c.name = `Viñeta ${store.project.vinetas.length + 1}`; store.project.vinetas.push(c); return c; },
  openExport: () => dlg.showModal(),
});

// Giro con dos dedos (holandés) mientras la pestaña Cámara está abierta
const touches = new Map(); let twist = null;
renderer.domElement.addEventListener("pointerdown", e => { if (e.pointerType === "touch") touches.set(e.pointerId, [e.clientX, e.clientY]); });
renderer.domElement.addEventListener("pointermove", e => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size !== 2 || ui.tab !== "camara") { twist = null; return; }
  const [a, b] = [...touches.values()];
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * RAD;
  if (twist !== null) {
    let d = ang - twist; if (d > 180) d -= 360; if (d < -180) d += 360;
    store.v.camera.roll = clamp((store.v.camera.roll || 0) - d, -45, 45);
    const r = $("#roll"); if (r) { r.value = store.v.camera.roll; $("#roll-o").textContent = Math.round(store.v.camera.roll) + "°"; }
    markDirty();
  }
  twist = ang;
});
const endTouch = e => { if (touches.delete(e.pointerId) && touches.size < 2 && twist !== null) { twist = null; store.commit(); } };
renderer.domElement.addEventListener("pointerup", endTouch);
renderer.domElement.addEventListener("pointercancel", endTouch);

// ---------------------------------------------------------------- Cabecera: deshacer, exportar
$("#undo").addEventListener("click", () => store.undo());
$("#redo").addEventListener("click", () => store.redo());
$("#vchip").addEventListener("click", () => selectTab("escena", false));
store.on(kind => {
  if (kind === "restore") { rebuildScene(); renderPanel(); pageEd.draw(); }
  if (kind === "commit") { $("#undo").disabled = !store.past.length; $("#redo").disabled = !store.future.length; }
  if (kind === "saved") $("#savestate").textContent = cloud.user() ? "Guardado en este dispositivo · sincronizando…" : "Guardado en este dispositivo";
  if (kind === "synced") $("#savestate").textContent = "Guardado en este dispositivo y en la nube";
  if (kind === "sync-failed") $("#savestate").textContent = "Guardado en este dispositivo · la nube no respondió, se reintenta al siguiente cambio";
  if (kind === "save-failed") $("#savestate").textContent = "Sin guardado automático aquí: exporta el proyecto";
});
addEventListener("keydown", e => {
  if (e.target.matches("input, select, textarea, [contenteditable]")) return;
  // Con el inicio, el menú de exportar o la página abiertos, los atajos del visor no aplican
  if (document.body.classList.contains("home-open") || $("#export").open || !store.project) return;
  const mod = e.ctrlKey || e.metaKey;
  if (ui.tab === "pagina" && !mod) return;
  if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); }
  else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); store.redo(); }
  else if (e.key === "Delete" || e.key === "Backspace") { if (ui.sel) deleteSelected(); }
  else if (e.key === "g" || e.key === "w") { ui.tmode = "translate"; attachGizmo(); renderToolbar(); markDirty(); }
  else if (e.key === "r" || e.key === "e") { ui.tmode = "rotate"; attachGizmo(); renderToolbar(); markDirty(); }
  else if (e.key === "s") { ui.tmode = "scale"; attachGizmo(); renderToolbar(); markDirty(); }
  else if (e.key === "Escape") { if (ui.through) setThrough(false); else select(null); }
  else if (e.key === "f" || e.key === "F" || e.key === ".") frameView();
});

// Exportación
const dlg = $("#export");
function fillVideoTo() {
  const P = store.project, sel = $("#xvto"); if (!sel) return;
  sel.innerHTML = P.vinetas.map((v, i) => i < P.cur ? "" : `<option value="${i}"${i === Math.min(P.cur + 1, P.vinetas.length - 1) ? " selected" : ""}>${i === P.cur ? "Solo esta (acercamiento)" : esc(v.name)}</option>`).join("");
}
$("#open-export").addEventListener("click", () => { fillVideoTo(); dlg.showModal(); });
let videoStop = false;
dlg.addEventListener("click", async e => {
  const b = e.target.closest("[data-x]"); if (!b) { if (e.target === dlg) dlg.close(); return; }
  const x = b.dataset.x, st = $("#xstatus");
  if (x === "close") { dlg.close(); return; }
  b.disabled = true; st.textContent = "Preparando…";
  try {
    if (x === "share") {
      storeCamera(); store.saveNow();
      st.textContent = "Comprimiendo el proyecto…";
      const { url, models } = await share.makeLink(store.project);
      $("#xshare-out").hidden = false; $("#xshare-url").value = url; $("#xshare-url").select();
      const kb = Math.round(url.length / 1024);
      st.textContent = `Enlace listo (${kb} KB).` + (models ? ` Se quitaron ${models} modelo(s) .glb importado(s): pesan demasiado para un enlace.` : "") + (url.length > 60000 ? " Es largo: compártelo por correo o WhatsApp; algunos chats lo cortan." : "") + (share.shareBase() === share.PAGES_URL && !/github\.io$/.test(location.hostname) ? " Abre en la versión de GitHub Pages." : "");
    } else if (x === "share-copy") {
      const inp = $("#xshare-url"); inp.select();
      try { await navigator.clipboard.writeText(inp.value); st.textContent = "Enlace copiado."; }
      catch { document.execCommand?.("copy"); st.textContent = "Si no se copió, mantén presionado el enlace y elige Copiar."; }
    } else if (x === "page-png" || x === "page-pdf") {
      storeCamera();
      const pst = $("#xpstyle").value, dpi = +$("#xpdpi").value;
      st.textContent = "Dibujando la página…";
      const bleed = $("#xpbleed")?.checked ? 3 : 0;
      const { canvas } = await pageEd.exportCanvas({ dpi, bleed, style: pst === "blue" ? "clay" : pst, outline: $("#xpline").checked, blue: pst === "blue", onProgress: f => { st.textContent = `Dibujando la página… ${Math.round(f * 100)} %`; } });
      const pg = pageEd.page(), name = slug(store.project.name || "pagina") + "-pag" + (store.project.curPage + 1);
      if (x === "page-png") {
        const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
        st.textContent = await resultMsg(saveFile(name + ".png", blob));
      } else {
        const jsPDF = await loadJsPDF(), F = FORMATS[pg.format];
        const PW = F.w + bleed * 2, PH = F.h + bleed * 2;
        const doc = new jsPDF({ unit: "mm", format: [PW, PH], orientation: PW > PH ? "l" : "p" });
        doc.addImage(canvas.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, PW, PH);
        st.textContent = await resultMsg(saveFile(name + ".pdf", doc.output("blob")));
      }
    } else if (x === "video-stop") { videoStop = true; return;
    } else if (x === "video") {
      storeCamera(); store.commit();
      const P = store.project, to = +$("#xvto").value, list = P.vinetas.slice(P.cur, Math.max(P.cur, to) + 1);
      videoStop = false; $('[data-x="video-stop"]').hidden = false; b.disabled = true;
      try {
        const { blob, kind, size } = await withExportScene(() => makeVideo({ renderer, composer, vinetas: list, seconds: +$("#xvsec").value, fps: 24, format: $("#xvfmt").value, quality: $("#xvq").value,
          styleView: v => styleView(v, "actual", null), cancelled: () => videoStop,
          onProgress: f => { st.textContent = `Renderizando video… ${Math.round(f * 100)} %`; } }));
        st.textContent = await resultMsg(saveFile(`${slug(store.v.name)}-${size[0]}x${size[1]}.${kind}`, blob));
        if (kind === "webm") st.textContent += " Este navegador no codifica MP4; se guardó en WebM.";
      } catch (e) { console.error(e); st.textContent = "No se pudo hacer el video. Prueba en 720p o con menos segundos."; }
      $('[data-x="video-stop"]').hidden = true; b.disabled = false;
    } else if (x === "psd") {
      st.textContent = "Separando capas…";
      const blob = await exportPsd(+$("#xres").value);
      st.textContent = await resultMsg(saveFile(`${slug(store.v.name)}.psd`, blob));
    } else if (x === "glb" || x === "obj") {
      storeCamera();
      const { scene: sc, content: ct } = sceneFor(store.v);
      ct.updateMatrixWorld(true);
      let data;
      if (x === "glb") {
        const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
        data = new Blob([await new GLTFExporter().parseAsync(ct, { binary: true })], { type: "model/gltf-binary" });
      } else {
        const { OBJExporter } = await import("three/addons/exporters/OBJExporter.js");
        data = new Blob([new OBJExporter().parse(ct)], { type: "text/plain" });
      }
      disposeScene(sc);
      st.textContent = await resultMsg(saveFile(`${slug(store.v.name)}.${x}`, data));
    } else if (x === "png") {
      const res = +$("#xres").value, layer = $("#xlayer").value, clear = $("#xclear").checked;
      const view = layerView(layer, $("#xline").checked);
      const A = frameAspect(), w = A >= 1 ? res : Math.round(res * A), h = A >= 1 ? Math.round(res / A) : res;
      const { blob } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), view, w, h, { clearBg: clear }, [grid, ruler]));
      st.textContent = await resultMsg(saveFile(`${slug(store.v.name)}-${layer}.png`, blob));
    } else if (x === "sheet" || x === "sheet-png") {
      const canvas = await printSheet(+$("#xwidth").value, $("#xink").value);
      if (x === "sheet-png") {
        const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
        st.textContent = await resultMsg(saveFile(`${slug(store.v.name)}-hoja.png`, blob));
      } else {
        const jsPDF = await loadJsPDF();
        const doc = new jsPDF({ unit: "in", format: "letter" });
        doc.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 8.5, 11);
        st.textContent = await resultMsg(saveFile(`${slug(store.v.name)}-hoja.pdf`, doc.output("blob")));
      }
    } else if (x === "save-proj") {
      storeCamera();
      const { project: full, missing } = await inlineModels(store.project);
      st.textContent = await resultMsg(saveFile(`${slug(store.project.name || "proyecto")}.arnes.json`, JSON.stringify(full))) + (missing ? ` Faltaron ${missing} modelo(s) que no están en este dispositivo.` : "");
    } else if (x === "open-proj") { $("#xfile").click(); st.textContent = ""; }
  } catch (err) { console.error(err); st.textContent = "No se pudo completar. Intenta con una resolución menor."; }
  b.disabled = false;
});
$("#xfile").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const p = JSON.parse(await f.text());
    if (!p.vinetas?.length) throw new Error("formato");
    store.load(migrate(p)); await settleModels(); store.scheduleSave(); ui.sel = null; rebuildScene(); renderPanel();
    $("#xstatus").textContent = `Abierto: ${p.vinetas.length} viñeta${p.vinetas.length > 1 ? "s" : ""}.`;
  } catch { $("#xstatus").textContent = "Ese archivo no es un proyecto de Arnés."; }
  e.target.value = "";
});
async function resultMsg(p) { const r = await p; return r === "ok" ? "Listo." : r === "declined" ? "Descarga cancelada." : "Este visor no permite descargar archivos. Abre Arnés desde GitHub Pages."; }
const slug = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "arnes";
function layerView(layer, outline = store.v.view.outline) {
  const v = store.v.view;
  if (layer === "contorno") return { ...v, mode: "clay", outline: true, contourOnly: true };
  return styleView(v, layer, outline);
}
// PSD: arcilla de fondo, figuras sueltas, valores y contorno en capas separadas
async function exportPsd(res) {
  const A = frameAspect(), w = A >= 1 ? res : Math.round(res * A), h = A >= 1 ? Math.round(res / A) : res;
  const agPsd = await loadAgPsd();
  const v = store.v.view, cam = exportCamera();
  const figGroups = [...figs.keys()].map(id => world.get(id)).filter(Boolean);
  const propGroups = [...world.entries()].filter(([id]) => !figs.has(id)).map(([, g]) => g);
  const shot = async (view, opts, hide) => {
    const vis = hide.map(o => o.visible); hide.forEach(o => (o.visible = false));
    try { return (await withExportScene(() => renderToBlob(renderer, composer, scene, cam, view, w, h, opts, [grid, ruler]))).canvas; }
    finally { hide.forEach((o, i) => (o.visible = vis[i])); }
  };
  const base = await shot({ ...v, mode: "clay", outline: false }, {}, []);
  const stage = await shot({ ...v, mode: "clay", outline: false }, {}, figGroups);
  const people = await shot({ ...v, mode: "clay", outline: false }, { clearBg: true }, [...propGroups, floor]);
  const values = await shot({ ...v, mode: "values", outline: false }, {}, []);
  const line = await shot({ ...v, mode: "clay", outline: true, contourOnly: true }, { clearBg: true }, []);
  const psd = {
    width: w, height: h, canvas: base,
    children: [
      { name: "Escenario (arcilla)", canvas: stage },
      { name: "Figuras", canvas: people },
      { name: "Valores", canvas: values, opacity: 0.6, blendMode: "multiply", hidden: true },
      { name: "Contorno", canvas: line },
    ],
  };
  return new Blob([agPsd.writePsd(psd)], { type: "image/vnd.adobe.photoshop" });
}
let agPsdP = null;
function loadAgPsd() {
  if (window.agPsd) return Promise.resolve(window.agPsd);
  agPsdP ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/ag-psd@34.1.0/dist/bundle.js";
    s.onload = () => res(window.agPsd); s.onerror = rej; document.head.appendChild(s);
  });
  return agPsdP;
}
async function withExportScene(fn) {
  const vis = [...Object.values(handles), actionLine, comMarker].map(o => o.visible);
  const res = await fn();
  [...Object.values(handles), actionLine, comMarker].forEach((o, i) => (o.visible = vis[i]));
  markDirty(3);
  return res;
}
// Hoja carta a 300 ppp con la viñeta a escala en líneas azules (o gris tenue)
async function printSheet(widthCm, ink) {
  const DPI = 300, W = 2550, H = 3300, margin = 0.6 * DPI;
  const A = frameAspect();
  let pw = Math.round(widthCm / 2.54 * DPI), ph = Math.round(pw / A);
  const maxH = H - margin * 2 - 260;
  if (ph > maxH) { ph = maxH; pw = Math.round(ph * A); }
  composer.mat.uniforms.blueInk.value.set(ink === "gris" ? 0x8c8f93 : 0x5aa9e0);
  const { canvas: img } = await withExportScene(() => renderToBlob(renderer, composer, scene, exportCamera(), store.v.view, pw, ph, { blue: true }, [grid, ruler]));
  composer.mat.uniforms.blueInk.value.setRGB(0.25, 0.55, 0.85);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
  const x = (W - pw) / 2, y = margin + 120;
  g.drawImage(img, x, y);
  g.strokeStyle = ink === "gris" ? "#8c8f93" : "#5aa9e0"; g.lineWidth = 6; g.strokeRect(x, y, pw, ph);
  g.fillStyle = ink === "gris" ? "#8c8f93" : "#5aa9e0";
  g.font = "600 44px Figtree, sans-serif";
  g.fillText(`Arnés · ${store.v.name}`, margin, margin + 40);
  g.font = "400 34px Figtree, sans-serif";
  const cam = store.v.camera;
  g.fillText(`Viñeta de ${round(pw / DPI * 2.54, 1)} × ${round(ph / DPI * 2.54, 1)} cm · lente ${cam.mm} mm · ojo a ${Math.round(camera.position.y * 100)} cm`, margin, y + ph + 70);
  return c;
}
let jsPDFp = null;
function loadJsPDF() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  jsPDFp ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
    s.onload = () => res(window.jspdf.jsPDF); s.onerror = rej; document.head.appendChild(s);
  });
  return jsPDFp;
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.tm); toast.tm = setTimeout(() => (t.hidden = true), 3600);
}

// Acceso para pruebas desde la consola
$("#hud-frame").addEventListener("click", frameView);
window.__arnes = { frameView, pageEd, exportPsd, store, ui, select, setPose, figs, selectTab, applyShot, camera, controls, rebuildScene, renderPanel, markDirty, POSE_LIBRARY, addFigure, M, pinHere, setAnchor, groundFigure, migrate, renderer, composer, scene, renderToBlob, exportCamera, withExportScene, grid, ruler };

// ---------------------------------------------------------------- Arranque
$("#hint").textContent = coarse ? "Un dedo: girar · Dos dedos: acercar y desplazar · Toca para elegir" : "Arrastrar: girar · Clic derecho: desplazar · Rueda: acercar · F: encuadrar · Clic: elegir";
desktop.addEventListener("change", () => document.body.classList.remove("sheet-open"));
window.claude?.hot?.snapshot?.(() => ({ project: store.project, tab: ui.tab }));

async function start(hot = {}) {
  if (hot.project) { openProject(hot.project, hot.tab); return; }
  if (location.hash.startsWith("#ver=")) {
    try { const p = await share.decode(location.hash.slice(5)); openViewer(p); return; }
    catch { toast("Ese enlace está incompleto o dañado. Pide que te lo vuelvan a enviar."); }
  }
  let note = "", go = null;
  if (cloud.configured()) {
    try { const u = await cloud.consumeOAuth(); if (u) { mergeProfile(); if (u.recovery) go = "newpass"; else toast("Entraste a tu cuenta."); } }
    catch (e) { note = e.message; }
  }
  await store.list(); // migra el guardado de versiones anteriores
  // enlaces: #pub=<id> (galería), #u=<usuario> (perfil), #pieza=<…> (pieza sin cuenta)
  const hp = new URLSearchParams(location.hash.slice(1));
  if (!go && hp.get("pub")) go = { pub: hp.get("pub") };
  else if (!go && hp.get("u")) go = { user: hp.get("u") };
  else if (!go && hp.get("pieza")) {
    try { const item = await share.decodeItem(hp.get("pieza")); history.replaceState(null, "", location.pathname); await importItem({ ...item, id: null }, "use"); document.body.classList.add("ready"); return; }
    catch { note = "Ese enlace está incompleto o dañado. Pide que te lo vuelvan a enviar."; }
  }
  if (go && typeof go === "object") history.replaceState(null, "", location.pathname);
  home.show(note, go);
  document.body.classList.add("ready");
}
// Vista de solo lectura (enlace compartido): nada se guarda hasta que el visitante guarda una copia
function openViewer(p) {
  store.readOnly = true; document.body.classList.add("viewer");
  openProject(p, p.pages?.length ? "pagina" : "camara");
  $("#viewbar").hidden = false; $("#viewbar-t").textContent = `Solo lectura · ${p.name || "Proyecto compartido"}`;
}
function leaveViewer() {
  store.readOnly = false; document.body.classList.remove("viewer"); $("#viewbar").hidden = true;
  history.replaceState(null, "", location.pathname + location.search);
}
$("#view-copy").addEventListener("click", async () => {
  const p = store.project; p.id = uid("p"); p.name = (p.name || "Proyecto") + " (copia)";
  leaveViewer(); await store.saveNow(); toast("Copia guardada en tus proyectos. Ya puedes editarla.");
});
$("#view-exit").addEventListener("click", () => { leaveViewer(); store.project = null; home.show(); });
// Saca los .glb incrustados del proyecto (deshacer y la nube ya no cargan megas)
async function settleModels() {
  try { if (await externalizeModels(store.project)) store.touch(); } catch {}
}
function openProject(project, tab = "escena") {
  if (!project?.vinetas?.length) project = buildExample();
  store.load(migrate(project)); settleModels();
  ui.sel = null; ui.joint = null;
  ui.tab = tab;
  for (const t of tabs) t.setAttribute("aria-selected", String(t.dataset.tab === ui.tab));
  pageEd.show(ui.tab === "pagina"); document.body.classList.toggle("page-mode", ui.tab === "pagina");
  $("#undo").disabled = $("#redo").disabled = true;
  rebuildScene(); resize(); renderPanel(); store.saveNow();
  document.body.classList.add("ready");
}
function blankProject() {
  const v = newVineta("Viñeta 1"); const p = presetDay(); v.lights = p.lights; v.view.background = p.background;
  return { version: 2, name: "Proyecto nuevo", cur: 0, vinetas: [v] };
}
const home = createHome({
  store,
  onOpen: p => { if (p) openProject(p); else if (store.project) markDirty(3); },
  makeExample: () => buildExample(),
  makeBlank: blankProject,
  onLogin: () => mergeProfile(),
  importItem: (pub, mode) => importItem(pub, mode),
});
mergeProfile();
window.__arnes.home = home;
$("#pchip").addEventListener("click", async () => { if (store.project) { storeCamera(); clearTimeout(store.saveTimer); await store.saveNow(); } home.show(); });
await document.fonts?.ready;
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});

// Sin conexión (solo fuera de claude.ai, donde los service workers están permitidos)
if ("serviceWorker" in navigator && !window.claude && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
