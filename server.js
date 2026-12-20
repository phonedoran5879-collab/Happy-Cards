'use strict';
/* ============================================================
   CARD ARENA — 3D TCG 온라인 2인 대전 서버
   Express (REST: 계정/카드/팩/덱/운영자) + Socket.io (대전)
   ============================================================ */
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const IMG_DIR = path.join(DATA_DIR, 'img');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
[DATA_DIR, IMG_DIR, BACKUP_DIR].forEach(d => fs.mkdirSync(d, { recursive: true }));
const DB_FILE = path.join(DATA_DIR, 'db.json');

const RULES = {
  WIN_SCORE: 5, DRAW: 5, FIELD_M: 3, FIELD_G: 2,
  DECK_MIN: 5, DECK_MAX: 30, START_COINS: 500,
  WIN_REWARD: 150, LOSE_REWARD: 50, RECONNECT_SEC: 120,
};

/* ---------- 효과 정의 (클라이언트도 /api/meta 로 받아 씀) ---------- */
const META = {
  traits: {
    evade:  { label: '회피', unit: '%', desc: '몬스터의 공격·특수능력을 {v}% 확률로 회피 (마법 데미지는 회피 불가)' },
    revive: { label: '부활', desc: '처음 쓰러질 때 체력 {v}로 부활 (마법 데미지로 쓰러지면 부활 불가)' },
    armor:  { label: '철갑', desc: '받는 데미지 -{v}' },
    thorns: { label: '가시', desc: '공격받으면 공격한 몬스터에게 {v} 데미지 반사' },
    regen:  { label: '재생', desc: '내 턴 시작 시 체력 {v} 회복' },
    rage:   { label: '광폭', desc: '체력이 절반 이하면 공격력 +{v}' },
    pierce: { label: '관통', desc: '공격·특수능력이 회피와 철갑을 무시', novalue: true },
    double: { label: '연속공격', desc: '일반 공격을 2회 연속으로 함', novalue: true },
  },
  abilities: {
    strike:       { label: '일격', target: 'enemy', desc: '적 몬스터 하나에게 {v} 데미지' },
    aoe:          { label: '광역', target: 'none',  desc: '모든 적 몬스터에게 {v} 데미지' },
    drain:        { label: '흡혈', target: 'enemy', desc: '적 하나에게 {v} 데미지, 준 만큼 회복' },
    snipe:        { label: '처형', target: 'enemy', desc: '체력 {v} 이하인 적 하나를 즉시 처치' },
    selfdestruct: { label: '자폭', target: 'none',  desc: '모든 적에게 {v} 데미지 후 자신은 사망 (상대 +1점)' },
    heal:         { label: '치유', target: 'ally',  desc: '아군 하나의 체력 {v} 회복' },
    shield:       { label: '수호', target: 'ally',  desc: '아군 하나에게 보호막 {v}' },
    buff:         { label: '격려', target: 'none',  desc: '모든 아군 공격력 +{v}' },
  },
  magics: {
    damage:        { label: '데미지',     target: 'enemy', desc: '적 몬스터 하나에게 {v} 데미지 (회피·부활 불가)' },
    aoe_damage:    { label: '광역 데미지', target: 'none',  desc: '모든 적 몬스터에게 {v} 데미지 (회피·부활 불가)' },
    heal:          { label: '회복',       target: 'ally',  desc: '아군 하나의 체력 {v} 회복' },
    heal_all:      { label: '전체 회복',   target: 'none',  desc: '모든 아군 체력 {v} 회복' },
    atk_up:        { label: '공격력 증가', target: 'ally',  desc: '아군 하나의 공격력 +{v}' },
    shield:        { label: '보호막',     target: 'ally',  desc: '아군 하나에게 보호막 {v}' },
    revive_random: { label: '묘지 반환',   target: 'none',  desc: '내 묘지 반환구에서 무작위 카드 {v}장을 예비 카드로 되찾음' },
    draw:          { label: '추가 뽑기',   target: 'none',  desc: '덱에서 카드 {v}장을 뽑아 예비 카드에 추가' },
    destroy_magic: { label: '마법 파괴',   target: 'none',  desc: '상대 필드의 마법 카드 {v}장을 무작위로 파괴' },
  },
  rarities: ['N', 'R', 'SR', 'UR', 'LR'],
  patterns: ['rainbow', 'galaxy', 'sparkle', 'lines', 'vlines', 'cracked', 'sunburst', 'waves', 'checker', 'pixel',
    'hex', 'stars', 'hearts', 'rings', 'scales', 'diamonds', 'confetti', 'aurora', 'zigzag', 'dots', 'custom'],
  palettes: ['rainbow', 'gold', 'silver', 'aurora', 'fire', 'ice', 'pink', 'emerald'],
  areas: ['all', 'art', 'frame'],
  rules: RULES,
};

const rid = (n = 10) => crypto.randomBytes(16).toString('hex').slice(0, n);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const clampInt = (v, lo, hi, d) => { v = parseInt(v, 10); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const clampNum = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const color = v => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];

/* ---------- DB ---------- */
let db = null;
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) { db = null; }
let saveTimer = null;
function writeNow() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
function save(now) {
  if (now) { clearTimeout(saveTimer); saveTimer = null; writeNow(); return; }
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; try { writeNow(); } catch (e) { console.error('save fail', e); } }, 1000);
}
// 10분마다 백업 (최근 30개 보관)
setInterval(() => {
  try {
    const f = path.join(BACKUP_DIR, `db-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(f, JSON.stringify(db));
    const all = fs.readdirSync(BACKUP_DIR).filter(x => x.startsWith('db-')).sort();
    while (all.length > 30) fs.unlinkSync(path.join(BACKUP_DIR, all.shift()));
  } catch (e) { console.error('backup fail', e); }
}, 10 * 60 * 1000);

function sanitizeHolo(list, holoData) {
  return (Array.isArray(list) ? list : []).slice(0, 2).map((h, i) => {
    const o = {
      pattern: META.patterns.includes(h.pattern) ? h.pattern : 'rainbow',
      palette: META.palettes.includes(h.palette) ? h.palette : 'rainbow',
      intensity: clampNum(h.intensity, 0, 1, 0.7),
      area: META.areas.includes(h.area) ? h.area : 'all',
      custom: '',
    };
    const data = holoData && holoData[i];
    if (data) o.custom = saveDataUrl(data) || '';
    else if (typeof h.custom === 'string' && h.custom.startsWith('/img/')) o.custom = h.custom;
    if (o.pattern === 'custom' && !o.custom) o.pattern = 'rainbow';
    return o;
  });
}

function sanitizeCard(c, old, holoData) {
  const type = c.type === 'magic' ? 'magic' : 'monster';
  const card = {
    id: old ? old.id : 'c_' + rid(8),
    v: Date.now(),
    type,
    name: str(c.name, 20) || '이름 없는 카드',
    rarity: META.rarities.includes(c.rarity) ? c.rarity : 'N',
    emoji: str(c.emoji, 8) || '❔',
    bg: color(c.bg) || '#3a4a6a',
    desc: str(c.desc, 140),
    image: old ? old.image : (typeof c.image === 'string' && c.image.startsWith('/img/') ? c.image : ''),
    holo: sanitizeHolo(c.holo, holoData),
    createdAt: old ? old.createdAt : Date.now(),
  };
  if (type === 'monster') {
    card.hp = clampInt(c.hp, 1, 99, 6);
    card.atk = clampInt(c.atk, 0, 99, 2);
    card.traits = (Array.isArray(c.traits) ? c.traits : []).filter(t => t && META.traits[t.kind]).slice(0, 4)
      .map(t => ({ kind: t.kind, value: META.traits[t.kind].novalue ? 1 : clampInt(t.value, 0, 99, 1) }));
    const ab = c.ability;
    card.ability = ab && META.abilities[ab.kind]
      ? { kind: ab.kind, name: str(ab.name, 16) || META.abilities[ab.kind].label, value: clampInt(ab.value, 0, 99, 2) }
      : null;
  } else {
    const ef = c.effect || {};
    card.effect = META.magics[ef.kind] ? { kind: ef.kind, value: clampInt(ef.value, 0, 99, 1) } : { kind: 'damage', value: 2 };
  }
  return card;
}

function saveDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:image\/(png|jpeg|webp|gif);base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) return null;
  const name = `${Date.now()}_${rid(6)}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(IMG_DIR, name), buf);
  return '/img/' + name;
}

function seed() {
  db = { users: {}, cards: {}, packs: {}, starter: [] };
  const M = (name, emoji, bg, rarity, hp, atk, traits, ability, desc, holo) =>
    ({ type: 'monster', name, emoji, bg, rarity, hp, atk, traits, ability, desc, holo });
  const G = (name, emoji, bg, rarity, kind, value, desc, holo) =>
    ({ type: 'magic', name, emoji, bg, rarity, effect: { kind, value }, desc, holo });
  const sp = [{ pattern: 'sparkle', palette: 'rainbow', intensity: 0.55, area: 'art' }];
  const list = [
    M('화염 골렘', '🔥', '#a3361b', 'R', 9, 3, [{ kind: 'armor', value: 1 }], { kind: 'strike', name: '용암 주먹', value: 4 }, '녹아내린 바위로 빚어진 수호자.'),
    M('그림자 닌자', '🥷', '#2b2d42', 'SR', 6, 3, [{ kind: 'evade', value: 35 }], { kind: 'snipe', name: '그림자 처형', value: 3 }, '보이지 않는 칼날.', sp),
    M('불사조', '🦅', '#d9622b', 'SR', 6, 2, [{ kind: 'revive', value: 4 }], { kind: 'aoe', name: '화염 날개', value: 1 }, '재 속에서 다시 날아오른다.', [{ pattern: 'sunburst', palette: 'fire', intensity: 0.6, area: 'art' }]),
    M('폭탄 슬라임', '💣', '#3f6b2a', 'R', 5, 2, [], { kind: 'selfdestruct', name: '대폭발', value: 3 }, '건드리면… 펑!'),
    M('숲의 정령', '🌿', '#2f7d4f', 'N', 7, 2, [{ kind: 'regen', value: 1 }], { kind: 'heal', name: '치유의 숲', value: 3 }, '숲이 살아 숨 쉰다.'),
    M('강철 기사', '🛡️', '#5a6475', 'N', 10, 2, [{ kind: 'armor', value: 1 }], { kind: 'shield', name: '수호의 맹세', value: 3 }, '동료를 지키는 방패.'),
    M('흡혈 박쥐', '🦇', '#4b1d4f', 'R', 5, 2, [{ kind: 'evade', value: 20 }], { kind: 'drain', name: '피의 만찬', value: 3 }, '밤하늘의 사냥꾼.'),
    M('광전사 오크', '🪓', '#6b4a1f', 'N', 8, 3, [{ kind: 'rage', value: 2 }], { kind: 'buff', name: '전투의 함성', value: 1 }, '피를 보면 더 강해진다.'),
    M('가시 선인장', '🌵', '#4f7a2a', 'N', 8, 1, [{ kind: 'thorns', value: 2 }], { kind: 'strike', name: '가시 발사', value: 2 }, '함부로 건드리지 마시오.'),
    M('천둥 드래곤', '🐉', '#24407a', 'UR', 12, 4, [{ kind: 'pierce', value: 1 }], { kind: 'aoe', name: '천둥 숨결', value: 2 }, '하늘을 가르는 번개의 왕.',
      [{ pattern: 'galaxy', palette: 'rainbow', intensity: 0.85, area: 'all' }, { pattern: 'lines', palette: 'gold', intensity: 0.35, area: 'frame' }]),
    M('쌍검 고블린', '🗡️', '#55602a', 'R', 6, 2, [{ kind: 'double', value: 1 }], { kind: 'strike', name: '찌르기', value: 2 }, '두 번 찌르면 두 배로 아프다.'),
    G('호잇차', '💥', '#b8401f', 'N', 'damage', 3, '"호잇차!" 한 방이면 충분하다.'),
    G('욕망의 유자리', '🍋', '#c9a21a', 'R', 'revive_random', 1, '묘지 반환구에서 무언가를 꺼내온다.', [{ pattern: 'cracked', palette: 'gold', intensity: 0.5, area: 'art' }]),
    G('회복 물약', '🧪', '#2a7a8a', 'N', 'heal', 4, '쓴맛이 강할수록 잘 듣는다.'),
    G('강철 방패', '🔰', '#5a6a7a', 'N', 'shield', 3, '단단한 강철의 가호.'),
    G('광폭화', '💢', '#a01f3a', 'R', 'atk_up', 2, '분노가 힘이 된다.'),
    G('유성우', '☄️', '#3a2a7a', 'SR', 'aoe_damage', 2, '하늘에서 쏟아지는 재앙.', [{ pattern: 'stars', palette: 'aurora', intensity: 0.7, area: 'all' }]),
    G('추가 뽑기', '🃏', '#3a5a3a', 'N', 'draw', 1, '운명을 한 장 더.'),
    G('마법 파괴', '🌀', '#2a3a6a', 'R', 'destroy_magic', 1, '상대의 술수를 무너뜨린다.'),
    G('생명의 샘', '⛲', '#2a6a8a', 'R', 'heal_all', 2, '모두에게 잠깐의 휴식을.'),
  ];
  const ids = { monster: [], magic: [] };
  for (const c of list) {
    const card = sanitizeCard(c, null);
    db.cards[card.id] = card;
    ids[card.type].push(card.id);
    if (card.rarity !== 'UR') db.starter.push(card.id);
  }
  const P = (name, desc, pool, color, price, size) => {
    const id = 'p_' + rid(8);
    db.packs[id] = { id, name, desc, pool, color, price, size, rates: { N: 60, R: 27, SR: 9, UR: 3, LR: 1 }, createdAt: Date.now() };
  };
  P('기본 몬스터 팩', '몬스터 카드만 들어있는 기본 팩', ids.monster, '#b8402a', 100, 5);
  P('기본 마법 팩', '마법 카드만 들어있는 기본 팩', ids.magic, '#2a7ab8', 100, 5);
  P('프리미엄 팩', '모든 카드가 섞인 팩. UR 확률 업!', [...ids.monster, ...ids.magic], '#c9a21a', 250, 5);
  db.packs[Object.keys(db.packs)[2]].rates = { N: 40, R: 32, SR: 18, UR: 8, LR: 2 };
}
if (!db) { seed(); save(true); console.log('새 DB 생성 (기본 카드 시드)'); }

/* ---------- 유저 ---------- */
const tokenIndex = new Map();
for (const u of Object.values(db.users)) for (const t of u.tokens || []) tokenIndex.set(t, u.id);
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const userByToken = t => (t && tokenIndex.has(t) ? db.users[tokenIndex.get(t)] : null);
function issueToken(u) {
  const t = rid(32);
  u.tokens = (u.tokens || []).concat(t);
  while (u.tokens.length > 5) tokenIndex.delete(u.tokens.shift());
  tokenIndex.set(t, u.id);
  return t;
}
function pubUser(u) {
  return { id: u.id, name: u.name, coins: u.coins, collection: u.collection, deck: u.deck, wins: u.wins, losses: u.losses };
}
function cleanDeck(u) {
  const ok = (id, type) => db.cards[id] && db.cards[id].type === type;
  u.deck.monsters = (u.deck.monsters || []).filter(id => ok(id, 'monster'));
  u.deck.magics = (u.deck.magics || []).filter(id => ok(id, 'magic'));
}
function deckReady(u) {
  cleanDeck(u);
  return u.deck.monsters.length >= RULES.DECK_MIN && u.deck.magics.length >= RULES.DECK_MIN;
}

/* ---------- 앱 ---------- */
const app = express();
app.use(express.json({ limit: '30mb' }));
app.use('/img', express.static(IMG_DIR, { maxAge: '7d' }));
app.use('/vendor', express.static(path.join(__dirname, 'node_modules', 'three', 'build'), { maxAge: '30d' }));
app.use(express.static(path.join(__dirname, 'public')));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const auth = (req, res, next) => {
  const u = userByToken(req.get('x-token'));
  if (!u) return bad(res, '로그인이 필요합니다', 401);
  req.user = u; next();
};
const adminTokens = new Set();
const admin = (req, res, next) => (adminTokens.has(req.get('x-admin')) ? next() : bad(res, '운영자 인증이 필요합니다', 403));

app.get('/api/meta', (req, res) => res.json(META));
app.get('/api/cards', (req, res) => res.json({ cards: Object.values(db.cards) }));
app.get('/api/packs', (req, res) => res.json({ packs: Object.values(db.packs).sort((a, b) => a.createdAt - b.createdAt) }));

app.post('/api/register', (req, res) => {
  const name = str(req.body.name, 12), pw = String(req.body.password || '');
  if (name.length < 2) return bad(res, '닉네임은 2~12자로 해주세요');
  if (pw.length < 4) return bad(res, '비밀번호는 4자 이상으로 해주세요');
  if (Object.values(db.users).some(u => u.name.toLowerCase() === name.toLowerCase())) return bad(res, '이미 있는 닉네임입니다');
  const salt = rid(16);
  const u = {
    id: 'u_' + rid(10), name, salt, hash: hashPw(pw, salt), tokens: [], coins: RULES.START_COINS,
    collection: {}, deck: { monsters: [], magics: [] }, wins: 0, losses: 0, createdAt: Date.now(),
  };
  for (const id of db.starter) if (db.cards[id]) {
    u.collection[id] = 1;
    (db.cards[id].type === 'monster' ? u.deck.monsters : u.deck.magics).push(id);
  }
  db.users[u.id] = u;
  const token = issueToken(u);
  save();
  res.json({ token, user: pubUser(u) });
});
app.post('/api/login', (req, res) => {
  const name = str(req.body.name, 12), pw = String(req.body.password || '');
  const u = Object.values(db.users).find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!u || hashPw(pw, u.salt) !== u.hash) return bad(res, '닉네임 또는 비밀번호가 틀렸습니다');
  const token = issueToken(u); save();
  res.json({ token, user: pubUser(u) });
});
app.get('/api/me', auth, (req, res) => { cleanDeck(req.user); res.json({ user: pubUser(req.user) }); });

app.post('/api/deck', auth, (req, res) => {
  const u = req.user;
  const mons = Array.isArray(req.body.monsters) ? req.body.monsters.map(String) : [];
  const mags = Array.isArray(req.body.magics) ? req.body.magics.map(String) : [];
  const cnt = {};
  for (const id of mons) { if (!db.cards[id] || db.cards[id].type !== 'monster') return bad(res, '잘못된 몬스터 카드'); cnt[id] = (cnt[id] || 0) + 1; }
  for (const id of mags) { if (!db.cards[id] || db.cards[id].type !== 'magic') return bad(res, '잘못된 마법 카드'); cnt[id] = (cnt[id] || 0) + 1; }
  for (const [id, n] of Object.entries(cnt)) if ((u.collection[id] || 0) < n) return bad(res, `${db.cards[id].name} 카드가 부족합니다`);
  if (mons.length > RULES.DECK_MAX || mags.length > RULES.DECK_MAX) return bad(res, `각 덱은 최대 ${RULES.DECK_MAX}장입니다`);
  u.deck = { monsters: mons, magics: mags };
  save();
  res.json({ user: pubUser(u), ready: deckReady(u) });
});

function rollPack(pack) {
  const pool = pack.pool.map(id => db.cards[id]).filter(Boolean);
  if (!pool.length) return null;
  const byR = {};
  for (const c of pool) (byR[c.rarity] = byR[c.rarity] || []).push(c);
  const rs = Object.keys(byR);
  const out = [];
  for (let i = 0; i < pack.size; i++) {
    const total = rs.reduce((s, r) => s + Math.max(0, (pack.rates && pack.rates[r]) || 0), 0);
    let r = rs[0];
    if (total > 0) {
      let x = Math.random() * total;
      for (const k of rs) { x -= Math.max(0, pack.rates[k] || 0); if (x < 0) { r = k; break; } }
    } else r = pick(rs);
    out.push(pick(byR[r]).id);
  }
  return out;
}
app.post('/api/packs/:id/open', auth, (req, res) => {
  const pack = db.packs[req.params.id], u = req.user;
  if (!pack) return bad(res, '없는 카드팩입니다');
  if (u.coins < pack.price) return bad(res, '코인이 부족합니다');
  const cards = rollPack(pack);
  if (!cards) return bad(res, '이 팩에는 카드가 없습니다');
  u.coins -= pack.price;
  for (const id of cards) u.collection[id] = (u.collection[id] || 0) + 1;
  save();
  res.json({ cards, coins: u.coins, user: pubUser(u) });
});

/* ---------- 운영자 ---------- */
app.post('/api/admin/login', (req, res) => {
  if (String(req.body.password || '') !== ADMIN_PASSWORD) return bad(res, '운영자 비밀번호가 틀렸습니다', 403);
  const t = rid(32); adminTokens.add(t);
  res.json({ adminToken: t });
});
app.post('/api/admin/card', admin, (req, res) => {
  const body = req.body || {}, c = body.card || {};
  const old = c.id && db.cards[c.id] ? db.cards[c.id] : null;
  if (old && old.type !== (c.type === 'magic' ? 'magic' : 'monster')) {
    // 타입이 바뀌면 덱에서 빠지도록 처리
    for (const u of Object.values(db.users)) { u.deck.monsters = u.deck.monsters.filter(x => x !== old.id); u.deck.magics = u.deck.magics.filter(x => x !== old.id); }
  }
  const card = sanitizeCard(c, old, body.holoData);
  if (body.imageData) card.image = saveDataUrl(body.imageData) || card.image;
  if (body.removeImage && !body.imageData) card.image = '';
  db.cards[card.id] = card;
  save();
  res.json({ card });
});
app.delete('/api/admin/card/:id', admin, (req, res) => {
  const id = req.params.id;
  if (!db.cards[id]) return bad(res, '없는 카드');
  delete db.cards[id];
  db.starter = db.starter.filter(x => x !== id);
  for (const p of Object.values(db.packs)) p.pool = p.pool.filter(x => x !== id);
  for (const u of Object.values(db.users)) {
    delete u.collection[id];
    u.deck.monsters = u.deck.monsters.filter(x => x !== id);
    u.deck.magics = u.deck.magics.filter(x => x !== id);
  }
  save();
  res.json({ ok: true });
});
app.post('/api/admin/pack', admin, (req, res) => {
  const b = req.body || {};
  const old = b.id && db.packs[b.id];
  const rates = {};
  for (const r of META.rarities) rates[r] = clampNum(b.rates && b.rates[r], 0, 1000, 0);
  const pack = {
    id: old ? old.id : 'p_' + rid(8),
    name: str(b.name, 24) || '새 카드팩',
    desc: str(b.desc, 120),
    color: color(b.color) || '#8a5a2b',
    price: clampInt(b.price, 0, 100000, 100),
    size: clampInt(b.size, 1, 15, 5),
    rates,
    pool: (Array.isArray(b.pool) ? b.pool : []).filter(id => db.cards[id]),
    createdAt: old ? old.createdAt : Date.now(),
  };
  db.packs[pack.id] = pack;
  save();
  res.json({ pack });
});
app.delete('/api/admin/pack/:id', admin, (req, res) => {
  delete db.packs[req.params.id]; save(); res.json({ ok: true });
});
app.get('/api/admin/users', admin, (req, res) => {
  res.json({ users: Object.values(db.users).map(u => ({ id: u.id, name: u.name, coins: u.coins, wins: u.wins, losses: u.losses, cards: Object.values(u.collection).reduce((a, b) => a + b, 0) })) });
});
app.post('/api/admin/users/:id/coins', admin, (req, res) => {
  const u = db.users[req.params.id]; if (!u) return bad(res, '없는 유저');
  u.coins = Math.max(0, u.coins + clampInt(req.body.amount, -1e7, 1e7, 0)); save();
  res.json({ coins: u.coins });
});
app.post('/api/admin/users/:id/card', admin, (req, res) => {
  const u = db.users[req.params.id]; const id = req.body.cardId;
  if (!u || !db.cards[id]) return bad(res, '유저나 카드가 없습니다');
  u.collection[id] = (u.collection[id] || 0) + clampInt(req.body.count, 1, 99, 1); save();
  res.json({ ok: true });
});
app.post('/api/admin/starter', admin, (req, res) => {
  db.starter = (Array.isArray(req.body.ids) ? req.body.ids : []).filter(id => db.cards[id]); save();
  res.json({ starter: db.starter });
});
app.get('/api/admin/starter', admin, (req, res) => res.json({ starter: db.starter }));

/* ============================================================
   대전 엔진
   ============================================================ */
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });
const rooms = new Map();     // code -> game
const userRoom = new Map();  // uid -> code

const E = m => { throw new Error(m); };
const tv = (inst, k) => { const t = inst && inst.traits && inst.traits.find(x => x.kind === k); return t ? (t.value || 1) : 0; };
const effAtk = m => m.atk + (tv(m, 'rage') && m.hp * 2 <= m.maxHp ? tv(m, 'rage') : 0);
const nm = inst => (db.cards[inst.cardId] ? db.cards[inst.cardId].name : '???');
const pn = (g, p) => g.players[p] ? g.players[p].name : '?';
function log(g, m) { g.log.push({ t: Date.now(), m }); if (g.log.length > 120) g.log.shift(); }
function fx(g, f) { g.fx.push(f); }

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c; do { c = Array.from({ length: 5 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}
function newGame(code) {
  return { code, players: [], phase: 'waiting', rps: [null, null], rpsLast: null, first: 0, placeOrder: [0, 1], placeIdx: 0,
    sides: [], turn: 0, turnNo: 0, magicUsed: false, pending: [], log: [], fx: [], winner: -1, overReason: '', rewards: null };
}
function mkInst(cardId) {
  const c = db.cards[cardId]; if (!c) return null;
  if (c.type === 'monster') return { iid: rid(10), cardId, hp: c.hp, maxHp: c.hp, atk: c.atk, shield: 0, revived: false,
    traits: c.traits.map(t => ({ ...t })), ability: c.ability ? { ...c.ability } : null };
  return { iid: rid(10), cardId, effect: { ...c.effect } };
}
function startGame(g) {
  g.sides = g.players.map(pl => {
    const u = db.users[pl.uid]; cleanDeck(u);
    return { deckM: shuffle(u.deck.monsters.slice()), deckG: shuffle(u.deck.magics.slice()), drawnM: [], drawnG: [],
      field: { m: [null, null, null], g: [null, null] }, reserveM: [], reserveG: [], grave: [], score: 0, placed: false };
  });
  g.phase = 'rps';
  fx(g, { t: 'phase', phase: 'rps' });
  log(g, '게임 시작! 가위바위보로 선공을 정합니다.');
}

function damage(g, src, dst, amt, o = {}) {
  const ds = g.sides[dst.side], t = ds.field.m[dst.slot];
  if (!t) return -1;
  if (!o.magic && !o.pierce) {
    const ev = tv(t, 'evade');
    if (ev && Math.random() * 100 < ev) { fx(g, { t: 'miss', iid: t.iid }); log(g, `${nm(t)} 회피!`); return -1; }
  }
  let d = Math.max(0, amt);
  if (!o.pierce) { const ar = tv(t, 'armor'); if (ar) d = Math.max(0, d - ar); }
  if (t.shield > 0 && d > 0) { const b = Math.min(t.shield, d); t.shield -= b; d -= b; fx(g, { t: 'block', iid: t.iid, v: b }); }
  t.hp -= d;
  fx(g, { t: 'dmg', iid: t.iid, v: d, magic: !!o.magic });
  if (o.attack && src) {
    const th = tv(t, 'thorns'); const a = g.sides[src.side].field.m[src.slot];
    if (th && a) {
      a.hp -= th; fx(g, { t: 'dmg', iid: a.iid, v: th, thorns: true }); log(g, `가시 반사! ${nm(a)} -${th}`);
      if (a.hp <= 0) kill(g, src.side, src.slot, {});
    }
  }
  if (t.hp <= 0) kill(g, dst.side, dst.slot, { magic: o.magic });
  return d;
}
function kill(g, side, slot, o = {}) {
  const s = g.sides[side], t = s.field.m[slot];
  if (!t) return;
  if (!o.magic && !o.noRevive && tv(t, 'revive') && !t.revived) {
    t.revived = true; t.hp = Math.min(t.maxHp, tv(t, 'revive')); t.shield = 0;
    fx(g, { t: 'revive', iid: t.iid }); log(g, `${nm(t)} 부활!`);
    return;
  }
  s.field.m[slot] = null;
  s.grave.push(t.cardId);
  g.sides[1 - side].score++;
  fx(g, { t: 'death', iid: t.iid, side, slot });
  log(g, `${nm(t)} 사망 → ${pn(g, 1 - side)} +1점`);
  if (s.reserveM.length) g.pending.push({ side, slot });
}
function heal(g, m, v) {
  if (!m) return;
  const d = Math.max(0, Math.min(v, m.maxHp - m.hp)); m.hp += d;
  fx(g, { t: 'heal', iid: m.iid, v: d });
}
function tidyPending(g) {
  const used = [0, 0];
  g.pending = g.pending.filter(pd => {
    const s = g.sides[pd.side];
    if (s.field.m[pd.slot] || used[pd.side] >= s.reserveM.length) return false;
    used[pd.side]++; return true;
  });
}
function checkWin(g) {
  if (g.phase !== 'battle') return;
  for (const p of [g.turn, 1 - g.turn]) if (g.sides[p].score >= RULES.WIN_SCORE) return finish(g, p, `${RULES.WIN_SCORE}점 달성`);
  for (const p of [0, 1]) {
    const s = g.sides[p];
    if (!s.field.m.some(Boolean) && !s.reserveM.length) return finish(g, 1 - p, '상대 몬스터 전멸');
  }
}
function startTurn(g) {
  g.turnNo++; g.magicUsed = false;
  const s = g.sides[g.turn];
  fx(g, { t: 'turn', side: g.turn, no: g.turnNo });
  log(g, `── ${pn(g, g.turn)}의 턴 (${g.turnNo}) ──`);
  s.field.m.forEach(m => { if (m) { const r = tv(m, 'regen'); if (r && m.hp < m.maxHp) heal(g, m, r); } });
}
function endTurn(g) { g.turn = 1 - g.turn; startTurn(g); }
function post(g) { tidyPending(g); checkWin(g); }
function done(g) { tidyPending(g); checkWin(g); if (g.phase === 'battle') endTurn(g); }

function finish(g, w, reason) {
  if (g.phase === 'over') return;
  g.phase = 'over'; g.winner = w; g.overReason = reason;
  g.pending = [];
  g.rewards = [0, 0];
  g.players.forEach((pl, i) => {
    const u = db.users[pl.uid]; if (!u) return;
    const r = i === w ? RULES.WIN_REWARD : RULES.LOSE_REWARD;
    u.coins += r; g.rewards[i] = r;
    if (i === w) u.wins++; else u.losses++;
  });
  save();
  fx(g, { t: 'over', winner: w });
  log(g, `🏆 ${pn(g, w)} 승리! (${reason})`);
  setTimeout(() => {
    if (rooms.get(g.code) !== g) return;
    g.players.forEach(pl => { if (userRoom.get(pl.uid) === g.code) userRoom.delete(pl.uid); });
    rooms.delete(g.code);
  }, 10 * 60 * 1000);
}

function uniqIdx(arr, len, n) {
  if (!Array.isArray(arr)) E('선택이 잘못되었습니다');
  const s = [...new Set(arr.map(x => x | 0))].filter(i => i >= 0 && i < len);
  if (s.length !== Math.min(n, len)) E(`정확히 ${Math.min(n, len)}장을 골라야 합니다`);
  return s;
}

function act(g, p, a) {
  if (!a || typeof a !== 'object') E('잘못된 요청');
  if (g.phase === 'over') E('게임이 끝났습니다');
  if (g.phase === 'waiting') E('상대를 기다리는 중입니다');
  const me = g.sides[p], op = g.sides[1 - p];

  if (a.type === 'surrender') { log(g, `${pn(g, p)} 항복`); finish(g, 1 - p, '항복'); return; }

  if (g.phase === 'rps') {
    if (a.type !== 'rps' || !['r', 'p', 's'].includes(a.choice)) E('가위바위보를 내주세요');
    if (g.rps[p]) E('이미 냈습니다');
    g.rps[p] = a.choice;
    fx(g, { t: 'rpsReady', side: p });
    if (g.rps[0] && g.rps[1]) {
      const [x, y] = g.rps; g.rps = [null, null];
      if (x === y) {
        g.rpsLast = { choices: [x, y], result: 'draw', n: Date.now() };
        log(g, '가위바위보 비김! 다시!');
      } else {
        const beats = { r: 's', s: 'p', p: 'r' };
        const w = beats[x] === y ? 0 : 1;
        g.rpsLast = { choices: [x, y], winner: w, n: Date.now() };
        g.first = w; g.placeOrder = [w, 1 - w]; g.placeIdx = 0;
        g.phase = 'draw';
        fx(g, { t: 'phase', phase: 'draw' });
        log(g, `${pn(g, w)} 가위바위보 승리 → 선공 & 먼저 배치`);
      }
    }
    return;
  }

  if (g.phase === 'draw') {
    if (a.type !== 'pull') E('레버를 당겨주세요');
    const K = a.kind === 'g' ? 'G' : 'M';
    if (me['drawn' + K].length >= RULES.DRAW) E('이 레버는 다 당겼습니다');
    if (!me['deck' + K].length) E('덱이 비었습니다');
    me['drawn' + K].push(me['deck' + K].pop());
    fx(g, { t: 'pull', side: p, kind: K === 'M' ? 'm' : 'g' });
    const doneSide = s => (s.drawnM.length >= RULES.DRAW || !s.deckM.length) && (s.drawnG.length >= RULES.DRAW || !s.deckG.length);
    if (g.sides.every(doneSide)) {
      g.phase = 'place';
      fx(g, { t: 'phase', phase: 'place' });
      log(g, `카드 배치! ${pn(g, g.placeOrder[0])}부터 배치합니다.`);
    }
    return;
  }

  if (g.phase === 'place') {
    if (a.type !== 'place') E('카드를 배치해주세요');
    if (g.placeOrder[g.placeIdx] !== p) E('아직 배치 차례가 아닙니다');
    const mi = uniqIdx(a.m, me.drawnM.length, RULES.FIELD_M);
    const gi = uniqIdx(a.g, me.drawnG.length, RULES.FIELD_G);
    me.field.m = [0, 1, 2].map(k => (mi[k] != null ? mkInst(me.drawnM[mi[k]]) : null));
    me.field.g = [0, 1].map(k => (gi[k] != null ? mkInst(me.drawnG[gi[k]]) : null));
    me.reserveM = me.drawnM.filter((_, i) => !mi.includes(i));
    me.reserveG = me.drawnG.filter((_, i) => !gi.includes(i));
    me.drawnM = []; me.drawnG = []; me.placed = true;
    fx(g, { t: 'placed', side: p });
    log(g, `${pn(g, p)} 배치 완료`);
    g.placeIdx++;
    if (g.placeIdx >= 2) {
      g.phase = 'battle'; g.turn = g.first;
      fx(g, { t: 'phase', phase: 'battle' });
      log(g, '⚔ 배틀 시작!');
      startTurn(g);
    }
    return;
  }

  // ---- battle ----
  if (g.pending.length) {
    const pd = g.pending[0];
    if (pd.side !== p) E('상대가 새 몬스터를 고르는 중입니다');
    if (a.type !== 'replace') E('쓰러진 자리에 낼 예비 몬스터를 먼저 고르세요');
    const i = a.idx | 0, id = me.reserveM[i];
    if (id == null) E('잘못된 카드');
    me.reserveM.splice(i, 1);
    const inst = mkInst(id);
    if (inst) { me.field.m[pd.slot] = inst; log(g, `${pn(g, p)}: ${nm(inst)} 등장`); }
    g.pending.shift();
    post(g);
    return;
  }
  if (g.turn !== p) E('상대의 턴입니다');

  switch (a.type) {
    case 'reserve': {
      const k = a.kind === 'g' ? 'g' : 'm';
      const arr = k === 'm' ? me.reserveM : me.reserveG;
      const i = a.idx | 0, id = arr[i];
      if (id == null) E('잘못된 카드');
      const slot = me.field[k].findIndex(x => !x);
      if (slot < 0) E('빈 자리가 없습니다');
      arr.splice(i, 1);
      const inst = mkInst(id);
      if (inst) { me.field[k][slot] = inst; log(g, `${pn(g, p)}: ${nm(inst)} 필드에 배치`); }
      post(g); return;
    }
    case 'magic': {
      if (g.magicUsed) E('마법 카드는 한 턴에 한 번만 쓸 수 있습니다');
      const sl = a.slot | 0, mc = me.field.g[sl];
      if (!mc) E('마법 카드가 없습니다');
      const ef = mc.effect, v = ef.value, def = META.magics[ef.kind];
      const ti = a.target | 0;
      if (def.target === 'enemy' && !op.field.m[ti]) E('적 몬스터를 골라주세요');
      if (def.target === 'ally' && !me.field.m[ti]) E('아군 몬스터를 골라주세요');
      fx(g, { t: 'magic', iid: mc.iid, name: nm(mc) });
      log(g, `${pn(g, p)}: 마법 [${nm(mc)}] 사용`);
      me.field.g[sl] = null; g.magicUsed = true;
      switch (ef.kind) {
        case 'damage': damage(g, null, { side: 1 - p, slot: ti }, v, { magic: true }); break;
        case 'aoe_damage': op.field.m.forEach((m, i) => { if (m) damage(g, null, { side: 1 - p, slot: i }, v, { magic: true }); }); break;
        case 'heal': heal(g, me.field.m[ti], v); break;
        case 'heal_all': me.field.m.forEach(m => m && heal(g, m, v)); break;
        case 'atk_up': me.field.m[ti].atk += v; fx(g, { t: 'atk', iid: me.field.m[ti].iid, v }); break;
        case 'shield': me.field.m[ti].shield += v; fx(g, { t: 'shield', iid: me.field.m[ti].iid, v }); break;
        case 'revive_random': {
          let n = 0;
          for (let k = 0; k < Math.max(1, v); k++) {
            if (!me.grave.length) break;
            const id = me.grave.splice(Math.floor(Math.random() * me.grave.length), 1)[0];
            const c = db.cards[id]; if (!c) continue;
            (c.type === 'monster' ? me.reserveM : me.reserveG).push(id); n++;
            fx(g, { t: 'return', side: p, name: c.name }); log(g, `묘지 반환구에서 [${c.name}] 회수!`);
          }
          if (!n) log(g, '묘지가 비어 있어 아무것도 나오지 않았다…');
          break;
        }
        case 'draw':
          for (let k = 0; k < Math.max(1, v); k++) {
            const ks = [me.deckM.length ? 'M' : null, me.deckG.length ? 'G' : null].filter(Boolean);
            if (!ks.length) { log(g, '덱이 비었습니다'); break; }
            const K = pick(ks); me['reserve' + K].push(me['deck' + K].pop());
            fx(g, { t: 'draw', side: p });
          }
          break;
        case 'destroy_magic':
          for (let k = 0; k < Math.max(1, v); k++) {
            const idx = op.field.g.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
            if (!idx.length) { log(g, '파괴할 마법 카드가 없습니다'); break; }
            const i = pick(idx), x = op.field.g[i];
            op.field.g[i] = null; op.grave.push(x.cardId);
            fx(g, { t: 'destroy', iid: x.iid }); log(g, `[${nm(x)}] 파괴!`);
          }
          break;
      }
      me.grave.push(mc.cardId);
      post(g); return;
    }
    case 'attack': {
      const f = a.from | 0, t = a.target | 0;
      const u = me.field.m[f], tg = op.field.m[t];
      if (!u) E('공격할 몬스터를 골라주세요');
      if (!tg) E('공격할 대상이 없습니다');
      log(g, `${pn(g, p)}: ${nm(u)} → ${nm(tg)} 공격`);
      const times = tv(u, 'double') ? 2 : 1;
      for (let k = 0; k < times; k++) {
        if (me.field.m[f] !== u || op.field.m[t] !== tg) break;
        fx(g, { t: 'attack', iid: u.iid, tiid: tg.iid });
        damage(g, { side: p, slot: f }, { side: 1 - p, slot: t }, effAtk(u), { attack: true, pierce: !!tv(u, 'pierce') });
      }
      done(g); return;
    }
    case 'ability': {
      const f = a.from | 0, u = me.field.m[f];
      if (!u || !u.ability) E('특수능력이 없습니다');
      const ab = u.ability, v = ab.value, def = META.abilities[ab.kind];
      const ti = a.target | 0;
      if (def.target === 'enemy' && !op.field.m[ti]) E('적 몬스터를 골라주세요');
      if (def.target === 'ally' && !me.field.m[ti]) E('아군 몬스터를 골라주세요');
      const src = { side: p, slot: f }, ts = { side: 1 - p, slot: ti };
      const pierce = !!tv(u, 'pierce');
      fx(g, { t: 'ability', iid: u.iid, name: ab.name });
      log(g, `${pn(g, p)}: ${nm(u)}의 특수능력 [${ab.name}]`);
      switch (ab.kind) {
        case 'strike': damage(g, src, ts, v, { attack: true, pierce }); break;
        case 'aoe': op.field.m.forEach((m, i) => { if (m) damage(g, src, { side: 1 - p, slot: i }, v, { pierce }); }); break;
        case 'drain': { const d = damage(g, src, ts, v, { attack: true, pierce }); if (d > 0 && me.field.m[f] === u) heal(g, u, d); break; }
        case 'snipe': {
          const t = op.field.m[ti];
          const ev = tv(t, 'evade');
          if (!pierce && ev && Math.random() * 100 < ev) { fx(g, { t: 'miss', iid: t.iid }); log(g, `${nm(t)} 회피!`); break; }
          if (t.hp <= v) { fx(g, { t: 'dmg', iid: t.iid, v: t.hp }); t.hp = 0; kill(g, 1 - p, ti, {}); }
          else { fx(g, { t: 'fail', iid: t.iid }); log(g, '처형 실패 (체력이 너무 높음)'); }
          break;
        }
        case 'selfdestruct':
          op.field.m.forEach((m, i) => { if (m) damage(g, src, { side: 1 - p, slot: i }, v, { pierce }); });
          if (me.field.m[f] === u) { u.hp = 0; kill(g, p, f, { noRevive: true }); }
          break;
        case 'heal': heal(g, me.field.m[ti], v); break;
        case 'shield': me.field.m[ti].shield += v; fx(g, { t: 'shield', iid: me.field.m[ti].iid, v }); break;
        case 'buff': me.field.m.forEach(m => { if (m) { m.atk += v; fx(g, { t: 'atk', iid: m.iid, v }); } }); break;
      }
      done(g); return;
    }
    case 'pass':
      log(g, `${pn(g, p)} 턴 넘김`);
      endTurn(g); return;
    default: E('알 수 없는 행동');
  }
}

function view(g, me) {
  const mon = m => (m ? { iid: m.iid, cardId: m.cardId, hp: m.hp, maxHp: m.maxHp, atk: m.atk, effAtk: effAtk(m), shield: m.shield,
    revived: m.revived, traits: m.traits, ability: m.ability } : null);
  const mag = m => (m ? { iid: m.iid, cardId: m.cardId, effect: m.effect } : null);
  return {
    code: g.code, phase: g.phase, me, first: g.first, turn: g.turn, turnNo: g.turnNo, magicUsed: g.magicUsed,
    winner: g.winner, overReason: g.overReason, rewards: g.rewards,
    pending: g.pending[0] || null,
    placer: g.phase === 'place' ? g.placeOrder[g.placeIdx] : -1,
    rpsMine: !!g.rps[me], rpsOpp: !!g.rps[1 - me], rpsLast: g.rpsLast,
    players: g.players.map(p => ({ name: p.name, connected: p.connected })),
    sides: g.sides.map((s, i) => ({
      score: s.score, deckM: s.deckM.length, deckG: s.deckG.length, placed: s.placed,
      field: { m: s.field.m.map(mon), g: s.field.g.map(mag) },
      grave: s.grave,
      reserveM: i === me ? s.reserveM : s.reserveM.length,
      reserveG: i === me ? s.reserveG : s.reserveG.length,
      drawnM: i === me ? s.drawnM : s.drawnM.length,
      drawnG: i === me ? s.drawnG : s.drawnG.length,
    })),
    log: g.log.slice(-60),
  };
}
function push(g) {
  const list = g.fx; g.fx = [];
  g.players.forEach((pl, i) => {
    const s = pl.sid && io.sockets.sockets.get(pl.sid);
    if (s) s.emit('game:state', view(g, i), list);
  });
}
function leaveRoom(uid, socket) {
  const code = userRoom.get(uid); if (!code) return;
  userRoom.delete(uid);
  if (socket) socket.leave(code);
  const g = rooms.get(code); if (!g) return;
  const p = g.players.findIndex(x => x.uid === uid); if (p < 0) return;
  if (g.phase === 'waiting') {
    g.players.splice(p, 1);
    if (!g.players.length) rooms.delete(code); else push(g);
  } else if (g.phase !== 'over') {
    g.players[p].connected = false;
    log(g, `${pn(g, p)} 님이 나갔습니다`);
    finish(g, 1 - p, '상대가 나감');
    push(g);
  }
}

io.use((socket, next) => {
  const u = userByToken(socket.handshake.auth && socket.handshake.auth.token);
  if (!u) return next(new Error('auth'));
  socket.data.uid = u.id; next();
});
io.on('connection', socket => {
  const uid = socket.data.uid;
  const reply = f => (typeof f === 'function' ? f : () => {});

  // 재접속 시 진행 중인 게임 복귀
  const code0 = userRoom.get(uid);
  if (code0 && rooms.has(code0)) {
    const g = rooms.get(code0), p = g.players.findIndex(x => x.uid === uid);
    if (p >= 0) {
      g.players[p].sid = socket.id; g.players[p].connected = true;
      clearTimeout(g.players[p].dcTimer);
      socket.join(code0);
      setTimeout(() => push(g), 50);
    }
  }

  socket.on('room:create', (_, cb) => {
    cb = reply(cb);
    const u = db.users[uid];
    if (!deckReady(u)) return cb({ error: `덱에 몬스터·마법 카드가 각각 ${RULES.DECK_MIN}장 이상 필요합니다` });
    leaveRoom(uid, socket);
    const code = newCode(), g = newGame(code);
    g.players.push({ uid, name: u.name, sid: socket.id, connected: true });
    rooms.set(code, g); userRoom.set(uid, code); socket.join(code);
    cb({ ok: true, code }); push(g);
  });
  socket.on('room:join', (data, cb) => {
    cb = reply(cb);
    const u = db.users[uid];
    const code = String((data && data.code) || '').toUpperCase().trim();
    const g = rooms.get(code);
    if (!g) return cb({ error: '없는 방 코드입니다' });
    if (g.players.some(x => x.uid === uid)) return cb({ ok: true, code });
    if (g.phase !== 'waiting' || g.players.length >= 2) return cb({ error: '이미 꽉 찬 방입니다' });
    if (!deckReady(u)) return cb({ error: `덱에 몬스터·마법 카드가 각각 ${RULES.DECK_MIN}장 이상 필요합니다` });
    leaveRoom(uid, socket);
    g.players.push({ uid, name: u.name, sid: socket.id, connected: true });
    userRoom.set(uid, code); socket.join(code);
    cb({ ok: true, code });
    if (g.players.length === 2) startGame(g);
    push(g);
  });
  socket.on('room:leave', (_, cb) => { leaveRoom(uid, socket); reply(cb)({ ok: true }); });
  socket.on('game:act', (a, cb) => {
    cb = reply(cb);
    const g = rooms.get(userRoom.get(uid));
    if (!g) return cb({ error: '참가 중인 게임이 없습니다' });
    const p = g.players.findIndex(x => x.uid === uid);
    try { act(g, p, a); cb({ ok: true }); }
    catch (e) { cb({ error: e.message || String(e) }); g.fx = []; return; }
    push(g);
  });
  socket.on('disconnect', () => {
    const code = userRoom.get(uid), g = code && rooms.get(code);
    if (!g) return;
    const p = g.players.findIndex(x => x.uid === uid);
    if (p < 0 || g.players[p].sid !== socket.id) return;
    g.players[p].connected = false;
    if (g.phase === 'waiting') { leaveRoom(uid, null); return; }
    if (g.phase !== 'over') {
      log(g, `${pn(g, p)} 연결 끊김 (${RULES.RECONNECT_SEC}초 안에 돌아오지 않으면 패배)`);
      g.players[p].dcTimer = setTimeout(() => {
        if (!g.players[p].connected && g.phase !== 'over') { finish(g, 1 - p, '상대 연결 끊김'); push(g); }
      }, RULES.RECONNECT_SEC * 1000);
      push(g);
    }
  });
});

process.on('SIGTERM', () => { try { save(true); } catch (e) {} process.exit(0); });
process.on('SIGINT', () => { try { save(true); } catch (e) {} process.exit(0); });

server.listen(PORT, () => console.log(`CARD ARENA 서버 실행: http://localhost:${PORT}  (운영자 비번: ${process.env.ADMIN_PASSWORD ? '환경변수' : '기본값 admin1234'})`));
