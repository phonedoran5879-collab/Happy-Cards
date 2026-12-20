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
  dots: '하프톤 도트', custom: '✚ 직접 업로드',
};
export const PALETTE_NAMES = { rainbow: '무지개', gold: '골드', silver: '실버', aurora: '오로라', fire: '파이어', ice: '아이스', pink: '핑크', emerald: '에메랄드' };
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
    await Promise.all([document.fonts.load('700 15px Pretendard'), document.fonts.load('400 10px Pretendard'), document.fonts.load('12px Galmuri11')]);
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

const fill = (d, v) => d.replace('{v}', v);
export function describe(card) {
  const M = state.META, out = [];
  if (!M || !card) return out;
  if (card.type === 'monster') {
    for (const t of card.traits || []) {
      const d = M.traits[t.kind]; if (!d) continue;
      out.push({ h: `◆ 특성 · ${d.label}${d.novalue ? '' : ' ' + t.value + (d.unit || '')}`, d: fill(d.desc, t.value), c: '#8fd0ff' });
    }
    if (card.ability) {
      const d = M.abilities[card.ability.kind];
      if (d) out.push({ h: `✦ ${card.ability.name}`, d: fill(d.desc, card.ability.value), c: '#ffcf6b' });
    }
    if (!out.length) out.push({ h: '일반 몬스터', d: '특성과 특수능력이 없는 몬스터', c: '#ccc' });
  } else {
    const d = M.magics[card.effect && card.effect.kind];
    if (d) out.push({ h: `✧ ${d.label}`, d: fill(d.desc, card.effect.value), c: '#7ff0d8' });
  }
  return out;
}

/* ---------------- 캔버스 카드 ---------------- */
function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function shade(hex, amt) {
  const n = parseInt((hex || '#555555').slice(1), 16);
  let r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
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

const cvCache = new Map();
export const cardKey = (card, inst) => `${card.id}|${card.v || 0}` + (inst ? `|${inst.hp}|${inst.maxHp}|${inst.effAtk}|${inst.shield}` : '');
export function renderCard(card, inst) {
  const k = cardKey(card, inst);
  if (cvCache.has(k)) return cvCache.get(k);
  const p = drawCard(card, inst);
  cvCache.set(k, p);
  if (cvCache.size > 500) cvCache.delete(cvCache.keys().next().value);
  return p;
}

async function drawCard(card, inst) {
  await fontsReady;
  const img = await loadImg(card.image);
  const c = document.createElement('canvas'); c.width = CW * 2; c.height = CH * 2;
  const g = c.getContext('2d'); g.scale(2, 2);
  const R = RAR[card.rarity] || RAR.N, magic = card.type === 'magic';

  // 외곽 테두리
  const bg = g.createLinearGradient(0, 0, CW, CH);
  if (card.rarity === 'LR') ['#ff5f8f', '#ffb35f', '#ffef5f', '#5fff9f', '#5fc8ff', '#9f5fff', '#ff5f8f'].forEach((s, i, a) => bg.addColorStop(i / (a.length - 1), s));
  else { bg.addColorStop(0, R.a); bg.addColorStop(0.42, R.b); bg.addColorStop(0.58, R.a); bg.addColorStop(1, R.b); }
  rr(g, 0, 0, CW, CH, 13); g.fillStyle = bg; g.fill();
  rr(g, 1.5, 1.5, CW - 3, CH - 3, 12); g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1; g.stroke();

  // 본체
  const body = g.createLinearGradient(0, 0, 0, CH);
  if (magic) { body.addColorStop(0, '#173742'); body.addColorStop(1, '#08131a'); }
  else { body.addColorStop(0, '#3a2a1e'); body.addColorStop(1, '#120c08'); }
  rr(g, 7, 7, CW - 14, CH - 14, 9); g.fillStyle = body; g.fill();
  g.save(); rr(g, 7, 7, CW - 14, CH - 14, 9); g.clip();
  g.globalAlpha = 0.05; g.strokeStyle = '#fff'; g.lineWidth = 1;
  for (let y = -40; y < CH; y += 5) { g.beginPath(); g.moveTo(0, y); g.lineTo(CW, y + 40); g.stroke(); }
  g.restore();

  // 이름 바
  rr(g, 12, 12, CW - 24, 25, 6); g.fillStyle = 'rgba(0,0,0,.55)'; g.fill();
  g.strokeStyle = R.a; g.lineWidth = 1.2; g.stroke();
  g.beginPath(); g.arc(CW - 25, 24.5, 9, 0, Math.PI * 2); g.fillStyle = magic ? '#17a892' : '#b8352a'; g.fill();
  g.strokeStyle = 'rgba(255,255,255,.6)'; g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 10px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(magic ? '✦' : '⚔', CW - 25, 25);
  g.textAlign = 'left';
  g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 3;
  fitText(g, card.name, 19, 25.5, CW - 62, 15, '800', '#fff');
  g.shadowBlur = 0;

  // 일러스트
  g.save(); rr(g, ART.x, ART.y, ART.w, ART.h, 6); g.clip();
  const ab = g.createLinearGradient(0, ART.y, 0, ART.y + ART.h);
  ab.addColorStop(0, shade(card.bg, 0.3)); ab.addColorStop(1, shade(card.bg, -0.45));
  g.fillStyle = ab; g.fillRect(ART.x, ART.y, ART.w, ART.h);
  const cx = ART.x + ART.w / 2, cy = ART.y + ART.h / 2;
  if (img) {
    const s = Math.max(ART.w / img.width, ART.h / img.height);
    const w = img.width * s, h = img.height * s;
    g.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  } else {
    const lg = g.createRadialGradient(cx, cy - 10, 5, cx, cy, 110);
    lg.addColorStop(0, 'rgba(255,255,255,.35)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg; g.fillRect(ART.x, ART.y, ART.w, ART.h);
    g.globalAlpha = 0.12; g.strokeStyle = '#fff';
    for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(cx, cy, 12 + i * 11, 0, Math.PI * 2); g.stroke(); }
    g.globalAlpha = 1;
    g.font = '88px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 14; g.shadowOffsetY = 6;
    g.fillText(card.emoji || '❔', cx, cy + 6);
    g.shadowBlur = 0; g.shadowOffsetY = 0;
  }
  const vg = g.createRadialGradient(cx, cy, 40, cx, cy, 150);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.4)');
  g.fillStyle = vg; g.fillRect(ART.x, ART.y, ART.w, ART.h);
  g.restore();
  rr(g, ART.x, ART.y, ART.w, ART.h, 6); g.strokeStyle = R.a; g.lineWidth = 2; g.stroke();
  rr(g, ART.x + 2, ART.y + 2, ART.w - 4, ART.h - 4, 5); g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1; g.stroke();

  // 레어도 뱃지
  g.font = 'bold 10px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const rw = g.measureText(card.rarity).width + 14;
  const bx = ART.x + ART.w - rw - 5, by = ART.y + ART.h - 19;
  rr(g, bx, by, rw, 14, 7); g.fillStyle = R.b; g.fill(); g.strokeStyle = R.a; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = R.t; g.fillText(card.rarity, bx + rw / 2, by + 7.5);

  // 설명 상자
  const tb = { x: 14, y: 198, w: CW - 28, h: magic ? 118 : 102 };
  rr(g, tb.x, tb.y, tb.w, tb.h, 6); g.fillStyle = 'rgba(255,255,255,.07)'; g.fill();
  g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1; g.stroke();
  const items = describe(card);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  let fs = 10.5, layout;
  for (; fs >= 7; fs -= 0.5) {
    layout = []; let hgt = 0;
    for (const it of items) {
      g.font = `800 ${fs}px Pretendard, sans-serif`; const hl = wrap(g, it.h, tb.w - 14);
      g.font = `400 ${fs - 0.5}px Pretendard, sans-serif`; const dl = wrap(g, it.d, tb.w - 14);
      layout.push({ it, hl, dl }); hgt += (hl.length + dl.length) * (fs + 2.5) + 4;
    }
    if (card.desc) { g.font = `italic 400 ${fs - 1}px Pretendard, sans-serif`; const fl = wrap(g, card.desc, tb.w - 14); layout.flavor = fl; hgt += fl.length * (fs + 1.5) + 4; }
    if (hgt <= tb.h - 10) break;
    if (fs <= 7.5 && card.desc) layout.flavor = null;
  }
  let y = tb.y + 6 + fs;
  for (const { it, hl, dl } of layout) {
    g.font = `800 ${fs}px Pretendard, sans-serif`; g.fillStyle = it.c;
    for (const l of hl) { g.fillText(l, tb.x + 7, y); y += fs + 2.5; }
    g.font = `400 ${fs - 0.5}px Pretendard, sans-serif`; g.fillStyle = '#e9e2d4';
    for (const l of dl) { g.fillText(l, tb.x + 7, y); y += fs + 2.5; }
    y += 4;
  }
  if (layout.flavor) {
    g.font = `italic 400 ${fs - 1}px Pretendard, sans-serif`; g.fillStyle = 'rgba(230,220,200,.55)';
    for (const l of layout.flavor) { if (y > tb.y + tb.h - 4) break; g.fillText(l, tb.x + 7, y); y += fs + 1.5; }
  }

  // 하단 스탯
  if (!magic) {
    const hp = inst ? inst.hp : card.hp, max = inst ? inst.maxHp : card.hp;
    const atk = inst ? inst.effAtk : card.atk;
    const bubble = (x, val, c1, c2, label, warn) => {
      const yy = CH - 25;
      const gr = g.createRadialGradient(x - 4, yy - 5, 2, x, yy, 17);
      gr.addColorStop(0, c1); gr.addColorStop(1, c2);
      g.beginPath(); g.arc(x, yy, 16, 0, Math.PI * 2); g.fillStyle = gr; g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.75)'; g.stroke();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 16px Pretendard, sans-serif'; g.fillStyle = warn ? '#ffe0e0' : '#fff';
      g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 3; g.fillText(String(val), x, yy + 1); g.shadowBlur = 0;
      g.font = '800 7px Pretendard, sans-serif'; g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText(label, x, yy + 22);
    };
    bubble(34, hp, '#ff7a6b', '#8f1a12', inst && hp < max ? `HP ${hp}/${max}` : 'HP', inst && hp < max);
    bubble(CW - 34, atk, '#ffc36b', '#9a4b0c', 'ATK', false);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (inst && inst.shield > 0) {
      rr(g, CW / 2 - 30, CH - 36, 60, 20, 10); g.fillStyle = '#1f5f9a'; g.fill(); g.strokeStyle = '#9fd3ff'; g.stroke();
      g.font = '800 11px Pretendard, sans-serif'; g.fillStyle = '#fff'; g.fillText(`🛡 ${inst.shield}`, CW / 2, CH - 25.5);
    } else {
      g.font = '700 9px Galmuri11, Pretendard, sans-serif'; g.fillStyle = 'rgba(255,230,200,.5)'; g.fillText('MONSTER', CW / 2, CH - 25);
    }
  } else {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = 'rgba(127,240,216,.5)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(40, CH - 20); g.lineTo(CW - 40, CH - 20); g.stroke();
    g.font = '700 10px Galmuri11, Pretendard, sans-serif'; g.fillStyle = '#7ff0d8'; g.fillText('✦ MAGIC CARD ✦', CW / 2, CH - 24);
  }
  return c;
}

const urlCache = new WeakMap();
export function canvasUrl(cv) { if (!urlCache.has(cv)) urlCache.set(cv, cv.toDataURL('image/png')); return urlCache.get(cv); }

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
export function cardEl(card, { inst = null, back = false, tilt = true } = {}) {
  const el = document.createElement('div');
  el.className = 'cardv r-' + (card ? card.rarity : 'N');
  const front = document.createElement('div'); front.className = 'face front'; el.appendChild(front);
  const img = document.createElement('img'); img.className = 'base'; img.draggable = false; img.alt = card ? card.name : '';
  front.appendChild(img);
  if (card) {
    renderCard(card, inst).then(cv => { img.src = canvasUrl(cv); });
    for (const l of card.holo || []) {
      const h = document.createElement('div'); h.className = 'holo';
      h.style.backgroundImage = paletteCss(l.palette);
      h.style.setProperty('--int', l.intensity);
      getMaskUrl(l).then(u => { h.style.webkitMaskImage = `url(${u})`; h.style.maskImage = `url(${u})`; });
      front.appendChild(h);
    }
    if ((card.holo || []).length) el.classList.add('has-holo');
  }
  const gl = document.createElement('div'); gl.className = 'glare'; front.appendChild(gl);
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
