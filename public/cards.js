// 카드 렌더링(캔버스) + 홀로 마스크 생성 + DOM 카드 컴포넌트
export const state = { META: null, CARDS: new Map() };
export const CW = 250, CH = 350;
export const ART = { x: 15, y: 42, w: 220, h: 150 };

const RAR = {
  N: { a: '#a7adb7', b: '#4a4f58', t: '#eef1f5' },
  R: { a: '#5cb2ff', b: '#1b4f99', t: '#e3f2ff' },
  SR: { a: '#c77dff', b: '#5a1f9a', t: '#f6ebff' },
  UR: { a: '#ffd75e', b: '#a06a0c', t: '#fff8dc' },
  LR: { a: '#ff6fa5', b: '#4b2bd1', t: '#ffffff' },
};
export const RARITY_COLOR = Object.fromEntries(Object.entries(RAR).map(([k, v]) => [k, v.a]));

export const PATTERN_NAMES = {
  rainbow: '풀 레인보우', galaxy: '갤럭시', sparkle: '글리터', lines: '사선 포일', vlines: '세로 포일', cracked: '크랙 아이스',
  sunburst: '선버스트', waves: '웨이브', checker: '체커', pixel: '픽셀', hex: '벌집', stars: '별무리', hearts: '하트',
  rings: '동심원', scales: '비늘', diamonds: '다이아', confetti: '컨페티', aurora: '오로라 커튼', zigzag: '지그재그',
  dots: '하프톤 도트', lattice: '격자 세공', petals: '꽃잎 흩날림', lightning: '번개', circuit: '회로', feathers: '깃털',
  swirl: '소용돌이', shards: '프리즘 조각', bubbles: '비눗방울', nova: '노바 폭발', weave: '직조', custom: '✚ 직접 업로드',
};
export const PALETTE_NAMES = { rainbow: '무지개', gold: '골드', silver: '실버', aurora: '오로라', fire: '파이어', ice: '아이스', pink: '핑크', emerald: '에메랄드',
  sunset: '선셋', ocean: '오션', toxic: '톡식', royal: '로열', candy: '캔디', prism: '파스텔 프리즘', blood: '블러드', mono: '모노크롬' };
export const AREA_NAMES = { all: '카드 전체', art: '일러스트만', frame: '테두리·글상자만' };
export const PALETTE_STOPS = {
  rainbow: ['#ff3b3b', '#ffb03b', '#f7ff3b', '#3bff6e', '#3bd8ff', '#6b3bff', '#ff3bd5', '#ff3b3b'],
  gold: ['#7a5410', '#ffd76a', '#fff3c4', '#c99a2e', '#ffe08a', '#7a5410'],
  silver: ['#6e7680', '#e9eef5', '#ffffff', '#9aa4b0', '#dfe6ee', '#6e7680'],
  aurora: ['#00ffa3', '#00c2ff', '#7a5cff', '#ff5cf0', '#00ffa3'],
  fire: ['#ff2a00', '#ff8a00', '#ffe600', '#ff4d00', '#ff2a00'],
  ice: ['#c8f4ff', '#5fd0ff', '#ffffff', '#8fb8ff', '#c8f4ff'],
  pink: ['#ff7ab6', '#ffd1e8', '#ff4f9a', '#ffc2f0', '#ff7ab6'],
  emerald: ['#0f8a4a', '#55ffa8', '#d6ffe9', '#1fbf6a', '#0f8a4a'],
  sunset: ['#ff5e62', '#ff9966', '#ffd86b', '#ff6a88', '#ff5e62'],
  ocean: ['#00c6ff', '#0072ff', '#7af0ff', '#0050aa', '#00c6ff'],
  toxic: ['#a8ff00', '#20ff70', '#e8ff5a', '#00c060', '#a8ff00'],
  royal: ['#5a1aff', '#ffd75e', '#9a5aff', '#fff0b0', '#5a1aff'],
  candy: ['#ff9ad5', '#9ae6ff', '#fff59a', '#c09aff', '#ff9ad5'],
  prism: ['#ffb3ba', '#ffdfba', '#ffffba', '#baffc9', '#bae1ff', '#e0baff', '#ffb3ba'],
  blood: ['#5a0000', '#ff1a1a', '#ff8a8a', '#8a0000', '#5a0000'],
  mono: ['#202020', '#ffffff', '#7a7a7a', '#ffffff', '#202020'],
};
export const paletteCss = n => `linear-gradient(115deg,${(PALETTE_STOPS[n] || PALETTE_STOPS.rainbow).join(',')})`;
export function palCanvas(n) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 2;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 256, 0);
  const s = PALETTE_STOPS[n] || PALETTE_STOPS.rainbow;
  s.forEach((col, i) => gr.addColorStop(i / (s.length - 1), col));
  g.fillStyle = gr; g.fillRect(0, 0, 256, 2);
  return c;
}

const fontsReady = (async () => {
  try {
    await Promise.all([document.fonts.load('700 15px Pretendard'), document.fonts.load('400 10px Pretendard')]);
  } catch (e) {}
})();

const imgs = new Map();
export function loadImg(src) {
  if (!src) return Promise.resolve(null);
  if (imgs.has(src)) return imgs.get(src);
  const p = new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  imgs.set(src, p);
  return p;
}

const fill = (d, v, v2) => d.replace(/\{v\}/g, v).replace(/\{v2\}/g, v2 != null ? v2 : '?').replace(/\{v4\}/g, Math.max(1, Math.round(v / 4))).replace(/\{vh\}/g, Math.ceil(v / 2));
export function describe(card) {
  const M = state.META, out = [];
  if (!M || !card) return out;
  if (card.type === 'monster') {
    for (const t of card.traits || []) {
      const d = M.traits[t.kind]; if (!d) continue;
      out.push({ i: d.icon, h: `${d.label}${d.novalue ? '' : ' ' + t.value + (d.unit || '')}`, d: fill(d.desc, t.value, t.value2 != null ? t.value2 : d.v2def), c: '#8fd0ff', tag: '특성' });
    }
    if (card.ability) {
      const d = M.abilities[card.ability.kind];
      if (d) {
        const ab = card.ability, extra = [ab.uses ? `한 판에 ${ab.uses}번` : '', ab.free && !d.free ? '도발·은신 무시' : ''].filter(Boolean).join(' · ');
        out.push({ i: d.icon, h: card.ability.name, d: fill(d.desc, ab.value, ab.value2 != null ? ab.value2 : d.v2def) + (extra ? ` (${extra})` : ''), c: '#ffcf6b', tag: '능력' });
      }
    }
    if (!out.length) out.push({ i: '•', h: '일반 몬스터', d: '특성과 특수능력이 없는 몬스터', c: '#ccc' });
  } else if (card.type === 'trap') {
    const tr = M.triggers && M.triggers[card.trigger && card.trigger.kind];
    if (tr) out.push({ i: tr.icon, h: '발동: ' + tr.label, d: tr.desc, c: '#ff8ab8', tag: '조건' });
    const ek = card.effect && card.effect.kind;
    const d = (M.trapEffects && M.trapEffects[ek]) || M.magics[ek];
    if (d) out.push({ i: d.icon, h: d.label, d: fill(d.desc, card.effect.value), c: '#e6b3ff', tag: '함정' });
  } else {
    const d = M.magics[card.effect && card.effect.kind];
    if (d) out.push({ i: d.icon, h: d.label, d: fill(d.desc, card.effect.value), c: '#7ff0d8', tag: '마법' });
  }
  return out;
}
export function statusList(inst) {
  const st = inst && inst.st; if (!st) return [];
  const M = state.META ? state.META.statuses : {};
  const o = [];
  if (st.poison) o.push({ k: 'poison', i: '☠️', v: st.poison, c: '#7dff6a', l: `독 ${st.poison}` });
  if (st.burnT) o.push({ k: 'burn', i: '🔥', v: st.burn, c: '#ff9a4a', l: `화상 ${st.burn} (${st.burnT}턴)` });
  if (st.stun) o.push(st.over ? { k: 'stun', i: '🔋', v: '', c: '#ffb04a', l: '과열 (다음 내 턴 행동 불가)' } : { k: 'stun', i: '❄️', v: '', c: '#9fe6ff', l: '빙결 (행동 불가)' });
  if (st.silence) o.push({ k: 'silence', i: '🔇', v: st.silence, c: '#c9a8ff', l: `봉인 ${st.silence}턴` });
  if (st.vuln) o.push({ k: 'vuln', i: '🎯', v: st.vuln, c: '#ff7a7a', l: `표식 +${st.vuln}` });
  if (st.fear) o.push({ k: 'fear', i: '😱', v: '', c: '#ffd36b', l: '놀람 (다음 행동 50% 실패)' });
  if (st.clingT) o.push({ k: 'cling', i: '🍋', v: st.cling, c: '#ffe14a', l: `들러붙음 ${st.cling} (${st.clingT}턴)` });
  if (st.empT) o.push({ k: 'emp', i: '📢', v: st.emp, c: '#ffb36b', l: `강화 공격력 +${st.emp}` });
  if (st.tired) o.push({ k: 'tired', i: '💤', v: '', c: '#aab', l: '이번 턴 행동 불가' });
  if (st.charge) o.push({ k: 'charge', i: '💣', v: '', c: '#ff7a3a', l: '폭발 충전 중! 다음 턴 시작에 터짐 (지금 쓰러뜨리면 불발)' });
  if (st.reflect) o.push({ k: 'reflect', i: '🪞', v: '', c: '#bfe3ff', l: '반사 (다음 공격·능력 1번 되돌림)' });
  if (st.bounty) o.push({ k: 'bounty', i: '💰', v: st.bounty, c: '#ffd75e', l: `현상금 — 쓰러뜨린 쪽 예비 카드 +${st.bounty}` });
  if (st.taunt || (inst.traits || []).some(t => t.kind === 'taunt')) o.push({ k: 'taunt', i: '📣', v: '', c: '#ffd34d', l: '도발' });
  if (st.stealth) o.push({ k: 'stealth', i: '👁️', v: '', c: '#bbb', l: '은신' });
  return o;
}

/* ---------------- 캔버스 카드 (고해상도) ---------------- */
function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function shade(hex, amt) {
  const n = parseInt((hex || '#555555').slice(1), 16);
  const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
  const f = v => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
  return `rgb(${f(r)},${f(gg)},${f(b)})`;
}
function wrap(g, text, maxW) {
  const words = String(text).split(' '), lines = []; let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (g.measureText(test).width <= maxW) { line = test; continue; }
    if (line) lines.push(line);
    if (g.measureText(w).width > maxW) {
      let cur = '';
      for (const ch of w) { if (g.measureText(cur + ch).width > maxW) { lines.push(cur); cur = ch; } else cur += ch; }
      line = cur;
    } else line = w;
  }
  if (line) lines.push(line);
  return lines;
}
function fitText(g, text, x, y, maxW, size, weight, col) {
  let s = size;
  do { g.font = `${weight} ${s}px Pretendard, sans-serif`; s -= 0.5; } while (g.measureText(text).width > maxW && s > 8);
  g.fillStyle = col; g.fillText(text, x, y);
}
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
function gem(g, x, y, r, c1, c2) {
  g.save(); g.translate(x, y);
  g.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + Math.PI / 6; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath();
  const gr = g.createLinearGradient(-r, -r, r, r); gr.addColorStop(0, c1); gr.addColorStop(0.5, c2); gr.addColorStop(1, shade(c2, -0.4));
  g.fillStyle = gr; g.fill(); g.lineWidth = 1.2; g.strokeStyle = 'rgba(255,255,255,.8)'; g.stroke();
  g.beginPath(); g.moveTo(-r * 0.5, -r * 0.55); g.lineTo(r * 0.15, -r * 0.7); g.lineTo(-r * 0.1, -r * 0.1); g.closePath();
  g.fillStyle = 'rgba(255,255,255,.55)'; g.fill();
  g.restore();
}
function heartPath(g, x, y, s) {
  g.beginPath(); g.moveTo(x, y + s * 0.35);
  g.bezierCurveTo(x, y - s * 0.05, x - s * 0.62, y - s * 0.05, x - s * 0.62, y + s * 0.38);
  g.bezierCurveTo(x - s * 0.62, y + s * 0.68, x - s * 0.2, y + s * 0.82, x, y + s * 1.0);
  g.bezierCurveTo(x + s * 0.2, y + s * 0.82, x + s * 0.62, y + s * 0.68, x + s * 0.62, y + s * 0.38);
  g.bezierCurveTo(x + s * 0.62, y - s * 0.05, x, y - s * 0.05, x, y + s * 0.35); g.closePath();
}
// 공격력 문장: 대각선으로 놓인 검 + 앞쪽 둥근 배지 (숫자는 배지 안)
function drawSwordBadge(g, cx, cy) {
  g.save(); g.translate(cx, cy); g.rotate(-Math.PI / 4);
  // 칼날 (위로 뻗은 검끝)
  const bl = g.createLinearGradient(-4, 0, 4, 0); bl.addColorStop(0, '#9aa4b2'); bl.addColorStop(0.45, '#ffffff'); bl.addColorStop(0.55, '#cfd6e0'); bl.addColorStop(1, '#6a7384');
  g.beginPath(); g.moveTo(-4, -4); g.lineTo(-4, -22); g.lineTo(0, -29); g.lineTo(4, -22); g.lineTo(4, -4); g.closePath();
  g.fillStyle = bl; g.fill(); g.lineWidth = 1; g.strokeStyle = 'rgba(30,30,40,.8)'; g.stroke();
  g.beginPath(); g.moveTo(0, -6); g.lineTo(0, -26); g.strokeStyle = 'rgba(90,100,115,.7)'; g.lineWidth = 0.8; g.stroke(); // 혈조
  // 코등이 (금색 가로대)
  const gd = g.createLinearGradient(0, 13, 0, 18); gd.addColorStop(0, '#fff0b0'); gd.addColorStop(0.5, '#d9a12a'); gd.addColorStop(1, '#7a4a05');
  rr(g, -12, 12, 24, 5, 2.5); g.fillStyle = gd; g.fill(); g.strokeStyle = 'rgba(40,20,0,.85)'; g.lineWidth = 0.9; g.stroke();
  // 손잡이 + 폼멜
  rr(g, -2.6, 17, 5.2, 9, 1.5); g.fillStyle = '#5a2a12'; g.fill(); g.strokeStyle = 'rgba(20,8,0,.9)'; g.stroke();
  for (const y of [19.5, 22, 24.5]) { g.beginPath(); g.moveTo(-2.6, y); g.lineTo(2.6, y - 1.2); g.strokeStyle = 'rgba(255,200,140,.35)'; g.lineWidth = 0.7; g.stroke(); }
  g.beginPath(); g.arc(0, 28.5, 3.2, 0, Math.PI * 2); g.fillStyle = gd; g.fill(); g.strokeStyle = 'rgba(40,20,0,.85)'; g.lineWidth = 0.9; g.stroke();
  g.restore();
  // 앞쪽 배지
  g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 4;
  const ag = g.createRadialGradient(cx - 4, cy - 5, 2, cx, cy, 15); ag.addColorStop(0, '#ffb070'); ag.addColorStop(0.55, '#d2461a'); ag.addColorStop(1, '#6a1505');
  g.beginPath(); g.arc(cx, cy, 13.5, 0, Math.PI * 2); g.fillStyle = ag; g.fill(); g.restore();
  g.beginPath(); g.arc(cx, cy, 13.5, 0, Math.PI * 2); g.lineWidth = 1.8; g.strokeStyle = 'rgba(255,235,210,.9)'; g.stroke();
}
function shieldPath(g, x, y, s) {
  g.beginPath(); g.moveTo(x - s * 0.55, y); g.lineTo(x + s * 0.55, y); g.lineTo(x + s * 0.55, y + s * 0.5);
  g.quadraticCurveTo(x + s * 0.5, y + s * 0.95, x, y + s * 1.1); g.quadraticCurveTo(x - s * 0.5, y + s * 0.95, x - s * 0.55, y + s * 0.5); g.closePath();
}

let _grain = null;
function grainCanvas() {
  if (_grain) return _grain;
  const c = document.createElement('canvas'); c.width = CW; c.height = CH; const g = c.getContext('2d');
  const id = g.createImageData(CW, CH), d = id.data;
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const i = (y * CW + x) * 4, n = Math.sin(x * 0.07 + Math.sin(y * 0.03) * 3) * 0.5 + Math.random();
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.max(0, n * 10);
  }
  g.putImageData(id, 0, 0); _grain = c; return c;
}
// 헤어라인 브러시 금속 결 (한 번만 만들어 재사용)
let _brush = null;
function brushCanvas() {
  if (_brush) return _brush;
  const c = document.createElement('canvas'); c.width = CW * 2; c.height = CH * 2; const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, c.width, c.height);
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    const y = r() * c.height, l = 30 + r() * 220, x = r() * c.width - l / 2, v = r() > 0.5 ? 255 : 0;
    g.strokeStyle = `rgba(${v},${v},${v},${0.04 + r() * 0.1})`; g.lineWidth = 0.6 + r() * 0.8;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (r() - 0.5) * 2); g.stroke();
  }
  _brush = c; return c;
}
// 프레임 각인 무늬
function engrave(g, kind) {
  if (kind === 'none') return;
  g.save(); g.globalAlpha = 0.2; g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 0.6;
  let seed = 11; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  if (kind === 'hex') { const s = 7, hh = s * 1.732; for (let row = 0; row < CH / hh * 2 + 2; row++) for (let col = 0; col < CW / (s * 1.5) + 2; col++) { const x = col * s * 1.5, y = row * hh + (col % 2 ? hh / 2 : 0); g.beginPath(); for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); } g.closePath(); g.stroke(); } }
  else if (kind === 'dots') { for (let y = 3; y < CH; y += 5) for (let x = (y / 5) % 2 ? 2.5 : 0; x < CW; x += 5) { g.beginPath(); g.arc(x, y, 0.9, 0, 6.283); g.fill(); } }
  else if (kind === 'waves') { for (let y = -4; y < CH + 4; y += 5) { g.beginPath(); for (let x = 0; x <= CW; x += 3) g.lineTo(x, y + Math.sin(x * 0.12 + y * 0.3) * 1.8); g.stroke(); } }
  else if (kind === 'circuit') { g.globalAlpha = 0.3; for (let i = 0; i < 90; i++) { let x = Math.round(r() * CW / 6) * 6, y = Math.round(r() * CH / 6) * 6; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { if (r() > 0.5) x += (r() > 0.5 ? 1 : -1) * 12; else y += (r() > 0.5 ? 1 : -1) * 12; g.lineTo(x, y); } g.stroke(); g.beginPath(); g.arc(x, y, 1.3, 0, 6.283); g.fill(); } }
  else if (kind === 'scale') { const s = 9; for (let y = 0; y < CH + s; y += s / 2) for (let x = ((y / (s / 2)) % 2) * s / 2 - s; x < CW + s; x += s) { g.beginPath(); g.arc(x, y, s / 2, 0, Math.PI); g.stroke(); } }
  else if (kind === 'shards') { g.globalAlpha = 0.22; for (let i = 0; i < 70; i++) { const x = r() * CW, y = r() * CH, a = r() * 6.283, l = 6 + r() * 16; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.lineTo(x + Math.cos(a + 0.6) * l * 0.6, y + Math.sin(a + 0.6) * l * 0.6); g.closePath(); g.globalAlpha = 0.08 + r() * 0.2; g.fill(); } }
  else if (kind === 'carbon') { g.globalAlpha = 0.16; for (let y = 0; y < CH; y += 4) for (let x = 0; x < CW; x += 4) { if (((x + y) / 4) % 2) g.fillRect(x, y, 4, 2); else g.fillRect(x, y + 2, 2, 2); } }
  else if (kind === 'vine') { g.lineWidth = 0.8; for (let y = 6; y < CH; y += 22) { g.beginPath(); for (let x = 0; x <= CW; x += 2) g.lineTo(x, y + Math.sin(x * 0.18) * 4); g.stroke(); for (let x = 6; x < CW; x += 14) { g.beginPath(); g.ellipse(x, y + Math.sin(x * 0.18) * 4 - 3, 2.6, 1.2, 0.6, 0, 6.283); g.fill(); } } }
  else if (kind === 'stars') { g.globalAlpha = 0.5; for (let i = 0; i < 160; i++) { const x = r() * CW, y = r() * CH, s = r() < 0.9 ? 0.5 : 1.6; g.beginPath(); g.arc(x, y, s, 0, 6.283); g.globalAlpha = 0.2 + r() * 0.6; g.fill(); } }
  else if (kind === 'petal') { for (let i = 0; i < 60; i++) { const x = r() * CW, y = r() * CH; g.save(); g.translate(x, y); g.rotate(r() * 6.283); g.beginPath(); g.ellipse(0, 0, 3, 1.5, 0, 0, 6.283); g.globalAlpha = 0.12 + r() * 0.2; g.fill(); g.restore(); } }
  else { for (let i = -CH; i < CW + CH; i += 6) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i - CH * 0.6, CH); g.stroke(); } }
  g.restore();
}
// ── 카드 뒷면 (꾸미기 상점) ──
const backCache = new Map();
export function drawBack(def, W = 256, H = 358) {
  const k = (def ? def.id : 'x') + W;
  if (backCache.has(k)) return backCache.get(k);
  const d = def || { c1: '#6a1f1f', c2: '#2a0a0a', c3: '#e8c070', motif: 'classic' };
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), s = W / 256;
  g.scale(s, s); const w = 256, h = 358, cx = 128, cy = 179;
  const gr = g.createRadialGradient(cx, cy * 0.9, 10, cx, cy, 240); gr.addColorStop(0, shade(d.c1, 0.15)); gr.addColorStop(0.6, d.c1); gr.addColorStop(1, d.c2);
  rr(g, 0, 0, w, h, 14); g.fillStyle = gr; g.fill();
  let seed = 3; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.save(); rr(g, 0, 0, w, h, 14); g.clip();
  const A = (a) => { const hx = d.c3.replace('#', ''); const n = parseInt(hx.length === 3 ? hx.split('').map(x => x + x).join('') : hx, 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  const m = d.motif;
  if (m === 'galaxy') { for (let i = 0; i < 6; i++) { const x = r() * w, y = r() * h, rad = 40 + r() * 120, q = g.createRadialGradient(x, y, 0, x, y, rad); q.addColorStop(0, A(0.22)); q.addColorStop(1, A(0)); g.fillStyle = q; g.fillRect(0, 0, w, h); } for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`; g.fillRect(r() * w, r() * h, r() < 0.92 ? 1 : 2, r() < 0.92 ? 1 : 2); } }
  else if (m === 'sakura') { for (let i = 0; i < 46; i++) { g.save(); g.translate(r() * w, r() * h); g.rotate(r() * 6.28); g.fillStyle = A(0.25 + r() * 0.4); for (let k = 0; k < 5; k++) { g.rotate(1.2566); g.beginPath(); g.ellipse(0, -5, 3, 5.5, 0, 0, 6.28); g.fill(); } g.restore(); } }
  else if (m === 'neon') { g.strokeStyle = A(0.35); g.lineWidth = 1; for (let x = 0; x <= w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } g.shadowColor = d.c3; g.shadowBlur = 14; g.strokeStyle = A(0.95); g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy - 70); g.lineTo(cx + 60, cy); g.lineTo(cx, cy + 70); g.lineTo(cx - 60, cy); g.closePath(); g.stroke(); g.shadowBlur = 0; }
  else if (m === 'lava') { g.strokeStyle = A(0.8); g.shadowColor = d.c3; g.shadowBlur = 8; for (let i = 0; i < 28; i++) { let x = r() * w, y = r() * h; g.lineWidth = 0.6 + r() * 1.6; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); } g.shadowBlur = 0; }
  else if (m === 'ice') { g.strokeStyle = A(0.5); g.lineWidth = 1.2; for (let i = 0; i < 14; i++) { const x = r() * w, y = r() * h, s2 = 8 + r() * 18; for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * s2, y + Math.sin(a) * s2); g.stroke(); } } }
  else if (m === 'dragon') { g.strokeStyle = A(0.3); g.lineWidth = 1; const sc = 14; for (let y = 0; y < h + sc; y += sc / 2) for (let x = ((y / (sc / 2)) % 2) * sc / 2 - sc; x < w + sc; x += sc) { g.beginPath(); g.arc(x, y, sc / 2, 0, Math.PI); g.stroke(); } }
  else if (m === 'gold') { for (let i = 0; i < 48; i++) { g.rotate(0); g.save(); g.translate(cx, cy); g.rotate(i / 48 * 6.283); g.fillStyle = A(i % 2 ? 0.12 : 0.28); g.beginPath(); g.moveTo(0, 0); g.lineTo(-9, -260); g.lineTo(9, -260); g.fill(); g.restore(); } }
  else if (m === 'youja') { for (let i = 0; i < 26; i++) { const x = r() * w, y = r() * h, rad = 6 + r() * 12; g.fillStyle = A(0.2 + r() * 0.2); g.beginPath(); g.arc(x, y, rad, 0, 6.283); g.fill(); g.strokeStyle = A(0.4); g.lineWidth = 0.8; for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * rad * 0.85, y + Math.sin(a) * rad * 0.85); g.stroke(); } } }
  else if (m === 'crest') { g.fillStyle = A(0.08); for (let y = 0; y < h; y += 24) for (let x = (y / 24) % 2 ? 12 : 0; x < w; x += 24) { g.beginPath(); g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.fill(); } }
  else { g.strokeStyle = A(0.14); g.lineWidth = 1; for (let i = -h; i < w + h; i += 12) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); g.beginPath(); g.moveTo(i, h); g.lineTo(i + h, 0); g.stroke(); } }
  g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.35; g.drawImage(brushCanvas(), 0, 0, w, h); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  const vg = g.createRadialGradient(cx, cy, 60, cx, cy, 230); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)'); g.fillStyle = vg; g.fillRect(0, 0, w, h);
  g.restore();
  // 금박 테두리 + 중앙 문장
  const fg = g.createLinearGradient(0, 0, w, h); fg.addColorStop(0, shade(d.c3, 0.3)); fg.addColorStop(0.5, d.c3); fg.addColorStop(1, shade(d.c3, -0.35));
  rr(g, 6, 6, w - 12, h - 12, 10); g.strokeStyle = fg; g.lineWidth = 6; g.stroke();
  rr(g, 17, 17, w - 34, h - 34, 6); g.strokeStyle = A(0.55); g.lineWidth = 1.5; g.stroke();
  for (const [x, y] of [[17, 17], [w - 17, 17], [17, h - 17], [w - 17, h - 17]]) { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = fg; g.fillRect(-5, -5, 10, 10); g.restore(); }
  g.save(); g.translate(cx, cy);
  const eg = g.createRadialGradient(-14, -14, 4, 0, 0, 62); eg.addColorStop(0, shade(d.c3, 0.4)); eg.addColorStop(0.6, d.c3); eg.addColorStop(1, shade(d.c3, -0.5));
  g.beginPath(); g.arc(0, 0, 58, 0, 6.283); g.fillStyle = 'rgba(0,0,0,.35)'; g.fill(); g.lineWidth = 4; g.strokeStyle = eg; g.stroke();
  g.beginPath(); g.arc(0, 0, 49, 0, 6.283); g.lineWidth = 1.2; g.strokeStyle = A(0.6); g.stroke();
  g.fillStyle = eg; g.font = `900 30px Pretendard, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6;
  g.fillText(m === 'youja' ? '🍋' : 'HC', 0, 1); g.restore();
  g.font = `800 13px Pretendard, sans-serif`; g.textAlign = 'center'; g.fillStyle = A(0.85); g.fillText('HAPPY CARD', cx, h - 34);
  backCache.set(k, c); return c;
}
// 금속 테두리 띠 위의 덩굴 문양 (일러스트를 가리지 않음)
function filigree(g, R, rank) {
  const col = rank >= 4 ? 'rgba(255,235,255,.8)' : rank >= 3 ? 'rgba(255,240,190,.85)' : 'rgba(235,215,255,.75)';
  g.save(); g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 0.7; g.lineCap = 'round';
  const vine = (x0, y0, x1, y1) => {
    const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy, ny = ux;
    g.beginPath();
    for (let d = 0; d <= L; d += 1.5) { const o = Math.sin(d * 0.35) * 1.6; g.lineTo(x0 + ux * d + nx * o, y0 + uy * d + ny * o); }
    g.stroke();
    for (let d = 6; d < L; d += 9) { const o = Math.sin(d * 0.35) * 1.6; g.beginPath(); g.arc(x0 + ux * d + nx * o, y0 + uy * d + ny * o, 0.8, 0, 6.283); g.fill(); }
  };
  const m = 3.6;
  vine(18, m, CW - 18, m); vine(18, CH - m, CW - 18, CH - m);
  vine(m, 18, m, CH - 18); vine(CW - m, 18, CW - m, CH - 18);
  g.restore();
}
// 왕관 장식
function crown(g, x, y, rainbow) {
  g.save(); g.translate(x, y);
  const gr = g.createLinearGradient(-12, -6, 12, 6);
  if (rainbow) ['#ff7ab6', '#ffd56a', '#7affc8', '#7ab6ff', '#c87aff'].forEach((c, i, a) => gr.addColorStop(i / (a.length - 1), c));
  else { gr.addColorStop(0, '#fff3b0'); gr.addColorStop(0.5, '#e8b54a'); gr.addColorStop(1, '#8a5a12'); }
  g.beginPath(); g.moveTo(-12, 4); g.lineTo(-12, -4); g.lineTo(-6, 0); g.lineTo(0, -7); g.lineTo(6, 0); g.lineTo(12, -4); g.lineTo(12, 4); g.closePath();
  g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(60,30,0,.8)'; g.lineWidth = 0.8; g.stroke();
  g.fillStyle = '#fff'; for (const px of [-12, 0, 12]) { g.beginPath(); g.arc(px, px ? -4 : -7, 1.3, 0, 6.283); g.fill(); }
  g.restore();
}
// 카드 이름: 길이 제한 없음 → 한 줄로 줄여보고, 안 되면 두 줄, 그래도 넘치면 말줄임
function drawName(g, name, x, maxW) {
  g.fillStyle = '#fff8ea'; g.textBaseline = 'middle';
  for (let s = 15; s >= 10; s -= 0.5) {
    g.font = `900 ${s}px Pretendard, sans-serif`;
    if (g.measureText(name).width <= maxW) { g.fillText(name, x, 25.5); return; }
  }
  for (let s = 10; s >= 7; s -= 0.5) {
    g.font = `900 ${s}px Pretendard, sans-serif`;
    let lines = wrap(g, name, maxW);
    if (lines.length <= 2 || s <= 7) {
      if (lines.length > 2) {
        let l2 = lines.slice(1).join(' ');
        while (l2.length && g.measureText(l2 + '…').width > maxW) l2 = l2.slice(0, -1);
        lines = [lines[0], l2 + '…'];
      }
      g.fillText(lines[0], x, 20); g.fillText(lines[1] || '', x, 31); return;
    }
  }
}
const cvCache = new Map();
// 특별 프레임 (테두리 금속 색)
export const FRAMES = {
  gold: ['#7a4a05', '#ffe38a', '#c8860a', '#fff4c0', '#a86a05', '#ffd75e'],
  silver: ['#5a5f6a', '#f4f6fa', '#9aa2b0', '#ffffff', '#6a707c', '#d8dde6'],
  obsidian: ['#050508', '#3a3550', '#0a0a12', '#6a5a9a', '#050508', '#2a2540'],
  neon: ['#00f0ff', '#ff2ad5', '#00f0ff', '#7a2aff', '#ff2ad5', '#00f0ff'],
  crystal: ['#9fe8ff', '#ffffff', '#b8c8ff', '#e8fbff', '#8fd0ff', '#ffffff'],
  rainbow: ['#ff4a6a', '#ffb34a', '#fff04a', '#4aff8a', '#4ac8ff', '#a04aff', '#ff4a6a'],
  sakura: ['#ff9ac0', '#ffe0ec', '#ff7aa8', '#fff0f6', '#ff8ab4', '#ffd0e2'],
  royal: ['#2a0a5a', '#ffd75e', '#4a1a8a', '#ffe9a0', '#2a0a5a', '#c89a2a'],
  ruby: ['#4a0010', '#ff4a6a', '#8a0a20', '#ffc0cc', '#5a0015', '#ff2a50'],
  sapphire: ['#001a4a', '#4a8aff', '#0a2a8a', '#c0dcff', '#001a5a', '#2a6aff'],
  jade: ['#003a20', '#3aff9a', '#0a6a3a', '#c0ffe0', '#004a2a', '#20d080'],
  bronze: ['#3a1a05', '#d08a4a', '#6a3a10', '#ffd0a0', '#4a2208', '#b06a2a'],
  carbon: ['#0a0a0a', '#3a3a3a', '#141414', '#5a5a5a', '#0a0a0a', '#2a2a2a'],
  prism: ['#ff9ad0', '#9ad0ff', '#d0ff9a', '#ffd09a', '#c09aff', '#9affe0'],
  ink: ['#0a0a10', '#f0f0f0', '#1a1a20', '#ffffff', '#0a0a10', '#bcbcbc'],
  frost: ['#9adfff', '#ffffff', '#5ab0e0', '#e0f8ff', '#3a90c0', '#c8f0ff'],
  inferno: ['#3a0500', '#ff5a00', '#ffd000', '#ff2a00', '#5a0a00', '#ff8a00'],
  starlight: ['#0a0530', '#8a7aff', '#1a0a50', '#fff0c0', '#0a0530', '#b0a0ff'],
  circuit: ['#00140a', '#00ff9a', '#003a20', '#9affd0', '#00140a', '#00c070'],
};
// 프레임마다 다른 각인 무늬
export const FRAME_STYLE = { obsidian: 'shards', neon: 'circuit', crystal: 'shards', sakura: 'petal', royal: 'vine', ruby: 'hex', sapphire: 'hex', jade: 'scale',
  bronze: 'dots', carbon: 'carbon', prism: 'shards', ink: 'waves', frost: 'scale', inferno: 'waves', starlight: 'stars', circuit: 'circuit' };
export const ENGRAVE_NAMES = { lines: '사선 각인', hex: '벌집', dots: '도트', waves: '물결', circuit: '회로', scale: '비늘', shards: '파편', carbon: '카본 직조', vine: '덩굴', stars: '별빛', petal: '꽃잎', none: '없음' };
// 맞춤 프레임 → 금속 그라데이션
function customStops(f) {
  const a = f.c1 || '#c89a2a', b = f.c2 || '#3a2000', hi = f.c3 || '#fff0c0';
  return [b, a, shade(a, -0.25), hi, b, a];
}
export const FRAME_NAMES = { '': '기본 (레어도 색)', gold: '황금', silver: '은빛', obsidian: '흑요석', neon: '네온', crystal: '크리스탈', rainbow: '무지개', sakura: '벚꽃', royal: '로열',
  ruby: '루비', sapphire: '사파이어', jade: '비취', bronze: '청동', carbon: '카본', prism: '프리즘', ink: '먹물', frost: '서리', inferno: '업화', starlight: '별빛', circuit: '사이버 회로', custom: '🎨 맞춤 프레임' };
export const FX_NAMES = { '': '없음', sparkle: '✨ 반짝임', flame: '🔥 불꽃', frost: '❄ 서리', thunder: '⚡ 번개', sakura: '🌸 벚꽃', void: '🌀 공허', gold: '💰 금가루', rainbow: '🌈 무지개빛' };
export const cardKey = (card, inst) => `${card.id}|${card.v || 0}|${card.frame || ''}|${card.frame === 'custom' ? JSON.stringify(card.frameCustom || {}) : ''}|${card.variantName || ''}|${card.set || ''}` + (inst ? `|${inst.hp}|${inst.maxHp}|${inst.effAtk}|${inst.shield}|${inst.st ? JSON.stringify(inst.st) : ''}` : '');
export function renderCard(card, inst) {
  const k = cardKey(card, inst);
  if (cvCache.has(k)) return cvCache.get(k);
  const p = drawCard(card, inst);
  cvCache.set(k, p);
  if (cvCache.size > 90) cvCache.delete(cvCache.keys().next().value); // 고해상도 캔버스라 메모리 보호
  return p;
}
const SC = 3;
async function drawCard(card, inst) {
  await fontsReady;
  const img = await loadImg(card.image);
  const c = document.createElement('canvas'); c.width = CW * SC; c.height = CH * SC;
  const g = c.getContext('2d'); g.scale(SC, SC);
  g.imageSmoothingQuality = 'high';
  const FC = card.frame === 'custom' ? (card.frameCustom || {}) : null;
  const R0 = RAR[card.rarity] || RAR.N, R = FC && FC.gem ? { ...R0, a: FC.gem, b: shade(FC.gem, -0.5) } : R0, trap = card.type === 'trap', magic = card.type === 'magic' || trap;
  const TC = trap ? { a: '#ff6aa8', b: '#6a0f3a', t: '#ffb3d6' } : { a: '#7ff0d8', b: '#0e6a5c', t: '#9ff7e4' };

  // 외곽: 금속 테두리
  const bg = g.createLinearGradient(0, 0, CW, CH);
  const FR = FC ? customStops(FC) : FRAMES[card.frame];
  if (FR) FR.forEach((s, i, a) => bg.addColorStop(i / (a.length - 1), s));
  else if (card.rarity === 'LR') ['#ff5f8f', '#ffb35f', '#ffef5f', '#5fff9f', '#5fc8ff', '#9f5fff', '#ff5f8f'].forEach((s, i, a) => bg.addColorStop(i / (a.length - 1), s));
  else { bg.addColorStop(0, shade(R.a, 0.35)); bg.addColorStop(0.25, R.b); bg.addColorStop(0.5, shade(R.a, 0.2)); bg.addColorStop(0.75, R.b); bg.addColorStop(1, shade(R.a, 0.1)); }
  rr(g, 0, 0, CW, CH, 13); g.fillStyle = bg; g.fill();
  // 금속 질감: 헤어라인 브러시 + 프레임별 각인 무늬
  g.save(); rr(g, 0, 0, CW, CH, 13); g.clip();
  g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.55 * (FC && FC.shine != null ? 0.4 + FC.shine : 1); g.drawImage(brushCanvas(), 0, 0, CW, CH);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  engrave(g, FC ? (FC.pattern || 'lines') : (FRAME_STYLE[card.frame] || 'lines'));
  g.restore();
  // 바깥 모서리 베벨 (빛 받는 쪽은 밝게, 반대쪽은 어둡게)
  { const bv = g.createLinearGradient(0, 0, CW, CH); bv.addColorStop(0, 'rgba(255,255,255,.85)'); bv.addColorStop(0.35, 'rgba(255,255,255,.15)'); bv.addColorStop(0.65, 'rgba(0,0,0,.15)'); bv.addColorStop(1, 'rgba(0,0,0,.6)');
    rr(g, 2, 2, CW - 4, CH - 4, 11.5); g.strokeStyle = bv; g.lineWidth = 2.2; g.stroke();
    const bi = g.createLinearGradient(0, 0, CW, CH); bi.addColorStop(0, 'rgba(0,0,0,.55)'); bi.addColorStop(0.5, 'rgba(0,0,0,.1)'); bi.addColorStop(1, 'rgba(255,255,255,.45)');
    rr(g, 6.2, 6.2, CW - 12.4, CH - 12.4, 9.2); g.strokeStyle = bi; g.lineWidth = 1.4; g.stroke(); }
  if (FC && FC.glow) { g.save(); g.shadowColor = FC.c3 || '#fff0c0'; g.shadowBlur = 10; rr(g, 7, 7, CW - 14, CH - 14, 9); g.strokeStyle = FC.c3 || '#fff0c0'; g.lineWidth = 1; g.stroke(); g.restore(); }
  // 금속 광택 반사 띠
  g.save(); rr(g, 0, 0, CW, CH, 13); g.clip();
  const sh = g.createLinearGradient(0, 0, CW, CH * 0.6);
  sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.42, 'rgba(255,255,255,0)'); sh.addColorStop(0.5, 'rgba(255,255,255,.35)'); sh.addColorStop(0.58, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sh; g.fillRect(0, 0, CW, CH); g.restore();
  rr(g, 1, 1, CW - 2, CH - 2, 12.5); g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 1; g.stroke();
  rr(g, 5.5, 5.5, CW - 11, CH - 11, 9.5); g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.5; g.stroke();

  // 본체
  const body = g.createLinearGradient(0, 0, 0, CH);
  if (trap) { body.addColorStop(0, '#4a1838'); body.addColorStop(0.5, '#2c0e24'); body.addColorStop(1, '#120510'); }
  else if (magic) { body.addColorStop(0, '#1b4350'); body.addColorStop(0.5, '#102a35'); body.addColorStop(1, '#071319'); }
  else { body.addColorStop(0, '#44301f'); body.addColorStop(0.5, '#2a1c12'); body.addColorStop(1, '#120c07'); }
  rr(g, 7, 7, CW - 14, CH - 14, 9); g.fillStyle = body; g.fill();
  g.save(); rr(g, 7, 7, CW - 14, CH - 14, 9); g.clip();
  // 양피지 결
  g.drawImage(grainCanvas(), 0, 0, CW, CH);
  // 바탕 문양
  g.globalAlpha = 0.07; g.strokeStyle = magic ? TC.a : '#ffcf8a'; g.lineWidth = 0.7;
  for (let y = 0; y < CH; y += 14) for (let x = (y / 14) % 2 ? 7 : 0; x < CW; x += 14) { g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.closePath(); g.stroke(); }
  g.globalAlpha = 1;
  const vg0 = g.createRadialGradient(CW / 2, CH / 2, 60, CW / 2, CH / 2, 220); vg0.addColorStop(0, 'rgba(0,0,0,0)'); vg0.addColorStop(1, 'rgba(0,0,0,.45)');
  g.fillStyle = vg0; g.fillRect(0, 0, CW, CH);
  g.restore();
  // 안쪽 각인 테두리 (점선)
  g.save(); g.setLineDash([2, 3]); rr(g, 9.5, 9.5, CW - 19, CH - 19, 8); g.strokeStyle = 'rgba(255,230,180,.22)'; g.lineWidth = 0.7; g.stroke(); g.restore();
  // 레어도별 장식: SR 이상은 덩굴 문양, UR·LR은 왕관
  const rank = { N: 0, R: 1, SR: 2, UR: 3, LR: 4 }[card.rarity] || 0;
  if (rank >= 2) filigree(g, R, rank);
  for (const [x, y] of [[9, 9], [CW - 9, 9], [9, CH - 9], [CW - 9, CH - 9]]) gem(g, x, y, rank >= 3 ? 5 : 4.2, shade(R.a, 0.5), R.a);

  // 이름판
  const npg = g.createLinearGradient(0, 12, 0, 38); npg.addColorStop(0, 'rgba(255,255,255,.16)'); npg.addColorStop(0.5, 'rgba(0,0,0,.55)'); npg.addColorStop(1, 'rgba(0,0,0,.75)');
  rr(g, 12, 12, CW - 24, 26, 7); g.fillStyle = npg; g.fill();
  g.strokeStyle = R.a; g.lineWidth = 1.3; g.stroke();
  rr(g, 13.5, 13.5, CW - 27, 23, 6); g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 0.8; g.stroke();
  if (rank >= 3) crown(g, CW / 2, 7, card.rarity === 'LR');
  // 종류 문장
  const tg = g.createRadialGradient(CW - 27, 22, 1, CW - 25, 25, 11);
  tg.addColorStop(0, magic ? TC.a : '#ff8a6a'); tg.addColorStop(1, magic ? TC.b : '#7a1a10');
  g.beginPath(); g.arc(CW - 25, 25, 10, 0, Math.PI * 2); g.fillStyle = tg; g.fill(); g.strokeStyle = 'rgba(255,240,200,.85)'; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 11px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(trap ? '!' : magic ? '✦' : '⚔', CW - 25, 25.5);
  g.textAlign = 'left';
  g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 4; g.shadowOffsetY = 1;
  drawName(g, card.name, 19, CW - 64);
  g.shadowBlur = 0; g.shadowOffsetY = 0;

  // 일러스트
  g.save(); rr(g, ART.x, ART.y, ART.w, ART.h, 6); g.clip();
  const ab = g.createLinearGradient(0, ART.y, 0, ART.y + ART.h);
  ab.addColorStop(0, shade(card.bg, 0.3)); ab.addColorStop(1, shade(card.bg, -0.45));
  g.fillStyle = ab; g.fillRect(ART.x, ART.y, ART.w, ART.h);
  const cx = ART.x + ART.w / 2, cy = ART.y + ART.h / 2;
  if (img) {
    const s = Math.max(ART.w / img.width, ART.h / img.height);
    g.drawImage(img, cx - img.width * s / 2, cy - img.height * s / 2, img.width * s, img.height * s);
  } else {
    const lg = g.createRadialGradient(cx, cy - 10, 5, cx, cy, 120);
    lg.addColorStop(0, 'rgba(255,255,255,.45)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg; g.fillRect(ART.x, ART.y, ART.w, ART.h);
    g.save(); g.translate(cx, cy); g.globalAlpha = 0.13; g.fillStyle = '#fff';
    for (let i = 0; i < 24; i++) { g.rotate(Math.PI / 12); g.beginPath(); g.moveTo(0, 0); g.lineTo(-6, -140); g.lineTo(6, -140); g.closePath(); g.fill(); }
    g.restore(); g.globalAlpha = 1;
    g.font = `92px ${EMOJI}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 16; g.shadowOffsetY = 8;
    g.fillText(card.emoji || '❔', cx, cy + 6);
    g.shadowBlur = 0; g.shadowOffsetY = 0;
  }
  // 일러스트 위 유광 코팅 반사
  { const gl = g.createLinearGradient(ART.x, ART.y, ART.x + ART.w * 0.6, ART.y + ART.h);
    gl.addColorStop(0, 'rgba(255,255,255,.16)'); gl.addColorStop(0.32, 'rgba(255,255,255,.04)'); gl.addColorStop(0.34, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gl; g.fillRect(ART.x, ART.y, ART.w, ART.h); }
  // 안쪽 그림자
  const ish = g.createLinearGradient(0, ART.y, 0, ART.y + 14); ish.addColorStop(0, 'rgba(0,0,0,.45)'); ish.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = ish; g.fillRect(ART.x, ART.y, ART.w, 14);
  const vg = g.createRadialGradient(cx, cy, 50, cx, cy, 150); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.42)');
  g.fillStyle = vg; g.fillRect(ART.x, ART.y, ART.w, ART.h);
  // 상태이상 아이콘
  const sts = statusList(inst);
  let sx = ART.x + 5;
  for (const s of sts) {
    const label = String(s.v || ''); g.font = `800 9px Pretendard, sans-serif`;
    const w = 20 + (label ? g.measureText(label).width + 2 : 0);
    rr(g, sx, ART.y + 5, w, 18, 9); g.fillStyle = 'rgba(0,0,0,.72)'; g.fill(); g.strokeStyle = s.c; g.lineWidth = 1.2; g.stroke();
    g.font = `11px ${EMOJI}`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(s.i, sx + 4, ART.y + 14.5);
    if (label) { g.font = '900 10px Pretendard, sans-serif'; g.fillStyle = s.c; g.fillText(label, sx + 18, ART.y + 14.5); }
    sx += w + 3;
  }
  if (inst && inst.st && inst.st.stun) { g.fillStyle = 'rgba(150,220,255,.22)'; g.fillRect(ART.x, ART.y, ART.w, ART.h); }
  g.restore();
  // 일러스트 이중 액자
  rr(g, ART.x - 1.5, ART.y - 1.5, ART.w + 3, ART.h + 3, 7); g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 2; g.stroke();
  rr(g, ART.x, ART.y, ART.w, ART.h, 6);
  const fg = g.createLinearGradient(ART.x, ART.y, ART.x + ART.w, ART.y + ART.h); fg.addColorStop(0, shade(R.a, 0.5)); fg.addColorStop(0.5, R.a); fg.addColorStop(1, shade(R.a, 0.3));
  g.strokeStyle = fg; g.lineWidth = 2.2; g.stroke();

  // 특별 일러스트 이름표
  if (card.variantName) {
    g.save(); g.font = '900 8.5px Pretendard, sans-serif';
    const tw = Math.min(ART.w - 20, g.measureText('★ ' + card.variantName).width + 14);
    const vx = ART.x + ART.w / 2 - tw / 2, vy = ART.y + ART.h - 17;
    const vgr = g.createLinearGradient(vx, 0, vx + tw, 0); vgr.addColorStop(0, '#ffd75e'); vgr.addColorStop(0.5, '#fff7d0'); vgr.addColorStop(1, '#ffd75e');
    rr(g, vx, vy, tw, 13, 6.5); g.fillStyle = 'rgba(20,10,0,.82)'; g.fill(); g.strokeStyle = vgr; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = '#ffe9a0'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('★ ' + card.variantName, ART.x + ART.w / 2, vy + 7, tw - 8); g.restore();
  }
  if (card.set) {
    g.save(); g.font = '700 6.5px Pretendard, sans-serif'; g.fillStyle = 'rgba(255,240,210,.55)'; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
    g.fillText(card.set, CW - 16, CH - 9.5); g.restore();
  }
  // 한정판 리본
  if (card.limited) {
    g.save(); rr(g, ART.x, ART.y, ART.w, ART.h, 6); g.clip();
    g.translate(ART.x + ART.w - 2, ART.y + 2); g.rotate(Math.PI / 4);
    const lg2 = g.createLinearGradient(-75, 0, 75, 0); lg2.addColorStop(0, '#ff3f7a'); lg2.addColorStop(0.5, '#ffd34d'); lg2.addColorStop(1, '#ff3f7a');
    g.fillStyle = lg2; g.fillRect(-75, 22, 150, 15);
    g.fillStyle = '#2a0010'; g.font = '900 9px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('한정판 LIMITED', 0, 30);
    g.restore();
  }
  // 레어도 보석
  g.font = '900 9px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const rw = Math.max(26, g.measureText(card.rarity).width + 16), bx = ART.x + ART.w - rw - 5, by = ART.y + ART.h - 19;
  const rg = g.createLinearGradient(bx, by, bx, by + 14);
  if (card.rarity === 'LR') { rg.addColorStop(0, '#ff8fc0'); rg.addColorStop(1, '#6a4aff'); } else { rg.addColorStop(0, shade(R.a, 0.3)); rg.addColorStop(1, R.b); }
  rr(g, bx, by, rw, 14, 7); g.fillStyle = rg; g.fill(); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1; g.stroke();
  g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 2; g.fillText(card.rarity, bx + rw / 2, by + 7.5); g.shadowBlur = 0;

  // 설명 상자
  const tb = { x: 14, y: 199, w: CW - 28, h: magic ? 117 : 101 };
  const tbg = g.createLinearGradient(0, tb.y, 0, tb.y + tb.h); tbg.addColorStop(0, 'rgba(255,240,210,.1)'); tbg.addColorStop(1, 'rgba(255,240,210,.04)');
  rr(g, tb.x, tb.y, tb.w, tb.h, 6); g.fillStyle = tbg; g.fill();
  g.strokeStyle = 'rgba(255,220,160,.22)'; g.lineWidth = 1; g.stroke();
  g.save(); rr(g, tb.x, tb.y, tb.w, tb.h, 6); g.clip();
  const isd = g.createLinearGradient(0, tb.y, 0, tb.y + 10); isd.addColorStop(0, 'rgba(0,0,0,.35)'); isd.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = isd; g.fillRect(tb.x, tb.y, tb.w, 10);
  g.restore();
  const items = describe(card);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  let fs = 10.5, layout;
  for (; fs >= 6.5; fs -= 0.5) {
    layout = []; let hgt = 0;
    for (const it of items) {
      g.font = `800 ${fs}px Pretendard, sans-serif`; const hl = wrap(g, it.h, tb.w - 28);
      g.font = `500 ${fs - 0.8}px Pretendard, sans-serif`; const dl = wrap(g, it.d, tb.w - 14);
      layout.push({ it, hl, dl }); hgt += hl.length * (fs + 2.5) + dl.length * (fs + 1.5) + 4;
    }
    if (card.desc) { g.font = `italic 400 ${fs - 1}px Pretendard, sans-serif`; const fl = wrap(g, card.desc, tb.w - 14); layout.flavor = fl; hgt += fl.length * (fs + 1) + 4; }
    if (hgt <= tb.h - 9) break;
    if (fs <= 8) { layout.flavor = null; hgt -= 0; }
  }
  let y = tb.y + 6 + fs;
  for (const { it, hl, dl } of layout) {
    g.font = `${fs}px ${EMOJI}`; g.fillText(it.i || '', tb.x + 6, y);
    g.font = `800 ${fs}px Pretendard, sans-serif`; g.fillStyle = it.c;
    for (const l of hl) { g.fillText(l, tb.x + 8 + fs * 1.3, y); y += fs + 2.5; }
    g.font = `500 ${fs - 0.8}px Pretendard, sans-serif`; g.fillStyle = '#efe6d6';
    for (const l of dl) { g.fillText(l, tb.x + 7, y); y += fs + 1.5; }
    y += 4;
  }
  if (layout.flavor) {
    g.font = `italic 400 ${fs - 1}px Pretendard, sans-serif`; g.fillStyle = 'rgba(235,220,195,.55)';
    for (const l of layout.flavor) { if (y > tb.y + tb.h - 3) break; g.fillText(l, tb.x + 7, y); y += fs + 1; }
  }

  // 하단 스탯
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (!magic) {
    const hp = inst ? inst.hp : card.hp, max = inst ? inst.maxHp : card.hp, atk = inst ? inst.effAtk : card.atk;
    const hurt = inst && hp < max, buffed = inst && atk > card.atk, nerfed = inst && atk < card.atk;
    // HP 하트
    heartPath(g, 34, CH - 42, 30);
    const hg = g.createRadialGradient(28, CH - 34, 2, 34, CH - 26, 22); hg.addColorStop(0, '#ff9a8a'); hg.addColorStop(0.6, '#d22b1d'); hg.addColorStop(1, '#6a0a05');
    g.fillStyle = hg; g.fill(); g.lineWidth = 1.8; g.strokeStyle = 'rgba(255,235,220,.9)'; g.stroke();
    g.font = '900 15px Pretendard, sans-serif'; g.fillStyle = hurt ? '#ffd0c8' : '#fff';
    g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 3; g.fillText(String(hp), 34, CH - 25); g.shadowBlur = 0;
    if (hurt) { g.font = '800 7.5px Pretendard, sans-serif'; g.fillStyle = 'rgba(255,220,210,.85)'; g.fillText(`/${max}`, 34, CH - 14); }
    // ATK 검 문장
    drawSwordBadge(g, CW - 37, CH - 28);
    g.font = '900 15px Pretendard, sans-serif'; g.fillStyle = buffed ? '#c8ffb8' : nerfed ? '#ffc0b8' : '#fff';
    g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 3; g.fillText(String(atk), CW - 37, CH - 27); g.shadowBlur = 0;
    g.font = '800 6.5px Pretendard, sans-serif'; g.fillStyle = 'rgba(255,240,220,.8)';
    g.fillText('HP', 34, CH - 46);
    if (inst && inst.shield > 0) {
      rr(g, CW / 2 - 30, CH - 36, 60, 20, 10); g.fillStyle = '#1f5f9a'; g.fill(); g.strokeStyle = '#9fd3ff'; g.lineWidth = 1.2; g.stroke();
      g.font = '800 11px Pretendard, sans-serif'; g.fillStyle = '#fff'; g.fillText(`🛡 ${inst.shield}`, CW / 2, CH - 25.5);
    } else {
      g.font = '800 8px Pretendard, sans-serif'; g.fillStyle = 'rgba(255,230,200,.45)'; g.fillText('HAPPY CARD', CW / 2, CH - 26);
    }
  } else {
    if (trap) { // 경고 줄무늬 띠
      g.save(); rr(g, 40, CH - 33, CW - 80, 16, 4); g.clip();
      g.fillStyle = '#1a0610'; g.fillRect(40, CH - 33, CW - 80, 16);
      g.fillStyle = 'rgba(255,90,150,.35)';
      for (let x = 30; x < CW - 30; x += 10) { g.beginPath(); g.moveTo(x, CH - 17); g.lineTo(x + 6, CH - 17); g.lineTo(x + 12, CH - 33); g.lineTo(x + 6, CH - 33); g.closePath(); g.fill(); }
      g.restore(); rr(g, 40, CH - 33, CW - 80, 16, 4); g.strokeStyle = 'rgba(255,140,190,.7)'; g.lineWidth = 1; g.stroke();
    } else {
      const lg3 = g.createLinearGradient(40, 0, CW - 40, 0); lg3.addColorStop(0, 'rgba(127,240,216,0)'); lg3.addColorStop(0.5, 'rgba(127,240,216,.8)'); lg3.addColorStop(1, 'rgba(127,240,216,0)');
      g.fillStyle = lg3; g.fillRect(40, CH - 18, CW - 80, 1);
    }
    g.font = '900 10px Pretendard, sans-serif'; g.fillStyle = TC.t; g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 3;
    g.fillText(trap ? '⚠ TRAP CARD ⚠' : '✦ MAGIC CARD ✦', CW / 2, CH - 25); g.shadowBlur = 0;
  }
  return c;
}

const urlCache = new WeakMap();
export function canvasUrl(cv) { if (!urlCache.has(cv)) urlCache.set(cv, cv.toDataURL('image/png')); return urlCache.get(cv); }
// 비동기 버전: PNG 인코딩을 메인 스레드 밖에서 (카드 뽑을 때 멈칫하는 원인 제거)
const blobCache = new WeakMap();
export function canvasUrlAsync(cv) {
  if (urlCache.has(cv)) return Promise.resolve(urlCache.get(cv));
  if (!blobCache.has(cv)) blobCache.set(cv, new Promise(res => {
    if (!cv.toBlob) return res(canvasUrl(cv));
    cv.toBlob(b => { const u = b ? URL.createObjectURL(b) : cv.toDataURL('image/png'); urlCache.set(cv, u); res(u); }, 'image/png');
  }));
  return blobCache.get(cv);
}
// 미리 그려두기 (덱 카드를 한가할 때 한 장씩)
export function prewarm(cards) {
  const list = cards.filter(Boolean); let i = 0;
  const idle = window.requestIdleCallback || (f => setTimeout(() => f({ timeRemaining: () => 8 }), 30));
  const step = () => { if (i >= list.length) return; const c = list[i++]; renderCard(c, null).then(cv => canvasUrlAsync(cv)).finally(() => idle(step)); };
  idle(step);
}

/* ---------------- 홀로 마스크 ---------------- */
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const W2 = (a) => `rgba(255,255,255,${a})`;
function star(g, x, y, r, n = 5, inner = 0.45) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) { const rad = i % 2 ? r * inner : r, a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2; g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  g.closePath(); g.fill();
}
function heart(g, x, y, s) {
  g.beginPath(); g.moveTo(x, y + s * 0.3);
  g.bezierCurveTo(x, y, x - s / 2, y, x - s / 2, y + s * 0.3);
  g.bezierCurveTo(x - s / 2, y + s * 0.6, x, y + s * 0.8, x, y + s);
  g.bezierCurveTo(x, y + s * 0.8, x + s / 2, y + s * 0.6, x + s / 2, y + s * 0.3);
  g.bezierCurveTo(x + s / 2, y, x, y, x, y + s * 0.3); g.fill();
}
function lowres(g, w, h, f) {
  const sw = Math.round(w / 2), sh = Math.round(h / 2);
  const c = document.createElement('canvas'); c.width = sw; c.height = sh;
  const x = c.getContext('2d'), id = x.createImageData(sw, sh);
  for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
    const k = (j * sw + i) * 4; id.data[k] = id.data[k + 1] = id.data[k + 2] = 255; id.data[k + 3] = Math.max(0, Math.min(255, f(i * 2, j * 2) * 255));
  }
  x.putImageData(id, 0, 0); g.drawImage(c, 0, 0, w, h);
}
const PAT = {
  rainbow(g, w, h) { g.fillStyle = W2(0.85); g.fillRect(0, 0, w, h); },
  galaxy(g, w, h, r) {
    for (let i = 0; i < 9; i++) { const x = r() * w, y = r() * h, rad = 80 + r() * 220; const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, W2(0.45)); gr.addColorStop(1, W2(0)); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    for (let i = 0; i < 1100; i++) { g.fillStyle = W2(0.3 + r() * 0.7); const s = r() < 0.93 ? 1 + r() * 2 : 3 + r() * 3; g.fillRect(r() * w, r() * h, s, s); }
    for (let i = 0; i < 26; i++) { g.fillStyle = W2(0.9); star(g, r() * w, r() * h, 5 + r() * 9, 4, 0.2); }
  },
  sparkle(g, w, h, r) { for (let i = 0; i < 4500; i++) { g.fillStyle = W2(r()); const s = 2 + r() * 4; g.fillRect(r() * w, r() * h, s, s); } },
  lines(g, w, h) {
    g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 4);
    for (let x = -h * 1.5; x < h * 1.5; x += 26) { g.fillStyle = W2(0.9); g.fillRect(x, -h * 1.5, 11, h * 3); g.fillStyle = W2(0.35); g.fillRect(x + 14, -h * 1.5, 4, h * 3); }
    g.restore();
  },
  vlines(g, w, h) { for (let x = 0; x < w; x += 6) { g.fillStyle = W2(0.35 + 0.6 * Math.abs(Math.sin(x * 0.05))); g.fillRect(x, 0, 3, h); } },
  cracked(g, w, h, r) {
    const pts = Array.from({ length: 80 }, () => [r() * w, r() * h, 0.15 + r() * 0.85]);
    lowres(g, w, h, (x, y) => {
      let d1 = 1e9, d2 = 1e9, a = 0;
      for (const p of pts) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < d1) { d2 = d1; d1 = d; a = p[2]; } else if (d < d2) d2 = d; }
      return Math.sqrt(d2) - Math.sqrt(d1) < 3 ? 1 : a;
    });
  },
  sunburst(g, w, h) {
    const cx = w / 2, cy = h * 0.38;
    for (let i = 0; i < 40; i++) {
      const a0 = (i / 40) * Math.PI * 2, a1 = ((i + 1) / 40) * Math.PI * 2;
      g.fillStyle = W2(i % 2 ? 0.15 : 0.9); g.beginPath(); g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a0) * w * 2, cy + Math.sin(a0) * w * 2); g.lineTo(cx + Math.cos(a1) * w * 2, cy + Math.sin(a1) * w * 2); g.fill();
    }
  },
  waves(g, w, h) {
    g.lineWidth = 7;
    for (let y = -20; y < h + 20; y += 18) { g.strokeStyle = W2(0.85); g.beginPath(); for (let x = 0; x <= w; x += 6) g.lineTo(x, y + Math.sin(x * 0.03 + y * 0.05) * 9); g.stroke(); }
  },
  checker(g, w, h) { const s = 36; for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) if (((x + y) / s) % 2 === 0) { g.fillStyle = W2(0.85); g.fillRect(x, y, s, s); } else { g.fillStyle = W2(0.2); g.fillRect(x, y, s, s); } },
  pixel(g, w, h, r) { const s = 20; for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) { g.fillStyle = W2(r()); g.fillRect(x, y, s, s); } },
  hex(g, w, h, r) {
    const s = 26, hh = s * Math.sqrt(3);
    g.lineWidth = 4;
    for (let row = -1; row < h / hh * 2 + 2; row++) for (let col = -1; col < w / (s * 1.5) + 2; col++) {
      const x = col * s * 1.5, y = row * hh / 2 * 2 + (col % 2 ? hh / 2 : 0);
      g.beginPath(); for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); } g.closePath();
      g.fillStyle = W2(0.1 + r() * 0.45); g.fill(); g.strokeStyle = W2(0.95); g.stroke();
    }
  },
  stars(g, w, h, r) { for (let i = 0; i < 80; i++) { g.fillStyle = W2(0.5 + r() * 0.5); star(g, r() * w, r() * h, 8 + r() * 24); } },
  hearts(g, w, h, r) { for (let y = 0; y < h; y += 46) for (let x = (y / 46) % 2 ? 23 : 0; x < w + 30; x += 46) { g.fillStyle = W2(0.5 + r() * 0.5); heart(g, x, y, 28); } },
  rings(g, w, h) { g.lineWidth = 7; for (let rad = 8; rad < w * 1.3; rad += 17) { g.strokeStyle = W2(0.85); g.beginPath(); g.arc(w / 2, h * 0.38, rad, 0, Math.PI * 2); g.stroke(); } },
  scales(g, w, h, r) {
    const s = 30; g.lineWidth = 4;
    for (let y = h + s; y > -s; y -= s / 2) for (let x = ((y / (s / 2)) % 2) * s / 2 - s; x < w + s; x += s) {
      g.beginPath(); g.arc(x, y, s / 2, Math.PI, 0); g.fillStyle = W2(0.15 + r() * 0.4); g.fill(); g.strokeStyle = W2(0.95); g.stroke();
    }
  },
  diamonds(g, w, h) {
    const s = 34;
    for (let y = 0; y < h + s; y += s) for (let x = 0; x < w + s; x += s) {
      g.fillStyle = W2(((x + y) / s) % 2 ? 0.9 : 0.3);
      g.beginPath(); g.moveTo(x, y - s / 2); g.lineTo(x + s / 2, y); g.lineTo(x, y + s / 2); g.lineTo(x - s / 2, y); g.fill();
    }
  },
  confetti(g, w, h, r) { for (let i = 0; i < 420; i++) { g.save(); g.translate(r() * w, r() * h); g.rotate(r() * Math.PI); g.fillStyle = W2(0.4 + r() * 0.6); g.fillRect(-7, -3, 14, 6); g.restore(); } },
  aurora(g, w, h) {
    lowres(g, w, h, (x, y) => {
      const v = 0.5 + 0.5 * Math.sin(x * 0.025 + Math.sin(y * 0.012) * 3 + Math.sin(x * 0.007) * 2);
      return Math.pow(v, 2) * (0.6 + 0.4 * Math.sin(y * 0.02));
    });
  },
  zigzag(g, w, h) {
    g.lineWidth = 8;
    for (let y = -30; y < h + 30; y += 30) { g.strokeStyle = W2(0.85); g.beginPath(); for (let x = 0, k = 0; x <= w + 20; x += 20, k++) g.lineTo(x, y + (k % 2 ? 12 : -12)); g.stroke(); }
  },
  dots(g, w, h) {
    const s = 16;
    for (let y = 0; y < h + s; y += s) for (let x = 0; x < w + s; x += s) {
      const t = ((x / w) + (y / h)) / 2; g.fillStyle = W2(0.95);
      g.beginPath(); g.arc(x + ((y / s) % 2 ? s / 2 : 0), y, 1 + 7 * Math.abs(Math.sin(t * Math.PI * 2)), 0, Math.PI * 2); g.fill();
    }
  },
};

Object.assign(PAT, {
  lattice(g, w, h) { g.lineWidth = 3; const s = 30; for (let x = -h; x < w + h; x += s) { g.strokeStyle = W2(0.9); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h * 0.5, h); g.stroke(); g.beginPath(); g.moveTo(x, h); g.lineTo(x + h * 0.5, 0); g.stroke(); }
    for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) { g.fillStyle = W2(0.35); g.beginPath(); g.arc(x, y, 3, 0, 6.283); g.fill(); } },
  petals(g, w, h, r) { for (let i = 0; i < 160; i++) { g.save(); g.translate(r() * w, r() * h); g.rotate(r() * 6.283); g.fillStyle = W2(0.4 + r() * 0.6); for (let k = 0; k < 5; k++) { g.rotate(1.2566); g.beginPath(); g.ellipse(0, -7, 4, 8, 0, 0, 6.283); g.fill(); } g.restore(); } },
  lightning(g, w, h, r) { g.lineCap = 'round'; for (let i = 0; i < 14; i++) { let x = r() * w, y = 0; g.lineWidth = 2 + r() * 5; g.strokeStyle = W2(0.6 + r() * 0.4); g.beginPath(); g.moveTo(x, y);
    while (y < h) { x += (r() - 0.5) * 60; y += 15 + r() * 30; g.lineTo(x, y); if (r() < 0.15) { const bx = x, by = y; g.moveTo(bx, by); g.lineTo(bx + (r() - 0.5) * 80, by + 40 + r() * 40); g.moveTo(bx, by); } } g.stroke(); } },
  circuit(g, w, h, r) { g.lineWidth = 3; for (let i = 0; i < 160; i++) { let x = Math.round(r() * w / 20) * 20, y = Math.round(r() * h / 20) * 20; g.strokeStyle = W2(0.5 + r() * 0.5); g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { if (r() > 0.5) x += (r() > 0.5 ? 1 : -1) * 40; else y += (r() > 0.5 ? 1 : -1) * 40; g.lineTo(x, y); } g.stroke(); g.fillStyle = W2(0.95); g.beginPath(); g.arc(x, y, 5, 0, 6.283); g.fill(); } },
  feathers(g, w, h, r) { for (let i = 0; i < 40; i++) { g.save(); g.translate(r() * w, r() * h); g.rotate(r() * 6.283); const L = 50 + r() * 60; g.strokeStyle = W2(0.9); g.lineWidth = 2; g.beginPath(); g.moveTo(0, -L / 2); g.lineTo(0, L / 2); g.stroke();
    g.lineWidth = 1.4; for (let y = -L / 2; y < L / 2; y += 4) { const ww = Math.sin((y / L + 0.5) * Math.PI) * 14; g.strokeStyle = W2(0.3 + r() * 0.5); g.beginPath(); g.moveTo(0, y); g.lineTo(-ww, y + 6); g.moveTo(0, y); g.lineTo(ww, y + 6); g.stroke(); } g.restore(); } },
  swirl(g, w, h) { lowres(g, w, h, (x, y) => { const dx = x - w / 2, dy = y - h * 0.4, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx); return Math.pow(0.5 + 0.5 * Math.sin(a * 6 + d * 0.05), 3); }); },
  shards(g, w, h, r) { for (let i = 0; i < 120; i++) { const x = r() * w, y = r() * h, a = r() * 6.283, l = 20 + r() * 70; g.fillStyle = W2(0.15 + r() * 0.8); g.beginPath(); g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.lineTo(x + Math.cos(a + 0.5 + r()) * l * 0.7, y + Math.sin(a + 0.5 + r()) * l * 0.7); g.closePath(); g.fill(); } },
  bubbles(g, w, h, r) { for (let i = 0; i < 90; i++) { const x = r() * w, y = r() * h, rad = 6 + r() * 40; g.lineWidth = 2 + rad * 0.06; g.strokeStyle = W2(0.85); g.beginPath(); g.arc(x, y, rad, 0, 6.283); g.stroke();
    g.fillStyle = W2(0.9); g.beginPath(); g.arc(x - rad * 0.35, y - rad * 0.35, rad * 0.18, 0, 6.283); g.fill(); } },
  nova(g, w, h, r) { const cx = w / 2, cy = h * 0.38; for (let i = 0; i < 220; i++) { const a = r() * 6.283, l = 40 + r() * w; g.strokeStyle = W2(0.2 + r() * 0.7); g.lineWidth = 1 + r() * 3; g.beginPath(); g.moveTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke(); }
    const q = g.createRadialGradient(cx, cy, 0, cx, cy, 120); q.addColorStop(0, W2(1)); q.addColorStop(1, W2(0)); g.fillStyle = q; g.fillRect(0, 0, w, h); },
  weave(g, w, h) { const s = 24; for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) { const hz = ((x + y) / s) % 2 === 0; const q = hz ? g.createLinearGradient(x, y, x, y + s) : g.createLinearGradient(x, y, x + s, y);
    q.addColorStop(0, W2(0.2)); q.addColorStop(0.5, W2(0.95)); q.addColorStop(1, W2(0.2)); g.fillStyle = q; g.fillRect(x + 1, y + 1, s - 2, s - 2); } },
});
// DOM 카드 홀로용 글리터 텍스처 (CSS 변수로 한 번만)
try {
  const gc = document.createElement('canvas'); gc.width = gc.height = 256; const gx = gc.getContext('2d'); let sd = 5; const rr2 = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) { const a = rr2(); gx.fillStyle = `rgba(255,255,255,${a * a})`; const s2 = rr2() < 0.94 ? 1 : 2.2; gx.fillRect(rr2() * 256, rr2() * 256, s2, s2); }
  for (let i = 0; i < 40; i++) { const x = rr2() * 256, y = rr2() * 256, l = 3 + rr2() * 5; gx.strokeStyle = 'rgba(255,255,255,.9)'; gx.lineWidth = 0.8; gx.beginPath(); gx.moveTo(x - l, y); gx.lineTo(x + l, y); gx.moveTo(x, y - l); gx.lineTo(x, y + l); gx.stroke(); }
  document.documentElement.style.setProperty('--glit', `url(${gc.toDataURL()})`);
} catch (e) {}

const MW = CW * 2, MH = CH * 2;
const maskCache = new Map();
export const maskKey = l => `${l.pattern}|${l.area}|${l.pattern === 'custom' ? l.custom : ''}`;
export function getMask(l) {
  const k = maskKey(l);
  if (!maskCache.has(k)) maskCache.set(k, buildMask(l));
  return maskCache.get(k);
}
async function buildMask(l) {
  const c = document.createElement('canvas'); c.width = MW; c.height = MH;
  const g = c.getContext('2d');
  if (l.pattern === 'custom') {
    const im = await loadImg(l.custom);
    if (im) {
      const s = Math.max(MW / im.width, MH / im.height);
      g.drawImage(im, (MW - im.width * s) / 2, (MH - im.height * s) / 2, im.width * s, im.height * s);
      const id = g.getImageData(0, 0, MW, MH), d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
        d[i + 3] = Math.round(lum * (d[i + 3] / 255) * 255); d[i] = d[i + 1] = d[i + 2] = 255;
      }
      g.putImageData(id, 0, 0);
    }
  } else (PAT[l.pattern] || PAT.rainbow)(g, MW, MH, rng(hashStr(l.pattern)));
  const ax = ART.x * 2, ay = ART.y * 2, aw = ART.w * 2, ah = ART.h * 2;
  if (l.area === 'art') { g.globalCompositeOperation = 'destination-in'; g.fillStyle = '#fff'; g.fillRect(ax, ay, aw, ah); }
  else if (l.area === 'frame') { g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#fff'; g.fillRect(ax, ay, aw, ah); }
  g.globalCompositeOperation = 'source-over';
  return c;
}
const maskUrl = new Map();
export function getMaskUrl(l) {
  const k = maskKey(l);
  if (!maskUrl.has(k)) maskUrl.set(k, getMask(l).then(c => c.toDataURL('image/png')));
  return maskUrl.get(k);
}

/* ---------------- DOM 카드 ---------------- */
// 시리얼 번호의 특별함
export function serialTags(pr) {
  if (!pr) return [];
  const n = pr.n, t = [];
  if (n === 1) t.push(['🥇 No.1', 'gold']);
  else if (n <= 10) t.push(['초판', 'first']);
  if ([7, 77, 777, 7777].includes(n)) t.push(['🍀 럭키', 'lucky']);
  if (n >= 11 && String(n) === String(n).split('').reverse().join('')) t.push(['↔ 회문', 'pal']);
  if (n >= 100 && /^\d0+$/.test(String(n))) t.push(['💯 라운드', 'round']);
  if (pr.max && n === pr.max) t.push(['🔚 라스트', 'last']);
  return t;
}
export const serialText = pr => pr ? `No.${String(pr.n).padStart(3, '0')}${pr.max ? ' / ' + pr.max : ''}` : '';
export function cardEl(card, { inst = null, back = false, tilt = true, print = null } = {}) {
  const el = document.createElement('div');
  el.className = 'cardv r-' + (card ? card.rarity : 'N') + (card && card.fx ? ' cfx cfx-' + card.fx : '');
  const front = document.createElement('div'); front.className = 'face front'; el.appendChild(front);
  const img = document.createElement('img'); img.className = 'base'; img.draggable = false; img.alt = '';
  front.appendChild(img);
  if (card) {
    renderCard(card, inst).then(cv => canvasUrlAsync(cv)).then(u => { img.src = u; });
    for (const l of card.holo || []) {
      const h = document.createElement('div'); h.className = 'holo';
      h.style.backgroundImage = paletteCss(l.palette);
      h.style.setProperty('--int', l.intensity);
      getMaskUrl(l).then(u => { h.style.webkitMaskImage = `url(${u})`; h.style.maskImage = `url(${u})`; });
      front.appendChild(h);
    }
    if ((card.holo || []).length) el.classList.add('has-holo');
  }
  if (card && card.fx) { const fxl = document.createElement('div'); fxl.className = 'cfx-layer'; for (let i = 0; i < 14; i++) { const p = document.createElement('i'); p.style.left = (Math.random() * 100) + '%'; p.style.top = (Math.random() * 100) + '%'; p.style.animationDelay = (-Math.random() * 3) + 's'; fxl.appendChild(p); } front.appendChild(fxl); }
  const gl = document.createElement('div'); gl.className = 'glare'; front.appendChild(gl);
  if (print) {
    const sp = document.createElement('div'); sp.className = 'serial-plate' + (print.n === 1 ? ' s1' : print.n <= 10 ? ' s10' : '');
    sp.textContent = serialText(print); front.appendChild(sp);
    for (const [t, k] of serialTags(print).slice(0, 2)) { const b = document.createElement('div'); b.className = 'stag st-' + k; b.textContent = t; front.appendChild(b); }
  }
  if (back) {
    const b = document.createElement('div'); b.className = 'face back';
    b.innerHTML = '<div class="back-logo">CARD<br>ARENA</div>';
    el.appendChild(b);
  }
  if (tilt) attachTilt(el);
  return el;
}
export function attachTilt(el) {
  el.addEventListener('pointermove', e => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--rx', ((0.5 - y) * 16).toFixed(2) + 'deg');
    el.style.setProperty('--ry', ((x - 0.5) * 20).toFixed(2) + 'deg');
    el.style.setProperty('--px', (x * 100).toFixed(1) + '%');
    el.style.setProperty('--py', (y * 100).toFixed(1) + '%');
    el.style.setProperty('--pxn', (x * 100).toFixed(1)); el.style.setProperty('--pyn', (y * 100).toFixed(1));
    el.style.setProperty('--gx', (x * 100).toFixed(1) + '%');
    el.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
    el.style.setProperty('--ga', '0.8');
    el.classList.add('active');
  });
  el.addEventListener('pointerleave', () => {
    ['--rx', '--ry', '--px', '--py', '--gx', '--gy', '--ga'].forEach(k => el.style.removeProperty(k));
    el.classList.remove('active');
  });
}
