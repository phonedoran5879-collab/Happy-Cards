// 3D 배틀 필드 — 고급 카드 테이블 (래커 원목 · 벨벳 플레이매트 · 금 테두리 · 크리스탈 소환 오브)
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { bake } from './bake.js';
import { state as CS, renderCard, cardKey, getMask, palCanvas, drawBack } from './cards.js';
import { sfx } from './sound.js';

let R, scene, cam, composer, bloom, mode = 'menu', me = 0;
// 폰·태블릿은 처음엔 '보통'으로 (나중에 자동 조절이 올려줌)
const isTouch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 1;
export let quality = localStorage.getItem('hc_q') || (isTouch ? 'mid' : 'high');
let gtao = null, shadowDirty = true;
const tweens = [], particles = [], flickers = [], sways = [];
const cardMeshes = new Map();
const shaderMats = new Set();
const levers = [], slotHits = [], pileHits = [];
const turnStrips = { 1: [], [-1]: [] }, lampLights = {};
const labels = {}, stacks = {};
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
let mouse = { x: 0, y: 0 }, hovered = null, sun;
const handlers = { pick: null, context: null, hover: null };
let targets = new Set(), selectedIid = null;
let camT = 0, camBlend = 0, zoom = 1, dust, emblem, grade, camShake = 0, flash = 0, shaft, motes, sweep;
let hitstopUntil = 0, fovKick = 0, aberr = 0, impactLight, slashT, flashCol = new THREE.Color(1, 0.9, 0.8);
const camPunch = new THREE.Vector3();
const GAME_CAM = new THREE.Vector3(0, 6.3, 5.4);
const FLOOR_Y = -2.8;
const UI_FONT = 'Pretendard, "Apple SD Gothic Neo", sans-serif';

/* ---------------- 부드러운 캔버스 텍스처 ---------------- */
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function canvasTex(w, h, draw, { srgb = true, repeat = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
// 원목 결
function woodTex(base, dark, seed, w = 1024, h = 1024) {
  return canvasTex(w, h, (g) => {
    const r = rnd(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const y0 = r() * h, amp = 4 + r() * 14, f = 0.002 + r() * 0.006, ph = r() * 6;
      g.strokeStyle = `rgba(${dark},${0.05 + r() * 0.12})`; g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath(); for (let x = 0; x <= w; x += 8) g.lineTo(x, y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.7) * amp * 0.25); g.stroke();
    }
    for (let i = 0; i < 6; i++) { // 옹이
      const x = r() * w, y = r() * h, rx = 10 + r() * 24;
      for (let k = 0; k < 6; k++) { g.strokeStyle = `rgba(${dark},.12)`; g.beginPath(); g.ellipse(x, y, rx + k * 6, (rx + k * 6) * 0.35, 0, 0, 6.283); g.stroke(); }
    }
    const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, 'rgba(255,255,255,.04)'); v.addColorStop(1, 'rgba(0,0,0,.08)'); g.fillStyle = v; g.fillRect(0, 0, w, h);
  });
}
function floorTex() {
  return canvasTex(2048, 2048, (g, w, h) => {
    const r = rnd(77);
    g.fillStyle = '#1a1412'; g.fillRect(0, 0, w, h);
    // 대리석 결
    for (let i = 0; i < 90; i++) {
      let x = r() * w, y = r() * h; g.strokeStyle = `rgba(${r() < 0.5 ? '210,180,140' : '255,255,255'},${0.02 + r() * 0.05})`; g.lineWidth = 0.5 + r() * 2.5;
      g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 30; k++) { x += (r() - 0.4) * 60; y += (r() - 0.5) * 60; g.lineTo(x, y); } g.stroke();
    }
    // 원형 문양
    g.translate(w / 2, h / 2);
    for (let k = 0; k < 4; k++) { g.strokeStyle = `rgba(217,164,65,${0.25 - k * 0.04})`; g.lineWidth = k ? 3 : 8; g.beginPath(); g.arc(0, 0, 640 + k * 70, 0, 6.283); g.stroke(); }
    for (let i = 0; i < 48; i++) { g.rotate(6.283 / 48); g.fillStyle = 'rgba(217,164,65,.12)'; g.beginPath(); g.moveTo(0, -660); g.lineTo(14, -830); g.lineTo(-14, -830); g.fill(); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const vg = g.createRadialGradient(w / 2, h / 2, 200, w / 2, h / 2, w * 0.7); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.85)');
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
  });
}
// 플레이매트 (벨벳 + 인쇄된 구역)
const MAT_W = 9.2, MAT_D = 11.4, MS = 240; // 1유닛 = 200px
// 판 배치 — 3D 슬롯·트레이·매트 인쇄가 모두 이 값 하나를 씀 (칸 크기 0.92×1.2, 서로 안 겹치게)
const LAY = { ROW_M: 1.18, ROW_G: 2.55, COL: 1.06, SIDE_X: 2.25 };
let TEAM = false;   // 2:2 팀전 배치 (한 진영에 몬스터 6 · 마법 4)
const TM_X = [-3.4, -2.42, -1.44, 1.44, 2.42, 3.4], TG_X = [-2.42, -1.44, 1.44, 2.42];
const ZONES_T = [
  ...TM_X.map((x, i) => [x, LAY.ROW_M, 'm', i === 1 || i === 4 ? '몬스터' : '']),
  ...TG_X.map((x, i) => [x, LAY.ROW_G, 'g', i === 0 || i === 2 ? '마법' : '']),
  [-4.38, LAY.ROW_M, 'pile', '묘지'], [4.38, LAY.ROW_M, 'pile', '덱'],
];
const zones = () => (TEAM ? ZONES_T : ZONES);
const ZONES = [ // [x, z, 종류, 라벨] (내 쪽 기준, 상대는 부호 반대)
  [-LAY.COL, LAY.ROW_M, 'm', ''], [0, LAY.ROW_M, 'm', '몬스터'], [LAY.COL, LAY.ROW_M, 'm', ''],
  [-LAY.SIDE_X, LAY.ROW_G, 'g', '마법'], [LAY.SIDE_X, LAY.ROW_G, 'g', '마법'],
  [-LAY.SIDE_X, LAY.ROW_M, 'pile', '묘지'], [LAY.SIDE_X, LAY.ROW_M, 'pile', '덱'],
];
let matCols = null, lastCols = null;
function matTex(cols) {
  return canvasTex(MAT_W * MS, MAT_D * MS, (g, w, h) => {
    const P = (x, z) => [(x + MAT_W / 2) * MS, (z + MAT_D / 2) * MS];
    // 바탕: 내 쪽은 청록 벨벳, 상대 쪽은 와인 벨벳
    const bg = g.createLinearGradient(0, 0, 0, h);
    const C = cols || { op: ['#5a1834', '#3a1430'], me: ['#10303e', '#14485a'] };
    bg.addColorStop(0, C.op[0]); bg.addColorStop(0.46, C.op[1]); bg.addColorStop(0.54, C.me[1]); bg.addColorStop(1, C.me[0]);
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // 벨벳 미세 결
    const r = rnd(9), id = g.getImageData(0, 0, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(id, 0, 0);
    // 은은한 중앙 광택
    for (const zc of [-2.4, 2.4]) { const [cx, cy] = P(0, zc); const gl = g.createRadialGradient(cx, cy, 20, cx, cy, 900); gl.addColorStop(0, 'rgba(255,255,255,.07)'); gl.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gl; g.fillRect(0, 0, w, h); }
    // 다이아 문양 (아주 옅게)
    g.strokeStyle = 'rgba(255,220,160,.035)'; g.lineWidth = 2;
    for (let x = -h; x < w + h; x += 90) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.stroke(); g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.stroke(); }
    const gold = (a = 1) => `rgba(232,186,90,${a})`;
    // 가장자리 이중 테두리
    g.strokeStyle = gold(0.55); g.lineWidth = 6; rr(g, 40, 40, w - 80, h - 80, 60); g.stroke();
    g.strokeStyle = gold(0.25); g.lineWidth = 2; rr(g, 64, 64, w - 128, h - 128, 44); g.stroke();
    // 중앙선 + 문장
    const [, cy] = P(0, 0);
    const lg = g.createLinearGradient(0, 0, w, 0); lg.addColorStop(0, gold(0)); lg.addColorStop(0.2, gold(0.7)); lg.addColorStop(0.8, gold(0.7)); lg.addColorStop(1, gold(0));
    g.fillStyle = lg; g.fillRect(60, cy - 3, w - 120, 6);
    g.fillStyle = gold(0.35); g.fillRect(60, cy - 16, w - 120, 2); g.fillRect(60, cy + 14, w - 120, 2);
    // 구역 그리기
    const zone = (x, z, label, kind) => {
      const [cx, cz] = P(x, z), zw = 0.92 * MS, zh = 1.2 * MS;
      g.save();
      const zg = g.createLinearGradient(0, cz - zh / 2, 0, cz + zh / 2); zg.addColorStop(0, 'rgba(0,0,0,.42)'); zg.addColorStop(1, 'rgba(0,0,0,.25)');
      rr(g, cx - zw / 2, cz - zh / 2, zw, zh, 22); g.fillStyle = zg; g.fill();
      g.setLineDash(kind === 'pile' ? [14, 10] : []); g.strokeStyle = gold(kind === 'pile' ? 0.45 : 0.3); g.lineWidth = 3; g.stroke(); g.setLineDash([]);
      g.font = `800 26px ${UI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = gold(0.55);
      g.fillText(label, cx, cz + zh / 2 + 26);
      if (kind === 'pile') { g.font = `64px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`; g.globalAlpha = 0.22; g.fillText(label === '묘지' ? '⚰️' : '🂠', cx, cz); g.globalAlpha = 1; }
      g.restore();
    };
    for (const sgn of [1, -1]) {
      for (const [x, z, kind, label] of zones()) zone(sgn * x, sgn * z, label, kind);
      // 진영 문구
      const [tx, ty] = P(-sgn * 1.2, sgn * 3.85);
      g.font = `900 46px ${UI_FONT}`; g.textAlign = 'center'; g.fillStyle = gold(0.16);
      g.fillText(sgn === 1 ? 'MY FIELD' : 'RIVAL FIELD', tx, ty);
      // 모서리 장식
      for (const sx of [-1, 1]) {
        const [ox, oy] = P(sx * 4.1, sgn * 5.2);
        g.strokeStyle = gold(0.4); g.lineWidth = 3;
        g.beginPath(); g.arc(ox, oy, 46, 0, 6.283); g.stroke();
        g.beginPath(); g.arc(ox, oy, 26, 0, 6.283); g.stroke();
      }
    }
  });
}
// 플레이매트 엠보싱(돋을새김)용 높이맵: 테두리·구역선이 살짝 솟아 보이게
function matBump() {
  return canvasTex(MAT_W * MS / 2, MAT_D * MS / 2, (g, w, h) => {
    const S = MS / 2, P = (x, z) => [(x + MAT_W / 2) * S, (z + MAT_D / 2) * S];
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    const r = rnd(31), id = g.getImageData(0, 0, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 40; d[i] = d[i + 1] = d[i + 2] = 128 + n; }
    g.putImageData(id, 0, 0);
    g.filter = 'blur(1.5px)';
    g.strokeStyle = '#ffffff'; g.lineWidth = 5; rr(g, 20, 20, w - 40, h - 40, 30); g.stroke();
    g.lineWidth = 2; rr(g, 32, 32, w - 64, h - 64, 22); g.stroke();
    for (const sgn of [1, -1]) {
      for (const [x, z] of zones()) { const [cx, cz] = P(sgn * x, sgn * z); g.strokeStyle = '#d8d8d8'; g.lineWidth = 3; rr(g, cx - 0.46 * S, cz - 0.6 * S, 0.92 * S, 1.2 * S, 11); g.stroke(); g.fillStyle = 'rgba(0,0,0,.25)'; g.fill(); }
    }
    const [, cy] = P(0, 0); g.fillStyle = '#ffffff'; g.fillRect(30, cy - 2, w - 60, 4);
    g.filter = 'none';
  }, { srgb: false });
}
// 금속용 미세 헤어라인 거칠기 맵
function brushedTex() {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rnd(41); g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const y = r() * h; g.strokeStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.04 + r() * 0.08})`; g.lineWidth = 0.5 + r(); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + (r() - 0.5) * 6); g.stroke(); }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(0,0,0,${0.08 + r() * 0.1})`; g.beginPath(); g.arc(r() * w, r() * h, 1 + r() * 4, 0, 6.283); g.fill(); }
  }, { srgb: false, repeat: [3, 3] });
}
// 카드 아래 부드러운 접지 그림자
function blobTex() {
  return canvasTex(128, 160, (g, w, h) => {
    g.filter = 'blur(12px)'; g.fillStyle = 'rgba(0,0,0,.85)'; rr(g, 22, 24, w - 44, h - 48, 10); g.fill(); g.filter = 'none';
  }, { srgb: false });
}
function bannerTex(text, col, emblemTxt) {
  return canvasTex(512, 1024, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, col); gr.addColorStop(1, '#0a0508');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e8ba5a'; g.lineWidth = 10; rr(g, 26, 26, w - 52, h - 120, 30); g.stroke();
    g.lineWidth = 3; rr(g, 46, 46, w - 92, h - 160, 22); g.stroke();
    g.font = '200px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(emblemTxt, w / 2, 300);
    g.font = `900 64px ${UI_FONT}`; g.fillStyle = '#ffe7b0'; g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 12;
    [...text].forEach((ch, i) => g.fillText(ch, w / 2, 520 + i * 72));
  });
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
  g.fillStyle = '#f2c15a'; g.font = `900 44px ${UI_FONT}`; g.textAlign = 'center'; g.shadowColor = '#f2c15a'; g.shadowBlur = 16;
  g.fillText('HAPPY', 128, 170); g.fillText('CARD', 128, 220);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
function emblemTex() {
  return canvasTex(512, 512, (g, w) => {
    g.translate(w / 2, w / 2);
    const gr = g.createRadialGradient(-60, -60, 10, 0, 0, 250); gr.addColorStop(0, '#fff3c4'); gr.addColorStop(0.5, '#e8b54a'); gr.addColorStop(1, '#8a5a12');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 240, 0, 6.283); g.fill();
    g.strokeStyle = '#5a3a08'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 200, 0, 6.283); g.stroke();
    g.font = `900 46px ${UI_FONT}`; g.fillStyle = '#5a3a08'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const txt = '★ HAPPY CARD ★ HAPPY CARD ';
    [...txt].forEach((ch, i) => { g.save(); g.rotate(i / txt.length * 6.283); g.fillText(ch, 0, -218 + 0); g.restore(); });
    g.font = '170px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; g.fillText('🃏', 0, 10);
  });
}

/* ---------------- 텍스트 스프라이트 ---------------- */
function textSprite(text, { size = 0.5, color = '#fff', stroke = '#000', font = UI_FONT, w = 512 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = 128;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
  const sp = new THREE.Sprite(mat); sp.scale.set(size * (w / 128), size, 1); sp.renderOrder = 10;
  sp.userData.set = (txt, col = color) => {
    const g = c.getContext('2d'); g.clearRect(0, 0, w, 128);
    g.font = `900 70px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 12; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(txt, w / 2, 66);
    const gr = g.createLinearGradient(0, 30, 0, 100); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, col); gr.addColorStop(1, col);
    g.fillStyle = gr; g.fillText(txt, w / 2, 66);
    t.needsUpdate = true;
  };
  sp.userData.set(text);
  return sp;
}

/* ---------------- 카드 셰이더 ---------------- */
const VS = `varying vec2 vUv; varying vec3 vW; varying vec3 vN; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*vec3(0.,1.,0.)); gl_Position=projectionMatrix*viewMatrix*w; }`;
const FS = `uniform sampler2D map,m0,m1,p0,p1; uniform float i0,i1,time,hl,tgt,sel,fade,ghost,burn,rim; uniform vec3 burnCol,rimCol,lPos;
varying vec2 vUv; varying vec3 vW; varying vec3 vN;
vec3 scr(vec3 a,vec3 b){ return 1.-(1.-a)*(1.-b); }
float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float v=0.,a=.5; for(int i=0;i<4;i++){ v+=vn(p)*a; p*=2.1; a*=.5; } return v; }
void main(){
  vec4 b=texture2D(map,vUv); if(b.a<.02) discard;
  float nz=fbm(vUv*vec2(5.,7.));
  if(burn>0. && nz<burn*1.15-.1) discard;
  vec3 V=normalize(cameraPosition-vW);
  float t=vUv.x*.7+vUv.y*.9+V.x*1.7+V.z*1.2+time*.035;
  vec3 c=b.rgb*1.1;
  // 실물 카드: 스포트라이트 확산광 + 코팅 반사 하이라이트 + 종이 결
  vec3 N=normalize(vN), L=normalize(lPos-vW), Hh=normalize(L+V);
  float paper=vn(vUv*vec2(190.,266.))-.5, paper2=vn(vUv*vec2(520.,730.))-.5;
  float diff=.78+.32*max(dot(N,L),0.);
  c*=diff*(1.+paper*.05+paper2*.03);
  // 종이 결로 미세하게 흔들린 법선 → 코팅 반사가 실물처럼 자글자글
  vec3 Np=normalize(N+vec3(paper*.06+paper2*.05,0.,paper2*.06-paper*.03));
  float nh=max(dot(Np,Hh),0.);
  float gloss=(1.-abs(paper2)*.6);
  float fres=pow(1.-max(dot(N,V),0.),5.);
  // 테두리 베벨: 가장자리로 갈수록 살짝 어둡고, 빛 받는 모서리는 반짝
  vec2 ed=min(vUv,1.-vUv); float bev=smoothstep(0.,.022,min(ed.x,ed.y*1.4));
  c*=.86+.14*bev;
  c+=vec3(1.,.96,.88)*(pow(nh,160.)*.6+pow(nh,22.)*.06)*gloss;
  c+=fres*.14;
  // 홀로: 팔레트 + 보는 각도에 따라 색이 도는 박막 무지개 + 시점따라 반짝이는 글리터
  float film=dot(V,vec3(.6,.35,.75))*2.6+vUv.x*1.2-vUv.y*.9+time*.02;
  vec3 irid=.5+.5*cos(6.2832*(film+vec3(0.,.33,.67)));
  vec2 gcell=floor(vUv*vec2(150.,210.)); float gr=h21(gcell);
  float tw=pow(max(0.,sin(gr*80.+V.x*30.+V.z*22.+time*1.2)),28.)*step(.6,gr);
  float a0=texture2D(m0,vUv).a*i0; vec3 h0=mix(texture2D(p0,vec2(fract(t),.5)).rgb,irid,.28); c=mix(c,scr(c*.9,h0*1.05),a0*.85);
  float a1=texture2D(m1,vUv).a*i1; vec3 h1=mix(texture2D(p1,vec2(fract(t*1.31+.37),.5)).rgb,irid.gbr,.28); c=mix(c,scr(c*.9,h1*1.05),a1*.85);
  float ha=clamp(a0+a1,0.,1.);
  c+=vec3(1.,.98,.92)*tw*ha*1.1;
  c+=vec3(1.)*pow(nh,60.)*ha*.5;
  vec2 gp=vec2(.5+V.x*.9,.5-V.z*.6+.2);
  float gl=pow(max(0.,1.-length(vUv-gp)*1.4),3.);
  c+=gl*(.06+.35*(i0+i1));
  float sweep=smoothstep(.06,0.,abs(fract(time*.18+vUv.x*.4-vUv.y*.6)-.5))*.25*(i0+i1);
  c+=sweep;
  c+=hl*vec3(.10,.09,.05);
  c=mix(c,c*.55+vec3(.7,.12,.05),tgt*(.28+.18*sin(time*7.)));
  c+=sel*vec3(.14,.11,.0)*(.6+.4*sin(time*5.));
  // 레어도 테두리 빛 (SR 이상)
  vec2 e=min(vUv,1.-vUv); float edge=1.-smoothstep(0.,.035,min(e.x,e.y*1.4));
  c+=rimCol*edge*rim*(.55+.45*sin(time*2.2+vUv.x*6.+vUv.y*4.));
  // 디졸브 테두리 불꽃
  if(burn>0.){ float d=nz-(burn*1.15-.1); c=mix(c,burnCol*3.,smoothstep(.12,0.,d)); }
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
const glowGeo = new THREE.PlaneGeometry(CARD_W + 0.24, CARD_H + 0.24).rotateX(-Math.PI / 2);
const bodyGeo = new RoundedBoxGeometry(CARD_W * 0.99, 0.02, CARD_H * 0.99, 2, 0.008);
const blobGeo = new THREE.PlaneGeometry(CARD_W * 1.35, CARD_H * 1.3).rotateX(-Math.PI / 2);
const auraGeo = new THREE.PlaneGeometry(CARD_W * 2.1, CARD_H * 1.9).rotateX(-Math.PI / 2);
let blobT;
let bodyMats;

function makeCardMesh(card) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: backT }, m0: { value: blankMask }, m1: { value: blankMask }, p0: { value: palTex('rainbow') }, p1: { value: palTex('gold') },
      i0: { value: 0 }, i1: { value: 0 }, time: { value: 0 }, hl: { value: 0 }, tgt: { value: 0 }, sel: { value: 0 }, fade: { value: 1 }, ghost: { value: 0 },
      burn: { value: 0 }, burnCol: { value: new THREE.Color('#ff8a2a') }, rim: { value: 0 }, rimCol: { value: new THREE.Color('#ffd75e') }, lPos: { value: new THREE.Vector3(1.5, 14, 4) } },
    vertexShader: VS, fragmentShader: FS, transparent: true,
  });
  shaderMats.add(mat);
  const m = new THREE.Mesh(cardGeo, mat); m.renderOrder = 2;
  const body = new THREE.Mesh(bodyGeo, bodyMats); body.position.y = -0.012; body.castShadow = true; m.add(body);
  const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ map: glowT, color: 0xffd34d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  glow.position.y = -0.026; m.add(glow); m.userData.glow = glow; m.userData.body = body;
  const blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobT, transparent: true, depthWrite: false, opacity: 0.75, color: '#000' }));
  blob.position.y = -0.07; blob.renderOrder = 1; m.add(blob); m.userData.blob = blob;
  const RC = { SR: '#c77dff', UR: '#ffd75e', LR: '#ff6fa5' }[card && card.rarity];
  if (RC) {
    mat.uniforms.rim.value = card.rarity === 'SR' ? 0.35 : card.rarity === 'UR' ? 0.6 : 0.8; mat.uniforms.rimCol.value.set(RC);
    const aura = new THREE.Mesh(auraGeo, new THREE.MeshBasicMaterial({ map: glowT, color: RC, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    aura.position.y = -0.03; m.add(aura); m.userData.aura = aura;
  }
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
function disposeCard(m) { if (m.userData.fxPts) { m.userData.fxPts.geometry.dispose(); m.userData.fxPts.material.dispose(); } scene.remove(m); shaderMats.delete(m.material); m.material.dispose(); m.userData.glow.material.dispose(); m.userData.blob.material.dispose(); if (m.userData.aura) m.userData.aura.material.dispose(); }

/* ---------------- 재질 ---------------- */
const M = {};
function tx(set, rep, off) { for (const k of Object.keys(set)) { if (rep) set[k].repeat.set(rep[0], rep[1]); if (off) set[k].offset.set(off[0], off[1]); } return set; }
// 실사 텍스처는 한 프레임에 한 세트씩 구워서 바꿔 끼움 → 시작할 때 멈춤 없음
const bakeQ = [];
function later(fn) { bakeQ.push(fn); }
function upd(mat, props) { Object.assign(mat, props); mat.needsUpdate = true; }
function buildMaterials() {
  const hi = quality === 'high', big = hi ? 2048 : 1024, mid = hi ? 1024 : 512;
  M.gold = new THREE.MeshPhysicalMaterial({ color: '#e8b04c', metalness: 1, roughness: 0.28, envMapIntensity: 1.6, clearcoat: 0.5, clearcoatRoughness: 0.1 });
  M.goldDim = new THREE.MeshStandardMaterial({ color: '#b5843a', metalness: 1, roughness: 0.4 });
  M.brass = new THREE.MeshPhysicalMaterial({ color: '#cf9a52', metalness: 1, roughness: 0.36, clearcoat: 0.35 });
  M.darkMetal = new THREE.MeshStandardMaterial({ color: '#2a2a33', metalness: 0.9, roughness: 0.35 });
  M.table = new THREE.MeshPhysicalMaterial({ color: '#4a2412', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.9 });
  M.tableEdge = new THREE.MeshPhysicalMaterial({ color: '#3a1a0a', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 });
  M.lacquerRed = new THREE.MeshPhysicalMaterial({ color: '#5a1418', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  M.chestWood = new THREE.MeshPhysicalMaterial({ color: '#6a3a1c', roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  M.floor = new THREE.MeshPhysicalMaterial({ color: '#b8ad9e', roughness: 0.12, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.05, envMapIntensity: 0.6 });
  M.marble = new THREE.MeshPhysicalMaterial({ color: '#ddd3c4', roughness: 0.2, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.1, envMapIntensity: 0.55 });
  M.panel = new THREE.MeshStandardMaterial({ color: '#33200f', roughness: 0.4, side: THREE.BackSide, envMapIntensity: 0.5 });
  // 금속: 망치 자국 + 헤어라인
  later(() => {
    const metal = tx(bake(R, 'metal', { size: mid, strength: 3, outs: ['normalMap', 'roughnessMap'] }), [2, 2]);
    const ms = { normalMap: metal.normalMap, roughnessMap: metal.roughnessMap, normalScale: new THREE.Vector2(0.35, 0.35) };
    upd(M.gold, { ...ms, roughness: 1 }); upd(M.goldDim, { ...ms, roughness: 1.2 }); upd(M.brass, { ...ms, roughness: 1.15 }); upd(M.darkMetal, { ...ms, roughness: 1.1 });
  });
  // 상판: 판재 8장 원목 + 래커
  later(() => upd(M.table, { ...tx(bake(R, 'wood', { size: big, c1: '#6b3a1d', c2: '#2c1208', asp: [11.6, 13.6], strength: 1.2 }), [1 / 11.6, 1 / 13.6], [0.5, 0.5]), color: new THREE.Color('#fff'), normalScale: new THREE.Vector2(0.6, 0.6), roughness: 1 }));
  later(() => upd(M.tableEdge, { ...tx(bake(R, 'rail', { size: mid, c1: '#5a2c14', c2: '#220d05', strength: 1 }), [0.22, 1.6]), color: new THREE.Color('#fff'), roughness: 1 }));
  later(() => upd(M.lacquerRed, { ...tx(bake(R, 'wood', { size: mid, c1: '#7a1c20', c2: '#300709', asp: [1, 1], strength: 1 }), [1, 1]), color: new THREE.Color('#fff'), roughness: 1 }));
  later(() => upd(M.chestWood, { ...tx(bake(R, 'planks', { size: mid, c1: '#8a5228', c2: '#3a1c0a', strength: 1.4 }), [1, 1]), color: new THREE.Color('#fff'), roughness: 1 }));
  later(() => { const f = tx(bake(R, 'felt', { size: mid, outs: ['roughnessMap'] }), [1.6, 1.6]); upd(M.felt, { roughnessMap: f.roughnessMap, roughness: 1 }); });
  // 바닥 대리석 타일 · 기둥 · 벽 판넬
  later(() => upd(M.floor, { ...tx(bake(R, 'floor', { size: big, c1: '#c9bfb1', c2: '#9a8c7c', c3: '#4a3e35', strength: 2 }), [13, 13]), color: new THREE.Color('#fff'), roughness: 1, normalScale: new THREE.Vector2(0.3, 0.3) }));
  later(() => upd(M.marble, { ...tx(bake(R, 'column', { size: mid, c1: '#efe7da', c2: '#cdbfae', c3: '#5c5048', strength: 1 }), [1, 2]), color: new THREE.Color('#fff'), roughness: 1 }));
  later(() => upd(M.panel, { ...tx(bake(R, 'panel', { size: mid, c1: '#4a2a16', c2: '#1e0f06', strength: 2 }), [1, 1]), color: new THREE.Color('#fff'), roughness: 1 }));
  const mt = matTex();
  mt.repeat.set(1 / MAT_W, 1 / MAT_D); mt.offset.set(0.5, 0.5);
  const mb = matBump(); mb.repeat.set(1 / MAT_W, 1 / MAT_D); mb.offset.set(0.5, 0.5);
  M.felt = new THREE.MeshPhysicalMaterial({ map: mt, bumpMap: mb, bumpScale: 2.2, roughness: 0.92, metalness: 0, sheen: 0.55, sheenRoughness: 0.7, sheenColor: new THREE.Color('#6a4a40'), envMapIntensity: 0.4 });
  M.velvet = new THREE.MeshStandardMaterial({ color: '#0d0a10', roughness: 1 });
  M.glass = new THREE.MeshPhysicalMaterial({ color: '#fff6e8', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.22, clearcoat: 1, clearcoatRoughness: 0.03, depthWrite: false });
  M.flame = new THREE.MeshStandardMaterial({ color: '#ffd9a0', emissive: '#ffb347', emissiveIntensity: 3.5 });
  M.wax = new THREE.MeshStandardMaterial({ color: '#f4ead8', roughness: 0.6 });
  const edgeT = canvasTex(64, 16, (g, w, h) => { g.fillStyle = '#d9cbb0'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a2420'; g.fillRect(0, 6, w, 4); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(0, 2, w, 1); g.fillRect(0, 13, w, 1); });
  const edge = new THREE.MeshStandardMaterial({ map: edgeT, roughness: 0.55, metalness: 0.05 });
  // UR·LR: 카드 옆면 금박 (실물 프리미엄 카드처럼)
  M.cardGild = new THREE.MeshPhysicalMaterial({ color: '#f0c060', metalness: 1, roughness: 0.22, clearcoat: 0.6, envMapIntensity: 1.8 });
  bodyMats = [edge, edge, new THREE.MeshBasicMaterial({ color: '#000' }), new THREE.MeshPhysicalMaterial({ map: backT, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15 }), edge, edge];
  M.stackSide = new THREE.MeshStandardMaterial({ map: canvasTex(32, 256, (g, w, h) => { g.fillStyle = '#cfc2a8'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 3) { g.fillStyle = y % 6 ? 'rgba(60,45,30,.35)' : 'rgba(255,255,255,.25)'; g.fillRect(0, y, w, 1); } }, { repeat: [1, 1] }), roughness: 0.7 });
}

/* ---------------- 형상 도우미 ---------------- */
function roundRectShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
function ringGeo(w, h, r, t, depth, bevel = 0.006) {
  const s = roundRectShape(w, h, r);
  s.holes.push(roundRectShape(w - t * 2, h - t * 2, Math.max(0.01, r - t)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 });
  g.rotateX(-Math.PI / 2); return g;
}
function mesh(geo, mat, x = 0, y = 0, z = 0, parent = scene, cast = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m;
}

/* ---------------- 방 · 테이블 ---------------- */
// 세로 홈(플루팅) 기둥
function flutedColumn(r0, r1, h) {
  const g = new THREE.CylinderGeometry(r0, r1, h, 144, 24, true); g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i), a = Math.atan2(z, x), rr0 = Math.hypot(x, z);
    const ent = 1 - 0.035 * Math.sin(Math.PI * y / h);                    // 살짝 배부른 엔타시스
    const fl = Math.pow(0.5 + 0.5 * Math.cos(a * 24), 0.35);             // 24개의 홈
    const r = rr0 * (1.02 - 0.07 * fl) / ent;
    p.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
  }
  g.computeVertexNormals(); return g;
}
function moldingGeo(base) {
  const pts = base
    ? [[0.95, 0], [0.95, 0.12], [0.86, 0.14], [0.8, 0.2], [0.84, 0.26], [0.72, 0.32], [0.66, 0.38], [0.62, 0.42]]
    : [[0.6, 0], [0.66, 0.05], [0.72, 0.12], [0.82, 0.2], [0.78, 0.25], [0.9, 0.3], [0.95, 0.42], [0.95, 0.52]];
  return new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 64);
}
function buildRoom() {
  // 바닥: 광택 대리석 원형 홀
  mesh(new THREE.CircleGeometry(26, 96).rotateX(-Math.PI / 2), M.floor, 0, FLOOR_Y, 0, scene, false);
  // 판넬 벽 (방을 둘러쌈)
  const wall = mesh(new THREE.CylinderGeometry(19, 19, 11, 96, 1, true), M.panel, 0, FLOOR_Y + 5.5, 0, scene, false); wall.receiveShadow = false;
  mesh(new THREE.TorusGeometry(18.95, 0.12, 8, 128).rotateX(Math.PI / 2), M.goldDim, 0, FLOOR_Y + 2.2, 0, scene, false);
  // 홈이 파인 대리석 기둥 + 받침·머리 몰딩
  const colGeo = flutedColumn(0.55, 0.6, 8.2), baseGeo = moldingGeo(true), capGeo = moldingGeo(false);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2, x = Math.cos(a) * 15, z = Math.sin(a) * 15;
    mesh(colGeo, M.marble, x, FLOOR_Y + 0.4, z, scene, false);
    mesh(baseGeo, M.marble, x, FLOOR_Y, z, scene, false); mesh(capGeo, M.marble, x, FLOOR_Y + 8.6, z, scene, false);
    mesh(new THREE.TorusGeometry(0.6, 0.035, 8, 48).rotateX(Math.PI / 2), M.goldDim, x, FLOOR_Y + 0.42, z, scene, false);
    mesh(new THREE.TorusGeometry(0.56, 0.035, 8, 48).rotateX(Math.PI / 2), M.goldDim, x, FLOOR_Y + 8.58, z, scene, false);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: '#ffb35c', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    sp.scale.setScalar(2.2); sp.position.set(x * 0.94, FLOOR_Y + 3.2, z * 0.94); scene.add(sp);
    flickers.push({ l: null, base: 0, sp, ph: i * 1.7, s: 2.2 });
  }
  // 떠다니는 보케 빛
  for (let i = 0; i < 40; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: i % 3 ? '#ffcf8a' : '#9fc8ff', transparent: true, opacity: 0.12 + Math.random() * 0.15, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const a = Math.random() * 6.283, r = 10 + Math.random() * 10;
    sp.position.set(Math.cos(a) * r, FLOOR_Y + 2 + Math.random() * 9, Math.sin(a) * r); sp.scale.setScalar(0.6 + Math.random() * 1.8);
    scene.add(sp); sways.push({ o: sp, ph: Math.random() * 6, bob: true, y0: sp.position.y });
  }
}
function buildTable() {
  // 상판: 둥근 모서리 래커 원목
  const topG = new THREE.ExtrudeGeometry(roundRectShape(11.36, 13.36, 0.55), { depth: 0.3, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 8, curveSegments: 16 });
  topG.rotateX(-Math.PI / 2);
  mesh(topG, [M.table, M.tableEdge], 0, -0.44, 0);
  // 상판 아래 에이프런 + 몰딩
  mesh(ringGeo(10.6, 12.6, 0.5, 0.12, 0.5, 0.03), M.lacquerRed, 0, -1.08, 0);
  mesh(ringGeo(10.75, 12.75, 0.55, 0.06, 0.06, 0.02), M.gold, 0, -1.1, 0, scene, false);
  // 금 띠
  mesh(ringGeo(11.66, 13.66, 0.3, 0.05, 0.06), M.gold, 0, -0.2, 0, scene, false);
  // 다리
  // 선반으로 깎은 다리 (구슬 · 오목 몰딩)
  const LH = -FLOOR_Y - 0.56, prof = [[0.0, 0], [0.24, 0], [0.26, 0.06], [0.2, 0.12], [0.16, 0.3], [0.2, 0.42], [0.27, 0.5], [0.2, 0.58], [0.15, 0.9], [0.13, 1.3], [0.16, 1.55], [0.22, 1.62], [0.16, 1.7], [0.19, 1.95], [0.3, 2.05], [0.3, LH - 0.06], [0.33, LH], [0, LH]];
  const legGeo = new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 48);
  for (const [x, z] of [[-4.8, -5.8], [4.8, -5.8], [-4.8, 5.8], [4.8, 5.8]]) {
    mesh(legGeo, M.lacquerRed, x, FLOOR_Y, z);
    mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.12, 24), M.gold, x, FLOOR_Y + 0.06, z);
  }
  // 플레이매트 (얇은 둥근 판) + 금 테두리
  const felt = new THREE.ExtrudeGeometry(roundRectShape(MAT_W, MAT_D, 0.35), { depth: 0.02, bevelEnabled: false, curveSegments: 12 });
  felt.rotateX(-Math.PI / 2);
  mesh(felt, M.felt, 0, -0.02, 0, scene, false);
  mesh(ringGeo(MAT_W + 0.14, MAT_D + 0.14, 0.42, 0.08, 0.025), M.gold, 0, -0.02, 0, scene, false);
  // 중앙 문장 메달
  const eg = new THREE.CylinderGeometry(0.34, 0.34, 0.05, 64);
  emblem = mesh(eg, [M.gold, new THREE.MeshStandardMaterial({ map: emblemTex(), metalness: 0.85, roughness: 0.3 }), M.gold], 0, 0.025, 0);
  mesh(new THREE.TorusGeometry(0.46, 0.025, 12, 64).rotateX(Math.PI / 2), M.gold, 0, 0.03, 0);
}
export const slotPos = (kind, sgn, i) => TEAM
  ? new THREE.Vector3(sgn * (kind === 'm' ? TM_X[i] : TG_X[i]), 0.085, sgn * (kind === 'm' ? LAY.ROW_M : LAY.ROW_G))
  : kind === 'm' ? new THREE.Vector3(sgn * (i - 1) * LAY.COL, 0.085, sgn * LAY.ROW_M) : new THREE.Vector3(sgn * (i === 0 ? -LAY.SIDE_X : LAY.SIDE_X), 0.085, sgn * LAY.ROW_G);
const gravePos = sgn => (TEAM ? new THREE.Vector3(sgn * -4.38, 0.02, sgn * LAY.ROW_M) : new THREE.Vector3(sgn * -LAY.SIDE_X, 0.02, sgn * LAY.ROW_M));
const deckPos = sgn => (TEAM ? new THREE.Vector3(sgn * 4.38, 0.02, sgn * LAY.ROW_M) : new THREE.Vector3(sgn * LAY.SIDE_X, 0.02, sgn * LAY.ROW_M));
// 2:2: 팀원 구역 가운데 (이름표 위치) — k=0 왼쪽 3칸, k=1 오른쪽 3칸 (상대는 거울)
export function memberAnchor(sgn, k) {
  const v = new THREE.Vector3(sgn * (k === 0 ? -2.42 : 2.42), 0.1, sgn * (LAY.ROW_M - 0.95));
  v.project(cam); const r = R.domElement.getBoundingClientRect();
  return { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top };
}
const boardG = new THREE.Group();
// 1:1 ↔ 2:2 배치 바꾸기: 자리·더미를 다시 만들고 판 무늬를 다시 그림
export function setLayout(team) {
  if (!R || TEAM === !!team) return;
  TEAM = !!team;
  for (const m of [...cardMeshes.values()]) { scene.remove(m); }
  cardMeshes.clear();
  boardG.clear(); slotHits.length = 0; pileHits.length = 0;
  for (const k of Object.keys(stacks)) delete stacks[k];
  for (const k of Object.keys(labels)) { if (k.includes('|grave') || k.includes('|deck')) delete labels[k]; }
  buildSlots();
  sideBack[1] = sideBack[-1] = '';
  matCols = null;
  texQ.push(() => { const mb = matBump(); mb.repeat.set(1 / MAT_W, 1 / MAT_D); mb.offset.set(0.5, 0.5); const old = M.felt.bumpMap; M.felt.bumpMap = mb; M.felt.needsUpdate = true; if (old) old.dispose(); });
  texQ.push(() => { const t = matTex(lastCols); t.repeat.set(1 / MAT_W, 1 / MAT_D); t.offset.set(0.5, 0.5); const old = M.felt.map; M.felt.map = t; M.felt.needsUpdate = true; if (old) old.dispose(); shadowDirty = true; });
}
const slotRim = ringGeo(0.88, 1.14, 0.1, 0.035, 0.025, 0.006);
const slotHitGeo = new THREE.PlaneGeometry(0.9, 1.16).rotateX(-Math.PI / 2);
const trayGeo = ringGeo(0.92, 1.18, 0.12, 0.06, 0.04, 0.008);

function buildSlots() {
  scene.add(boardG);
  for (const sgn of [1, -1]) {
    for (let i = 0; i < (TEAM ? 6 : 3); i++) addSlot('m', sgn, i);
    for (let i = 0; i < (TEAM ? 4 : 2); i++) addSlot('g', sgn, i);
    // 묘지/덱 트레이 + 카드 더미
    for (const [k, pos] of [['grave', gravePos(sgn)], ['deck', deckPos(sgn)]]) {
      mesh(trayGeo, M.darkMetal, pos.x, 0.0, pos.z, boardG, false);
      mesh(ringGeo(0.95, 1.21, 0.13, 0.015, 0.045, 0.004), M.gold, pos.x, 0.0, pos.z, boardG, false);
      const side = M.stackSide;
      const st = new THREE.Mesh(new RoundedBoxGeometry(CARD_W, 1, CARD_H, 2, 0.02), [side, side, new THREE.MeshStandardMaterial({ map: backT, roughness: 0.45 }), side, side, side]);
      st.position.copy(pos); st.scale.y = 0.001; st.visible = false; st.castShadow = true; boardG.add(st);
      stacks[`${sgn}|${k}`] = st;
      if (k === 'grave') { const ph = new THREE.Mesh(slotHitGeo, new THREE.MeshBasicMaterial({ visible: false })); ph.position.set(pos.x, 0.25, pos.z); ph.userData = { pileHit: true, sgn, pile: 'grave' }; boardG.add(ph); pileHits.push(ph); }
      const lb = textSprite(k === 'grave' ? '묘지' : '덱', { size: 0.2, color: k === 'grave' ? '#d6c4ff' : '#ffe7a8' });
      lb.position.set(pos.x, 0.5, pos.z); boardG.add(lb); labels[`${sgn}|${k}`] = lb;
    }
  }
}
function buildBoard() {
  buildSlots();
  for (const sgn of [1, -1]) {
    // 턴 표시 빛줄기 (내 턴에 금빛으로 켜짐)
    for (const zOff of [LAY.ROW_G + 0.78, 5.32]) {
      const sm = new THREE.MeshStandardMaterial({ color: '#2a1a08', emissive: '#ffc25a', emissiveIntensity: 0, roughness: 0.4, metalness: 0.5 });
      const strip = mesh(new RoundedBoxGeometry(zOff > 5 ? 7.4 : 5.2, 0.03, 0.06, 2, 0.012), sm, 0, 0.006, sgn * zOff, scene, false);
      turnStrips[sgn].push(sm);
    }
    const L = new THREE.PointLight('#ffc25a', 0, 7, 2); L.position.set(0, 0.8, sgn * 3); scene.add(L); lampLights[sgn] = L;
  }
}
function addSlot(kind, sgn, i) {
  const p = slotPos(kind, sgn, i);
  mesh(slotRim, kind === 'm' ? M.gold : M.brass, p.x, 0.0, p.z, boardG, false);
  const hit = new THREE.Mesh(slotHitGeo, new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(p.x, 0.08, p.z); hit.userData = { slotHit: true, sgn, kind, slot: i }; boardG.add(hit); slotHits.push(hit);
}

/* ---------------- 장식 ---------------- */
function candleGeo() {
  const pts = [], r = rnd(7);
  for (let i = 0; i <= 14; i++) { const y = i / 14 * 0.22; pts.push(new THREE.Vector2(0.06 + (i > 9 ? -0.004 * (i - 9) : 0), y)); }
  pts.push(new THREE.Vector2(0.04, 0.226), new THREE.Vector2(0, 0.222));
  const g = new THREE.LatheGeometry(pts, 32), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { // 흘러내린 촛농
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i), a = Math.atan2(z, x);
    const drip = Math.max(0, Math.sin(a * 5 + 1.3)) ** 6 * (0.012 * Math.min(1, (0.22 - y) * 12 + 0.3)) * (y > 0.03 ? 1 : 0);
    const k = (Math.hypot(x, z) + drip) / (Math.hypot(x, z) || 1); p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals(); return g;
}
const flameMat = () => new THREE.ShaderMaterial({ uniforms: { time: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(0.,0.,0.,1.); mv.xy+=position.xy*vec2(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz)); gl_Position=projectionMatrix*mv; }',
  fragmentShader: `uniform float time; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5); }
  float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
  void main(){ vec2 p=vUv*2.-1.; p.y+=.35;
    float wob=(n(vec2(p.y*3.-time*4.,time*2.))-.5)*.25*(p.y+.6);
    p.x+=wob;
    float w=mix(.42,.02,clamp((p.y+.6)/1.5,0.,1.));
    float d=abs(p.x)/w + max(0.,-(p.y+.35))*2.2;
    float core=smoothstep(1.,.0,d)*smoothstep(1.,.2,p.y);
    float blue=smoothstep(.5,0.,abs(p.x)/w)*smoothstep(-.25,-.55,p.y);
    vec3 c=mix(vec3(1.,.42,.06),vec3(1.,.93,.72),core*core);
    c=mix(c,vec3(.25,.45,1.),blue*.6);
    float a=clamp(core*1.4,0.,1.);
    gl_FragColor=vec4(c*a*2.2,a); }` });
function flameMesh() { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.16), flameMat()); shaderMats.add(m.material); m.renderOrder = 5; m.frustumCulled = false; return m; }
function candleLantern(x, y, z, scale = 1) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(scale); scene.add(g);
  const prof = [[0, 0], [0.26, 0], [0.28, 0.04], [0.22, 0.08], [0.2, 0.1]].map(([a, b]) => new THREE.Vector2(a, b));
  mesh(new THREE.LatheGeometry(prof, 32), M.brass, 0, 0, 0, g);
  for (let k = 0; k < 4; k++) { const a = k / 4 * 6.283 + 0.785; mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 8), M.brass, Math.cos(a) * 0.19, 0.4, Math.sin(a) * 0.19, g); }
  mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.56, 32, 1, true), M.glass, 0, 0.39, 0, g, false);
  const top = [[0.24, 0], [0.12, 0.12], [0.05, 0.2], [0.05, 0.28]].map(([a, b]) => new THREE.Vector2(a, b));
  mesh(new THREE.LatheGeometry(top, 32), M.brass, 0, 0.7, 0, g);
  mesh(new THREE.TorusGeometry(0.06, 0.015, 8, 24), M.brass, 0, 1.02, 0, g);
  mesh(candleGeo(), M.wax, 0, 0.1, 0, g);
  mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 6), new THREE.MeshBasicMaterial({ color: '#1a1008' }), 0, 0.335, 0, g, false);
  const fl = flameMesh(); fl.position.set(0, 0.385, 0); g.add(fl);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: '#ffb35c', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  sp.position.y = 0.38; g.add(sp);
  const l = new THREE.PointLight('#ffb560', 5, 7, 1.8); l.position.y = 0.45; g.add(l);
  flickers.push({ l, base: 5, sp, fl, ph: Math.random() * 10, s: 0.7 });
  return g;
}
// 상자: 둥근 래커 원목 + 금 띠, 걸쇠는 게임 카메라에서 가장 많이 보이는 한 면에만
function chest(x, z) {
  const g = new THREE.Group(); g.position.set(x, FLOOR_Y, z); scene.add(g);
  const W = 1.0, H = 0.78, L = 1.7;
  mesh(new RoundedBoxGeometry(W, H * 0.62, L, 4, 0.06), M.chestWood, 0, H * 0.31, 0, g);
  // 반원통 뚜껑 (z축 방향, 위쪽 절반)
  const lidGeo = new THREE.CylinderGeometry(W / 2, W / 2, L - 0.02, 40, 1, false, Math.PI / 2, Math.PI); lidGeo.rotateX(Math.PI / 2);
  const lid = new THREE.Mesh(lidGeo, M.chestWood); lid.scale.set(1, 0.55, 1); lid.position.set(0, H * 0.62, 0); lid.castShadow = true; lid.receiveShadow = true; g.add(lid);
  for (const bz of [-L / 2 + 0.18, 0, L / 2 - 0.18]) {
    mesh(new RoundedBoxGeometry(W + 0.04, H * 0.62 + 0.02, 0.07, 2, 0.02), M.gold, 0, H * 0.31, bz, g);
    const band = new THREE.Mesh(new THREE.TorusGeometry(W / 2 + 0.015, 0.03, 8, 32, Math.PI), M.gold);
    band.scale.set(1, 0.55, 1); band.position.set(0, H * 0.62, bz); g.add(band);
  }
  // 모서리 보강 금속 + 리벳
  const corner = new RoundedBoxGeometry(0.16, H * 0.62 + 0.03, 0.16, 2, 0.02);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(corner, M.goldDim, sx * (W / 2 - 0.05), H * 0.31, sz * (L / 2 - 0.05), g);
  const rivG = new THREE.SphereGeometry(0.018, 10, 8), rivN = 40, riv = new THREE.InstancedMesh(rivG, M.gold, rivN), dm = new THREE.Object3D();
  let ri = 0;
  for (const bz of [-L / 2 + 0.18, 0, L / 2 - 0.18]) for (const sx of [-1, 1]) for (let k = 0; k < 5 && ri < rivN; k++) {
    dm.position.set(sx * (W / 2 + 0.022), 0.06 + k * (H * 0.62 - 0.12) / 4, bz); dm.updateMatrix(); riv.setMatrixAt(ri++, dm.matrix);
  }
  riv.count = ri; g.add(riv);
  for (const sz of [-1, 1]) { const hd = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 10, 24, Math.PI), M.gold); hd.position.set(0, H * 0.4, sz * (L / 2 + 0.02)); hd.rotation.z = Math.PI; g.add(hd); }
  const c = new THREE.Vector3(x, FLOOR_Y + 0.4, z), toCam = GAME_CAM.clone().sub(c).normalize();
  const faces = [
    { n: new THREE.Vector3(1, 0, 0), area: L }, { n: new THREE.Vector3(-1, 0, 0), area: L },
    { n: new THREE.Vector3(0, 0, 1), area: W }, { n: new THREE.Vector3(0, 0, -1), area: W },
  ];
  const best = faces.reduce((a, f) => (f.n.dot(toCam) * f.area > a.n.dot(toCam) * a.area ? f : a));
  const clasp = new THREE.Group();
  mesh(new RoundedBoxGeometry(0.2, 0.26, 0.05, 2, 0.02), M.gold, 0, 0, 0, clasp);
  mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshStandardMaterial({ color: '#fdfdfd', metalness: 0.4, roughness: 0.15 }), 0, -0.02, 0.035, clasp);
  const off = best.n.x ? W / 2 + 0.03 : L / 2 + 0.03;
  clasp.position.set(best.n.x * off, H * 0.6, best.n.z * off);
  clasp.rotation.y = Math.atan2(best.n.x, best.n.z);
  g.add(clasp);
}
function banner(x, z, rotY, text, col, em) {
  const g = new THREE.Group(); g.position.set(x, FLOOR_Y, z); g.rotation.y = rotY; scene.add(g);
  mesh(new THREE.CylinderGeometry(0.05, 0.07, 6.2, 16), M.brass, 0, 3.1, 0, g);
  mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.7, 12).rotateZ(Math.PI / 2), M.brass, 0, 5.9, 0.08, g);
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.08, 16, 12), M.gold, s * 0.88, 5.9, 0.08, g);
  mesh(new THREE.SphereGeometry(0.12, 16, 12), M.gold, 0, 6.25, 0, g);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.0, 12, 24), new THREE.MeshPhysicalMaterial({ map: bannerTex(text, col, em), side: THREE.DoubleSide, roughness: 0.8, sheen: 1, sheenColor: new THREE.Color('#ffd9a0'), sheenRoughness: 0.5 }));
  cloth.geometry.translate(0, -1.5, 0);
  cloth.position.set(0, 5.85, 0.12); cloth.castShadow = false; g.add(cloth);
  cloth.userData.base = cloth.geometry.attributes.position.array.slice();
  sways.push({ o: cloth, ph: Math.random() * 6, cloth: true });
}
// 레버 대신: 크리스탈 소환 오브 (클릭하면 카드 뽑기)
function summonOrb(sgn, kind, z) {
  const x = sgn * (kind === 'm' ? 2.85 : 3.85), zz = sgn * z;
  const g = new THREE.Group(); g.position.set(x, 0, zz); scene.add(g);
  const prof = [[0, 0], [0.3, 0], [0.32, 0.04], [0.16, 0.1], [0.1, 0.3], [0.14, 0.36], [0.2, 0.4], [0.18, 0.43]].map(([a, b]) => new THREE.Vector2(a, b));
  mesh(new THREE.LatheGeometry(prof, 40), M.gold, 0, 0, 0, g);
  const col = kind === 'm' ? '#ff5a4a' : '#4ab8ff';
  const orbMat = new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.82, clearcoat: 1, clearcoatRoughness: 0.04 });
  const orb = mesh(new THREE.SphereGeometry(0.24, 48, 32), orbMat, 0, 0.66, 0, g, false);
  const core = mesh(new THREE.IcosahedronGeometry(0.1, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: col, emissiveIntensity: 3 }), 0, 0.66, 0, g, false);
  const ring = mesh(new THREE.TorusGeometry(0.32, 0.012, 8, 64), M.gold, 0, 0.66, 0, g, false);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: col, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  sp.scale.setScalar(1.3); sp.position.y = 0.66; g.add(sp);
  const l = new THREE.PointLight(col, 1.5, 3, 2); l.position.y = 0.7; g.add(l);
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.2, 12), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(x, 0.55, zz); hit.userData = { leverHit: true, sgn, kind }; scene.add(hit);
  const lb = textSprite(kind === 'm' ? '몬스터 소환' : '마법 소환', { size: 0.18, color: kind === 'm' ? '#ffb0a6' : '#a6dcff' });
  lb.position.set(x, 1.2, zz); scene.add(lb);
  levers.push({ sgn, kind, hit, orb, core, ring, sp, light: l, pivot: g });
}
function buildDecor() {
  for (const sgn of [1, -1]) {
    summonOrb(sgn, 'm', 3.55); summonOrb(sgn, 'g', 3.55);
    for (const sx of [-1, 1]) candleLantern(sx * 5.05, 0, sgn * 6.25, 0.9);
    candleLantern(-sgn * 3.9, 0, sgn * 3.6, 0.8);
    chest(-sgn * 7.4, sgn * 1.4); chest(-sgn * 7.4, sgn * 3.7);
    const ry = sgn > 0 ? Math.PI / 2 : -Math.PI / 2;
    banner(-sgn * 9.4, sgn * 0.5, ry, '해피카드', '#6a1430', '🃏');
    banner(-sgn * 9.4, sgn * 3.6, ry, '대전', '#0f4a5a', '⚔️');
    banner(sgn * 9.4, -sgn * 2, -ry, '묘지반환구', '#3a1a5a', '🍋');
  }
  const n = quality === 'low' ? 150 : 420, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = (Math.random() - 0.5) * 24; arr[i * 3 + 1] = FLOOR_Y + Math.random() * 9; arr[i * 3 + 2] = (Math.random() - 0.5) * 26; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  dust = new THREE.Points(dg, new THREE.PointsMaterial({ map: glowT, color: '#ffe2b0', size: 0.06, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(dust);
}

/* ---------------- 분위기: 빛줄기 · 빛가루 · 턴 스윕 ---------------- */
let shaftDust = null;
function buildAtmosphere() {
  // 스포트라이트에서 떨어지는 부드러운 빛기둥
  const cg = new THREE.CylinderGeometry(0.9, 4.6, 14, 64, 1, true); cg.translate(0, -7, 0);
  shaft = new THREE.Mesh(cg, new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vH; void main(){ vec4 w=modelMatrix*vec4(position,1.); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); vH=-position.y/14.; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float time; varying vec3 vN; varying vec3 vV; varying float vH; void main(){ float f=pow(1.-abs(dot(vN,vV)),2.); float a=(.25+f*.75)*.03*(1.-vH)*smoothstep(0.,.15,vH)*(.85+.15*sin(time*.7+vH*8.)); gl_FragColor=vec4(vec3(1.,.86,.62)*a,a); }`,
  }));
  const src = new THREE.Vector3(1.5, 14, 4), dir = src.clone().negate().normalize();
  shaft.position.copy(src); shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir); scene.add(shaft);
  // 소환 오브에서 피어오르는 빛가루
  const n = 160, arr = new Float32Array(n * 3), seed = [];
  for (let i = 0; i < n; i++) { const o = levers[i % levers.length]; seed.push({ o, ph: Math.random(), sp: 0.3 + Math.random() * 0.5, r: Math.random() * 0.25, a: Math.random() * 6.283 }); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const cols = new Float32Array(n * 3); seed.forEach((s, i) => { const c = new THREE.Color(s.o.kind === 'm' ? '#ff9a7a' : '#8ad0ff'); cols.set([c.r, c.g, c.b], i * 3); });
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  motes = new THREE.Points(g, new THREE.PointsMaterial({ map: glowT, size: 0.055, vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  motes.userData.seed = seed; scene.add(motes);
  // 빛기둥 속을 천천히 떠다니는 먼지
  { const n2 = quality === 'low' ? 0 : 260, pa = new Float32Array(n2 * 3), sd = [];
    for (let i = 0; i < n2; i++) { const k = Math.random(), rad = (0.4 + k * 3.6) * Math.sqrt(Math.random()), a = Math.random() * 6.283; sd.push({ k, a, rad, ph: Math.random() * 6.283, sp: 0.05 + Math.random() * 0.12 }); }
    const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(pa, 3));
    shaftDust = new THREE.Points(g2, new THREE.PointsMaterial({ map: glowT, size: 0.035, color: '#ffe6c0', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    shaftDust.userData.seed = sd; shaftDust.frustumCulled = false; if (n2) scene.add(shaftDust); }
  // 턴 시작 때 판 위를 훑는 빛
  sweep = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowT, color: '#ffd38a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  sweep.position.y = 0.02; sweep.scale.set(1, 1, 1); scene.add(sweep);
}

/* ---------------- 초기화 ---------------- */
export function setQuality(q) { quality = q; localStorage.setItem('hc_q', q); applyQuality(); }
// 자동 성능 조절: 프레임이 느려지면 해상도·효과를 단계적으로 낮추고, 여유가 생기면 다시 올림
const perf = { lvl: 0, ema: 16, good: 0, t: 0, cool: 0 };
function baseDpr() { return quality === 'high' ? Math.min(window.devicePixelRatio, 2) : quality === 'mid' ? Math.min(window.devicePixelRatio, 1.35) : 1; }
function applyPerf() {
  if (!R) return;
  const L = perf.lvl, d = baseDpr() * [1, 1, 0.85, 0.72, 0.6][L];
  R.setPixelRatio(Math.max(0.5, d));
  if (gtao) gtao.enabled = quality === 'high' && L === 0;
  if (bloom) bloom.enabled = L < 4;
  onResize(); shadowDirty = true;
}
function perfTick(rawMs, now) {
  if (rawMs > 1500) return;                        // 탭 전환 등 튀는 값 무시
  if (perf.skip > 0) { perf.skip--; return; }       // 텍스처 굽는 프레임은 측정에서 제외
  perf.ema += (rawMs - perf.ema) * 0.05;
  if (now - perf.t < 1000) return; perf.t = now;
  if (now < perf.cool) return;
  if (perf.ema > 23 && perf.lvl < 4) { perf.lvl++; perf.good = 0; perf.cool = now + 2500; applyPerf(); }
  else if (perf.ema < 14.5 && perf.lvl > 0) { if (++perf.good >= 5) { perf.lvl--; perf.good = 0; perf.cool = now + 3000; applyPerf(); } }
  else perf.good = 0;
}
export const perfInfo = () => ({ ...perf, baking: bakeQ.length, dpr: R && R.getPixelRatio(), gtao: !!(gtao && gtao.enabled) });
function applyQuality() {
  if (!R) return;
  perf.lvl = 0; perf.good = 0;
  R.setPixelRatio(baseDpr());
  if (gtao) gtao.enabled = quality === 'high';
  R.shadowMap.enabled = quality !== 'low';
  if (sun) { sun.castShadow = quality !== 'low'; sun.shadow.mapSize.set(quality === 'high' ? 4096 : 1536, quality === 'high' ? 4096 : 1536); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  for (const f of flickers) if (f.l) f.l.visible = quality !== 'low';
  for (const o of levers) o.light.visible = quality !== 'low';
  scene && scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => m.needsUpdate = true); } });
  shadowDirty = true;
  onResize();
}
// 반사용 환경: 어두운 원목 홀 + 머리 위 따뜻한 조명 + 둘레 촛불 + 뒤쪽 차가운 창빛
function envScene() {
  const s = new THREE.Scene(), em = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.MeshBasicMaterial({ color: '#1a0f0a', side: THREE.BackSide })));
  const fl = new THREE.Mesh(new THREE.CircleGeometry(40, 32).rotateX(-Math.PI / 2), em('#3a2418', 0.6)); fl.position.y = -10; s.add(fl);
  const key = new THREE.Mesh(new THREE.CircleGeometry(5, 32).rotateX(Math.PI / 2), em('#ffe2b8', 7)); key.position.set(3, 26, 8); s.add(key);
  for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, m = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8), em('#ffb060', 9)); m.position.set(Math.cos(a) * 22, 2, Math.sin(a) * 22); s.add(m); }
  const win = new THREE.Mesh(new THREE.PlaneGeometry(26, 10), em('#5a7ac0', 1.6)); win.position.set(0, 8, -30); s.add(win);
  const warm = new THREE.Mesh(new THREE.PlaneGeometry(20, 8), em('#ff9a50', 0.9)); warm.position.set(28, 4, 6); warm.rotation.y = -Math.PI / 2; s.add(warm);
  return s;
}
export function init(canvas) {
  R = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.0;
  R.shadowMap.type = THREE.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#07050a'); scene.fog = new THREE.FogExp2('#0a0610', 0.03);
  cam = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 120);
  // 반사용 환경맵 (금속·래커가 반짝이게)
  const pm = new THREE.PMREMGenerator(R);
  scene.environment = pm.fromScene(envScene(), 0.02).texture; pm.dispose();
  blankMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); blankMask.needsUpdate = true;
  backT = backTex(); glowT = glowTex(); blobT = blobTex();
  buildMaterials();
  // 뽑기 연출용 재질을 미리 한 번 그려 둠 (첫 레버 당길 때 셰이더 컴파일로 멈칫하지 않게)
  { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.001, 0.001), new THREE.MeshBasicMaterial({ map: backT, transparent: true, side: THREE.DoubleSide }));
    w.position.set(0, -20, 0); w.frustumCulled = false; scene.add(w);
    const ws = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ws.position.set(0, -20, 0); ws.scale.setScalar(0.001); ws.frustumCulled = false; scene.add(ws); }
  scene.add(new THREE.HemisphereLight('#ffe3c8', '#1a1020', 0.35));
  // 테이블 위 스포트라이트 (부드러운 그림자)
  sun = new THREE.SpotLight('#ffe8c8', 210, 30, 0.6, 0.7, 1.6);
  sun.position.set(1.5, 14, 4); sun.target.position.set(0, 0, 0); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02; sun.shadow.radius = 6; scene.add(sun);
  const fill = new THREE.DirectionalLight('#8fb0ff', 0.35); fill.position.set(-8, 6, -6); scene.add(fill);
  const warm = new THREE.DirectionalLight('#ffb070', 0.3); warm.position.set(8, 4, 8); scene.add(warm);
  const rimL = new THREE.DirectionalLight('#9fc4ff', 0.55); rimL.position.set(0, 5, -12); scene.add(rimL);
  buildRoom(); buildTable(); buildBoard(); buildDecor(); buildAtmosphere();
  impactLight = new THREE.PointLight('#ffd0a0', 0, 7, 1.6); impactLight.position.set(0, 1, 0); scene.add(impactLight);
  slashT = slashTex();

  // 후처리도 계단현상 없게: 멀티샘플 렌더타깃
  const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 2 });
  composer = new EffectComposer(R, rt);
  composer.addPass(new RenderPass(scene, cam));
  gtao = new GTAOPass(scene, cam, window.innerWidth, window.innerHeight);
  gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.2, samples: 12, distanceFallOff: 1 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
  gtao.blendIntensity = 0.85;
  // 빛·그림자용 반투명 판(글로우·스프라이트)은 AO 계산에서 빼서 검은 테두리가 안 생기게
  gtao.overrideVisibility = function () {
    const cache = this._visibilityCache;
    this.scene.traverse(o => {
      cache.set(o, o.visible);
      const m = o.material, tr = m && !Array.isArray(m) && m.transparent && !o.userData.aoKeep;
      if (o.isPoints || o.isLine || o.isSprite || tr) o.visible = false;
    });
  };
  composer.addPass(gtao);
  bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.38, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  grade = new ShaderPass(GRADE); composer.addPass(grade);

  window.addEventListener('resize', onResize);
  applyQuality();
  setupInput(canvas);
  R.setAnimationLoop(loop);
}
// 시네마틱 마감: 비네트 · 색수차 · 필름 그레인 · 색보정 · 화면 번쩍임
const GRADE = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, flash: { value: 0 }, ab: { value: 0 }, fcol: { value: new THREE.Color(1, 0.9, 0.8) }, res: { value: new THREE.Vector2(1, 1) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time,flash,ab; uniform vec3 fcol; uniform vec2 res; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
  void main(){
    vec2 c=vUv-.5; float r=dot(c,c);
    vec2 off=c*r*.012+c*ab*.035;
    vec3 col=vec3(texture2D(tDiffuse,vUv+off).r, texture2D(tDiffuse,vUv).g, texture2D(tDiffuse,vUv-off).b);
    // 선명도: 가벼운 언샤프 마스크 (카드 글씨·테두리가 또렷하게)
    vec2 px=1./res; vec3 nb=texture2D(tDiffuse,vUv+vec2(px.x,0.)).rgb+texture2D(tDiffuse,vUv-vec2(px.x,0.)).rgb+texture2D(tDiffuse,vUv+vec2(0.,px.y)).rgb+texture2D(tDiffuse,vUv-vec2(0.,px.y)).rgb;
    col+= (col-nb*.25)*.32;
    if(ab>.02){ // 타격 순간 방사형 줌 블러
      vec3 zb=vec3(0.); for(int i=1;i<6;i++){ float k=float(i)*.012*ab; zb+=texture2D(tDiffuse,vUv-c*k).rgb; }
      col=mix(col,zb/5.,clamp(ab*.6,0.,.7));
    }
    // 따뜻한 하이라이트 · 차가운 그림자
    float l=dot(col,vec3(.299,.587,.114));
    col=mix(col*vec3(.92,.98,1.08), col*vec3(1.06,1.0,.92), smoothstep(.15,.75,l));
    col=mix(vec3(l),col,1.08);
    col=(col-.5)*1.05+.5;
    col*=1.-r*.85;
    col+=(h(vUv*res+fract(time*13.))-.5)*.022;
    col+=flash*fcol;
    gl_FragColor=vec4(clamp(col,0.,1.),1.);
  }`,
};
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  R.setSize(w, h); cam.aspect = w / h;
  cam.fov = cam.userData.fov0 = cam.aspect < 0.8 ? 72 : cam.aspect < 1.2 ? 60 : 48;
  cam.updateProjectionMatrix();
  if (composer) { composer.setPixelRatio(R.getPixelRatio()); composer.setSize(w, h); }
  if (gtao) gtao.setSize(w * R.getPixelRatio(), h * R.getPixelRatio());
  if (bloom) bloom.resolution.set(w / 2, h / 2);
  if (grade) grade.uniforms.res.value.set(w, h);
}
export function setMode(m) { mode = m; }


const easeOut = k => 1 - Math.pow(1 - k, 3), easeIn = k => k * k * k;
const easeIO = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
function tween(dur, fn, ease = easeOut, done) { tweens.push({ t0: performance.now(), dur, fn, ease, done }); }

const tmpV = new THREE.Vector3();
let last = performance.now();
const texQ = [];
function loop(now) {
  const rawMs = now - last;
  const frozen = now < hitstopUntil;
  if (frozen) for (const tw of tweens) tw.t0 += rawMs; // 타격 순간 시간이 멈춤
  const dt = frozen ? 0 : Math.min(0.05, rawMs / 1000); last = now;
  perfTick(rawMs, now);
  if (texQ.length) { try { texQ.shift()(); } catch (e) { console.warn('tex', e); } perf.skip = Math.max(perf.skip || 0, 1); }
  if (bakeQ.length) { try { bakeQ.shift()(); } catch (e) { console.warn('bake', e); } shadowDirty = true; perf.skip = 3; }
  if (tweens.length) shadowDirty = true;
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
  for (const f of flickers) {
    const k = 0.88 + 0.08 * Math.sin(t * 9 + f.ph) + 0.05 * Math.sin(t * 23 + f.ph * 2);
    if (f.l) f.l.intensity = f.base * k;
    f.sp.scale.setScalar(f.s * k);
    if (f.fl) f.fl.scale.set(1, 0.92 + 0.16 * k, 1);
  }
  for (const s of sways) {
    if (s.bob) { s.o.position.y = s.y0 + Math.sin(t * 0.4 + s.ph) * 0.4; continue; }
    if (s.cloth) { // 깃발 천이 부드럽게 일렁임
      const p = s.o.geometry.attributes.position, b = s.o.userData.base;
      for (let i = 0; i < p.count; i++) { const y = b[i * 3 + 1], depth = -y / 3; p.array[i * 3 + 2] = b[i * 3 + 2] + Math.sin(t * 1.6 + s.ph + y * 2.2 + b[i * 3] * 1.5) * 0.06 * depth; }
      p.needsUpdate = true; if ((Math.floor(t * 10) % 3) === 0) s.o.geometry.computeVertexNormals();
    }
  }
  if (dust) { dust.rotation.y = t * 0.01; dust.position.y = Math.sin(t * 0.2) * 0.2; }
  if (shaftDust && shaftDust.userData.seed.length) {             // 빛기둥 속 먼지: 원뿔을 따라 천천히 맴돎
    const P = shaftDust.geometry.attributes.position, sd = shaftDust.userData.seed;
    for (let i = 0; i < sd.length; i++) { const q = sd[i], k = (q.k + Math.sin(t * q.sp + q.ph) * 0.03 + 1) % 1, a = q.a + t * q.sp * 0.6, rr = q.rad * (0.25 + k * 0.85);
      P.setXYZ(i, 1.5 * (1 - k) + Math.cos(a) * rr, 14 * (1 - k) + 0.3, 4 * (1 - k) + Math.sin(a) * rr); }
    P.needsUpdate = true;
  }
  if (emblem) emblem.rotation.y = t * 0.25;
  for (const o of levers) { o.core.rotation.x = t * 0.9; o.core.rotation.y = t * 1.3; o.ring.rotation.x = Math.PI / 2 + Math.sin(t * 0.8 + o.sgn) * 0.35; o.ring.rotation.y = t * 0.6; o.orb.position.y = 0.66 + Math.sin(t * 1.5 + o.sgn + (o.kind === 'm' ? 0 : 1)) * 0.025; }
  for (const m of shaderMats) m.uniforms.time.value = t;
  if (shaft) shaft.material.uniforms.time.value = t;
  if (motes) {
    const p = motes.geometry.attributes.position;
    motes.userData.seed.forEach((s, i) => {
      const k = (t * s.sp * 0.35 + s.ph) % 1, op = s.o.pivot.position;
      p.setXYZ(i, op.x + Math.cos(s.a + t * 0.8) * (0.12 + s.r * k), 0.6 + k * 1.3, op.z + Math.sin(s.a + t * 0.8) * (0.12 + s.r * k));
    });
    p.needsUpdate = true;
  }
  for (const [, m] of cardMeshes) { if (m.userData.aura) m.userData.aura.material.opacity = 0.22 + 0.12 * Math.sin(t * 2 + m.position.x); tickCardFx(m, t); }
  if (grade) { grade.uniforms.time.value = t; grade.uniforms.flash.value = flash; grade.uniforms.ab.value = aberr; grade.uniforms.fcol.value.copy(flashCol); }
  if (!frozen) { flash *= 0.86; camShake *= 0.88; aberr *= 0.88; fovKick *= 0.86; }
  if (impactLight && impactLight.intensity > 0.05) impactLight.intensity *= 0.86; else if (impactLight) impactLight.intensity = 0;
  for (const [iid, m] of cardMeshes) {
    const u = m.material.uniforms, hv = hovered === m && !m.userData.busy;
    u.hl.value += ((hv ? 1 : 0) - u.hl.value) * 0.25;
    u.tgt.value = targets.has(iid) ? 1 : 0;
    u.sel.value = selectedIid === iid ? 1 : 0;
    const gl = m.userData.glow.material;
    gl.opacity = selectedIid === iid ? 0.8 + 0.2 * Math.sin(t * 5) : targets.has(iid) ? 0.6 + 0.35 * Math.sin(t * 7) : 0;
    gl.color.set(targets.has(iid) ? '#ff4a3a' : '#ffd34d');
    const by = m.userData.base ? m.userData.base.y : 0.085;
    const py = m.position.y, ps = m.scale.x;
    if (!m.userData.busy) m.position.y += ((hv ? by + 0.3 : by) - m.position.y) * 0.2;
    if (!m.userData.dying) m.scale.setScalar(m.scale.x + ((hv ? 1.35 : 1) - m.scale.x) * 0.2);
    if (Math.abs(m.position.y - py) > 1e-4 || Math.abs(m.scale.x - ps) > 1e-4) shadowDirty = true;
  }
  camBlend += ((mode === 'game' ? 1 : 0) - camBlend) * 0.04;
  camT += dt * 0.07;
  const orbit = new THREE.Vector3(Math.sin(camT) * 11, 7.2 + Math.sin(camT * 1.7) * 0.6, Math.cos(camT) * 11);
  const asp = cam.aspect, gh = asp < 0.8 ? 9.6 : GAME_CAM.y, gz = asp < 0.8 ? 6.4 : GAME_CAM.z;
  const game = new THREE.Vector3(0, gh * zoom, gz * zoom);          // 대전 중엔 마우스로 화면이 돌지 않음
  cam.position.copy(orbit.lerp(game, camBlend));
  if (camShake > 0.002) cam.position.add(new THREE.Vector3((Math.random() - 0.5) * camShake, (Math.random() - 0.5) * camShake, (Math.random() - 0.5) * camShake));
  cam.position.add(camPunch); if (!frozen) camPunch.multiplyScalar(0.82);
  if (cam.userData.fov0) { const f = cam.userData.fov0 - fovKick; if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); } }
  tmpV.set(0, 0, camBlend * 0.75); cam.lookAt(tmpV);
  if (shadowDirty && R.shadowMap.enabled) { R.shadowMap.needsUpdate = true; shadowDirty = false; }
  if (quality === 'low') R.render(scene, cam); else composer.render();
}

/* ---------------- 입력 ---------------- */
function pickAt(cx, cy) {
  ndc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, cam);
  const objs = [...cardMeshes.values()].filter(m => !m.userData.dying).concat(levers.map(l => l.hit), slotHits, pileHits);
  const hit = raycaster.intersectObjects(objs, false)[0];
  if (!hit) return null;
  const o = hit.object, d = o.userData;
  if (d.leverHit) return { lever: d.kind, side: d.sgn === 1 ? me : 1 - me, obj: o };
  if (d.pileHit) return { pile: d.pile, side: d.sgn === 1 ? me : 1 - me, obj: o };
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
  if (inst.hidden) return placeHidden(inst, kind, side, slot, quiet);
  const card = CS.CARDS.get(inst.cardId) || { id: inst.cardId, name: '삭제된 카드', type: kind === 'm' ? 'monster' : 'magic', rarity: 'N', emoji: '❔', bg: '#444444', hp: inst.hp || 1, atk: 0, traits: [] };
  const sgn = side === me ? 1 : -1, pos = slotPos(kind, sgn, slot);
  let m = cardMeshes.get(inst.iid);
  if (!m) {
    m = makeCardMesh(card); cardMeshes.set(inst.iid, m);
    m.userData.body.material = bodyMatsFor(sideBack[side === me ? 1 : -1], card && (card.rarity === 'UR' || card.rarity === 'LR'));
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
  Object.assign(m.userData, { kind, side, slot, iid: inst.iid, cardId: inst.cardId, trap: !!inst.trap, variant: inst.variant || '' });
  m.material.uniforms.ghost.value = inst.st && inst.st.stealth ? 1 : 0;
  if (inst.trap) { m.material.uniforms.rim.value = 0.55; m.material.uniforms.rimCol.value.set('#ff4fa0'); }
  const vcard = applyVariant(card, inst.variant);
  const key = cardKey(vcard, kind === 'm' ? inst : null) + '|' + (inst.variant || '');
  if (m.userData.key !== key) {
    m.userData.key = key; if (inst.variant) setHolo(m, vcard);
    setCardFx(m, vcard.fx);
    renderCard(vcard, kind === 'm' ? inst : null).then(cv => texQ.push(() => {
      // GPU 업로드를 한 프레임에 한 장씩 (여러 장이 한꺼번에 깔릴 때 멈칫 방지)
      if (m.userData.key !== key) return;
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = R.capabilities.getMaxAnisotropy();
      t.minFilter = THREE.LinearMipmapLinearFilter;
      R.initTexture(t);
      const old = m.material.uniforms.map.value; m.material.uniforms.map.value = t;
      if (old && old !== backT && ![...backTexCache.values()].includes(old)) old.dispose();
    }));
  }
}
// 상대 함정: 카드 정보 없이 뒷면으로 세트
function placeHidden(inst, kind, side, slot, quiet) {
  const sgn = side === me ? 1 : -1, pos = slotPos(kind, sgn, slot);
  let m = cardMeshes.get(inst.iid);
  if (!m) {
    m = makeCardMesh(null); cardMeshes.set(inst.iid, m);
    const bk = sideBack[side === me ? 1 : -1]; m.material.uniforms.map.value = backTexFor(bk); m.userData.body.material = bodyMatsFor(bk, false);
    m.userData.base = pos.clone(); m.userData.busy = true;
    m.position.set(pos.x, pos.y + 2, pos.z); m.rotation.y = Math.PI + (Math.random() - 0.5) * 0.6;
    const r0 = m.rotation.y;
    tween(420, k => { m.position.y = pos.y + 2 * (1 - k); m.rotation.y = Math.PI + (r0 - Math.PI) * (1 - k); }, easeIn, () => {
      m.userData.busy = false; if (!quiet) { sfx('place'); dust1(pos); burst(pos, '#ff4fa0', 18, 1.2, 0.07, 1); }
    });
    m.material.uniforms.rim.value = 0.25; m.material.uniforms.rimCol.value.set('#b04fff');
  }
  Object.assign(m.userData, { kind, side, slot, iid: inst.iid, cardId: null, hidden: true, key: 'hidden' });
}
// 같은 카드의 한정·특별 일러스트(바리에이션) 적용
export function applyVariant(card, vid) {
  if (!vid || !card || !card.variants) return card;
  const v = card.variants.find(x => x.id === vid); if (!v) return card;
  return { ...card, id: card.id + '~' + v.id, image: v.image || card.image, holo: v.holo && v.holo.length ? v.holo : card.holo, frame: v.frame || card.frame, fx: v.fx || card.fx, bg: v.bg || card.bg, variantName: v.name };
}
// 카드 위에 떠다니는 이펙트 (불꽃·벚꽃·번개 …)
const CARD_FX = { sparkle: ['#fff6c0', 1.2, 0.05], flame: ['#ff7a2a', -2.2, 0.08], frost: ['#a8e8ff', 0.3, 0.06], thunder: ['#bfa8ff', 0, 0.09], sakura: ['#ffb3d1', 0.6, 0.07], void: ['#9a4aff', -0.6, 0.09], gold: ['#ffd75e', 0.9, 0.06], rainbow: ['#ffffff', 0.8, 0.07] };
function setCardFx(m, kind) {
  if (m.userData.fxKind === kind) return;
  if (m.userData.fxPts) { m.remove(m.userData.fxPts); m.userData.fxPts.geometry.dispose(); m.userData.fxPts.material.dispose(); m.userData.fxPts = null; }
  m.userData.fxKind = kind;
  const d = CARD_FX[kind]; if (!d) return;
  const n = 26, geo = new THREE.BufferGeometry(), arr = new Float32Array(n * 3), seed = [];
  for (let i = 0; i < n; i++) seed.push({ x: (Math.random() - 0.5) * CARD_W * 1.1, z: (Math.random() - 0.5) * CARD_H * 1.1, ph: Math.random(), sp: 0.4 + Math.random() * 0.6 });
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: glowT, color: d[0], size: d[2], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexColors: false }));
  pts.userData = { seed, kind, d }; m.add(pts); m.userData.fxPts = pts;
}
function tickCardFx(m, t) {
  const pts = m.userData.fxPts; if (!pts) return;
  const p = pts.geometry.attributes.position, { seed, kind } = pts.userData;
  seed.forEach((s, i) => {
    const k = (t * s.sp * 0.5 + s.ph) % 1;
    let x = s.x, y = 0.02 + k * 0.45, z = s.z;
    if (kind === 'flame') { y = 0.02 + k * 0.5; x += Math.sin(t * 6 + i) * 0.02 * k; }
    else if (kind === 'sakura') { x += Math.sin(t * 1.5 + i) * 0.12 * k; z += k * 0.2; y = 0.5 - k * 0.45; }
    else if (kind === 'thunder') { y = 0.03; x = s.x + (Math.random() - 0.5) * 0.04; z = s.z + (Math.random() - 0.5) * 0.04; }
    else if (kind === 'void') { const a = t * 1.2 + i; x = Math.cos(a) * 0.45 * (1 - k * 0.6); z = Math.sin(a) * 0.55 * (1 - k * 0.6); y = 0.05 + k * 0.1; }
    p.setXYZ(i, x, y, z);
  });
  p.needsUpdate = true;
  if (kind === 'rainbow') pts.material.color.setHSL((t * 0.2) % 1, 1, 0.7);
  if (kind === 'thunder') pts.material.opacity = Math.random() < 0.15 ? 1 : 0.25;
}
function setStack(sgn, k, n) {
  shadowDirty = true;
  const st = stacks[`${sgn}|${k}`]; if (!st) return;
  const h = Math.min(0.5, n * 0.018);
  st.visible = n > 0; st.scale.y = Math.max(0.001, h); st.position.y = h / 2 + 0.01;
  labels[`${sgn}|${k}`].userData.set(`${k === 'grave' ? '묘지' : '덱'} ${n}`);
  labels[`${sgn}|${k}`].position.y = h + 0.35;
}
export function sync(v, meIdx) {
  shadowDirty = true;
  me = meIdx;
  setLayout(v.mode === 'team');
  if (v.backs) setSkins({ back: v.backs[meIdx], table: (v.tables || [])[meIdx] }, { back: v.backs[1 - meIdx], table: (v.tables || [])[1 - meIdx] });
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
// 🎨 꾸미기: 카드 뒷면 · 테이블 (내 쪽/상대 쪽)
const backTexCache = new Map(), bodyMatCache = new Map();
let sideBack = { 1: '', '-1': '' }, sideTable = { 1: 'table_emerald', '-1': 'table_emerald' };
const cosDef = id => (CS.META && CS.META.cosmetics || []).find(c => c.id === id);
function backTexFor(id) {
  if (!id || id === 'back_classic' && !cosDef(id)) return backT;
  if (!backTexCache.has(id)) { const t = new THREE.CanvasTexture(drawBack(cosDef(id), 512, 716)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; backTexCache.set(id, t); }
  return backTexCache.get(id);
}
function bodyMatsFor(id, rare) {
  const k = id + '|' + (rare ? 1 : 0);
  if (!bodyMatCache.has(k)) {
    const arr = bodyMats.slice(); arr[3] = new THREE.MeshPhysicalMaterial({ map: backTexFor(id), roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.12 });
    if (rare) { const e = M.cardGild; arr[0] = arr[1] = arr[4] = arr[5] = e; }
    bodyMatCache.set(k, arr);
  }
  return bodyMatCache.get(k);
}
function tableCols(id, mine) {
  const d = cosDef(id);
  if (!d || id === 'table_emerald') return mine ? ['#10303e', '#14485a'] : ['#5a1834', '#3a1430'];
  return [d.c2, d.c1];
}
export function setSkins(cos, op) {
  if (!R) return;
  const mb = (cos && cos.back) || 'back_classic', mt = (cos && cos.table) || 'table_emerald';
  const ob = (op && op.back) || 'back_classic', ot = (op && op.table) || 'table_emerald';
  if (sideBack[1] !== mb || sideBack[-1] !== ob) {
    sideBack[1] = mb; sideBack[-1] = ob;
    for (const sgn of [1, -1]) for (const k of ['deck', 'grave']) { const st = stacks[`${sgn}|${k}`]; if (st) { st.material[2].map = backTexFor(sideBack[sgn]); st.material[2].needsUpdate = true; } }
  }
  const key = mt + '|' + ot;
  if (matCols !== key && M.felt) {
    matCols = key;
    lastCols = { me: tableCols(mt, true), op: tableCols(ot, false) };
    texQ.push(() => { const t = matTex(lastCols); t.repeat.set(1 / MAT_W, 1 / MAT_D); t.offset.set(0.5, 0.5); const old = M.felt.map; M.felt.map = t; M.felt.needsUpdate = true; if (old) old.dispose(); shadowDirty = true; });
  }
}
export function clearBoard() { sync({ sides: [] }, me); targets.clear(); selectedIid = null; }
let lastLamp = 0;
export function setLamps(active) {
  if (active !== lastLamp && active && sweep) {
    const sgn = active; sweep.material.color.set(sgn === 1 ? '#ffd38a' : '#ff8aa8');
    tween(900, k => { sweep.position.z = sgn * (5.4 - k * 5.2); sweep.material.opacity = Math.sin(k * Math.PI) * 0.9; }, easeIO, () => { sweep.material.opacity = 0; });
  }
  lastLamp = active;
  for (const sgn of [1, -1]) {
    const on = active === sgn;
    turnStrips[sgn].forEach(m => { m.emissiveIntensity = on ? 2.4 : 0.05; });
    lampLights[sgn].intensity = on ? 3 : 0;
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
function shock(pos, color = '#fff0c0', size = 1.6) {
  const r = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.32, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  r.position.set(pos.x, 0.12, pos.z); scene.add(r);
  tween(450, k => { r.scale.setScalar(1 + k * size * 2); r.material.opacity = (1 - k) * 0.9; }, easeOut, () => { scene.remove(r); r.material.dispose(); r.geometry.dispose(); });
}
function slashTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 512, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); g.moveTo(0, 150); g.quadraticCurveTo(256, 30, 512, 150); g.quadraticCurveTo(256, 80, 0, 150); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// 타격 한 방: 히트스톱 + 카메라 펀치 + 화각 킥 + 색수차 + 조명
function impact(pos, power = 1, col = '#ffd0a0') {
  if (!pos) return;
  hitstopUntil = Math.max(hitstopUntil, performance.now() + 55 + power * 55);
  const dir = new THREE.Vector3().subVectors(new THREE.Vector3(pos.x, pos.y, pos.z), cam.position).normalize();
  camPunch.addScaledVector(dir, 0.22 * power);
  camShake = Math.max(camShake, 0.12 * power); fovKick = Math.max(fovKick, 2.6 * power); aberr = Math.max(aberr, 0.9 * power);
  flash = Math.max(flash, 0.08 * power); flashCol.set(col).lerp(new THREE.Color('#ffffff'), 0.4);
  if (impactLight) { impactLight.color.set(col); impactLight.position.set(pos.x, 0.9, pos.z); impactLight.intensity = 26 * power; }
}
function slash(pos, color = '#fff2c0', scale = 1.6) {
  const mt = new THREE.MeshBasicMaterial({ map: slashT, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const sl = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8).rotateX(-Math.PI / 2), mt);
  sl.position.set(pos.x, 0.35, pos.z); sl.rotation.y = Math.random() * Math.PI; scene.add(sl);
  tween(260, k => { sl.scale.set(scale * (0.4 + k * 0.9), 1, scale * (0.6 + k * 0.5)); mt.opacity = 1 - k * k; }, easeOut, () => { scene.remove(sl); mt.dispose(); sl.geometry.dispose(); });
}
function pillar(pos, color = '#ffd75e', h = 4, dur = 900) {
  const mt = new THREE.ShaderMaterial({ uniforms: { col: { value: new THREE.Color(color) }, op: { value: 1 }, time: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 col; uniform float op,time; varying vec2 vUv; void main(){ float a=(1.-vUv.y)*(.6+.4*sin(vUv.x*40.+time*8.)); a*=smoothstep(0.,.08,vUv.y); gl_FragColor=vec4(col*1.6,a*op); }' });
  shaderMats.add(mt);
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, h, 32, 1, true), mt);
  p.position.set(pos.x, h / 2, pos.z); scene.add(p);
  tween(dur, k => { const w = k < 0.2 ? k / 0.2 : 1; p.scale.set(0.2 + w * 0.8 + k * 0.4, 1, 0.2 + w * 0.8 + k * 0.4); mt.uniforms.op.value = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4; }, k => k,
    () => { scene.remove(p); shaderMats.delete(mt); mt.dispose(); p.geometry.dispose(); });
}
// 잔상 (돌진할 때)
function afterimage(m) {
  const mt = new THREE.MeshBasicMaterial({ map: m.material.uniforms.map.value, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const gh = new THREE.Mesh(cardGeo, mt); gh.position.copy(m.position); gh.rotation.copy(m.rotation); gh.scale.copy(m.scale); scene.add(gh);
  tween(260, k => { mt.opacity = 0.45 * (1 - k); gh.scale.setScalar(m.scale.x * (1 + k * 0.15)); }, easeOut, () => { scene.remove(gh); mt.dispose(); });
}
// 카드가 유리처럼 산산조각
function shatter(m, color = '#ff7a4a', onDone) {
  const tex = m.material.uniforms.map.value, from = m.position.clone(), NX = 5, NZ = 7, shards = [];
  for (let ix = 0; ix < NX; ix++) for (let iz = 0; iz < NZ; iz++) {
    const w = CARD_W / NX, h = CARD_H / NZ, geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (ix + uv.getX(i)) / NX, 1 - (iz + 1 - uv.getY(i)) / NZ);
    geo.rotateX(-Math.PI / 2);
    const mt = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false });
    const s = new THREE.Mesh(geo, mt);
    const ox = -CARD_W / 2 + w * (ix + 0.5), oz = -CARD_H / 2 + h * (iz + 0.5);
    s.position.set(from.x + ox, from.y + 0.05, from.z + oz); scene.add(s);
    const v = new THREE.Vector3(ox * 7 + (Math.random() - 0.5) * 2, 2.4 + Math.random() * 2.6, oz * 6 + (Math.random() - 0.5) * 2);
    shards.push({ s, mt, v, rv: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14) });
  }
  burst(from, color, 60, 3.6, 0.07, 6); burst(from, '#ffffff', 26, 2.6, 0.12, 2);
  let lastK = 0;
  tween(1300, k => {
    const dt = (k - lastK) * 1.3; lastK = k;
    for (const sh of shards) {
      sh.v.y -= 9 * dt; sh.s.position.addScaledVector(sh.v, dt);
      if (sh.s.position.y < 0.03) { sh.s.position.y = 0.03; sh.v.y *= -0.3; sh.v.x *= 0.7; sh.v.z *= 0.7; sh.rv.multiplyScalar(0.6); }
      sh.s.rotation.x += sh.rv.x * dt; sh.s.rotation.y += sh.rv.y * dt; sh.s.rotation.z += sh.rv.z * dt;
      sh.mt.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    }
  }, k => k, () => { for (const sh of shards) { scene.remove(sh.s); sh.s.geometry.dispose(); sh.mt.dispose(); } onDone && onDone(); });
}
const emitFx = f => { try { handlers.fx && handlers.fx(f); } catch (e) { console.error(e); } };
export const onFxEvent = f => { handlers.fx = f; };
function dissolve(m, col, dur, onDone) {
  m.material.uniforms.burnCol.value.set(col);
  tween(dur, k => { m.material.uniforms.burn.value = k; }, k => k, onDone);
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
  // 오브가 번쩍이며 맥동
  tween(520, k => { const s = 1 + Math.sin(k * Math.PI) * 0.35; l.orb.scale.setScalar(s); l.sp.scale.setScalar(1.3 + Math.sin(k * Math.PI) * 1.4); l.light.intensity = 1.5 + Math.sin(k * Math.PI) * 6; l.orb.material.emissiveIntensity = 0.9 + Math.sin(k * Math.PI) * 2.5; }, easeOut,
    () => { l.orb.scale.setScalar(1); l.sp.scale.setScalar(1.3); l.light.intensity = 1.5; l.orb.material.emissiveIntensity = 0.9; });
  const back = new THREE.Mesh(cardGeo, new THREE.MeshBasicMaterial({ map: backTexFor(sideBack[sgn]), transparent: true, side: THREE.DoubleSide }));
  const from = l.pivot.position.clone().add(new THREE.Vector3(0, 0.66, 0)), to = new THREE.Vector3(sgn * 1.5, 1.4, sgn * 3.2);
  back.position.copy(from); scene.add(back);
  burst(from, kind === 'm' ? '#ff7a5a' : '#5ac8ff', 16, 1.2, 0.08);
  tween(600, k => { back.position.lerpVectors(from, to, k); back.position.y += Math.sin(k * Math.PI) * 0.8; back.rotation.z = k * Math.PI * 2; back.material.opacity = k > 0.8 ? (1 - k) / 0.2 : 1; }, easeOut,
    () => { scene.remove(back); back.material.dispose(); });
}
const ST_FX = { poison: ['☠ 독', '#7dff6a'], burn: ['🔥 화상', '#ff9a4a'], stun: ['❄ 빙결', '#9fe6ff'], silence: ['🔇 봉인', '#c9a8ff'], vuln: ['🎯 표식', '#ff7a7a'], taunt: ['📣 도발', '#ffd34d'], stealth: ['👁 은신', '#cccccc'], cleanse: ['✨ 정화', '#ffffff'] };
const FX_DUR = { attack: 560, dmg: 300, miss: 340, block: 220, death: 950, ability: 1150, magic: 1100, heal: 260, revive: 750, shield: 250, atk: 230, return: 420, draw: 220, destroy: 520, pull: 120, fail: 300, status: 280, crit: 260, immune: 220, endure: 520, trap: 2100, negate: 750 };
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
      const back = a.clone().add(a.clone().sub(b).setLength(0.35)); let gi = 0;
      sfx('whoosh');
      // 1) 뒤로 당겼다가
      tween(130, k => { m.position.lerpVectors(a, back, k); m.position.y = a.y + k * 0.35; m.rotation.x = -k * 0.35; }, easeOut, () => {
        // 2) 잔상 남기며 돌진
        tween(150, k => { m.position.lerpVectors(back, b, k * 0.78); m.position.y = a.y + 0.35 - k * 0.15; m.rotation.x = -0.35 + k * 0.6; if (gi++ % 2 === 0) afterimage(m); }, easeIn, () => {
          // 3) 쾅!
          sfx('slam'); slash(b); impact(b, 0.85);
          burst(b, '#fff0c0', 18, 2.2, 0.13); burst(b, '#ffb050', 34, 4.2, 0.045, 7); shock(b, '#fff0c0', 2.2);
          tween(260, k => { m.position.lerpVectors(b, a, 0.22 + k * 0.78); m.position.y = a.y + (1 - k) * 0.2; m.rotation.x = 0.25 * (1 - k); m.rotation.y = r0; }, easeOut, () => { m.position.copy(a); m.rotation.x = 0; m.userData.busy = false; });
        });
      });
      break;
    }
    case 'dmg':
      if (!pos) break;
      floatText(pos, `-${f.v}`, f.magic ? '#c08bff' : f.status === 'poison' ? '#7dff6a' : f.status === 'burn' ? '#ff9a4a' : f.thorns || f.counter ? '#9aff7a' : '#ff5a4a', f.v >= 4);
      shake(m); burst(pos, f.magic ? '#b07bff' : f.status === 'poison' ? '#6aff5a' : '#ff4a3a', 24);
      if (f.v >= 4) { impact(pos, Math.min(1.4, 0.5 + f.v * 0.08), '#ff6a4a'); shock(pos, '#ff6a4a', 2.4); }
      else if (f.v > 0 && (f.magic || f.thorns || f.counter)) impact(pos, 0.35, f.magic ? '#c08bff' : '#9aff7a');
      if (f.magic || f.thorns || f.status) sfx('hit');
      break;
    case 'crit': if (pos) { floatText({ x: pos.x, y: pos.y + 0.35, z: pos.z }, 'CRITICAL!', '#ffe14a', true); impact(pos, 1.5, '#ffe14a'); hitstopUntil = performance.now() + 200; slash(pos, '#ffe14a', 2.4); setTimeout(() => slash(pos, '#ffffff', 2), 60); sfx('crit'); emitFx(f); } break;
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
    case 'revive': if (pos) { floatText(pos, '부활!', '#ffe27a', true); burst(pos, '#ffe27a', 70, 2.8, 0.12, 1); shock(pos, '#ffe27a', 2.6); pillar(pos, '#ffe27a', 5, 900); impact(pos, 0.6, '#ffe27a'); sfx('revive'); emitFx(f); } break;
    case 'ability': if (pos) {
      emitFx(f); pillar(pos, '#ffcf6b', 4.5, 1000); shock(pos, '#ffcf6b', 2);
      floatText(pos, f.name, '#ffcf6b', true); burst(pos, '#c98bff', 44, 2.2, 0.1, 1); sfx('ability');
      m.userData.busy = true; const b = pos.clone();
      tween(450, k => { m.position.y = b.y + Math.sin(k * Math.PI) * 0.4; m.rotation.y = Math.sin(k * Math.PI * 2) * 0.15; }, easeIO, () => { m.position.copy(b); m.rotation.y = 0; m.userData.busy = false; });
    } break;
    case 'magic': case 'destroy': {
      if (!m) break;
      cardMeshes.delete(f.iid); m.userData.dying = true;
      const b = m.position.clone();
      if (f.t === 'magic') { emitFx(f); pillar(b, '#7ff0d8', 5, 1000); impact(b, 0.5, '#7ff0d8'); floatText(b, f.name, '#7ff0d8', true); sfx('magic'); } else { floatText(b, f.stolen ? '강탈!' : '파괴!', '#ff7a6a', true); impact(b, 0.6, '#ff7a6a'); sfx('death'); }
      shock(b, f.t === 'magic' ? '#7ff0d8' : '#ff7a6a', 1.8);
      tween(650, k => { m.position.y = b.y + Math.sin(k * Math.PI / 2) * 0.9; m.rotation.y = k * Math.PI * 1.2; }, easeOut);
      dissolve(m, f.t === 'magic' ? '#4affd8' : '#ff5a2a', 650, () => { burst(m.position, f.t === 'magic' ? '#7ff0d8' : '#ff7a6a', 50, 2.6, 0.1, 1); disposeCard(m); });
      break;
    }
    case 'death': {
      if (!m) break;
      cardMeshes.delete(f.iid); m.userData.dying = true;
      const sgn = f.side === me ? 1 : -1, from = m.position.clone(), to = gravePos(sgn).add(new THREE.Vector3(0, 0.1, 0));
      sfx('shatter'); impact(from, 1.25, '#ff5a2a'); shock(from, '#ff7a4a', 2.6); shock(from, '#ffffff', 1.4);
      emitFx(f);
      m.visible = false;
      // 카드가 유리처럼 산산조각 나고, 불씨가 묘지로 흘러감
      shatter(m, '#ff7a4a');
      setTimeout(() => {
        disposeCard(m);
        const embers = 18;
        for (let i = 0; i < embers; i++) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: i % 2 ? '#ffb050' : '#ff5a2a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
          const st = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.1, (Math.random() - 0.5) * 0.8)); sp.position.copy(st); sp.scale.setScalar(0.12); scene.add(sp);
          const mid = st.clone().lerp(to, 0.5).add(new THREE.Vector3(0, 0.8 + Math.random() * 0.6, 0));
          tween(700 + i * 25, k => { const a = st.clone().lerp(mid, k), b = mid.clone().lerp(to, k); sp.position.copy(a.lerp(b, k)); sp.material.opacity = 1 - k * 0.6; sp.scale.setScalar(0.12 * (1 - k * 0.6)); }, easeIO,
            () => { scene.remove(sp); sp.material.dispose(); });
        }
        setTimeout(() => { burst(to, '#9a7aff', 30, 1.4, 0.1, 1); shock(to, '#9a7aff', 1.2); }, 750);
      }, 120);
      break;
    }
    case 'trap': {
      emitFx(f);
      if (!m) break;
      cardMeshes.delete(f.iid); m.userData.dying = true; m.userData.busy = true;
      const card = CS.CARDS.get(f.cardId), b = m.position.clone(), up = new THREE.Vector3(b.x * 0.6, 1.5, b.z * 0.55);
      sfx('trap'); camShake = 0.2; flash = 0.25; flashCol.set('#ff3a8a'); aberr = 1.2;
      burst(b, '#ff4fa0', 40, 2.6, 0.1, 1); shock(b, '#ff4fa0', 2.4);
      m.material.uniforms.rim.value = 1; m.material.uniforms.rimCol.value.set('#ff2a7a');
      const faceP = card ? renderCard(card, null) : Promise.resolve(null);
      let swapped = false;
      // 떠오르며 뒤집힘(납작해졌다가 앞면으로)
      tween(520, k => {
        m.position.lerpVectors(b, up, k); m.scale.set(1 + k * 0.7, 1, 1 + k * 0.7);
        const fl = Math.cos(k * Math.PI); m.scale.x = (1 + k * 0.7) * Math.max(0.02, Math.abs(fl));
        if (!swapped && k >= 0.5) {
          swapped = true; m.rotation.y = 0;
          faceP.then(cv => { if (!cv) return; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; m.material.uniforms.map.value = t; });
          if (card) setHolo(m, card);
        }
      }, easeIO, () => {
        sfx('slam'); impact(up, 1.3, '#ff3a8a'); pillar(b, '#ff4fa0', 6, 1200); shock(b, '#ffffff', 3);
        burst(up, '#ff7ac0', 70, 4, 0.09, 3);
        setTimeout(() => {
          dissolve(m, '#ff2a7a', 600, () => { burst(m.position, '#ff7ac0', 50, 2.6, 0.1, 1); disposeCard(m); });
        }, 900);
      });
      break;
    }
    case 'negate': {
      emitFx(f);
      const p = pos || new THREE.Vector3(0, 0.1, 0);
      floatText(p, f.label || '무효!', '#ff9ad0', true); shock(p, '#ff4fa0', 3); shock(p, '#ffffff', 1.6); impact(p, 0.9, '#ff4fa0'); sfx('negate');
      if (m) { m.userData.busy = true; const bb = pos.clone(); tween(400, k => { m.position.x = bb.x + Math.sin(k * 50) * 0.08 * (1 - k); }, k => k, () => { m.position.copy(bb); m.userData.busy = false; }); }
      break;
    }
    case 'return': { const p = gravePos(f.side === me ? 1 : -1); floatText(p, `↩ ${f.name}`, '#ffe27a', true); burst(p, '#ffe27a', 40, 2, 0.1, 1); sfx('revive'); break; }
    case 'draw': { const p = deckPos(f.side === me ? 1 : -1); floatText(p, '+1 장', '#ffe08a'); sfx('flip'); break; }
  }
}
export function demoIids() { return [...cardMeshes.keys()]; }
export function screenOf(iid) {
  const m = cardMeshes.get(iid); if (!m) return null;
  const v = (m.userData.base || m.position).clone().project(cam);
  return { x: (v.x + 1) / 2 * window.innerWidth, y: (1 - v.y) / 2 * window.innerHeight };
}
