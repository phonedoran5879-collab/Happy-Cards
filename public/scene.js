// 3D 배틀 필드 — 복셀 방 + 홀로 카드 셰이더 + 블룸/먼지/빛줄기 후처리
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { state as CS, renderCard, cardKey, getMask, palCanvas } from './cards.js';
import { sfx } from './sound.js';

let R, scene, cam, composer, bloom, mode = 'menu', me = 0;
export let quality = localStorage.getItem('hc_q') || 'high';
const tweens = [], particles = [], flickers = [], sways = [];
const cardMeshes = new Map();
const shaderMats = new Set();
const levers = [], slotHits = [];
const lampMats = { 1: [], [-1]: [] }, lampLights = {};
const labels = {}, stacks = {};
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
let mouse = { x: 0, y: 0 }, hovered = null, sun;
const handlers = { pick: null, context: null, hover: null };
let targets = new Set(), selectedIid = null;
let camT = 0, camBlend = 0, zoom = 1, dust;
const GAME_CAM = new THREE.Vector3(0, 7.9, 7.0);

/* ---------------- 픽셀 텍스처 ---------------- */
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hex2(h, amt) { const n = parseInt(h.slice(1), 16); const f = v => Math.max(0, Math.min(255, Math.round(v * (1 + amt)))); return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`; }
function ptex(draw, seed = 1, repeat = null, size = 16) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, rnd(seed), size);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
const px = (g, x, y, c) => { g.fillStyle = c; g.fillRect(x, y, 1, 1); };
const noiseT = (base, v, seed, rep) => ptex((g, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(g, x, y, hex2(base, (r() - 0.5) * v)); }, seed, rep);
const woolT = (base, seed) => ptex((g, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { let a = (r() - 0.5) * 0.12; if ((x + y * 3) % 7 === 0) a -= 0.1; if ((x * 5 + y) % 11 === 0) a += 0.08; px(g, x, y, hex2(base, a)); } }, seed);
const planksT = (base, seed, rep) => ptex((g, r) => {
  for (let row = 0; row < 4; row++) {
    const tone = (r() - 0.5) * 0.14, seam = Math.floor(r() * 16);
    for (let y = row * 4; y < row * 4 + 4; y++) for (let x = 0; x < 16; x++) {
      let a = tone + (r() - 0.5) * 0.08 + (y % 4 === 0 ? 0.08 : 0);
      if (y % 4 === 3) a -= 0.34;
      if (x === seam || x === (seam + 8) % 16) a -= 0.24;
      if (r() < 0.04) a -= 0.15;
      px(g, x, y, hex2(base, a));
    }
  }
}, seed, rep);
const logT = (base, seed) => ptex((g, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { let a = (r() - 0.5) * 0.15; if (x % 4 === 0 || (x + y * 7) % 13 === 0) a -= 0.3; px(g, x, y, hex2(base, a)); } }, seed);
const parquetT = rep => ptex((g, r) => {
  for (let q = 0; q < 4; q++) {
    const ox = (q % 2) * 8, oy = Math.floor(q / 2) * 8, horiz = (q === 0 || q === 3);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const k = horiz ? y : x; let a = (r() - 0.5) * 0.1;
      if (k % 2 === 1) a -= 0.12; if (k === 7) a -= 0.3; if (k === 0) a += 0.08;
      px(g, ox + x, oy + y, hex2('#c9a646', a));
    }
  }
}, 7, rep);
const lampT = on => ptex((g, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const edge = x % 5 === 0 || y % 5 === 0;
    if (on && !edge && ((x % 5 === 2 && y % 5 === 2) || r() < 0.1)) { px(g, x, y, '#fffbe0'); continue; }
    px(g, x, y, hex2(on ? (edge ? '#a8742e' : '#f7c56f') : (edge ? '#3a2412' : '#6e4020'), (r() - 0.5) * 0.18));
  }
}, on ? 11 : 12);
const frameInT = () => ptex((g, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(g, x, y, hex2('#6e4a2c', (r() - 0.5) * 0.22 + ((x * 3 + y) % 5 === 0 ? -0.1 : 0))); }, 21);
const cobbleT = () => ptex((g, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const cell = (Math.floor((x + (Math.floor(y / 4) % 2) * 2) / 4) * 7 + Math.floor(y / 4) * 13) % 5;
    let a = (r() - 0.5) * 0.22 + cell * 0.05; if ((x + (Math.floor(y / 4) % 2) * 2) % 4 === 0 || y % 4 === 0) a -= 0.38;
    px(g, x, y, hex2('#7c7c7c', a));
  }
}, 31);
const stoneBrickT = () => ptex((g, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const off = Math.floor(y / 8) % 2 ? 8 : 0; let a = (r() - 0.5) * 0.15;
    if (y % 8 === 7 || (x + off) % 16 === 0 || (x + off) % 16 === 15) a -= 0.35; if (y % 8 === 0) a += 0.1;
    px(g, x, y, hex2('#7a7a7e', a));
  }
}, 32);
const chestT = (top) => ptex((g, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let c = hex2('#a8692a', (r() - 0.5) * 0.14 - (y % 4 === 3 ? 0.16 : 0));
    if (x === 0 || x === 15 || y === 0 || y === 15) c = hex2('#5a3510', (r() - 0.5) * 0.1);
    if (!top && (y === 5 || y === 6)) c = hex2('#3b230c', (r() - 0.5) * 0.1);
    px(g, x, y, c);
  }
}, top ? 41 : 42);

function bannerTex(text, col, emblem) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, col); gr.addColorStop(1, hex2(col, -0.35));
  g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.fillRect(Math.random() * 256, Math.random() * 512, 4, 4); }
  g.strokeStyle = '#e8b54a'; g.lineWidth = 8; g.strokeRect(14, 14, 228, 484);
  g.fillStyle = '#e8b54a'; for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(i * 32, 512); g.lineTo(i * 32 + 16, 480); g.lineTo(i * 32 + 32, 512); g.fill(); }
  g.font = '120px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(emblem, 128, 150);
  g.font = 'bold 50px Galmuri11, Pretendard, sans-serif'; g.fillStyle = '#ffe7a8'; g.shadowColor = '#000'; g.shadowBlur = 8;
  [...text].forEach((ch, i) => g.fillText(ch, 128, 280 + i * 54));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function backTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 358;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 170, 10, 128, 179, 220); gr.addColorStop(0, '#5a3290'); gr.addColorStop(1, '#140a22');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 358);
  g.strokeStyle = '#d9b04f'; g.lineWidth = 12; g.strokeRect(6, 6, 244, 346);
  g.strokeStyle = 'rgba(217,176,79,.5)'; g.lineWidth = 2; g.strokeRect(20, 20, 216, 318);
  g.save(); g.translate(128, 179);
  for (let i = 0; i < 36; i++) { g.rotate(Math.PI / 18); g.fillStyle = i % 2 ? 'rgba(217,176,79,.08)' : 'rgba(217,176,79,.16)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(-10, -200); g.lineTo(10, -200); g.fill(); }
  g.restore();
  g.fillStyle = '#f2c15a'; g.font = 'bold 44px Galmuri11, sans-serif'; g.textAlign = 'center'; g.shadowColor = '#f2c15a'; g.shadowBlur = 16;
  g.fillText('HAPPY', 128, 170); g.fillText('CARD', 128, 220);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/* ---------------- 텍스트 스프라이트 ---------------- */
function textSprite(text, { size = 0.5, color = '#fff', stroke = '#000', font = 'Galmuri11', w = 512 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = 128;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
  const sp = new THREE.Sprite(mat); sp.scale.set(size * (w / 128), size, 1); sp.renderOrder = 10;
  sp.userData.set = (txt, col = color) => {
    const g = c.getContext('2d'); g.clearRect(0, 0, w, 128);
    g.font = `bold 72px ${font}, Pretendard, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 14; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(txt, w / 2, 66);
    const gr = g.createLinearGradient(0, 30, 0, 100); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, col); gr.addColorStop(1, col);
    g.fillStyle = gr; g.fillText(txt, w / 2, 66);
    t.needsUpdate = true;
  };
  sp.userData.set(text);
  return sp;
}

/* ---------------- 카드 셰이더 ---------------- */
const VS = `varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const FS = `uniform sampler2D map,m0,m1,p0,p1; uniform float i0,i1,time,hl,tgt,sel,fade,ghost;
varying vec2 vUv; varying vec3 vW;
vec3 scr(vec3 a,vec3 b){ return 1.-(1.-a)*(1.-b); }
void main(){
  vec4 b=texture2D(map,vUv); if(b.a<.02) discard;
  vec3 V=normalize(cameraPosition-vW);
  float t=vUv.x*.7+vUv.y*.9+V.x*1.7+V.z*1.2+time*.035;
  vec3 c=b.rgb*1.06;
  float a0=texture2D(m0,vUv).a*i0; vec3 h0=texture2D(p0,vec2(fract(t),.5)).rgb; c=mix(c,scr(c,h0),a0*.8);
  float a1=texture2D(m1,vUv).a*i1; vec3 h1=texture2D(p1,vec2(fract(t*1.31+.37),.5)).rgb; c=mix(c,scr(c,h1),a1*.8);
  vec2 gp=vec2(.5+V.x*.9,.5-V.z*.6+.2);
  float gl=pow(max(0.,1.-length(vUv-gp)*1.4),3.);
  c+=gl*(.06+.35*(i0+i1));
  float sweep=smoothstep(.06,0.,abs(fract(time*.18+vUv.x*.4-vUv.y*.6)-.5))*.25*(i0+i1);
  c+=sweep;
  c+=hl*vec3(.10,.09,.05);
  c=mix(c,c*.55+vec3(.7,.12,.05),tgt*(.28+.18*sin(time*7.)));
  c+=sel*vec3(.14,.11,.0)*(.6+.4*sin(time*5.));
  float al=b.a*fade*(1.-ghost*(.45+.1*sin(time*3.+vUv.y*20.)));
  gl_FragColor=vec4(c,al);
  #include <colorspace_fragment>
}`;
let blankMask, palTexCache = {}, backT, glowT, maskTexCache = new Map();
const palTex = n => palTexCache[n] || (palTexCache[n] = (() => { const t = new THREE.CanvasTexture(palCanvas(n)); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t; })());
function maskTex(l) {
  const k = `${l.pattern}|${l.area}|${l.custom || ''}`;
  if (!maskTexCache.has(k)) maskTexCache.set(k, getMask(l).then(c => new THREE.CanvasTexture(c)));
  return maskTexCache.get(k);
}
const CARD_W = 0.66, CARD_H = 0.924;
const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H).rotateX(-Math.PI / 2);
const glowGeo = new THREE.PlaneGeometry(CARD_W + 0.22, CARD_H + 0.22).rotateX(-Math.PI / 2);
const bodyGeo = new THREE.BoxGeometry(CARD_W * 0.985, 0.018, CARD_H * 0.985);
let bodyMats;

function makeCardMesh(card) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: backT }, m0: { value: blankMask }, m1: { value: blankMask }, p0: { value: palTex('rainbow') }, p1: { value: palTex('gold') },
      i0: { value: 0 }, i1: { value: 0 }, time: { value: 0 }, hl: { value: 0 }, tgt: { value: 0 }, sel: { value: 0 }, fade: { value: 1 }, ghost: { value: 0 } },
    vertexShader: VS, fragmentShader: FS, transparent: true,
  });
  shaderMats.add(mat);
  const m = new THREE.Mesh(cardGeo, mat); m.renderOrder = 2;
  const body = new THREE.Mesh(bodyGeo, bodyMats); body.position.y = -0.011; body.castShadow = true; m.add(body);
  const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ map: glowT, color: 0xffd34d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  glow.position.y = -0.025; m.add(glow); m.userData.glow = glow; m.userData.body = body;
  setHolo(m, card); scene.add(m);
  return m;
}
function setHolo(m, card) {
  const u = m.material.uniforms, hs = (card && card.holo) || [];
  ['0', '1'].forEach((s, i) => {
    const l = hs[i]; if (!l) { u['i' + s].value = 0; return; }
    u['i' + s].value = l.intensity; u['p' + s].value = palTex(l.palette);
    maskTex(l).then(t => { u['m' + s].value = t; });
  });
}
function disposeCard(m) { scene.remove(m); shaderMats.delete(m.material); m.material.dispose(); m.userData.glow.material.dispose(); }

/* ---------------- 장면 구성 ---------------- */
const geoCache = {};
const boxGeo = (w, h, d) => geoCache[`${w}|${h}|${d}`] || (geoCache[`${w}|${h}|${d}`] = new THREE.BoxGeometry(w, h, d));
const planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const M = {};
function mat(map, extra = {}) { return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 1.2, roughness: 0.88, metalness: 0, ...extra }); }
function box(x, y, z, w, h, d, material, cast = true, parent = scene) {
  const m = new THREE.Mesh(boxGeo(w, h, d), material); m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m;
}
function tile(x, z, material, y = 0.002) { const m = new THREE.Mesh(planeGeo, material); m.position.set(x, y, z); m.receiveShadow = true; scene.add(m); return m; }

function buildMaterials() {
  M.parquet = mat(parquetT([26, 30]));
  M.white = mat(noiseT('#d4d9da', 0.06, 2));
  M.black = mat(noiseT('#0d0e12', 0.18, 3), { roughness: 0.6 });
  M.orange = mat(woolT('#e06d18', 4), { roughness: 1 });
  M.crimson = mat(planksT('#7b2d40', 5));
  M.darkoak = mat(planksT('#3f2a19', 6));
  M.log = mat(logT('#2b1c10', 61));
  M.stone = mat(noiseT('#808080', 0.2, 8));
  M.brick = mat(stoneBrickT());
  M.cobble = mat(cobbleT());
  M.lampOff = mat(lampT(false));
  const on = lampT(true);
  M.lampOn = mat(on, { emissive: new THREE.Color('#ffb24a'), emissiveMap: on, emissiveIntensity: 1.1 });
  M.frameIn = mat(frameInT());
  M.frameRim = mat(noiseT('#b38b57', 0.25, 22));
  M.chestTop = mat(chestT(true)); M.chestSide = mat(chestT(false));
  M.iron = new THREE.MeshStandardMaterial({ color: '#3a3a44', roughness: 0.35, metalness: 0.85 });
  M.gold = new THREE.MeshStandardMaterial({ color: '#e8b54a', roughness: 0.3, metalness: 1 });
  M.flame = new THREE.MeshStandardMaterial({ color: '#ffcf7a', emissive: '#ff9a2a', emissiveIntensity: 4, toneMapped: true });
  M.stick = mat(noiseT('#7a5530', 0.2, 9));
  M.button = mat(noiseT('#8f8f8f', 0.14, 10));
  M.hopper = mat(noiseT('#3c3c42', 0.25, 13), { metalness: 0.4, roughness: 0.5 });
  M.glass = new THREE.MeshStandardMaterial({ color: '#9fd8ff', emissive: '#6ab8ff', emissiveIntensity: 1.2, transparent: true, opacity: 0.85 });
  const edge = new THREE.MeshStandardMaterial({ color: '#e6d3a0', roughness: 0.5, metalness: 0.5 });
  bodyMats = [edge, edge, new THREE.MeshBasicMaterial({ color: '#000' }), new THREE.MeshStandardMaterial({ map: backT, roughness: 0.6 }), edge, edge];
}

function buildRoom() {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(26, 30).rotateX(-Math.PI / 2), M.parquet);
  floor.receiveShadow = true; scene.add(floor);
  const wallH = 6;
  for (const sx of [-1, 1]) box(sx * 13, wallH / 2, 0, 1, wallH, 30, M.darkoak, false);
  for (const sz of [-1, 1]) box(0, wallH / 2, sz * 15, 26, wallH, 1, M.darkoak, false);
  // 하단 돌 벽돌 띠
  for (const sx of [-1, 1]) box(sx * 12.45, 0.6, 0, 0.1, 1.2, 29, M.brick, false);
  for (const sz of [-1, 1]) box(0, 0.6, sz * 14.45, 25, 1.2, 0.1, M.brick, false);
  // 기둥
  for (const sx of [-1, 1]) for (const sz of [-10, -5, 0, 5, 10]) box(sx * 12.3, wallH / 2, sz, 0.9, wallH, 0.9, M.log, false);
  // 창문 + 빛줄기
  const beamMat = new THREE.MeshBasicMaterial({ color: '#ffe2a8', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) for (const sz of [-7.5, 2.5]) {
    const z = sz * sx;
    box(sx * 12.48, 3.6, z, 0.06, 2, 1.6, M.glass, false);
    box(sx * 12.45, 3.6, z, 0.12, 0.12, 1.7, M.darkoak, false); box(sx * 12.45, 3.6, z, 0.12, 2.1, 0.12, M.darkoak, false);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 2.2, 7, 4, 1, true), beamMat);
    beam.position.set(sx * 9.8, 2.4, z); beam.rotation.z = sx * 0.95; beam.rotation.y = Math.PI / 4; scene.add(beam);
  }
  // 벽 횃불
  for (const sx of [-1, 1]) for (const sz of [-10, 0, 10]) wallTorch(sx * 11.8, 2.8, sz + 2.5, sx);
}
function wallTorch(x, y, z, sx) {
  const g = new THREE.Group(); g.position.set(x, y, z); scene.add(g);
  const st = box(0, 0, 0, 0.1, 0.6, 0.1, M.stick, false, g); st.rotation.z = sx * 0.35;
  const fl = new THREE.Mesh(boxGeo(0.14, 0.18, 0.14), M.flame); fl.position.set(-sx * 0.1, 0.33, 0); g.add(fl);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: '#ffb35c', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  sp.scale.setScalar(1.1); sp.position.copy(fl.position); g.add(sp);
  const l = new THREE.PointLight('#ff9d4a', 6, 8, 1.8); l.position.set(-sx * 0.3, 0.4, 0); g.add(l);
  flickers.push({ l, base: 6, sp, ph: Math.random() * 10 });
}

const HALF = ['cWBBHBBWc', 'cWKMMMDWc', 'cWGLLLGWc', 'cWrrrrrWc', 'cWWWWWWWc', 'ccooooocc', 'coooooooc', 'coooooooc', 'ccccccccc'];
export const slotPos = (kind, sgn, i) => kind === 'm' ? new THREE.Vector3(sgn * (i - 1), 0.085, sgn * 1) : new THREE.Vector3(sgn * (i === 0 ? -2 : 2), 0.085, sgn * 2);
const gravePos = sgn => new THREE.Vector3(sgn * -2, 0.02, sgn * 1);
const deckPos = sgn => new THREE.Vector3(sgn * 2, 0.02, sgn * 1);

function itemFrame(x, z) {
  box(x, 0.02, z, 0.94, 0.04, 0.94, M.frameIn, false);
  const r = 0.07, h = 0.075, L = 0.98;
  box(x, h / 2, z - L / 2 + r / 2, L, h, r, M.frameRim); box(x, h / 2, z + L / 2 - r / 2, L, h, r, M.frameRim);
  box(x - L / 2 + r / 2, h / 2, z, r, h, L, M.frameRim); box(x + L / 2 - r / 2, h / 2, z, r, h, L, M.frameRim);
}
function buildBoard() {
  for (const sgn of [1, -1]) {
    HALF.forEach((row, zi) => {
      if (zi === 0 && sgn === -1) return;
      [...row].forEach((ch, xi) => {
        const x = (xi - 4) * sgn, z = zi * sgn;
        const T = { c: M.crimson, W: M.white, B: M.white, H: M.white, K: M.black, D: M.black, M: M.white, G: M.white, L: M.lampOff, r: M.crimson, o: M.orange }[ch];
        const t = tile(x, z, T);
        if (ch === 'L') lampMats[sgn].push(t);
        if (ch === 'B') { box(x, 0.06, z, 0.38, 0.12, 0.26, M.button); }
        if (ch === 'H') {
          box(x, 0.12, z, 0.5, 0.24, 0.5, M.hopper); box(x, 0.38, z, 0.96, 0.3, 0.96, M.hopper);
          box(x, 0.535, z, 0.76, 0.02, 0.76, M.black, false);
        }
        if (ch === 'K' || ch === 'D') { const g2 = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ map: glowT, color: ch === 'K' ? '#7a5cff' : '#ffcf6a', transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false })); g2.position.set(x, 0.01, z); g2.scale.setScalar(1.3); scene.add(g2); }
        if (ch === 'M' || ch === 'G') {
          itemFrame(x, z);
          const kind = ch === 'M' ? 'm' : 'g', slot = kind === 'm' ? (x * sgn + 1) : (x * sgn < 0 ? 0 : 1);
          const hit = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ visible: false }));
          hit.position.set(x, 0.08, z); hit.userData = { slotHit: true, sgn, kind, slot }; scene.add(hit); slotHits.push(hit);
        }
      });
    });
    for (const [k, pos] of [['grave', gravePos(sgn)], ['deck', deckPos(sgn)]]) {
      const side = new THREE.MeshStandardMaterial({ color: '#e7dcc4', roughness: 0.7 });
      const st = new THREE.Mesh(boxGeo(CARD_W, 1, CARD_H), [side, side, new THREE.MeshStandardMaterial({ map: backT, roughness: 0.5 }), M.black, side, side]);
      st.position.copy(pos); st.scale.y = 0.001; st.visible = false; st.castShadow = true; scene.add(st);
      stacks[`${sgn}|${k}`] = st;
      const lb = textSprite(k === 'grave' ? '묘지' : '덱', { size: 0.2, color: k === 'grave' ? '#c9b6ff' : '#ffe08a' });
      lb.position.set(pos.x, 0.55, pos.z); scene.add(lb); labels[`${sgn}|${k}`] = lb;
    }
    const L = new THREE.PointLight('#ffb24a', 0, 5, 2); L.position.set(0, 0.6, sgn * 2); scene.add(L); lampLights[sgn] = L;
  }
}

function lantern(x, y, z) {
  const g = new THREE.Group(); g.position.set(x, y, z); scene.add(g);
  box(0, 0.46, 0, 0.05, 0.12, 0.05, M.iron, false, g);
  box(0, 0.37, 0, 0.26, 0.06, 0.26, M.iron, true, g);
  box(0, 0.02, 0, 0.36, 0.06, 0.36, M.iron, true, g);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(a * 0.15, 0.2, b * 0.15, 0.05, 0.32, 0.05, M.iron, false, g);
  const fl = new THREE.Mesh(boxGeo(0.22, 0.24, 0.22), M.flame); fl.position.y = 0.18; g.add(fl);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: '#ffb35c', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  sp.scale.setScalar(1.6); sp.position.y = 0.2; g.add(sp);
  const l = new THREE.PointLight('#ffb35c', 10, 10, 1.6); l.position.y = 0.25; g.add(l);
  flickers.push({ l, base: 10, sp, ph: Math.random() * 10 });
}
function lanternPost(x, z) {
  box(x, 0.65, z, 0.5, 1.3, 0.5, M.cobble);
  box(x, 1.34, z, 0.56, 0.08, 0.56, M.brick);
  lantern(x, 1.38, z);
}
// 상자: 걸쇠(흰 버튼)는 게임 카메라에서 가장 많이 보이는 한 면에만
function chest(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const mk = (bz) => {
    const b = new THREE.Mesh(boxGeo(0.9, 0.86, 0.94), [M.chestSide, M.chestSide, M.chestTop, M.chestTop, M.chestSide, M.chestSide]);
    b.position.set(0, 0.43, bz); b.castShadow = b.receiveShadow = true; g.add(b);
  };
  mk(-0.47); mk(0.47);
  const c = new THREE.Vector3(x, 0.43, z), toCam = GAME_CAM.clone().sub(c).normalize();
  const faces = [
    { n: new THREE.Vector3(1, 0, 0), area: 1.88, p: [0.46, 0.5, 0] },
    { n: new THREE.Vector3(-1, 0, 0), area: 1.88, p: [-0.46, 0.5, 0] },
    { n: new THREE.Vector3(0, 0, 1), area: 0.9, p: [0, 0.5, 0.95] },
    { n: new THREE.Vector3(0, 0, -1), area: 0.9, p: [0, 0.5, -0.95] },
  ];
  const best = faces.reduce((a, f) => (f.n.dot(toCam) * f.area > a.n.dot(toCam) * a.area ? f : a));
  const latch = new THREE.Mesh(boxGeo(best.n.x ? 0.06 : 0.14, 0.22, best.n.x ? 0.14 : 0.06), new THREE.MeshStandardMaterial({ color: '#e9e9e9', roughness: 0.3, metalness: 0.7 }));
  latch.position.set(...best.p); latch.castShadow = true; g.add(latch);
}
function banner(x, z, rotY, text, col, emblem) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
  box(0, 1.8, 0, 0.14, 3.6, 0.14, M.stick, true, g);
  box(0, 3.45, 0.1, 1.2, 0.1, 0.1, M.stick, false, g);
  box(-0.62, 3.45, 0.1, 0.12, 0.16, 0.16, M.gold, false, g); box(0.62, 3.45, 0.1, 0.12, 0.16, 0.16, M.gold, false, g);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 2.1, 1, 8), new THREE.MeshStandardMaterial({ map: bannerTex(text, col, emblem), side: THREE.DoubleSide, roughness: 1 }));
  cloth.geometry.translate(0, -1.05, 0);
  cloth.position.set(0, 3.4, 0.14); cloth.castShadow = true; g.add(cloth);
  sways.push({ o: cloth, ph: Math.random() * 6 });
}
function lever(sgn, kind, z) {
  const x = sgn * 4.7, zz = sgn * z;
  box(x, 0.35, zz, 0.9, 0.7, 0.9, M.brick);
  box(x, 0.73, zz, 0.45, 0.08, 0.6, M.cobble);
  const pivot = new THREE.Group(); pivot.position.set(x, 0.78, zz); scene.add(pivot);
  const stick = new THREE.Mesh(boxGeo(0.1, 0.62, 0.1), M.stick); stick.position.y = 0.3; stick.castShadow = true; pivot.add(stick);
  const knob = new THREE.Mesh(boxGeo(0.17, 0.17, 0.17), new THREE.MeshStandardMaterial({ color: kind === 'm' ? '#e0402b' : '#2a9fe0', emissive: kind === 'm' ? '#601005' : '#053a60', emissiveIntensity: 1.4, roughness: 0.3 }));
  knob.position.y = 0.62; pivot.add(knob);
  pivot.rotation.x = -0.6 * sgn;
  const hit = new THREE.Mesh(boxGeo(1, 1.6, 1), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(x, 0.8, zz); hit.userData = { leverHit: true, sgn, kind }; scene.add(hit);
  const lb = textSprite(kind === 'm' ? '몬스터 레버' : '마법 레버', { size: 0.2, color: kind === 'm' ? '#ff9a8a' : '#8ad6ff' });
  lb.position.set(x, 1.75, zz); scene.add(lb);
  levers.push({ sgn, kind, pivot, hit, base: -0.6 * sgn });
}
function buildDecor() {
  for (const sgn of [1, -1]) {
    lanternPost(sgn * 3.9, sgn * 2.2); lanternPost(-sgn * 3.9, sgn * 2.2);
    lever(sgn, 'm', 3.0); lever(sgn, 'g', 4.4);
    chest(-sgn * 6.2, sgn * 1.2); chest(-sgn * 6.2, sgn * 3.4);
    const ry = sgn > 0 ? Math.PI / 2 : -Math.PI / 2;
    banner(-sgn * 7.6, sgn * 0.6, ry, '해피카드', '#7a1f35', '🃏');
    banner(-sgn * 7.6, sgn * 2.4, ry, '대전', '#1f6a6a', '⚔');
    banner(-sgn * 7.6, sgn * 4.2, ry, '묘지반환구', '#7a1f35', '🍋');
    lantern(sgn * 6.5, 0, sgn * 6.5);
    // 책장 느낌의 통
    for (const k of [0, 1]) { const b = box(sgn * 6.4, 0.45, -sgn * (6 + k * 1.1), 0.9, 0.9, 0.9, M.darkoak); b.rotation.y = 0.1 * k; }
  }
  for (const sx of [-1, 1]) for (let z = -8; z <= 8; z++) box(sx * 5, -0.03, z, 1, 0.08, 1, M.crimson, false);
  // 떠다니는 먼지
  const n = quality === 'low' ? 150 : 450, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = (Math.random() - 0.5) * 22; arr[i * 3 + 1] = Math.random() * 5.5; arr[i * 3 + 2] = (Math.random() - 0.5) * 26; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  dust = new THREE.Points(dg, new THREE.PointsMaterial({ map: glowT, color: '#ffd9a0', size: 0.07, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(dust);
}

/* ---------------- 초기화 / 루프 ---------------- */
export function setQuality(q) { quality = q; localStorage.setItem('hc_q', q); applyQuality(); }
function applyQuality() {
  if (!R) return;
  R.setPixelRatio(quality === 'high' ? Math.min(window.devicePixelRatio, 2) : quality === 'mid' ? Math.min(window.devicePixelRatio, 1.25) : 1);
  R.shadowMap.enabled = quality !== 'low';
  if (sun) { sun.castShadow = quality !== 'low'; sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  scene && scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => m.needsUpdate = true); } });
  onResize();
}
export function init(canvas) {
  R = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.15;
  R.shadowMap.type = THREE.PCFSoftShadowMap;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0906'); scene.fog = new THREE.FogExp2('#120b07', 0.028);
  cam = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
  blankMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); blankMask.needsUpdate = true;
  backT = backTex(); glowT = glowTex();
  buildMaterials();
  scene.add(new THREE.HemisphereLight('#ffe7c2', '#2a1a10', 1.0));
  scene.add(new THREE.AmbientLight('#3a2a20', 0.6));
  sun = new THREE.DirectionalLight('#ffe2b0', 1.7);
  sun.position.set(5, 12, 7); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 14, bottom: -14, near: 1, far: 40 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; scene.add(sun);
  const rim = new THREE.DirectionalLight('#7aa8ff', 0.35); rim.position.set(-6, 6, -8); scene.add(rim);
  buildRoom(); buildBoard(); buildDecor();

  composer = new EffectComposer(R);
  composer.addPass(new RenderPass(scene, cam));
  bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.42, 0.45, 0.88);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  window.addEventListener('resize', onResize);
  applyQuality();
  setupInput(canvas);
  R.setAnimationLoop(loop);
}
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  R.setSize(w, h); cam.aspect = w / h;
  cam.fov = cam.aspect < 0.8 ? 72 : cam.aspect < 1.2 ? 60 : 48;
  cam.updateProjectionMatrix();
  if (composer) { composer.setPixelRatio(R.getPixelRatio()); composer.setSize(w, h); }
  if (bloom) bloom.resolution.set(w / 2, h / 2);
}
export function setMode(m) { mode = m; }

const easeOut = k => 1 - Math.pow(1 - k, 3), easeIn = k => k * k * k;
const easeIO = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
function tween(dur, fn, ease = easeOut, done) { tweens.push({ t0: performance.now(), dur, fn, ease, done }); }

const tmpV = new THREE.Vector3();
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i], k = Math.min(1, (now - tw.t0) / tw.dur);
    tw.fn(tw.ease(k));
    if (k >= 1) { tweens.splice(i, 1); tw.done && tw.done(); }
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.life -= dt;
    const pos = p.pts.geometry.attributes.position;
    for (let j = 0; j < p.vel.length; j++) {
      p.vel[j].y -= (p.grav ?? 4) * dt; p.vel[j].multiplyScalar(0.985);
      pos.setXYZ(j, pos.getX(j) + p.vel[j].x * dt, Math.max(0.02, pos.getY(j) + p.vel[j].y * dt), pos.getZ(j) + p.vel[j].z * dt);
    }
    pos.needsUpdate = true; p.pts.material.opacity = Math.max(0, p.life / p.max);
    if (p.life <= 0) { scene.remove(p.pts); p.pts.geometry.dispose(); p.pts.material.dispose(); particles.splice(i, 1); }
  }
  for (const f of flickers) { const k = 0.85 + 0.1 * Math.sin(t * 9 + f.ph) + 0.07 * Math.sin(t * 23 + f.ph * 2); f.l.intensity = f.base * k; f.sp.scale.setScalar(1.3 * k + 0.2); }
  for (const s of sways) s.o.rotation.x = Math.sin(t * 0.9 + s.ph) * 0.05;
  if (dust) { dust.rotation.y = t * 0.01; dust.position.y = Math.sin(t * 0.2) * 0.2; }
  for (const m of shaderMats) m.uniforms.time.value = t;
  for (const [iid, m] of cardMeshes) {
    const u = m.material.uniforms, hv = hovered === m && !m.userData.busy;
    u.hl.value += ((hv ? 1 : 0) - u.hl.value) * 0.25;
    u.tgt.value = targets.has(iid) ? 1 : 0;
    u.sel.value = selectedIid === iid ? 1 : 0;
    const gl = m.userData.glow.material;
    gl.opacity = selectedIid === iid ? 0.8 + 0.2 * Math.sin(t * 5) : targets.has(iid) ? 0.6 + 0.35 * Math.sin(t * 7) : 0;
    gl.color.set(targets.has(iid) ? '#ff4a3a' : '#ffd34d');
    const by = m.userData.base ? m.userData.base.y : 0.085;
    if (!m.userData.busy) m.position.y += ((hv ? by + 0.3 : by) - m.position.y) * 0.2;
    if (!m.userData.dying) m.scale.setScalar(m.scale.x + ((hv ? 1.35 : 1) - m.scale.x) * 0.2);
  }
  camBlend += ((mode === 'game' ? 1 : 0) - camBlend) * 0.04;
  camT += dt * 0.07;
  const orbit = new THREE.Vector3(Math.sin(camT) * 11, 7.2 + Math.sin(camT * 1.7) * 0.6, Math.cos(camT) * 11);
  const asp = cam.aspect, gh = asp < 0.8 ? 11.5 : GAME_CAM.y, gz = asp < 0.8 ? 7.6 : GAME_CAM.z;
  const game = new THREE.Vector3(mouse.x * 0.45, gh * zoom, gz * zoom + mouse.y * 0.25);
  cam.position.copy(orbit.lerp(game, camBlend));
  tmpV.set(0, 0, camBlend * 0.9); cam.lookAt(tmpV);
  if (quality === 'low') R.render(scene, cam); else composer.render();
}

/* ---------------- 입력 ---------------- */
function pickAt(cx, cy) {
  ndc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, cam);
  const objs = [...cardMeshes.values()].filter(m => !m.userData.dying).concat(levers.map(l => l.hit), slotHits);
  const hit = raycaster.intersectObjects(objs, false)[0];
  if (!hit) return null;
  const o = hit.object, d = o.userData;
  if (d.leverHit) return { lever: d.kind, side: d.sgn === 1 ? me : 1 - me, obj: o };
  if (d.slotHit) {
    const side = d.sgn === 1 ? me : 1 - me;
    for (const m of cardMeshes.values()) if (m.userData.side === side && m.userData.kind === d.kind && m.userData.slot === d.slot && !m.userData.dying) return { ...m.userData, obj: m };
    return { empty: true, kind: d.kind, slot: d.slot, side };
  }
  return { ...d, obj: o };
}
function setupInput(canvas) {
  let down = null, lp = null;
  canvas.addEventListener('pointermove', e => {
    mouse.x = (e.clientX / window.innerWidth - 0.5) * 2; mouse.y = (e.clientY / window.innerHeight - 0.5) * 2;
    if (mode !== 'game') { hovered = null; return; }
    const h = pickAt(e.clientX, e.clientY);
    const nh = h && h.obj && cardMeshes.get(h.iid) === h.obj ? h.obj : null;
    if (nh !== hovered) { hovered = nh; handlers.hover && handlers.hover(nh ? { ...nh.userData } : null); }
    canvas.style.cursor = h && (h.iid || h.lever) ? 'pointer' : 'default';
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) clearTimeout(lp);
  });
  canvas.addEventListener('pointerleave', () => { if (hovered) { hovered = null; handlers.hover && handlers.hover(null); } });
  canvas.addEventListener('pointerdown', e => {
    down = { x: e.clientX, y: e.clientY };
    if (e.pointerType !== 'mouse') lp = setTimeout(() => { const h = pickAt(e.clientX, e.clientY); if (h && h.iid && handlers.context) { handlers.context(h); down = null; } }, 520);
  });
  canvas.addEventListener('pointerup', e => {
    clearTimeout(lp);
    if (!down || e.button !== 0) { down = null; return; }
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
    if (moved > 8 || mode !== 'game') return;
    handlers.pick && handlers.pick(pickAt(e.clientX, e.clientY));
  });
  canvas.addEventListener('contextmenu', e => {
    e.preventDefault(); if (mode !== 'game') return;
    const h = pickAt(e.clientX, e.clientY); if (h && h.iid && handlers.context) handlers.context(h);
  });
  canvas.addEventListener('wheel', e => { if (mode === 'game') zoom = Math.max(0.7, Math.min(1.35, zoom + e.deltaY * 0.0008)); }, { passive: true });
}
export const onPick = f => { handlers.pick = f; };
export const onContext = f => { handlers.context = f; };
export const onHover = f => { handlers.hover = f; };
export function setTargets(iids) { targets = new Set(iids || []); }
export function setSelected(iid) { selectedIid = iid || null; }

/* ---------------- 보드 동기화 ---------------- */
function placeCard(inst, kind, side, slot, quiet) {
  const card = CS.CARDS.get(inst.cardId) || { id: inst.cardId, name: '삭제된 카드', type: kind === 'm' ? 'monster' : 'magic', rarity: 'N', emoji: '❔', bg: '#444444', hp: inst.hp || 1, atk: 0, traits: [] };
  const sgn = side === me ? 1 : -1, pos = slotPos(kind, sgn, slot);
  let m = cardMeshes.get(inst.iid);
  if (!m) {
    m = makeCardMesh(card); cardMeshes.set(inst.iid, m);
    m.userData.base = pos.clone(); m.userData.busy = true;
    m.position.set(pos.x, pos.y + 2, pos.z); m.rotation.y = (Math.random() - 0.5) * 0.8;
    const r0 = m.rotation.y;
    tween(420, k => { m.position.y = pos.y + 2 * (1 - k); m.rotation.y = r0 * (1 - k); }, easeIn, () => {
      m.userData.busy = false; if (!quiet) { sfx('place'); dust1(pos); ring(pos, card.rarity); }
    });
  } else if (!m.userData.base || m.userData.base.distanceTo(pos) > 0.01) {
    const from = m.position.clone(); m.userData.base = pos.clone(); m.userData.busy = true;
    tween(350, k => { m.position.lerpVectors(from, pos, k); m.position.y += Math.sin(k * Math.PI) * 0.4; }, easeIO, () => { m.userData.busy = false; });
  }
  Object.assign(m.userData, { kind, side, slot, iid: inst.iid, cardId: inst.cardId });
  m.material.uniforms.ghost.value = inst.st && inst.st.stealth ? 1 : 0;
  const key = cardKey(card, kind === 'm' ? inst : null);
  if (m.userData.key !== key) {
    m.userData.key = key;
    renderCard(card, kind === 'm' ? inst : null).then(cv => {
      if (m.userData.key !== key) return;
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = R.capabilities.getMaxAnisotropy();
      t.minFilter = THREE.LinearMipmapLinearFilter;
      const old = m.material.uniforms.map.value; m.material.uniforms.map.value = t;
      if (old && old !== backT) old.dispose();
    });
  }
}
function setStack(sgn, k, n) {
  const st = stacks[`${sgn}|${k}`]; if (!st) return;
  const h = Math.min(0.5, n * 0.018);
  st.visible = n > 0; st.scale.y = Math.max(0.001, h); st.position.y = h / 2 + 0.01;
  labels[`${sgn}|${k}`].userData.set(`${k === 'grave' ? '묘지' : '덱'} ${n}`);
  labels[`${sgn}|${k}`].position.y = h + 0.35;
}
export function sync(v, meIdx) {
  me = meIdx;
  const seen = new Set();
  (v.sides || []).forEach((sd, s) => {
    const sgn = s === me ? 1 : -1;
    sd.field.m.forEach((inst, i) => { if (inst) { seen.add(inst.iid); placeCard(inst, 'm', s, i, v.quiet); } });
    sd.field.g.forEach((inst, i) => { if (inst) { seen.add(inst.iid); placeCard(inst, 'g', s, i, v.quiet); } });
    setStack(sgn, 'grave', sd.grave.length); setStack(sgn, 'deck', sd.deckM + sd.deckG);
  });
  if (!(v.sides || []).length) for (const sgn of [1, -1]) { setStack(sgn, 'grave', 0); setStack(sgn, 'deck', 0); }
  for (const [iid, m] of cardMeshes) if (!seen.has(iid)) {
    cardMeshes.delete(iid); m.userData.dying = true;
    tween(300, k => { m.material.uniforms.fade.value = 1 - k; m.position.y += 0.01; }, easeOut, () => disposeCard(m));
  }
}
export function clearBoard() { sync({ sides: [] }, me); targets.clear(); selectedIid = null; }
export function setLamps(active) {
  for (const sgn of [1, -1]) {
    const on = active === sgn;
    lampMats[sgn].forEach(t => { t.material = on ? M.lampOn : M.lampOff; });
    lampLights[sgn].intensity = on ? 4 : 0;
  }
}
export function demo() {
  const all = [...CS.CARDS.values()];
  const mons = all.filter(c => c.type === 'monster').sort(() => Math.random() - 0.5);
  const mags = all.filter(c => c.type === 'magic').sort(() => Math.random() - 0.5);
  const mk = (c, i) => (c ? { iid: 'demo' + c.id + i, cardId: c.id, hp: c.hp, maxHp: c.hp, effAtk: c.atk, shield: 0 } : null);
  const gk = (c, i) => (c ? { iid: 'demoG' + c.id + i, cardId: c.id } : null);
  sync({ quiet: true, sides: [
    { field: { m: [0, 1, 2].map(i => mk(mons[i], i)), g: [0, 1].map(i => gk(mags[i], i)) }, grave: [1, 1, 1], deckM: 8, deckG: 6 },
    { field: { m: [3, 4, 5].map(i => mk(mons[i], i)), g: [2, 3].map(i => gk(mags[i], i)) }, grave: [1, 1], deckM: 9, deckG: 7 },
  ] }, 0);
  setLamps(1);
}

/* ---------------- 연출 ---------------- */
function burst(pos, color, n = 26, spread = 2.2, size = 0.09, grav = 4) {
  const geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3), vel = [];
  for (let i = 0; i < n; i++) {
    arr[i * 3] = pos.x; arr[i * 3 + 1] = pos.y + 0.12; arr[i * 3 + 2] = pos.z;
    vel.push(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * spread * 1.1 + 0.6, (Math.random() - 0.5) * spread));
  }
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: glowT, color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  scene.add(pts); particles.push({ pts, vel, life: 1, max: 1, grav });
}
const dust1 = pos => burst(pos, '#d8cbb0', 22, 1.5, 0.07);
function ring(pos, rarity) {
  const col = { N: '#d0d6e0', R: '#5cb2ff', SR: '#c77dff', UR: '#ffd75e', LR: '#ff6fa5' }[rarity] || '#fff';
  const r = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  r.position.set(pos.x, 0.1, pos.z); scene.add(r);
  tween(700, k => { r.scale.setScalar(1 + k * 2.4); r.material.opacity = 1 - k; }, easeOut, () => { scene.remove(r); r.material.dispose(); r.geometry.dispose(); });
  if (rarity === 'UR' || rarity === 'LR' || rarity === 'SR') burst(pos, col, 40, 2.4, 0.1, 1.5);
}
function floatText(pos, text, color, big) {
  const s0 = big ? 0.42 : 0.32;
  const sp = textSprite(text, { size: s0, color, stroke: '#1a0a05' });
  sp.position.set(pos.x, pos.y + 0.5, pos.z); scene.add(sp);
  const y0 = sp.position.y;
  tween(1050, k => {
    sp.position.y = y0 + k * 0.85; sp.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    const s = k < 0.12 ? 0.6 + 0.6 * (k / 0.12) : k < 0.2 ? 1.2 - (k - 0.12) * 2.5 : 1;
    sp.scale.set(s0 * 4 * s, s0 * s, 1);
  }, k => k, () => { scene.remove(sp); sp.material.map.dispose(); sp.material.dispose(); });
}
function shake(m) {
  if (!m) return; const b = m.userData.base ? m.userData.base.clone() : m.position.clone(); m.userData.busy = true;
  tween(320, k => { m.position.x = b.x + Math.sin(k * 40) * 0.07 * (1 - k); m.position.z = b.z + Math.cos(k * 33) * 0.035 * (1 - k); m.position.y = b.y; }, k => k, () => { m.position.copy(b); m.userData.busy = false; });
}
export function pullLever(sgn, kind) {
  const l = levers.find(x => x.sgn === sgn && x.kind === kind); if (!l) return;
  tween(160, k => { l.pivot.rotation.x = l.base * (1 - 2 * k); }, easeOut, () => tween(260, k => { l.pivot.rotation.x = -l.base + 2 * l.base * k; }, easeIO));
  const back = new THREE.Mesh(cardGeo, new THREE.MeshBasicMaterial({ map: backT, transparent: true, side: THREE.DoubleSide }));
  const from = l.pivot.position.clone().add(new THREE.Vector3(0, 0.6, 0)), to = new THREE.Vector3(sgn * 1.5, 1.4, sgn * 3.2);
  back.position.copy(from); scene.add(back);
  burst(from, kind === 'm' ? '#ff7a5a' : '#5ac8ff', 16, 1.2, 0.08);
  tween(600, k => { back.position.lerpVectors(from, to, k); back.position.y += Math.sin(k * Math.PI) * 0.8; back.rotation.z = k * Math.PI * 2; back.material.opacity = k > 0.8 ? (1 - k) / 0.2 : 1; }, easeOut,
    () => { scene.remove(back); back.material.dispose(); });
}
const ST_FX = { poison: ['☠ 독', '#7dff6a'], burn: ['🔥 화상', '#ff9a4a'], stun: ['❄ 빙결', '#9fe6ff'], silence: ['🔇 봉인', '#c9a8ff'], vuln: ['🎯 표식', '#ff7a7a'], taunt: ['📣 도발', '#ffd34d'], stealth: ['👁 은신', '#cccccc'], cleanse: ['✨ 정화', '#ffffff'] };
const FX_DUR = { attack: 480, dmg: 340, miss: 340, block: 200, death: 620, ability: 520, magic: 650, heal: 260, revive: 650, shield: 250, atk: 230, return: 380, draw: 220, destroy: 450, pull: 120, fail: 280, status: 280, crit: 150, immune: 220, endure: 450 };
export function playFx(list, meIdx) {
  me = meIdx;
  if (!list || !list.length) return Promise.resolve();
  let t = 0;
  for (const f of list) { setTimeout(() => runFx(f), t); t += FX_DUR[f.t] || 0; }
  return new Promise(r => setTimeout(r, t + 60));
}
function runFx(f) {
  const m = f.iid ? cardMeshes.get(f.iid) : null;
  const pos = m ? (m.userData.base || m.position) : null;
  switch (f.t) {
    case 'pull': pullLever(f.side === me ? 1 : -1, f.kind); sfx('lever'); break;
    case 'attack': {
      const tm = cardMeshes.get(f.tiid); if (!m || !tm) break;
      const a = m.userData.base.clone(), b = tm.userData.base.clone(); m.userData.busy = true; const r0 = m.rotation.y;
      tween(240, k => { m.position.lerpVectors(a, b, k * 0.72); m.position.y = a.y + Math.sin(k * Math.PI) * 0.55 + k * 0.15; m.rotation.y = r0 + Math.sin(k * Math.PI) * 0.25; }, easeIn,
        () => { sfx('hit'); burst(b, '#fff0c0', 14, 1.8, 0.12); tween(240, k => { m.position.lerpVectors(b, a, 0.28 + k * 0.72); m.position.y = a.y + (1 - k) * 0.15; m.rotation.y = r0; }, easeOut, () => { m.position.copy(a); m.userData.busy = false; }); });
      break;
    }
    case 'dmg':
      if (!pos) break;
      floatText(pos, `-${f.v}`, f.magic ? '#c08bff' : f.status === 'poison' ? '#7dff6a' : f.status === 'burn' ? '#ff9a4a' : f.thorns || f.counter ? '#9aff7a' : '#ff5a4a', f.v >= 4);
      shake(m); burst(pos, f.magic ? '#b07bff' : f.status === 'poison' ? '#6aff5a' : '#ff4a3a', 24);
      if (f.magic || f.thorns || f.status) sfx('hit');
      break;
    case 'crit': if (pos) floatText({ x: pos.x, y: pos.y + 0.35, z: pos.z }, '치명타!', '#ffe14a', true); break;
    case 'miss':
      if (!pos) break; floatText(pos, 'MISS!', '#ffffff'); sfx('miss');
      { const b = pos.clone(); m.userData.busy = true; tween(340, k => { m.position.x = b.x + Math.sin(k * Math.PI) * 0.35; }, easeOut, () => { m.position.copy(b); m.userData.busy = false; }); }
      break;
    case 'fail': if (pos) floatText(pos, '실패', '#cccccc'); break;
    case 'immune': if (pos) { floatText(pos, '면역!', '#ffffff'); burst(pos, '#ffffff', 14, 1); } break;
    case 'endure': if (pos) { floatText(pos, '버티기!', '#ffd34d', true); burst(pos, '#ffd34d', 30, 2); sfx('revive'); } break;
    case 'block': if (pos) { floatText(pos, `🛡-${f.v}`, '#8fd0ff'); burst(pos, '#7fc8ff', 12); } break;
    case 'heal': if (pos && f.v > 0) { floatText(pos, `+${f.v}`, '#6aff8a'); burst(pos, '#6aff8a', 18, 1.2, 0.09, -1); sfx('heal'); } break;
    case 'shield': if (pos) { floatText(pos, `🛡+${f.v}`, '#8fd0ff'); burst(pos, '#7fc8ff', 18, 1.2); sfx('heal'); } break;
    case 'atk': if (pos) { if (f.label) floatText(pos, f.label, '#6aff8a'); else if (f.v) { floatText(pos, `ATK${f.v > 0 ? '+' : ''}${f.v}`, f.v > 0 ? '#ffb24a' : '#9a9aff'); burst(pos, f.v > 0 ? '#ffb24a' : '#7a7aff', 14, 1.2); } } break;
    case 'status': if (pos) { const [tx, c] = ST_FX[f.s] || ['?', '#fff']; floatText(pos, tx + (f.v > 1 && f.s !== 'stun' ? ' ' + f.v : ''), c); burst(pos, c, 20, 1.4); sfx(f.s === 'cleanse' ? 'heal' : 'magic'); } break;
    case 'revive': if (pos) { floatText(pos, '부활!', '#ffe27a', true); burst(pos, '#ffe27a', 60, 2.6, 0.12, 1); sfx('revive'); } break;
    case 'ability': if (pos) {
      floatText(pos, f.name, '#ffcf6b', true); burst(pos, '#c98bff', 34, 1.8, 0.1, 1); sfx('ability');
      m.userData.busy = true; const b = pos.clone();
      tween(450, k => { m.position.y = b.y + Math.sin(k * Math.PI) * 0.4; m.rotation.y = Math.sin(k * Math.PI * 2) * 0.15; }, easeIO, () => { m.position.copy(b); m.rotation.y = 0; m.userData.busy = false; });
    } break;
    case 'magic': case 'destroy': {
      if (!m) break;
      cardMeshes.delete(f.iid); m.userData.dying = true;
      const b = m.position.clone();
      if (f.t === 'magic') { floatText(b, f.name, '#7ff0d8', true); sfx('magic'); } else { floatText(b, f.stolen ? '강탈!' : '파괴!', '#ff7a6a', true); sfx('death'); }
      tween(600, k => { m.position.y = b.y + k * 1.2; m.rotation.y = k * Math.PI * 3; m.material.uniforms.fade.value = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4; }, easeOut,
        () => { burst(m.position, f.t === 'magic' ? '#7ff0d8' : '#ff7a6a', 50, 2.6, 0.1); disposeCard(m); });
      break;
    }
    case 'death': {
      if (!m) break;
      cardMeshes.delete(f.iid); m.userData.dying = true;
      const sgn = f.side === me ? 1 : -1, from = m.position.clone(), to = gravePos(sgn).add(new THREE.Vector3(0, 0.1, 0));
      burst(from, '#888888', 34, 2); sfx('death');
      tween(560, k => {
        m.position.lerpVectors(from, to, k); m.position.y += Math.sin(k * Math.PI) * 0.9;
        m.rotation.y = k * Math.PI * 2; m.scale.setScalar(1 - k * 0.45);
        m.material.uniforms.fade.value = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      }, easeIO, () => { burst(to, '#7a5cff', 24, 1.2, 0.1, 1); disposeCard(m); });
      break;
    }
    case 'return': { const p = gravePos(f.side === me ? 1 : -1); floatText(p, `↩ ${f.name}`, '#ffe27a', true); burst(p, '#ffe27a', 40, 2, 0.1, 1); sfx('revive'); break; }
    case 'draw': { const p = deckPos(f.side === me ? 1 : -1); floatText(p, '+1 장', '#ffe08a'); sfx('flip'); break; }
  }
}
export function screenOf(iid) {
  const m = cardMeshes.get(iid); if (!m) return null;
  const v = (m.userData.base || m.position).clone().project(cam);
  return { x: (v.x + 1) / 2 * window.innerWidth, y: (1 - v.y) / 2 * window.innerHeight };
}
