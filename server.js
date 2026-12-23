'use strict';
/* ============================================================
   HAPPY CARD — 3D TCG 온라인 2인 대전 서버
   Express (REST: 계정/카드/팩/덱/운영자/쿠폰) + Socket.io (대전)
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
const { createStorage } = require('./storage');
const storage = createStorage({ dataDir: DATA_DIR, mongoUri: process.env.MONGODB_URI, mongoDbName: process.env.MONGODB_DB || 'happycard',
  mongoClient: process.env.HC_TEST_MONGO ? require(process.env.HC_TEST_MONGO) : null });

const RULES = {
  WIN_SCORE: 5, DRAW: 5, FIELD_M: 3, FIELD_G: 2,
  DECK_MIN: 5, DECK_MAX: 30, START_COINS: 500,
  WIN_REWARD: 150, LOSE_REWARD: 50, RECONNECT_SEC: 120,
};

/* ---------- 효과 정의 (클라이언트도 /api/meta 로 받아 씀) ---------- */
const META = {
  traits: {
    evade:     { label: '회피', icon: '💨', unit: '%', desc: '몬스터의 공격·능력을 {v}% 확률로 회피 (마법 데미지는 회피 불가)' },
    revive:    { label: '부활', icon: '🔥', desc: '처음 쓰러질 때 체력 {v}로 부활 (마법 데미지로 쓰러지면 부활 불가)' },
    endure:    { label: '버티기', icon: '💪', desc: '처음으로 치명상을 입으면 체력 1로 버팀 (마법 포함)', novalue: true },
    armor:     { label: '철갑', icon: '🪨', desc: '받는 데미지 -{v}' },
    mresist:   { label: '마법 저항', icon: '🔮', desc: '마법 카드에게 받는 데미지 -{v}' },
    fortify:   { label: '불굴의 벽', icon: '🧱', desc: '한 번에 받는 데미지가 최대 {v}' },
    barrier:   { label: '방벽', icon: '🛡️', desc: '필드에 나올 때 보호막 {v}' },
    thorns:    { label: '가시', icon: '🌵', desc: '공격받으면 공격한 몬스터에게 {v} 데미지 반사' },
    counter:   { label: '반격', icon: '↩️', desc: '공격받고 살아남으면 자신의 공격력만큼 반격', novalue: true },
    regen:     { label: '재생', icon: '💚', desc: '내 턴 시작 시 체력 {v} 회복' },
    guardian:  { label: '수호천사', icon: '👼', desc: '내 턴 시작 시 체력이 가장 낮은 아군 체력 {v} 회복' },
    growth:    { label: '성장', icon: '🌱', desc: '내 턴 시작 시 공격력 +{v}' },
    rage:      { label: '광폭', icon: '😡', desc: '체력이 절반 이하면 공격력 +{v}' },
    aura:      { label: '지휘 오라', icon: '🚩', desc: '다른 아군 모두 공격력 +{v}' },
    hex:       { label: '저주 오라', icon: '🕯️', desc: '모든 적 공격력 -{v}' },
    pierce:    { label: '관통', icon: '🗡️', desc: '공격·능력이 회피와 철갑을 무시', novalue: true },
    double:    { label: '연속공격', icon: '⚔️', desc: '일반 공격을 2회 연속으로 함', novalue: true },
    crit:      { label: '치명타', icon: '💥', unit: '%', desc: '공격 시 {v}% 확률로 2배 데미지' },
    hunter:    { label: '사냥꾼', icon: '🏹', desc: '체력이 절반 이하인 적에게 데미지 +{v}' },
    splash:    { label: '휩쓸기', icon: '🌊', desc: '일반 공격 시 다른 적 모두에게도 {v} 데미지' },
    lifesteal: { label: '흡혈 본능', icon: '🩸', desc: '공격으로 데미지를 주면 체력 {v} 회복' },
    bloodlust: { label: '피의 갈증', icon: '🍷', desc: '적을 처치하면 체력 {v} 회복, 공격력 +1' },
    venom:     { label: '맹독', icon: '☠️', desc: '공격한 대상에게 독 {v} 부여' },
    ignite:    { label: '화염', icon: '♨️', desc: '공격한 대상에게 화상 {v} 부여 (2턴)' },
    frostbite: { label: '냉기', icon: '🧊', unit: '%', desc: '공격 시 {v}% 확률로 대상을 빙결' },
    taunt:     { label: '도발', icon: '📣', desc: '상대는 이 몬스터만 공격·지정할 수 있음 (마법 제외)', novalue: true },
    stealth:   { label: '은신', icon: '👁️', desc: '공격·능력을 쓰기 전까지 적의 공격·능력 대상이 되지 않음', novalue: true },
    purity:    { label: '정화체', icon: '✨', desc: '독·화상·빙결·봉인에 걸리지 않음', novalue: true },
    vengeance: { label: '복수', icon: '💀', desc: '쓰러질 때 모든 적에게 {v} 데미지' },
    deathgift: { label: '유언', icon: '📜', desc: '쓰러지면 내 덱에서 {v}장을 예비 카드로 뽑음' },
    manaflow:  { label: '마력 공명', icon: '🌀', desc: '이 몬스터가 있으면 매 턴 마법 카드를 1번 더 쓸 수 있음', novalue: true },
  },
  abilities: {
    strike:       { label: '일격', icon: '🗡️', target: 'enemy', desc: '적 하나에게 {v} 데미지' },
    combo:        { label: '연타', icon: '👊', target: 'enemy', desc: '적 하나를 공격력만큼 {v}번 공격' },
    berserk:      { label: '광란', icon: '🪓', target: 'enemy', desc: '공격력 +{v} 영구 상승 후 대상 공격' },
    drain:        { label: '흡혈', icon: '🦇', target: 'enemy', desc: '적 하나에게 {v} 데미지, 준 만큼 회복' },
    snipe:        { label: '처형', icon: '⚰️', target: 'enemy', desc: '체력 {v} 이하인 적 하나를 즉시 처치' },
    blast:        { label: '폭발', icon: '💣', target: 'enemy', desc: '대상에게 {v}, 양옆 적에게 절반 데미지' },
    freeze:       { label: '빙결', icon: '❄️', target: 'enemy', desc: '적 하나에게 {v} 데미지 + 빙결 (다음 턴 행동 불가)' },
    poison:       { label: '독침', icon: '🧪', target: 'enemy', desc: '적 하나에게 독 {v} (턴마다 독 수치만큼 피해)' },
    silence:      { label: '봉인', icon: '🔇', target: 'enemy', desc: '적 하나의 특수능력을 {v}턴 봉인' },
    curse:        { label: '저주', icon: '🕯️', target: 'enemy', desc: '적 하나의 공격력 -{v}' },
    steal:        { label: '강탈', icon: '🫳', target: 'enemy', desc: '적 하나의 공격력 {v}를 빼앗음' },
    mark:         { label: '표식', icon: '🎯', target: 'enemy', desc: '적 하나가 받는 모든 데미지 +{v}' },
    aoe:          { label: '광역', icon: '🌪️', target: 'none', desc: '모든 적에게 {v} 데미지' },
    barrage:      { label: '난사', icon: '🏹', target: 'none', desc: '무작위 적에게 1 데미지씩 {v}번' },
    inferno:      { label: '업화', icon: '🔥', target: 'none', desc: '모든 적에게 화상 {v} (2턴)' },
    weaken:       { label: '위압', icon: '👹', target: 'none', desc: '모든 적 공격력 -{v}' },
    quake:        { label: '지진', icon: '🌋', target: 'none', desc: '자신을 뺀 모든 몬스터(아군 포함)에게 {v} 데미지' },
    selfdestruct: { label: '자폭', icon: '💣', target: 'none', desc: '모든 적에게 {v} 데미지 후 자신은 사망 (상대 +1점)' },
    spellbreak:   { label: '마법 파쇄', icon: '🔨', target: 'none', desc: '상대 필드 마법 카드 {v}장 파괴' },
    heal:         { label: '치유', icon: '💖', target: 'ally', desc: '아군 하나 체력 {v} 회복' },
    shield:       { label: '수호', icon: '🛡️', target: 'ally', desc: '아군 하나에게 보호막 {v}' },
    heal_all:     { label: '대치유', icon: '💞', target: 'none', desc: '모든 아군 체력 {v} 회복' },
    shield_all:   { label: '결계', icon: '🔰', target: 'none', desc: '모든 아군에게 보호막 {v}' },
    buff:         { label: '격려', icon: '📯', target: 'none', desc: '모든 아군 공격력 +{v}' },
    sacrifice:    { label: '희생', icon: '🩸', target: 'none', desc: '자신의 체력 {v} 소모, 다른 아군 공격력 +{v}' },
    cleanse:      { label: '정화', icon: '🕊️', target: 'none', desc: '모든 아군 상태이상 해제 + 체력 {v} 회복' },
    provoke:      { label: '도발의 외침', icon: '📣', target: 'none', desc: '자신에게 도발 + 보호막 {v}' },
    vanish:       { label: '그림자 숨기', icon: '🌑', target: 'none', desc: '자신이 은신 + 체력 {v} 회복' },
    awaken:       { label: '각성', icon: '🌟', target: 'none', desc: '자신의 최대 체력 +{v}, 체력 {v} 회복' },
    necro:        { label: '강령술', icon: '⚱️', target: 'none', desc: '내 묘지의 무작위 몬스터 {v}장을 예비 카드로' },
  },
  magics: {
    damage:        { label: '데미지', icon: '💥', target: 'enemy', desc: '적 하나에게 {v} 데미지 (회피·부활 불가)' },
    lightning:     { label: '번개 폭풍', icon: '⚡', target: 'none', desc: '무작위 적 2명에게 {v} 데미지' },
    aoe_damage:    { label: '광역 데미지', icon: '☄️', target: 'none', desc: '모든 적에게 {v} 데미지 (회피·부활 불가)' },
    execute:       { label: '단죄', icon: '⚖️', target: 'enemy', desc: '체력 {v} 이하인 적 하나를 즉시 처치 (부활 불가)' },
    poison:        { label: '독약', icon: '🧪', target: 'enemy', desc: '적 하나에게 독 {v}' },
    burn_all:      { label: '화염 폭풍', icon: '🔥', target: 'none', desc: '모든 적에게 화상 {v} (2턴)' },
    freeze:        { label: '얼음 감옥', icon: '❄️', target: 'enemy', desc: '적 하나에게 {v} 데미지 + 빙결' },
    silence:       { label: '침묵의 주문', icon: '🔇', target: 'enemy', desc: '적 하나의 특수능력 {v}턴 봉인' },
    curse:         { label: '저주', icon: '🕯️', target: 'enemy', desc: '적 하나의 공격력 -{v}' },
    weaken_all:    { label: '약화', icon: '🥀', target: 'none', desc: '모든 적 공격력 -{v}' },
    mark:          { label: '약점 노출', icon: '🎯', target: 'enemy', desc: '적 하나가 받는 모든 데미지 +{v}' },
    heal:          { label: '회복', icon: '🧃', target: 'ally', desc: '아군 하나 체력 {v} 회복' },
    heal_all:      { label: '전체 회복', icon: '⛲', target: 'none', desc: '모든 아군 체력 {v} 회복' },
    giant:         { label: '거대화', icon: '🍄', target: 'ally', desc: '아군 하나 최대 체력 +{v}, 체력 {v} 회복' },
    atk_up:        { label: '공격력 증가', icon: '💢', target: 'ally', desc: '아군 하나 공격력 +{v}' },
    buff_all:      { label: '전군 강화', icon: '🎺', target: 'none', desc: '모든 아군 공격력 +{v}' },
    blood_pact:    { label: '피의 계약', icon: '📜', target: 'ally', desc: '아군 하나 체력 -{v} (최소 1), 공격력 +{v}' },
    shield:        { label: '보호막', icon: '🔰', target: 'ally', desc: '아군 하나에게 보호막 {v}' },
    shield_all:    { label: '방어 결계', icon: '🛡️', target: 'none', desc: '모든 아군에게 보호막 {v}' },
    grant_taunt:   { label: '도발 부여', icon: '📣', target: 'ally', desc: '아군 하나에게 도발 + 보호막 {v}' },
    grant_stealth: { label: '은신 망토', icon: '🧥', target: 'ally', desc: '아군 하나를 은신 상태로 만듦 (+체력 {v} 회복)' },
    cleanse:       { label: '정화의 빛', icon: '🕊️', target: 'none', desc: '모든 아군 상태이상 해제 + 체력 {v} 회복' },
    revive_random: { label: '묘지 반환', icon: '🍋', target: 'none', desc: '내 묘지 반환구에서 무작위 카드 {v}장을 예비 카드로' },
    revive_field:  { label: '부활의 의식', icon: '⚱️', target: 'none', desc: '묘지의 무작위 몬스터를 빈자리에 체력 {v}로 소환' },
    draw:          { label: '추가 뽑기', icon: '🃏', target: 'none', desc: '덱에서 {v}장을 예비 카드로' },
    double_magic:  { label: '마력 증폭', icon: '🔮', target: 'none', desc: '이번 턴 마법 카드를 {v}번 더 쓸 수 있음' },
    destroy_magic: { label: '마법 파괴', icon: '🌀', target: 'none', desc: '상대 필드 마법 카드 {v}장을 무작위로 파괴' },
    steal_magic:   { label: '마법 강탈', icon: '🫴', target: 'none', desc: '상대 필드 마법 카드 {v}장을 빼앗아 내 예비 카드로' },
  },
  statuses: {
    poison: { icon: '☠️', label: '독' }, burn: { icon: '🔥', label: '화상' }, stun: { icon: '❄️', label: '빙결' },
    silence: { icon: '🔇', label: '봉인' }, vuln: { icon: '🎯', label: '표식' }, taunt: { icon: '📣', label: '도발' }, stealth: { icon: '👁️', label: '은신' },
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

/* ---------- DB (영구 저장소: storage.js) ---------- */
let db = null;
let saveTimer = null;
function save(now) {
  if (now) { clearTimeout(saveTimer); saveTimer = null; return storage.saveDb(db); }
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; storage.saveDb(db); }, 800);
}
setInterval(() => { if (db) storage.backup(db); }, 30 * 60 * 1000);

async function saveDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  if (dataUrl.startsWith('/img/')) return dataUrl;
  const m = /^data:image\/(png|jpeg|webp|gif);base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) return null;
  const name = `${Date.now()}_${rid(6)}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  await storage.saveImage(name, buf);
  return '/img/' + name;
}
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
    if (typeof data === 'string' && data.startsWith('/img/')) o.custom = data;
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
    name: str(c.name, 1000) || '이름 없는 카드',
    rarity: META.rarities.includes(c.rarity) ? c.rarity : 'N',
    emoji: str(c.emoji, 8) || '❔',
    bg: color(c.bg) || '#3a4a6a',
    desc: str(c.desc, 140),
    image: old ? old.image : (typeof c.image === 'string' && c.image.startsWith('/img/') ? c.image : ''),
    holo: sanitizeHolo(c.holo, holoData),
    limited: !!c.limited,
    maxCopies: clampInt(c.maxCopies, 0, 1e6, 0),
    code: str(c.code, 24).toUpperCase().replace(/[^A-Z0-9가-힣_-]/g, ''),
    issued: old ? (old.issued || 0) : 0,
    createdAt: old ? old.createdAt : Date.now(),
  };
  if (type === 'monster') {
    card.hp = clampInt(c.hp, 1, 99, 6);
    card.atk = clampInt(c.atk, 0, 99, 2);
    card.traits = (Array.isArray(c.traits) ? c.traits : []).filter(t => t && META.traits[t.kind]).slice(0, 5)
      .map(t => ({ kind: t.kind, value: META.traits[t.kind].novalue ? 1 : clampInt(t.value, 0, 99, 1) }));
    const ab = c.ability;
    card.ability = ab && META.abilities[ab.kind]
      ? { kind: ab.kind, name: str(ab.name, 16) || META.abilities[ab.kind].label, value: clampInt(ab.value, 0, 99, 2) } : null;
  } else {
    const ef = c.effect || {};
    card.effect = META.magics[ef.kind] ? { kind: ef.kind, value: clampInt(ef.value, 0, 99, 1) } : { kind: 'damage', value: 2 };
  }
  return card;
}
const canIssue = c => !c.limited || !c.maxCopies || (c.issued || 0) < c.maxCopies;
function giveCard(u, id, n = 1) {
  const c = db.cards[id]; if (!c) return 0;
  let k = 0;
  for (let i = 0; i < n; i++) { if (!canIssue(c)) break; u.collection[id] = (u.collection[id] || 0) + 1; c.issued = (c.issued || 0) + 1; k++; }
  return k;
}

function seed() {
  db = { users: {}, cards: {}, packs: {}, starter: [] };
  const M = (name, emoji, bg, rarity, hp, atk, traits, ability, desc, holo) => ({ type: 'monster', name, emoji, bg, rarity, hp, atk, traits, ability, desc, holo });
  const G = (name, emoji, bg, rarity, kind, value, desc, holo) => ({ type: 'magic', name, emoji, bg, rarity, effect: { kind, value }, desc, holo });
  const T = (kind, value = 1) => ({ kind, value });
  const A = (kind, name, value) => ({ kind, name, value });
  const sp = [{ pattern: 'sparkle', palette: 'rainbow', intensity: 0.55, area: 'art' }];
  const list = [
    M('화염 골렘', '🔥', '#a3361b', 'R', 9, 3, [T('armor')], A('strike', '용암 주먹', 4), '녹아내린 바위로 빚어진 수호자.'),
    M('그림자 닌자', '🥷', '#2b2d42', 'SR', 6, 3, [T('stealth'), T('evade', 25)], A('snipe', '그림자 처형', 3), '보이지 않는 칼날.', sp),
    M('불사조', '🦅', '#d9622b', 'SR', 6, 2, [T('revive', 4), T('ignite', 1)], A('inferno', '화염 날개', 2), '재 속에서 다시 날아오른다.', [{ pattern: 'sunburst', palette: 'fire', intensity: 0.6, area: 'art' }]),
    M('폭탄 슬라임', '💣', '#3f6b2a', 'R', 5, 2, [T('vengeance', 2)], A('selfdestruct', '대폭발', 3), '건드리면… 펑!'),
    M('숲의 정령', '🌿', '#2f7d4f', 'N', 7, 2, [T('regen', 1), T('guardian', 1)], A('heal_all', '치유의 숲', 2), '숲이 살아 숨 쉰다.'),
    M('강철 기사', '🛡️', '#5a6475', 'N', 10, 2, [T('taunt'), T('armor')], A('shield_all', '수호의 맹세', 2), '동료를 지키는 방패.'),
    M('흡혈 박쥐', '🦇', '#4b1d4f', 'R', 5, 2, [T('evade', 20), T('lifesteal', 1)], A('drain', '피의 만찬', 3), '밤하늘의 사냥꾼.'),
    M('광전사 오크', '🪓', '#6b4a1f', 'N', 8, 3, [T('rage', 2)], A('berserk', '피의 광란', 1), '피를 보면 더 강해진다.'),
    M('가시 선인장', '🌵', '#4f7a2a', 'N', 8, 1, [T('thorns', 2), T('counter')], A('barrage', '가시 난사', 3), '함부로 건드리지 마시오.'),
    M('쌍검 고블린', '🗡️', '#55602a', 'R', 6, 2, [T('double'), T('crit', 20)], A('combo', '난도질', 2), '두 번 찌르면 두 배로 아프다.'),
    M('독거미 여왕', '🕷️', '#3a1f3a', 'SR', 6, 2, [T('venom', 2)], A('poison', '맹독 주입', 3), '한 번 물리면 끝장.', [{ pattern: 'hex', palette: 'emerald', intensity: 0.5, area: 'frame' }]),
    M('서리 마녀', '🧊', '#2a5a8a', 'SR', 6, 2, [T('frostbite', 30), T('mresist', 1)], A('freeze', '절대영도', 2), '모든 것을 얼려버린다.', [{ pattern: 'cracked', palette: 'ice', intensity: 0.6, area: 'art' }]),
    M('전쟁 군주', '🚩', '#7a2a1f', 'R', 8, 2, [T('aura', 1)], A('buff', '돌격 명령', 1), '그가 있는 한 군대는 무너지지 않는다.'),
    M('천둥 드래곤', '🐉', '#24407a', 'UR', 12, 4, [T('pierce'), T('splash', 1)], A('aoe', '천둥 숨결', 2), '하늘을 가르는 번개의 왕.',
      [{ pattern: 'galaxy', palette: 'rainbow', intensity: 0.85, area: 'all' }, { pattern: 'lines', palette: 'gold', intensity: 0.35, area: 'frame' }]),
    M('사신', '💀', '#1a1a24', 'UR', 9, 3, [T('hunter', 2), T('bloodlust', 2)], A('snipe', '영혼 수확', 4), '이름을 부르면 찾아온다.',
      [{ pattern: 'aurora', palette: 'aurora', intensity: 0.7, area: 'all' }]),
    G('호잇차', '💥', '#b8401f', 'N', 'damage', 3, '"호잇차!" 한 방이면 충분하다.'),
    G('욕망의 유자리', '🍋', '#c9a21a', 'R', 'revive_random', 1, '묘지 반환구에서 무언가를 꺼내온다.', [{ pattern: 'cracked', palette: 'gold', intensity: 0.5, area: 'art' }]),
    G('회복 물약', '🧪', '#2a7a8a', 'N', 'heal', 4, '쓴맛이 강할수록 잘 듣는다.'),
    G('강철 방패', '🔰', '#5a6a7a', 'N', 'shield', 3, '단단한 강철의 가호.'),
    G('광폭화', '💢', '#a01f3a', 'R', 'atk_up', 2, '분노가 힘이 된다.'),
    G('유성우', '☄️', '#3a2a7a', 'SR', 'aoe_damage', 2, '하늘에서 쏟아지는 재앙.', [{ pattern: 'stars', palette: 'aurora', intensity: 0.7, area: 'all' }]),
    G('추가 뽑기', '🃏', '#3a5a3a', 'N', 'draw', 1, '운명을 한 장 더.'),
    G('마법 파괴', '🌀', '#2a3a6a', 'R', 'destroy_magic', 1, '상대의 술수를 무너뜨린다.'),
    G('생명의 샘', '⛲', '#2a6a8a', 'R', 'heal_all', 2, '모두에게 잠깐의 휴식을.'),
    G('번개 폭풍', '⚡', '#2a2a6a', 'R', 'lightning', 2, '어디에 떨어질지는 하늘만 안다.'),
    G('얼음 감옥', '❄️', '#3a6a9a', 'R', 'freeze', 1, '차갑고 단단한 감옥.'),
    G('독약 병', '☠️', '#2a4a2a', 'N', 'poison', 3, '한 방울이면 충분.'),
    G('마력 증폭', '🔮', '#5a2a8a', 'SR', 'double_magic', 1, '마력이 넘쳐흐른다.'),
    G('단죄의 검', '⚖️', '#8a7a2a', 'SR', 'execute', 4, '죄의 무게를 재는 검.', [{ pattern: 'sunburst', palette: 'gold', intensity: 0.5, area: 'art' }]),
  ];
  const ids = { monster: [], magic: [] };
  for (const c of list) {
    const card = sanitizeCard(c, null);
    db.cards[card.id] = card; ids[card.type].push(card.id);
    if (card.rarity === 'N' || card.rarity === 'R') db.starter.push(card.id);
  }
  // 한정판 예시
  const lim = sanitizeCard(M('해피 고양이', '🐱', '#ff8fb8', 'LR', 7, 3, [T('evade', 30), T('manaflow')], A('cleanse', '행복 바이러스', 2), '해피 카드의 마스코트. 한정판!',
    [{ pattern: 'hearts', palette: 'pink', intensity: 0.8, area: 'all' }, { pattern: 'sparkle', palette: 'gold', intensity: 0.5, area: 'art' }]), null);
  lim.limited = true; lim.maxCopies = 100; lim.code = 'HAPPY';
  db.cards[lim.id] = lim;
  const P = (name, desc, pool, color, price, size, rates) => {
    const id = 'p_' + rid(8);
    db.packs[id] = { id, name, desc, pool, color, price, size, rates: rates || { N: 60, R: 27, SR: 9, UR: 3, LR: 1 }, createdAt: Date.now() };
  };
  P('기본 몬스터 팩', '몬스터 카드만 들어있는 기본 팩', ids.monster, '#b8402a', 100, 5);
  P('기본 마법 팩', '마법 카드만 들어있는 기본 팩', ids.magic, '#2a7ab8', 100, 5);
  P('프리미엄 팩', '모든 카드가 섞인 팩. UR 확률 업!', [...ids.monster, ...ids.magic], '#c9a21a', 250, 5, { N: 40, R: 32, SR: 18, UR: 8, LR: 2 });
}
/* ---------- 유저 ---------- */
const tokenIndex = new Map();
function rebuildTokens() { tokenIndex.clear(); for (const u of Object.values(db.users)) for (const t of u.tokens || []) tokenIndex.set(t, u.id); }
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const userByToken = t => (t && tokenIndex.has(t) ? db.users[tokenIndex.get(t)] : null);
function issueToken(u) {
  const t = rid(32);
  u.tokens = (u.tokens || []).concat(t);
  while (u.tokens.length > 5) tokenIndex.delete(u.tokens.shift());
  tokenIndex.set(t, u.id);
  return t;
}
const pubUser = u => ({ id: u.id, name: u.name, coins: u.coins, collection: u.collection, deck: u.deck, wins: u.wins, losses: u.losses, google: !!u.googleSub, hasPassword: !!u.hash });
function cleanDeck(u) {
  const ok = (id, type) => db.cards[id] && db.cards[id].type === type;
  u.deck.monsters = (u.deck.monsters || []).filter(id => ok(id, 'monster'));
  u.deck.magics = (u.deck.magics || []).filter(id => ok(id, 'magic'));
}
function deckReady(u) { cleanDeck(u); return u.deck.monsters.length >= RULES.DECK_MIN && u.deck.magics.length >= RULES.DECK_MIN; }

/* ---------- 앱 ---------- */
const app = express();
app.use('/api/admin/import', express.json({ limit: '300mb' }));
app.use(express.json({ limit: '30mb' }));
app.use('/img', storage.imageMiddleware());
app.use('/vendor/jsm', express.static(path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm'), { maxAge: '30d' }));
app.use('/vendor', express.static(path.join(__dirname, 'node_modules', 'three', 'build'), { maxAge: '30d' }));
const APP_VERSION = 'v6 (2026-12-23 구글로그인·이름무제한)';
app.get('/api/version', (req, res) => res.json({ version: APP_VERSION }));
// 브라우저가 옛날 게임 파일을 붙잡고 있지 않도록: 화면 파일은 항상 새로 확인
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res, p) => { if (/\.(html|js|css)$/.test(p)) res.set('Cache-Control', 'no-cache'); } }));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const auth = (req, res, next) => { const u = userByToken(req.get('x-token')); if (!u) return bad(res, '로그인이 필요합니다', 401); req.user = u; next(); };
const adminTokens = new Set();
const admin = (req, res, next) => (adminTokens.has(req.get('x-admin')) ? next() : bad(res, '운영자 인증이 필요합니다', 403));
const publicCard = c => { const o = { ...c }; delete o.code; return o; };

app.get('/api/meta', (req, res) => res.json(META));
app.get('/api/cards', (req, res) => res.json({ cards: Object.values(db.cards).map(publicCard) }));
app.get('/api/packs', (req, res) => res.json({ packs: Object.values(db.packs).sort((a, b) => a.createdAt - b.createdAt) }));

function newUser(name, extra = {}) {
  const u = { id: 'u_' + rid(10), name, salt: null, hash: null, tokens: [], coins: RULES.START_COINS,
    collection: {}, deck: { monsters: [], magics: [] }, wins: 0, losses: 0, redeemed: [], createdAt: Date.now(), ...extra };
  for (const id of db.starter) if (db.cards[id]) {
    u.collection[id] = (u.collection[id] || 0) + 1;
    (db.cards[id].type === 'monster' ? u.deck.monsters : u.deck.magics).push(id);
  }
  db.users[u.id] = u;
  return u;
}
const nameTaken = name => Object.values(db.users).some(u => u.name.toLowerCase() === name.toLowerCase());

/* ---------- 구글 로그인 ---------- */
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
let gClient = null;
async function verifyGoogle(credential) {
  if (process.env.HC_TEST_GOOGLE) { // 테스트 전용 (실서버에서는 쓰지 않음)
    const p = JSON.parse(Buffer.from(String(credential), 'base64').toString()); return { sub: p.sub, email: p.email, name: p.name };
  }
  if (!GOOGLE_CLIENT_ID) throw new Error('서버에 GOOGLE_CLIENT_ID가 설정되지 않았습니다');
  if (!gClient) { const { OAuth2Client } = require('google-auth-library'); gClient = new OAuth2Client(GOOGLE_CLIENT_ID); }
  const ticket = await gClient.verifyIdToken({ idToken: String(credential), audience: GOOGLE_CLIENT_ID });
  const p = ticket.getPayload();
  if (!p || !p.sub) throw new Error('구글 인증 정보가 올바르지 않습니다');
  return { sub: p.sub, email: p.email, name: p.given_name || p.name || '' };
}
app.get('/api/config', (req, res) => res.json({ googleClientId: GOOGLE_CLIENT_ID || (process.env.HC_TEST_GOOGLE ? 'test' : '') }));
app.post('/api/google', async (req, res) => {
  let g;
  try { g = await verifyGoogle(req.body.credential); } catch (e) { return bad(res, '구글 로그인 실패: ' + e.message, 401); }
  let u = Object.values(db.users).find(x => x.googleSub === g.sub);
  if (!u) {
    // 처음 구글로 들어온 사람: 게임에서 쓸 닉네임을 직접 정하게 함 (실명이 공개되지 않도록)
    const name = str(req.body.name, 12);
    if (!name) return res.status(409).json({ needName: true });
    if (name.length < 2) return bad(res, '닉네임은 2~12자로 해주세요');
    if (nameTaken(name)) return bad(res, '이미 있는 닉네임입니다');
    u = newUser(name, { googleSub: g.sub });
  }
  const token = issueToken(u); save(true);
  res.json({ token, user: pubUser(u) });
});
// 기존 비밀번호 계정에 구글 연결 (카드·코인 그대로 유지)
app.post('/api/google/link', auth, async (req, res) => {
  let g;
  try { g = await verifyGoogle(req.body.credential); } catch (e) { return bad(res, '구글 인증 실패: ' + e.message, 401); }
  const other = Object.values(db.users).find(x => x.googleSub === g.sub);
  if (other && other.id !== req.user.id) return bad(res, `이 구글 계정은 이미 다른 계정(${other.name})에 연결되어 있습니다`);
  req.user.googleSub = g.sub; save(true);
  res.json({ user: pubUser(req.user) });
});

app.post('/api/register', (req, res) => {
  const name = str(req.body.name, 12), pw = String(req.body.password || '');
  if (name.length < 2) return bad(res, '닉네임은 2~12자로 해주세요');
  if (pw.length < 4) return bad(res, '비밀번호는 4자 이상으로 해주세요');
  if (Object.values(db.users).some(u => u.name.toLowerCase() === name.toLowerCase())) return bad(res, '이미 있는 닉네임입니다');
  const salt = rid(16);
  const u = { id: 'u_' + rid(10), name, salt, hash: hashPw(pw, salt), tokens: [], coins: RULES.START_COINS,
    collection: {}, deck: { monsters: [], magics: [] }, wins: 0, losses: 0, redeemed: [], createdAt: Date.now() };
  for (const id of db.starter) if (db.cards[id]) {
    u.collection[id] = (u.collection[id] || 0) + 1;
    (db.cards[id].type === 'monster' ? u.deck.monsters : u.deck.magics).push(id);
  }
  db.users[u.id] = u;
  const token = issueToken(u); save(true);
  res.json({ token, user: pubUser(u) });
});
app.post('/api/login', (req, res) => {
  const name = str(req.body.name, 12), pw = String(req.body.password || '');
  const u = Object.values(db.users).find(x => x.name.toLowerCase() === name.toLowerCase());
  if (u && !u.hash) return bad(res, '구글로 가입한 계정입니다. "Google로 로그인"을 눌러주세요');
  if (!u || hashPw(pw, u.salt) !== u.hash) return bad(res, '닉네임 또는 비밀번호가 틀렸습니다');
  const token = issueToken(u); save(true);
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
  u.deck = { monsters: mons, magics: mags }; save();
  res.json({ user: pubUser(u), ready: deckReady(u) });
});

function rollPack(pack) {
  const pool = pack.pool.map(id => db.cards[id]).filter(c => c && canIssue(c));
  if (!pool.length) return null;
  const out = [];
  for (let i = 0; i < pack.size; i++) {
    const avail = pool.filter(canIssue); if (!avail.length) break;
    const byR = {}; for (const c of avail) (byR[c.rarity] = byR[c.rarity] || []).push(c);
    const rs = Object.keys(byR);
    const total = rs.reduce((s, r) => s + Math.max(0, (pack.rates && pack.rates[r]) || 0), 0);
    let r = pick(rs);
    if (total > 0) { let x = Math.random() * total; for (const k of rs) { x -= Math.max(0, pack.rates[k] || 0); if (x < 0) { r = k; break; } } }
    const c = pick(byR[r]); out.push(c.id);
    c.issued = (c.issued || 0) + 1;
  }
  return out;
}
app.post('/api/packs/:id/open', auth, (req, res) => {
  const pack = db.packs[req.params.id], u = req.user;
  if (!pack) return bad(res, '없는 카드팩입니다');
  if (u.coins < pack.price) return bad(res, '코인이 부족합니다');
  const cards = rollPack(pack);
  if (!cards || !cards.length) return bad(res, '이 팩에서 나올 수 있는 카드가 없습니다 (매진)');
  u.coins -= pack.price;
  for (const id of cards) u.collection[id] = (u.collection[id] || 0) + 1;
  save(true);
  res.json({ cards, coins: u.coins, user: pubUser(u) });
});
app.post('/api/redeem', auth, (req, res) => {
  const code = str(req.body.code, 24).toUpperCase();
  const u = req.user; u.redeemed = u.redeemed || [];
  const c = code && Object.values(db.cards).find(x => x.code && x.code === code);
  if (!c) return bad(res, '없는 쿠폰 코드입니다');
  if (u.redeemed.includes(c.id)) return bad(res, '이미 받은 쿠폰입니다');
  if (!giveCard(u, c.id, 1)) return bad(res, '이 한정판 카드는 모두 소진되었습니다');
  u.redeemed.push(c.id); save(true);
  res.json({ card: c.id, user: pubUser(u) });
});

/* ---------- 운영자 ---------- */
app.post('/api/admin/login', (req, res) => {
  if (String(req.body.password || '') !== ADMIN_PASSWORD) return bad(res, '운영자 비밀번호가 틀렸습니다', 403);
  const t = rid(32); adminTokens.add(t); res.json({ adminToken: t });
});
app.get('/api/admin/cards', admin, (req, res) => res.json({ cards: Object.values(db.cards) }));
app.post('/api/admin/card', admin, async (req, res) => {
  const body = req.body || {}, c = body.card || {};
  body.holoData = await Promise.all((Array.isArray(body.holoData) ? body.holoData : []).slice(0, 2).map(d => (d ? saveDataUrl(d) : null)));
  const newImg = body.imageData ? await saveDataUrl(body.imageData) : null;
  const old = c.id && db.cards[c.id] ? db.cards[c.id] : null;
  if (old && old.type !== (c.type === 'magic' ? 'magic' : 'monster')) {
    for (const u of Object.values(db.users)) { u.deck.monsters = u.deck.monsters.filter(x => x !== old.id); u.deck.magics = u.deck.magics.filter(x => x !== old.id); }
  }
  const card = sanitizeCard(c, old, body.holoData);
  if (newImg) card.image = newImg;
  if (body.removeImage && !body.imageData) card.image = '';
  if (card.code && Object.values(db.cards).some(x => x.id !== card.id && x.code === card.code)) return bad(res, '같은 쿠폰 코드를 쓰는 카드가 이미 있습니다');
  db.cards[card.id] = card;
  // 어떤 카드팩에서 나올지
  if (Array.isArray(body.packIds)) {
    const want = new Set(body.packIds);
    for (const p of Object.values(db.packs)) {
      const has = p.pool.includes(card.id);
      if (want.has(p.id) && !has) p.pool.push(card.id);
      if (!want.has(p.id) && has) p.pool = p.pool.filter(x => x !== card.id);
    }
  }
  if (typeof body.starter === 'boolean') {
    db.starter = db.starter.filter(x => x !== card.id);
    if (body.starter) db.starter.push(card.id);
  }
  await save(true);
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
  save(true); res.json({ ok: true });
});
app.post('/api/admin/pack', admin, (req, res) => {
  const b = req.body || {}, old = b.id && db.packs[b.id];
  const rates = {}; for (const r of META.rarities) rates[r] = clampNum(b.rates && b.rates[r], 0, 1000, 0);
  const pack = { id: old ? old.id : 'p_' + rid(8), name: str(b.name, 24) || '새 카드팩', desc: str(b.desc, 120), color: color(b.color) || '#8a5a2b',
    price: clampInt(b.price, 0, 100000, 100), size: clampInt(b.size, 1, 15, 5), rates,
    pool: (Array.isArray(b.pool) ? b.pool : []).filter(id => db.cards[id]), createdAt: old ? old.createdAt : Date.now() };
  db.packs[pack.id] = pack; save(true); res.json({ pack });
});
app.delete('/api/admin/pack/:id', admin, (req, res) => { delete db.packs[req.params.id]; save(true); res.json({ ok: true }); });
app.get('/api/admin/users', admin, (req, res) => {
  res.json({ users: Object.values(db.users).map(u => ({ id: u.id, name: u.name, coins: u.coins, wins: u.wins, losses: u.losses, cards: Object.values(u.collection).reduce((a, b) => a + b, 0) })) });
});
app.post('/api/admin/users/:id/coins', admin, (req, res) => {
  const u = db.users[req.params.id]; if (!u) return bad(res, '없는 유저');
  u.coins = Math.max(0, u.coins + clampInt(req.body.amount, -1e7, 1e7, 0)); save(true); res.json({ coins: u.coins });
});
app.post('/api/admin/users/:id/card', admin, (req, res) => {
  const u = db.users[req.params.id]; const id = req.body.cardId;
  if (!u || !db.cards[id]) return bad(res, '유저나 카드가 없습니다');
  const n = giveCard(u, id, clampInt(req.body.count, 1, 99, 1));
  if (!n) return bad(res, '한정 수량이 모두 소진되었습니다');
  save(true); res.json({ ok: true, given: n });
});
app.post('/api/admin/give-all', admin, (req, res) => {
  const id = req.body.cardId; if (!db.cards[id]) return bad(res, '없는 카드');
  let n = 0; for (const u of Object.values(db.users)) n += giveCard(u, id, 1);
  save(true); res.json({ given: n });
});
app.get('/api/admin/storage', admin, async (req, res) => {
  const st = storage.status();
  res.json({ ...st, cards: Object.keys(db.cards).length, users: Object.keys(db.users).length, packs: Object.keys(db.packs).length,
    images: (await storage.listImages()).length, onRender: !!process.env.RENDER });
});
// 전체 데이터 백업 파일 (카드·팩·유저·그림 포함)
app.get('/api/admin/export', admin, async (req, res) => {
  await save(true);
  const used = new Set();
  for (const c of Object.values(db.cards)) { if (c.image) used.add(c.image); for (const h of c.holo || []) if (h.custom) used.add(h.custom); }
  const images = {};
  for (const url of used) { const name = url.replace('/img/', ''); const buf = await storage.loadImage(name); if (buf) images[name] = buf.toString('base64'); }
  res.set('Content-Disposition', `attachment; filename="happy-card-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ app: 'happy-card', version: 1, exportedAt: Date.now(), db, images });
});
app.post('/api/admin/import', admin, async (req, res) => {
  const b = req.body || {};
  if (b.app !== 'happy-card' || !b.db || !b.db.cards || !b.db.users) return bad(res, '해피 카드 백업 파일이 아닙니다');
  const mode = req.query.mode === 'cards' ? 'cards' : 'all';
  for (const [name, b64] of Object.entries(b.images || {})) if (/^[\w.-]+$/.test(name)) await storage.saveImage(name, Buffer.from(b64, 'base64'));
  await storage.backup(db);
  if (mode === 'all') { db = b.db; db.starter = db.starter || []; db.packs = db.packs || {}; rebuildTokens(); }
  else { Object.assign(db.cards, b.db.cards); Object.assign(db.packs, b.db.packs || {}); }
  await save(true);
  res.json({ ok: true, cards: Object.keys(db.cards).length, users: Object.keys(db.users).length });
});
app.get('/api/admin/starter', admin, (req, res) => res.json({ starter: db.starter }));

/* ============================================================
   대전 엔진
   ============================================================ */
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });
const rooms = new Map(), userRoom = new Map();

const E = m => { throw new Error(m); };
const tv = (inst, k) => { const t = inst && inst.traits && inst.traits.find(x => x.kind === k); return t ? (t.value || 1) : 0; };
const nm = inst => (db.cards[inst.cardId] ? db.cards[inst.cardId].name : '???');
const pn = (g, p) => (g.players[p] ? g.players[p].name : '?');
function log(g, m) { g.log.push({ t: Date.now(), m }); if (g.log.length > 150) g.log.shift(); }
function fx(g, f) { g.fx.push(f); }
const alive = s => s.field.m.map((m, i) => (m ? i : -1)).filter(i => i >= 0);

function effAtk(g, side, m) {
  let a = m.atk + (tv(m, 'rage') && m.hp * 2 <= m.maxHp ? tv(m, 'rage') : 0);
  if (g && g.sides[side]) {
    for (const o of g.sides[side].field.m) if (o && o !== m) a += tv(o, 'aura');
    for (const o of g.sides[1 - side].field.m) if (o) a -= tv(o, 'hex');
  }
  return Math.max(0, a);
}
const isTaunt = m => m.st.taunt || !!tv(m, 'taunt');
function targetable(g, side) { // side 진영 몬스터 중, 상대가 공격·능력으로 지정할 수 있는 슬롯
  const s = g.sides[side];
  let l = alive(s).filter(i => !s.field.m[i].st.stealth);
  const t = l.filter(i => isTaunt(s.field.m[i]));
  return t.length ? t : l;
}
function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c; do { c = Array.from({ length: 5 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}
function newGame(code) {
  return { code, players: [], phase: 'waiting', rps: [null, null], rpsLast: null, first: 0, placeOrder: [0, 1], placeIdx: 0,
    sides: [], turn: 0, turnNo: 0, magicUsed: 0, magicBonus: 0, pending: [], log: [], fx: [], winner: -1, overReason: '', rewards: null };
}
function mkInst(cardId) {
  const c = db.cards[cardId]; if (!c) return null;
  if (c.type === 'monster') {
    const m = { iid: rid(10), cardId, hp: c.hp, maxHp: c.hp, atk: c.atk, shield: 0, revived: false, endured: false,
      traits: c.traits.map(t => ({ ...t })), ability: c.ability ? { ...c.ability } : null,
      st: { poison: 0, burn: 0, burnT: 0, stun: 0, silence: 0, vuln: 0, taunt: false, stealth: false } };
    m.shield = tv(m, 'barrier');
    m.st.stealth = !!tv(m, 'stealth');
    return m;
  }
  return { iid: rid(10), cardId, effect: { ...c.effect } };
}
function startGame(g) {
  g.sides = g.players.map(pl => {
    const u = db.users[pl.uid]; cleanDeck(u);
    return { deckM: shuffle(u.deck.monsters.slice()), deckG: shuffle(u.deck.magics.slice()), drawnM: [], drawnG: [],
      field: { m: [null, null, null], g: [null, null] }, reserveM: [], reserveG: [], grave: [], score: 0, placed: false };
  });
  g.phase = 'rps'; fx(g, { t: 'phase', phase: 'rps' });
  log(g, '게임 시작! 가위바위보로 선공을 정합니다.');
}

/* ---- 전투 처리 ---- */
const instAt = (g, p) => (p && g.sides[p.side] ? g.sides[p.side].field.m[p.slot] : null);
function heal(g, m, v) {
  if (!m || v <= 0) return 0;
  const d = Math.max(0, Math.min(v, m.maxHp - m.hp)); m.hp += d;
  fx(g, { t: 'heal', iid: m.iid, v: d });
  return d;
}
const NEG = ['poison', 'burn', 'stun', 'silence'];
function status(g, m, kind, v) {
  if (!m) return false;
  if (NEG.includes(kind) && tv(m, 'purity')) { fx(g, { t: 'immune', iid: m.iid }); return false; }
  if (kind === 'poison') m.st.poison += v;
  else if (kind === 'burn') { m.st.burn = Math.max(m.st.burn, v); m.st.burnT = 2; }
  else if (kind === 'stun') m.st.stun = Math.max(m.st.stun, 1);
  else if (kind === 'silence') m.st.silence = Math.max(m.st.silence, Math.max(1, v));
  else if (kind === 'vuln') m.st.vuln += v;
  else if (kind === 'taunt') m.st.taunt = true;
  else if (kind === 'stealth') m.st.stealth = true;
  fx(g, { t: 'status', iid: m.iid, s: kind, v });
  log(g, `${nm(m)}: ${META.statuses[kind].label}${v > 1 && kind !== 'stun' ? ' ' + v : ''}`);
  return true;
}
function cleanse(m) { m.st.poison = 0; m.st.burn = 0; m.st.burnT = 0; m.st.stun = 0; m.st.silence = 0; m.st.vuln = 0; }
function atkDown(g, m, v) { if (!m) return; const n = Math.min(v, m.atk); m.atk -= n; fx(g, { t: 'atk', iid: m.iid, v: -n }); }
function atkUp(g, m, v) { if (!m) return; m.atk += v; fx(g, { t: 'atk', iid: m.iid, v }); }

// o: { magic, attack, pierce, status }
function damage(g, src, dst, amt, o = {}) {
  const t = instAt(g, dst); if (!t) return -1;
  const a = instAt(g, src);
  if (!o.magic && !o.pierce && !o.status) {
    const ev = tv(t, 'evade');
    if (ev && Math.random() * 100 < ev) { fx(g, { t: 'miss', iid: t.iid }); log(g, `${nm(t)} 회피!`); return -1; }
  }
  let d = Math.max(0, amt);
  if (a && o.attack) {
    const hu = tv(a, 'hunter'); if (hu && t.hp * 2 <= t.maxHp) d += hu;
    const cr = tv(a, 'crit'); if (cr && Math.random() * 100 < cr) { d *= 2; fx(g, { t: 'crit', iid: t.iid }); log(g, '치명타!'); }
  }
  d += t.st.vuln;
  if (!o.pierce && !o.status) { const ar = tv(t, 'armor'); if (ar) d = Math.max(0, d - ar); }
  if (o.magic) { const mr = tv(t, 'mresist'); if (mr) d = Math.max(0, d - mr); }
  const fo = tv(t, 'fortify'); if (fo) d = Math.min(d, fo);
  if (!o.status && t.shield > 0 && d > 0) { const b = Math.min(t.shield, d); t.shield -= b; d -= b; fx(g, { t: 'block', iid: t.iid, v: b }); }
  t.hp -= d;
  fx(g, { t: 'dmg', iid: t.iid, v: d, magic: !!o.magic, status: o.status || null });
  if (a && o.attack && a.hp > 0) {
    if (d > 0 && tv(a, 'lifesteal')) heal(g, a, tv(a, 'lifesteal'));
    if (t.hp > 0) {
      if (tv(a, 'venom')) status(g, t, 'poison', tv(a, 'venom'));
      if (tv(a, 'ignite')) status(g, t, 'burn', tv(a, 'ignite'));
      if (tv(a, 'frostbite') && Math.random() * 100 < tv(a, 'frostbite')) status(g, t, 'stun', 1);
    }
    const th = tv(t, 'thorns');
    if (th) { a.hp -= th; fx(g, { t: 'dmg', iid: a.iid, v: th, thorns: true }); log(g, `가시 반사! ${nm(a)} -${th}`); }
    if (t.hp > 0 && tv(t, 'counter') && a.hp > 0) {
      const cv = effAtk(g, dst.side, t); a.hp -= cv; fx(g, { t: 'dmg', iid: a.iid, v: cv, counter: true }); log(g, `${nm(t)} 반격! ${nm(a)} -${cv}`);
    }
    if (a.hp <= 0 && instAt(g, src) === a) kill(g, src.side, src.slot, {});
  }
  if (t.hp <= 0 && instAt(g, dst) === t) kill(g, dst.side, dst.slot, { magic: o.magic, killer: src });
  return d;
}
function kill(g, side, slot, o = {}) {
  const s = g.sides[side], t = s.field.m[slot];
  if (!t) return;
  if (!o.noRevive && tv(t, 'endure') && !t.endured) {
    t.endured = true; t.hp = 1; fx(g, { t: 'endure', iid: t.iid }); log(g, `${nm(t)} 버텼다!`); return;
  }
  if (!o.magic && !o.noRevive && tv(t, 'revive') && !t.revived) {
    t.revived = true; t.hp = Math.min(t.maxHp, tv(t, 'revive')); t.shield = 0; cleanse(t);
    fx(g, { t: 'revive', iid: t.iid }); log(g, `${nm(t)} 부활!`); return;
  }
  s.field.m[slot] = null; s.grave.push(t.cardId);
  g.sides[1 - side].score++;
  fx(g, { t: 'death', iid: t.iid, side, slot });
  log(g, `${nm(t)} 사망 → ${pn(g, 1 - side)} +1점`);
  if (s.reserveM.length) g.pending.push({ side, slot });
  const killer = o.killer && instAt(g, o.killer);
  if (killer && o.killer.side !== side && tv(killer, 'bloodlust')) { heal(g, killer, tv(killer, 'bloodlust')); atkUp(g, killer, 1); }
  const ve = tv(t, 'vengeance');
  if (ve) { log(g, `${nm(t)}의 복수!`); for (const i of alive(g.sides[1 - side])) damage(g, null, { side: 1 - side, slot: i }, ve, {}); }
  const dg = tv(t, 'deathgift');
  if (dg) for (let k = 0; k < dg; k++) {
    const ks = [s.deckM.length ? 'M' : null, s.deckG.length ? 'G' : null].filter(Boolean); if (!ks.length) break;
    const K = pick(ks); s['reserve' + K].push(s['deck' + K].pop()); fx(g, { t: 'draw', side });
  }
  if (dg && s.reserveM.length && !g.pending.some(p => p.side === side && p.slot === slot)) g.pending.push({ side, slot });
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
  for (const p of [g.turn, 1 - g.turn]) {
    const s = g.sides[p];
    if (!s.field.m.some(Boolean) && !s.reserveM.length) return finish(g, 1 - p, '상대 몬스터 전멸');
  }
}
const magicLimit = g => 1 + g.magicBonus + g.sides[g.turn].field.m.filter(m => m && tv(m, 'manaflow')).length;
function startTurn(g) {
  g.turnNo++; g.magicUsed = 0; g.magicBonus = 0;
  const p = g.turn, s = g.sides[p];
  fx(g, { t: 'turn', side: p, no: g.turnNo });
  log(g, `── ${pn(g, p)}의 턴 (${g.turnNo}) ──`);
  for (let i = 0; i < 3; i++) {
    const m = s.field.m[i]; if (!m) continue;
    if (m.st.poison > 0) { damage(g, null, { side: p, slot: i }, m.st.poison, { status: 'poison' }); m.st.poison = Math.max(0, m.st.poison - 1); }
    if (s.field.m[i] !== m) continue;
    if (m.st.burnT > 0) { damage(g, null, { side: p, slot: i }, m.st.burn, { status: 'burn' }); m.st.burnT--; if (!m.st.burnT) m.st.burn = 0; }
    if (s.field.m[i] !== m) continue;
    if (tv(m, 'regen') && m.hp < m.maxHp) heal(g, m, tv(m, 'regen'));
    if (tv(m, 'growth')) atkUp(g, m, tv(m, 'growth'));
    if (tv(m, 'guardian')) {
      const l = s.field.m.filter(x => x && x.hp < x.maxHp).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (l) heal(g, l, tv(m, 'guardian'));
    }
  }
  tidyPending(g); checkWin(g);
}
function endTurn(g) {
  for (const m of g.sides[g.turn].field.m) if (m) { if (m.st.stun > 0) m.st.stun--; if (m.st.silence > 0) m.st.silence--; }
  g.turn = 1 - g.turn; startTurn(g);
}
function post(g) { tidyPending(g); checkWin(g); }
function done(g) { tidyPending(g); checkWin(g); if (g.phase === 'battle') endTurn(g); }

function finish(g, w, reason) {
  if (g.phase === 'over') return;
  g.phase = 'over'; g.winner = w; g.overReason = reason; g.pending = []; g.rewards = [0, 0];
  g.players.forEach((pl, i) => {
    const u = db.users[pl.uid]; if (!u) return;
    const r = i === w ? RULES.WIN_REWARD : RULES.LOSE_REWARD;
    u.coins += r; g.rewards[i] = r;
    if (i === w) u.wins++; else u.losses++;
  });
  save(); fx(g, { t: 'over', winner: w }); log(g, `🏆 ${pn(g, w)} 승리! (${reason})`);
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
const randomEnemies = (g, side, n) => shuffle(alive(g.sides[side])).slice(0, n);

function useAbility(g, p, f, ti) {
  const me = g.sides[p], op = g.sides[1 - p], u = me.field.m[f];
  const ab = u.ability, v = ab.value;
  const src = { side: p, slot: f }, ts = { side: 1 - p, slot: ti }, t = op.field.m[ti], al = me.field.m[ti];
  const pierce = !!tv(u, 'pierce');
  const self = () => me.field.m[f] === u;
  switch (ab.kind) {
    case 'strike': damage(g, src, ts, v, { attack: true, pierce }); break;
    case 'combo': for (let k = 0; k < Math.max(1, v); k++) { if (!self() || op.field.m[ti] !== t) break; if (k) fx(g, { t: 'attack', iid: u.iid, tiid: t.iid }); damage(g, src, ts, effAtk(g, p, u), { attack: true, pierce }); } break;
    case 'berserk': atkUp(g, u, v); damage(g, src, ts, effAtk(g, p, u), { attack: true, pierce }); break;
    case 'drain': { const d = damage(g, src, ts, v, { attack: true, pierce }); if (d > 0 && self()) heal(g, u, d); break; }
    case 'snipe': {
      const ev = tv(t, 'evade');
      if (!pierce && ev && Math.random() * 100 < ev) { fx(g, { t: 'miss', iid: t.iid }); log(g, `${nm(t)} 회피!`); break; }
      if (t.hp <= v) { fx(g, { t: 'dmg', iid: t.iid, v: t.hp }); t.hp = 0; kill(g, 1 - p, ti, { killer: src }); }
      else { fx(g, { t: 'fail', iid: t.iid }); log(g, '처형 실패 (체력이 너무 높음)'); }
      break;
    }
    case 'blast': {
      damage(g, src, ts, v, { pierce });
      for (const j of [ti - 1, ti + 1]) if (j >= 0 && j < 3 && op.field.m[j]) damage(g, src, { side: 1 - p, slot: j }, Math.ceil(v / 2), { pierce });
      break;
    }
    case 'freeze': { damage(g, src, ts, v, { pierce }); if (op.field.m[ti] === t) status(g, t, 'stun', 1); break; }
    case 'poison': status(g, t, 'poison', v); break;
    case 'silence': status(g, t, 'silence', v); break;
    case 'curse': atkDown(g, t, v); break;
    case 'steal': { const n = Math.min(v, t.atk); atkDown(g, t, n); atkUp(g, u, n); break; }
    case 'mark': status(g, t, 'vuln', v); break;
    case 'aoe': for (const i of alive(op)) damage(g, src, { side: 1 - p, slot: i }, v, { pierce }); break;
    case 'barrage': for (let k = 0; k < v; k++) { const l = alive(op); if (!l.length) break; damage(g, src, { side: 1 - p, slot: pick(l) }, 1, { pierce }); } break;
    case 'inferno': for (const i of alive(op)) status(g, op.field.m[i], 'burn', v); break;
    case 'weaken': for (const i of alive(op)) atkDown(g, op.field.m[i], v); break;
    case 'quake':
      for (const i of alive(op)) damage(g, src, { side: 1 - p, slot: i }, v, {});
      for (const i of alive(me)) if (i !== f) damage(g, src, { side: p, slot: i }, v, {});
      break;
    case 'selfdestruct':
      for (const i of alive(op)) damage(g, src, { side: 1 - p, slot: i }, v, { pierce });
      if (self()) { u.hp = 0; kill(g, p, f, { noRevive: true }); }
      break;
    case 'spellbreak': destroyMagic(g, 1 - p, v); break;
    case 'heal': heal(g, al, v); break;
    case 'shield': al.shield += v; fx(g, { t: 'shield', iid: al.iid, v }); break;
    case 'heal_all': for (const i of alive(me)) heal(g, me.field.m[i], v); break;
    case 'shield_all': for (const i of alive(me)) { me.field.m[i].shield += v; fx(g, { t: 'shield', iid: me.field.m[i].iid, v }); } break;
    case 'buff': for (const i of alive(me)) atkUp(g, me.field.m[i], v); break;
    case 'sacrifice':
      u.hp -= v; fx(g, { t: 'dmg', iid: u.iid, v });
      for (const i of alive(me)) if (i !== f) atkUp(g, me.field.m[i], v);
      if (u.hp <= 0) kill(g, p, f, { noRevive: true });
      break;
    case 'cleanse': for (const i of alive(me)) { cleanse(me.field.m[i]); fx(g, { t: 'status', iid: me.field.m[i].iid, s: 'cleanse' }); heal(g, me.field.m[i], v); } break;
    case 'provoke': status(g, u, 'taunt', 1); u.shield += v; fx(g, { t: 'shield', iid: u.iid, v }); break;
    case 'vanish': status(g, u, 'stealth', 1); heal(g, u, v); break;
    case 'awaken': u.maxHp += v; heal(g, u, v); fx(g, { t: 'atk', iid: u.iid, v: 0, label: `최대체력+${v}` }); break;
    case 'necro': returnFromGrave(g, p, v, 'monster'); break;
  }
  if (ab.kind !== 'vanish' && self()) u.st.stealth = false;
}
function destroyMagic(g, side, n) {
  const s = g.sides[side];
  for (let k = 0; k < Math.max(1, n); k++) {
    const idx = s.field.g.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
    if (!idx.length) { log(g, '파괴할 마법 카드가 없습니다'); break; }
    const i = pick(idx), x = s.field.g[i];
    s.field.g[i] = null; s.grave.push(x.cardId);
    fx(g, { t: 'destroy', iid: x.iid }); log(g, `[${nm(x)}] 파괴!`);
  }
}
function returnFromGrave(g, p, n, onlyType) {
  const me = g.sides[p]; let got = 0;
  for (let k = 0; k < Math.max(1, n); k++) {
    const idx = me.grave.map((id, i) => (db.cards[id] && (!onlyType || db.cards[id].type === onlyType) ? i : -1)).filter(i => i >= 0);
    if (!idx.length) break;
    const id = me.grave.splice(pick(idx), 1)[0], c = db.cards[id];
    (c.type === 'monster' ? me.reserveM : me.reserveG).push(id); got++;
    fx(g, { t: 'return', side: p, name: c.name }); log(g, `묘지 반환구에서 [${c.name}] 회수!`);
  }
  if (!got) log(g, '묘지에 꺼낼 카드가 없다…');
}
function useMagic(g, p, mc, ti) {
  const me = g.sides[p], op = g.sides[1 - p];
  const ef = mc.effect, v = ef.value;
  const t = op.field.m[ti], al = me.field.m[ti], ts = { side: 1 - p, slot: ti };
  switch (ef.kind) {
    case 'damage': damage(g, null, ts, v, { magic: true }); break;
    case 'lightning': for (const i of randomEnemies(g, 1 - p, 2)) damage(g, null, { side: 1 - p, slot: i }, v, { magic: true }); break;
    case 'aoe_damage': for (const i of alive(op)) damage(g, null, { side: 1 - p, slot: i }, v, { magic: true }); break;
    case 'execute':
      if (t.hp <= v) { fx(g, { t: 'dmg', iid: t.iid, v: t.hp, magic: true }); t.hp = 0; kill(g, 1 - p, ti, { magic: true, noRevive: true }); }
      else { fx(g, { t: 'fail', iid: t.iid }); log(g, '단죄 실패 (체력이 너무 높음)'); }
      break;
    case 'poison': status(g, t, 'poison', v); break;
    case 'burn_all': for (const i of alive(op)) status(g, op.field.m[i], 'burn', v); break;
    case 'freeze': damage(g, null, ts, v, { magic: true }); if (op.field.m[ti] === t) status(g, t, 'stun', 1); break;
    case 'silence': status(g, t, 'silence', v); break;
    case 'curse': atkDown(g, t, v); break;
    case 'weaken_all': for (const i of alive(op)) atkDown(g, op.field.m[i], v); break;
    case 'mark': status(g, t, 'vuln', v); break;
    case 'heal': heal(g, al, v); break;
    case 'heal_all': for (const i of alive(me)) heal(g, me.field.m[i], v); break;
    case 'giant': al.maxHp += v; heal(g, al, v); fx(g, { t: 'atk', iid: al.iid, v: 0, label: `최대체력+${v}` }); break;
    case 'atk_up': atkUp(g, al, v); break;
    case 'buff_all': for (const i of alive(me)) atkUp(g, me.field.m[i], v); break;
    case 'blood_pact': { const lose = Math.min(v, al.hp - 1); al.hp -= lose; if (lose) fx(g, { t: 'dmg', iid: al.iid, v: lose }); atkUp(g, al, v); break; }
    case 'shield': al.shield += v; fx(g, { t: 'shield', iid: al.iid, v }); break;
    case 'shield_all': for (const i of alive(me)) { me.field.m[i].shield += v; fx(g, { t: 'shield', iid: me.field.m[i].iid, v }); } break;
    case 'grant_taunt': status(g, al, 'taunt', 1); al.shield += v; if (v) fx(g, { t: 'shield', iid: al.iid, v }); break;
    case 'grant_stealth': status(g, al, 'stealth', 1); heal(g, al, v); break;
    case 'cleanse': for (const i of alive(me)) { cleanse(me.field.m[i]); fx(g, { t: 'status', iid: me.field.m[i].iid, s: 'cleanse' }); heal(g, me.field.m[i], v); } break;
    case 'revive_random': returnFromGrave(g, p, v); break;
    case 'revive_field': {
      const idx = me.grave.map((id, i) => (db.cards[id] && db.cards[id].type === 'monster' ? i : -1)).filter(i => i >= 0);
      if (!idx.length) { log(g, '묘지에 몬스터가 없다…'); break; }
      const id = me.grave.splice(pick(idx), 1)[0];
      const slot = me.field.m.findIndex(x => !x);
      if (slot < 0) { me.reserveM.push(id); fx(g, { t: 'return', side: p, name: db.cards[id].name }); log(g, `[${db.cards[id].name}] 예비로 부활`); break; }
      const inst = mkInst(id); inst.hp = Math.max(1, Math.min(inst.maxHp, v || inst.maxHp));
      me.field.m[slot] = inst; g.pending = g.pending.filter(x => !(x.side === p && x.slot === slot));
      fx(g, { t: 'return', side: p, name: db.cards[id].name }); log(g, `[${db.cards[id].name}] 필드에 부활!`);
      break;
    }
    case 'draw':
      for (let k = 0; k < Math.max(1, v); k++) {
        const ks = [me.deckM.length ? 'M' : null, me.deckG.length ? 'G' : null].filter(Boolean);
        if (!ks.length) { log(g, '덱이 비었습니다'); break; }
        const K = pick(ks); me['reserve' + K].push(me['deck' + K].pop()); fx(g, { t: 'draw', side: p });
      }
      break;
    case 'double_magic': g.magicBonus += Math.max(1, v); log(g, `이번 턴 마법 +${Math.max(1, v)}회`); break;
    case 'destroy_magic': destroyMagic(g, 1 - p, v); break;
    case 'steal_magic':
      for (let k = 0; k < Math.max(1, v); k++) {
        const idx = op.field.g.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
        if (!idx.length) { log(g, '빼앗을 마법 카드가 없습니다'); break; }
        const i = pick(idx), x = op.field.g[i]; op.field.g[i] = null; me.reserveG.push(x.cardId);
        fx(g, { t: 'destroy', iid: x.iid, stolen: true }); log(g, `[${nm(x)}] 강탈!`);
      }
      break;
  }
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
    g.rps[p] = a.choice; fx(g, { t: 'rpsReady', side: p });
    if (g.rps[0] && g.rps[1]) {
      const [x, y] = g.rps; g.rps = [null, null];
      if (x === y) { g.rpsLast = { choices: [x, y], result: 'draw', n: Date.now() }; log(g, '가위바위보 비김! 다시!'); }
      else {
        const beats = { r: 's', s: 'p', p: 'r' }, w = beats[x] === y ? 0 : 1;
        g.rpsLast = { choices: [x, y], winner: w, n: Date.now() };
        g.first = w; g.placeOrder = [w, 1 - w]; g.placeIdx = 0; g.phase = 'draw';
        fx(g, { t: 'phase', phase: 'draw' }); log(g, `${pn(g, w)} 가위바위보 승리 → 선공 & 먼저 배치`);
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
    if (g.sides.every(doneSide)) { g.phase = 'place'; fx(g, { t: 'phase', phase: 'place' }); log(g, `카드 배치! ${pn(g, g.placeOrder[0])}부터 배치합니다.`); }
    return;
  }
  if (g.phase === 'place') {
    if (a.type !== 'place') E('카드를 배치해주세요');
    if (g.placeOrder[g.placeIdx] !== p) E('아직 배치 차례가 아닙니다');
    const mi = uniqIdx(a.m, me.drawnM.length, RULES.FIELD_M), gi = uniqIdx(a.g, me.drawnG.length, RULES.FIELD_G);
    me.field.m = [0, 1, 2].map(k => (mi[k] != null ? mkInst(me.drawnM[mi[k]]) : null));
    me.field.g = [0, 1].map(k => (gi[k] != null ? mkInst(me.drawnG[gi[k]]) : null));
    me.reserveM = me.drawnM.filter((_, i) => !mi.includes(i));
    me.reserveG = me.drawnG.filter((_, i) => !gi.includes(i));
    me.drawnM = []; me.drawnG = []; me.placed = true;
    fx(g, { t: 'placed', side: p }); log(g, `${pn(g, p)} 배치 완료`);
    g.placeIdx++;
    if (g.placeIdx >= 2) { g.phase = 'battle'; g.turn = g.first; fx(g, { t: 'phase', phase: 'battle' }); log(g, '⚔ 배틀 시작!'); startTurn(g); }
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
    g.pending.shift(); post(g); return;
  }
  if (g.turn !== p) E('상대의 턴입니다');

  switch (a.type) {
    case 'reserve': {
      const k = a.kind === 'g' ? 'g' : 'm', arr = k === 'm' ? me.reserveM : me.reserveG;
      const i = a.idx | 0, id = arr[i];
      if (id == null) E('잘못된 카드');
      const slot = me.field[k].findIndex(x => !x); if (slot < 0) E('빈 자리가 없습니다');
      arr.splice(i, 1);
      const inst = mkInst(id); if (inst) { me.field[k][slot] = inst; log(g, `${pn(g, p)}: ${nm(inst)} 필드에 배치`); }
      post(g); return;
    }
    case 'magic': {
      if (g.magicUsed >= magicLimit(g)) E('이번 턴에는 마법 카드를 더 쓸 수 없습니다');
      const sl = a.slot | 0, mc = me.field.g[sl];
      if (!mc) E('마법 카드가 없습니다');
      const def = META.magics[mc.effect.kind], ti = a.target | 0;
      if (def.target === 'enemy' && !op.field.m[ti]) E('적 몬스터를 골라주세요');
      if (def.target === 'ally' && !me.field.m[ti]) E('아군 몬스터를 골라주세요');
      fx(g, { t: 'magic', iid: mc.iid, name: nm(mc) }); log(g, `${pn(g, p)}: 마법 [${nm(mc)}] 사용`);
      me.field.g[sl] = null; g.magicUsed++;
      useMagic(g, p, mc, ti);
      me.grave.push(mc.cardId);
      post(g); return;
    }
    case 'attack': {
      const f = a.from | 0, t = a.target | 0, u = me.field.m[f], tg = op.field.m[t];
      if (!u) E('공격할 몬스터를 골라주세요');
      if (u.st.stun > 0) E('빙결 상태라 행동할 수 없습니다');
      if (!tg) E('공격할 대상이 없습니다');
      if (!targetable(g, 1 - p).includes(t)) E(tg.st.stealth ? '은신 중인 몬스터는 노릴 수 없습니다' : '도발 중인 몬스터를 먼저 공격해야 합니다');
      log(g, `${pn(g, p)}: ${nm(u)} → ${nm(tg)} 공격`);
      const times = tv(u, 'double') ? 2 : 1;
      for (let k = 0; k < times; k++) {
        if (me.field.m[f] !== u || op.field.m[t] !== tg) break;
        fx(g, { t: 'attack', iid: u.iid, tiid: tg.iid });
        damage(g, { side: p, slot: f }, { side: 1 - p, slot: t }, effAtk(g, p, u), { attack: true, pierce: !!tv(u, 'pierce') });
        const sp = tv(u, 'splash');
        if (sp && me.field.m[f] === u) for (const i of alive(op)) if (i !== t) damage(g, { side: p, slot: f }, { side: 1 - p, slot: i }, sp, {});
      }
      if (me.field.m[f] === u) u.st.stealth = false;
      done(g); return;
    }
    case 'ability': {
      const f = a.from | 0, u = me.field.m[f];
      if (!u || !u.ability) E('특수능력이 없습니다');
      if (u.st.stun > 0) E('빙결 상태라 행동할 수 없습니다');
      if (u.st.silence > 0) E('특수능력이 봉인되었습니다');
      const def = META.abilities[u.ability.kind], ti = a.target | 0;
      if (def.target === 'enemy') {
        if (!op.field.m[ti]) E('적 몬스터를 골라주세요');
        if (!targetable(g, 1 - p).includes(ti)) E('그 몬스터는 지금 지정할 수 없습니다 (은신/도발)');
      }
      if (def.target === 'ally' && !me.field.m[ti]) E('아군 몬스터를 골라주세요');
      fx(g, { t: 'ability', iid: u.iid, name: u.ability.name });
      log(g, `${pn(g, p)}: ${nm(u)}의 특수능력 [${u.ability.name}]`);
      useAbility(g, p, f, ti);
      done(g); return;
    }
    case 'pass': log(g, `${pn(g, p)} 턴 넘김`); endTurn(g); return;
    default: E('알 수 없는 행동');
  }
}

function view(g, me) {
  const mon = (m, side) => (m ? { iid: m.iid, cardId: m.cardId, hp: m.hp, maxHp: m.maxHp, atk: m.atk, effAtk: effAtk(g, side, m), shield: m.shield,
    revived: m.revived, endured: m.endured, traits: m.traits, ability: m.ability, st: m.st } : null);
  const mag = m => (m ? { iid: m.iid, cardId: m.cardId, effect: m.effect } : null);
  return {
    code: g.code, phase: g.phase, me, first: g.first, turn: g.turn, turnNo: g.turnNo,
    magicUsed: g.magicUsed, magicLeft: g.phase === 'battle' ? Math.max(0, magicLimit(g) - g.magicUsed) : 0,
    winner: g.winner, overReason: g.overReason, rewards: g.rewards,
    pending: g.pending[0] || null, placer: g.phase === 'place' ? g.placeOrder[g.placeIdx] : -1,
    rpsMine: !!g.rps[me], rpsOpp: !!g.rps[1 - me], rpsLast: g.rpsLast,
    players: g.players.map(p => ({ name: p.name, connected: p.connected })),
    sides: g.sides.map((s, i) => ({
      score: s.score, deckM: s.deckM.length, deckG: s.deckG.length, placed: s.placed,
      field: { m: s.field.m.map(m => mon(m, i)), g: s.field.g.map(mag) },
      targetable: g.phase === 'battle' ? targetable(g, i) : [],
      grave: s.grave,
      reserveM: i === me ? s.reserveM : s.reserveM.length, reserveG: i === me ? s.reserveG : s.reserveG.length,
      drawnM: i === me ? s.drawnM : s.drawnM.length, drawnG: i === me ? s.drawnG : s.drawnG.length,
    })),
    log: g.log.slice(-70),
  };
}
function push(g) {
  const list = g.fx; g.fx = [];
  g.players.forEach((pl, i) => { const s = pl.sid && io.sockets.sockets.get(pl.sid); if (s) s.emit('game:state', view(g, i), list); });
}
function leaveRoom(uid, socket) {
  const code = userRoom.get(uid); if (!code) return;
  userRoom.delete(uid); if (socket) socket.leave(code);
  const g = rooms.get(code); if (!g) return;
  const p = g.players.findIndex(x => x.uid === uid); if (p < 0) return;
  if (g.phase === 'waiting') { g.players.splice(p, 1); if (!g.players.length) rooms.delete(code); else push(g); }
  else if (g.phase !== 'over') { g.players[p].connected = false; log(g, `${pn(g, p)} 님이 나갔습니다`); finish(g, 1 - p, '상대가 나감'); push(g); }
}

io.use((socket, next) => {
  const u = userByToken(socket.handshake.auth && socket.handshake.auth.token);
  if (!u) return next(new Error('auth'));
  socket.data.uid = u.id; next();
});
io.on('connection', socket => {
  const uid = socket.data.uid;
  const reply = f => (typeof f === 'function' ? f : () => {});
  const code0 = userRoom.get(uid);
  if (code0 && rooms.has(code0)) {
    const g = rooms.get(code0), p = g.players.findIndex(x => x.uid === uid);
    if (p >= 0) { g.players[p].sid = socket.id; g.players[p].connected = true; clearTimeout(g.players[p].dcTimer); socket.join(code0); setTimeout(() => push(g), 50); }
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
    const u = db.users[uid], code = String((data && data.code) || '').toUpperCase().trim(), g = rooms.get(code);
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
    catch (e) { cb({ error: e.message || String(e) }); if (!(e instanceof Error) || !/^[가-힣]/.test(e.message)) console.error(e); g.fx = []; return; }
    push(g);
  });
  socket.on('disconnect', () => {
    const code = userRoom.get(uid), g = code && rooms.get(code); if (!g) return;
    const p = g.players.findIndex(x => x.uid === uid);
    if (p < 0 || g.players[p].sid !== socket.id) return;
    g.players[p].connected = false;
    if (g.phase === 'waiting') { leaveRoom(uid, null); return; }
    if (g.phase !== 'over') {
      log(g, `${pn(g, p)} 연결 끊김 (${RULES.RECONNECT_SEC}초 안에 돌아오지 않으면 패배)`);
      g.players[p].dcTimer = setTimeout(() => { if (!g.players[p].connected && g.phase !== 'over') { finish(g, 1 - p, '상대 연결 끊김'); push(g); } }, RULES.RECONNECT_SEC * 1000);
      push(g);
    }
  });
});

async function shutdown() { try { clearTimeout(saveTimer); if (db) await storage.saveDb(db); await storage.close(); } catch (e) {} process.exit(0); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

async function start() {
  await storage.init();
  db = await storage.loadDb();
  if (!db) { seed(); await storage.saveDb(db); console.log('새 DB 생성 (기본 카드 시드)'); }
  db.users = db.users || {}; db.cards = db.cards || {}; db.packs = db.packs || {}; db.starter = db.starter || [];
  rebuildTokens();
  console.log(`카드 ${Object.keys(db.cards).length}종 · 유저 ${Object.keys(db.users).length}명 · 카드팩 ${Object.keys(db.packs).length}개 불러옴`);
  server.listen(PORT, () => console.log(`HAPPY CARD ${APP_VERSION} 서버 실행: http://localhost:${PORT}  (운영자 비번: ${process.env.ADMIN_PASSWORD ? '환경변수' : '기본값 admin1234'})`));
}
if (require.main === module) start().catch(e => { console.error('시작 실패', e); process.exit(1); });
module.exports = { start, storage };
