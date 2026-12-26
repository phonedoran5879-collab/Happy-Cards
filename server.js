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

const RULES = { PITY: 40, MARKET_FEE: 0.05, MAX_LISTINGS: 30,
  WIN_SCORE: 5, DRAW: 5, FIELD_M: 3, FIELD_G: 2,
  TEAM_WIN: 8,   // 2:2 팀전 승리 점수 (한 팀에 몬스터 6자리)
  DECK_MIN: 5, DECK_MAX: 30, DECK_PRESETS: 8, START_COINS: 500,   // DECK_MAX = 몬스터+마법 합쳐서 최대 장수
  // 🤖 AI 대전 보상 (사람끼리보다 적게) · 하루 상한 넘으면 20%만
  AI: { easy: { win: 60, lose: 10, label: '쉬움' }, normal: { win: 110, lose: 20, label: '보통' }, hard: { win: 180, lose: 30, label: '어려움' } },
  AI_POINT_BONUS: 10, AI_DAILY_CAP: 2500,
  WIN_REWARD: 400, LOSE_REWARD: 80, DRAW_REWARD: 200, POINT_BONUS: 30, PERFECT_BONUS: 300, STREAK_BONUS: 60, STREAK_MAX: 10, TOURNEY_WIN_BONUS: 300, TURN_LIMIT: 60, RECONNECT_SEC: 120,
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
    costly_evade: { label: '대가의 회피', icon: '🌫️', unit: '%', v2label: '회피할 때마다 공격력 -', v2def: 1, desc: '{v}% 확률로 몬스터의 공격·능력을 회피, 회피할 때마다 공격력 -{v2}' },
    frenzy:    { label: '주화입마', icon: '😵', v2label: '발동 체력 (이하)', v2def: 3, desc: '체력이 {v2} 이하가 되면 공격력 +{v}' },
    mock:      { label: '조롱', icon: '🤪', desc: '이 몬스터가 있으면 상대의 도발을 무시하고 아무 적이나 공격·지정할 수 있음', novalue: true },
    adjblast:  { label: '폭발 공격', icon: '🧨', desc: '일반 공격 시 대상의 양옆 적에게도 {v} 폭발 데미지' },
    rebirth:   { label: '반쪽 부활', icon: '♻️', desc: '상대 몬스터의 공격으로 쓰러지면 최대 체력·공격력이 절반이 되어 1번 되살아남 (능력 확률도 절반)', novalue: true },
    last_guard:{ label: '최후의 방어', icon: '🔰', unit: '%', v2label: '발동 체력 (이하)', v2def: 2, desc: '체력이 {v2} 이하일 때 상대의 공격·능력을 {v}% 확률로 무효' },
    bully:     { label: '약자 착취', icon: '🍚', desc: '자신보다 공격력이 낮은 적을 공격하면 그 적의 체력 {v}를 빼앗아 내 체력으로 (체력이 꽉 차 있으면 최대 체력이 늘어남)' },
    vanguard:  { label: '선봉 방패', icon: '🪖', desc: '처음 받는 데미지 1번을 완전히 무효 (독·화상 제외)', novalue: true },
    scavenger: { label: '청소부', icon: '🦴', desc: '어느 쪽이든 몬스터가 쓰러질 때마다 공격력 +{v} (최대 3번)' },
    wither:    { label: '쇠약의 손길', icon: '🥀', desc: '공격한 대상의 공격력 -{v}' },
    shieldbreak:{ label: '방패 파괴', icon: '🔨', desc: '공격·능력이 대상의 보호막을 먼저 모두 부숨', novalue: true },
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
    selfdestruct: { label: '자폭', icon: '💣', target: 'none', desc: '한 턴 충전 후 다음 내 턴 시작에 폭발! 모든 적에게 {v} 데미지, 다른 아군에게 {vh} 데미지(절반), 자신은 사망 (상대 +1점) · 충전 중에 쓰러지면 불발' },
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
    jumpscare:    { label: '깜짝 놀래키기', icon: '😱', target: 'enemy', free: true, desc: '적 하나를 놀람 상태로 만들고 {v} 데미지 (도발·은신 무시). 놀란 몬스터는 다음 행동이 50% 확률로 실패' },
    kamikaze:     { label: '돌진 자폭', icon: '🚂', target: 'enemy', desc: '적 하나에게 돌진해 {v} 데미지를 주고 자신은 사망 (상대 +1점)' },
    cling:        { label: '들러붙기', icon: '🍋', target: 'enemy', desc: '적 하나에게 들러붙어 3턴 동안 그 몬스터의 턴마다 {v} 데미지 (회피 무시)' },
    last_stand:   { label: '최후의 일격', icon: '🍾', target: 'enemy', v2label: '아군 회복량', v2def: 2, desc: '적 하나에게 {v} 데미지, 다른 아군 모두 체력 {v2} 회복 후 자신은 사망' },
    sigma:        { label: '시그마의 선택', icon: '🗿', target: 'enemy', v2label: '아군 회복량', v2def: 3, choice: true, desc: '둘 중 선택 — A: 적 하나에게 {v} 데미지 후 자신 사망 / B: 적 하나에게 {v4} 데미지 + 체력이 가장 적은 아군 {v2} 회복' },
    chain:        { label: '연쇄 번개', icon: '⚡', target: 'enemy', desc: '적 하나에게 {v} 데미지, 번개가 튀어 다른 적들에게 1씩 줄어든 데미지' },
    lifeswap:     { label: '생명 교환', icon: '🔄', target: 'enemy', desc: '자신과 적 하나의 체력을 맞바꾸고(각자 최대 체력까지) 보호막 {v} (한 판에 1번)' },
    hook:         { label: '갈고리', icon: '🪝', target: 'enemy', free: true, desc: '도발·은신 무시! 적 하나의 은신·보호막을 벗기고 {v} 데미지' },
    rally:        { label: '긴급 소집', icon: '📯', target: 'none', desc: '예비 몬스터 1장을 빈 자리에 바로 불러내고 보호막 {v} (턴은 넘어감)' },
    gamble:       { label: '운명의 동전', icon: '🪙', target: 'enemy', desc: '50%: 적 하나에게 {v}의 2배 데미지 / 50%: 자신이 {v} 데미지' },
    mirror:       { label: '거울 방패', icon: '🪞', target: 'none', desc: '다음에 받는 공격·능력 1번을 상대에게 그대로 반사 + 보호막 {v}' },
    overload:     { label: '과부하', icon: '🔋', target: 'none', desc: '모든 적에게 {v} 데미지, 대신 자신은 다음 턴 과열(행동 불가) · 함정 등으로 능력이 막혀도 과열은 옴' },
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
    heal_lowest:   { label: '응급 처치', icon: '🩹', target: 'none', desc: '체력이 가장 적은 아군 체력 {v} 회복' },
    draw_both:     { label: '복제술', icon: '🪞', target: 'none', desc: '몬스터 덱과 마법 덱에서 각각 {v}장을 예비 카드로' },
    empower:       { label: '교장의 명령', icon: '📢', target: 'ally', desc: '아군 하나의 공격력 +{v} (다음 내 턴 끝까지). 단, 이번 턴엔 그 몬스터가 행동할 수 없음' },
    cling:         { label: '들러붙기', icon: '🍋', target: 'enemy', desc: '적 하나에게 들러붙어 3턴 동안 그 몬스터의 턴마다 {v} 데미지 (회피 무시)' },
    swap_in:       { label: '밑장빼기', icon: '🃏', target: 'ally', pick: true, desc: '내 필드 몬스터 하나를 예비 몬스터와 맞바꿈 (들어온 카드 체력 -{v}, 나간 카드는 예비로)' },
    steal_magic:   { label: '마법 강탈', icon: '🫴', target: 'none', desc: '상대 필드 마법 카드 {v}장을 빼앗아 내 예비 카드로' },
    chain:         { label: '연쇄 낙뢰', icon: '⚡', target: 'enemy', desc: '적 하나에게 {v} 데미지, 다른 적들에게 1씩 줄어든 데미지' },
    reflect:       { label: '반사의 거울', icon: '🪞', target: 'ally', desc: '아군 하나가 다음에 받는 공격·능력 1번을 반사 + 보호막 {v}' },
    bounty:        { label: '현상수배', icon: '💰', target: 'enemy', desc: '적 하나에 현상금! 그 적을 쓰러뜨리면 내 덱에서 {v}장을 예비 카드로' },
    gamble:        { label: '운명의 동전', icon: '🪙', target: 'enemy', desc: '50%: 적 하나에게 {v}의 2배 데미지 / 50%: 내 무작위 몬스터가 {v} 데미지' },
  },
  cardFx: ['', 'sparkle', 'flame', 'frost', 'thunder', 'sakura', 'void', 'gold', 'rainbow'],
  frames: ['', 'gold', 'silver', 'obsidian', 'neon', 'crystal', 'rainbow', 'sakura', 'royal', 'ruby', 'sapphire', 'jade', 'bronze', 'carbon', 'prism', 'ink', 'frost', 'inferno', 'starlight', 'circuit', 'custom'],
  engraves: ['lines', 'hex', 'dots', 'waves', 'circuit', 'scale', 'shards', 'carbon', 'vine', 'stars', 'petal', 'none'],
  achievements: [
    { id: 'pull10', icon: '📦', label: '첫 개봉', desc: '카드 10장 뽑기', stat: 'pulls', goal: 10, coins: 100 },
    { id: 'pull100', icon: '🎁', label: '개봉 중독', desc: '카드 100장 뽑기', stat: 'pulls', goal: 100, coins: 400, title: '개봉 중독자' },
    { id: 'pull500', icon: '💎', label: '팩 사냥꾼', desc: '카드 500장 뽑기', stat: 'pulls', goal: 500, coins: 1500, title: '팩 사냥꾼' },
    { id: 'uniq20', icon: '📚', label: '수집가', desc: '서로 다른 카드 20종 보유', stat: 'unique', goal: 20, coins: 300 },
    { id: 'uniq50', icon: '🗂️', label: '대수집가', desc: '서로 다른 카드 50종 보유', stat: 'unique', goal: 50, coins: 1000, title: '대수집가' },
    { id: 'lr1', icon: '🌈', label: '전설과의 조우', desc: 'LR 카드 1종 보유', stat: 'lr', goal: 1, coins: 500, title: '전설의 주인' },
    { id: 'var1', icon: '🖼️', label: '특별한 한 장', desc: '특별 일러스트 카드 1장 보유', stat: 'variants', goal: 1, coins: 300, title: '아트 컬렉터' },
    { id: 'var10', icon: '🏛️', label: '갤러리 관장', desc: '특별 일러스트 카드 10장 보유', stat: 'variants', goal: 10, coins: 1500, title: '갤러리 관장' },
    { id: 'serial1', icon: '🥇', label: '넘버 원', desc: '시리얼 No.1 카드 보유', stat: 'serial1', goal: 1, coins: 800, title: '넘버 원' },
    { id: 'lucky7', icon: '🍀', label: '행운의 7', desc: '시리얼 7·77·777 카드 보유', stat: 'lucky', goal: 1, coins: 400, title: '럭키 세븐' },
    { id: 'win1', icon: '⚔️', label: '첫 승리', desc: '대전 1승', stat: 'wins', goal: 1, coins: 100 },
    { id: 'win10', icon: '🛡️', label: '숙련된 결투자', desc: '대전 10승', stat: 'wins', goal: 10, coins: 500, title: '결투자' },
    { id: 'win50', icon: '👑', label: '아레나의 왕', desc: '대전 50승', stat: 'wins', goal: 50, coins: 2500, title: '아레나의 왕' },
    { id: 'games30', icon: '🎮', label: '단골손님', desc: '대전 30판', stat: 'games', goal: 30, coins: 600 },
    { id: 'trade1', icon: '🤝', label: '첫 거래', desc: '거래 또는 거래소 구매 1회', stat: 'trades', goal: 1, coins: 200 },
    { id: 'trade20', icon: '💼', label: '거상', desc: '거래·구매 20회', stat: 'trades', goal: 20, coins: 1200, title: '거상' },
    { id: 'sale10', icon: '🏪', label: '장사의 신', desc: '거래소에서 10장 판매', stat: 'sales', goal: 10, coins: 800, title: '장사의 신' },
    { id: 'tour1', icon: '🏆', label: '토너먼트 챔피언', desc: '토너먼트 우승', stat: 'tourWins', goal: 1, coins: 2000, title: '챔피언' },
    { id: 'daily7', icon: '📅', label: '개근상', desc: '7일 연속 출석', stat: 'streakMax', goal: 7, coins: 700, title: '개근왕' },
    { id: 'mast1', icon: '⭐', label: '단짝 카드', desc: '카드 1장 숙련도 ★5 달성', stat: 'mastery5', goal: 1, coins: 600, title: '단짝' },
    { id: 'mast10', icon: '🌟', label: '카드 장인', desc: '카드 10장 숙련도 ★5 달성', stat: 'mastery5', goal: 10, coins: 2500, title: '카드 장인' },
    { id: 'score1k', icon: '💯', label: '컬렉션 1000점', desc: '컬렉션 점수 1000점', stat: 'score', goal: 1000, coins: 800, title: '수집의 달인' },
    { id: 'score5k', icon: '🏅', label: '컬렉션 5000점', desc: '컬렉션 점수 5000점', stat: 'score', goal: 5000, coins: 3000, title: '살아있는 박물관' },
    { id: 'auc1', icon: '🔨', label: '낙찰!', desc: '경매에서 1번 낙찰받기', stat: 'aucWins', goal: 1, coins: 300 },
    { id: 'auc10', icon: '🏛️', label: '경매왕', desc: '경매에서 10번 낙찰', stat: 'aucWins', goal: 10, coins: 1500, title: '경매왕' },
    { id: 'team5', icon: '👥', label: '환상의 짝꿍', desc: '2:2 팀전 5승', stat: 'teamWins', goal: 5, coins: 900, title: '환상의 짝꿍' },
    { id: 'ai10', icon: '🤖', label: '기계 사냥꾼', desc: 'AI 대전 10승', stat: 'aiWins', goal: 10, coins: 500, title: '기계 사냥꾼' },
    { id: 'aihard', icon: '🦾', label: '인간 승리', desc: 'AI(어려움) 5승', stat: 'aiHard', goal: 5, coins: 1500, title: '인간 승리' },
    { id: 'cos5', icon: '🎨', label: '멋쟁이', desc: '꾸미기 아이템 5개 보유', stat: 'cos', goal: 5, coins: 400, title: '멋쟁이' },
    { id: 'pack1', icon: '✅', label: '팩 마스터', desc: '카드팩 하나의 모든 카드 수집', stat: 'packsDone', goal: 1, coins: 1000, title: '팩 마스터' },
  ],
  // 🎨 꾸미기 상점 (카드 뒷면 · 테이블 · 이모트 · 도발 대사)
  cosmetics: [
    { id: 'back_classic', kind: 'back', name: '클래식', price: 0, c1: '#6a1f1f', c2: '#2a0a0a', c3: '#e8c070', motif: 'classic' },
    { id: 'back_royal', kind: 'back', name: '로열 블루', price: 400, c1: '#1f3a8a', c2: '#0a1030', c3: '#f0d080', motif: 'crest' },
    { id: 'back_galaxy', kind: 'back', name: '은하수', price: 600, c1: '#3a1a6a', c2: '#05051a', c3: '#b8a0ff', motif: 'galaxy' },
    { id: 'back_sakura', kind: 'back', name: '벚꽃', price: 500, c1: '#d86a9a', c2: '#5a1a3a', c3: '#ffe0ee', motif: 'sakura' },
    { id: 'back_neon', kind: 'back', name: '네온 사이버', price: 700, c1: '#0a2a3a', c2: '#02060a', c3: '#30f0ff', motif: 'neon' },
    { id: 'back_lava', kind: 'back', name: '용암', price: 800, c1: '#a02a0a', c2: '#200500', c3: '#ffb040', motif: 'lava' },
    { id: 'back_ice', kind: 'back', name: '빙하', price: 600, c1: '#6ac0e0', c2: '#0a2a4a', c3: '#ffffff', motif: 'ice' },
    { id: 'back_dragon', kind: 'back', name: '용의 문장', price: 1200, c1: '#1a4a2a', c2: '#020a05', c3: '#ffd060', motif: 'dragon' },
    { id: 'back_gold', kind: 'back', name: '순금', price: 1500, c1: '#c8901a', c2: '#3a2000', c3: '#fff0b0', motif: 'gold' },
    { id: 'back_youja', kind: 'back', name: '🍋 유자', price: 900, c1: '#e8c020', c2: '#5a4000', c3: '#fffbe0', motif: 'youja' },
    { id: 'table_emerald', kind: 'table', name: '에메랄드 펠트', price: 0, c1: '#0e4a3e', c2: '#06261f' },
    { id: 'table_crimson', kind: 'table', name: '크림슨 벨벳', price: 400, c1: '#6a0e1a', c2: '#2a050a' },
    { id: 'table_royal', kind: 'table', name: '로열 블루', price: 400, c1: '#12306a', c2: '#060f2a' },
    { id: 'table_violet', kind: 'table', name: '바이올렛', price: 500, c1: '#3e1a6a', c2: '#160828' },
    { id: 'table_midnight', kind: 'table', name: '미드나잇', price: 500, c1: '#14161e', c2: '#05060a' },
    { id: 'table_amber', kind: 'table', name: '앰버 가죽', price: 700, c1: '#7a4a14', c2: '#2a1606' },
    { id: 'table_ocean', kind: 'table', name: '심해', price: 700, c1: '#0a4a6a', c2: '#021a2a' },
    { id: 'table_sakura', kind: 'table', name: '벚꽃 비단', price: 900, c1: '#8a3a5a', c2: '#2a0a1a' },
    { id: 'emo_hi', kind: 'emote', name: '안녕!', icon: '👋', price: 0 },
    { id: 'emo_gg', kind: 'emote', name: '좋은 게임!', icon: '🤝', price: 0 },
    { id: 'emo_wow', kind: 'emote', name: '와우!', icon: '😮', price: 0 },
    { id: 'emo_think', kind: 'emote', name: '음…', icon: '🤔', price: 0 },
    { id: 'emo_lol', kind: 'emote', name: 'ㅋㅋㅋ', icon: '🤣', price: 200 },
    { id: 'emo_cry', kind: 'emote', name: '흑흑', icon: '😭', price: 200 },
    { id: 'emo_angry', kind: 'emote', name: '부들부들', icon: '😡', price: 200 },
    { id: 'emo_cool', kind: 'emote', name: '여유~', icon: '😎', price: 300 },
    { id: 'emo_heart', kind: 'emote', name: '하트', icon: '💖', price: 300 },
    { id: 'emo_fire', kind: 'emote', name: '불타오른다', icon: '🔥', price: 300 },
    { id: 'emo_clown', kind: 'emote', name: '광대', icon: '🤡', price: 400 },
    { id: 'emo_crown', kind: 'emote', name: '왕의 귀환', icon: '👑', price: 600 },
    { id: 'emo_youja', kind: 'emote', name: '유자!', icon: '🍋', price: 500 },
    { id: 'tau_go', kind: 'taunt', name: '내 턴이다!', icon: '💬', price: 0 },
    { id: 'tau_best', kind: 'taunt', name: '그게 최선이야?', icon: '💬', price: 0 },
    { id: 'tau_wait', kind: 'taunt', name: '이 카드를 기다렸지.', icon: '💬', price: 300 },
    { id: 'tau_luck', kind: 'taunt', name: '운이 좋았을 뿐이야.', icon: '💬', price: 300 },
    { id: 'tau_come', kind: 'taunt', name: '덤벼라!', icon: '💬', price: 300 },
    { id: 'tau_over', kind: 'taunt', name: '벌써 끝이야?', icon: '💬', price: 400 },
    { id: 'tau_calc', kind: 'taunt', name: '모든 게 계산대로다…', icon: '💬', price: 400 },
    { id: 'tau_youja', kind: 'taunt', name: '유자의 힘을 보여주마!', icon: '💬', price: 500 },
    { id: 'tau_sorry', kind: 'taunt', name: '미안, 너무 셌나?', icon: '💬', price: 500 },
    { id: 'tau_trap', kind: 'taunt', name: '함정 카드 발동!… 일 수도?', icon: '💬', price: 600 },
  ],
  // 카드 숙련도: 대전에 나온 횟수(이기면 2배)로 별이 오름
  mastery: [3, 8, 15, 25, 40],
  // 함정 카드: 언제 발동하나
  triggers: {
    on_attacked:  { label: '공격받을 때',        icon: '⚔️', desc: '상대 몬스터가 내 몬스터를 공격할 때' },
    on_ability:   { label: '특수능력 사용 시',    icon: '✦',  desc: '상대가 특수능력을 쓸 때' },
    on_magic:     { label: '마법 사용 시',        icon: '🔮', desc: '상대가 마법 카드를 쓸 때' },
    on_summon:    { label: '소환 시',            icon: '🌀', desc: '상대가 몬스터를 필드에 낼 때' },
    on_ally_death:{ label: '아군 사망 시',        icon: '💀', desc: '내 몬스터가 쓰러졌을 때' },
    on_low_hp:    { label: '위기 시',            icon: '🩸', desc: '내 몬스터 체력이 절반 이하로 떨어졌을 때' },
    on_enemy_turn:{ label: '상대 턴 시작 시',      icon: '⏳', desc: '상대 턴이 시작될 때' },
    on_enemy_revive: { label: '상대 부활 시', icon: '⚱️', desc: '상대 몬스터가 부활하려 할 때' },
    on_desperate: { label: '패배 직전',          icon: '🔥', desc: '상대가 승리까지 1점 남았을 때' },
  },
  // 함정 전용 효과 (그 밖에 마법 효과 전부 사용 가능 — 대상은 자동 지정)
  trapEffects: {
    negate_attack:  { label: '공격 무효',     icon: '🛑', target: 'none', desc: '그 공격을 무효로 함 ("공격받을 때"와 함께)' },
    negate_ability: { label: '능력 무효',     icon: '🚫', target: 'none', desc: '그 특수능력을 무효로 함 ("특수능력 사용 시"와 함께)' },
    negate_magic:   { label: '마법 무효',     icon: '⛔', target: 'none', desc: '그 마법을 무효로 함 ("마법 사용 시"와 함께)' },
    counter:        { label: '되받아치기',    icon: '🪞', target: 'none', desc: '원인이 된 상대 몬스터에게 {v} 데미지' },
    freeze_source:  { label: '얼음 덫',       icon: '🧊', target: 'none', desc: '원인이 된 상대 몬스터에게 {v} 데미지 + 빙결' },
    destroy_source: { label: '파멸의 덫',     icon: '⚰️', target: 'none', desc: '원인이 된 상대 몬스터가 체력 {v} 이하면 파괴 (부활 불가)' },
    block_revive:   { label: '부활 봉쇄',     icon: '⛓️', target: 'none', desc: '상대의 부활을 1번 막음 ("상대 부활 시"와 함께)' },
    curse_source:   { label: '약화의 덫',     icon: '🕸️', target: 'none', desc: '원인이 된 상대 몬스터 공격력 -{v}, 봉인 1턴' },
  },
  statuses: {
    poison: { icon: '☠️', label: '독' }, burn: { icon: '🔥', label: '화상' }, stun: { icon: '❄️', label: '빙결' },
    silence: { icon: '🔇', label: '봉인' }, vuln: { icon: '🎯', label: '표식' }, taunt: { icon: '📣', label: '도발' }, stealth: { icon: '👁️', label: '은신' },
    fear: { icon: '😱', label: '놀람' }, cling: { icon: '🍋', label: '들러붙음' }, emp: { icon: '📢', label: '강화' }, tired: { icon: '💤', label: '행동 불가' },
    reflect: { icon: '🪞', label: '반사' }, bounty: { icon: '💰', label: '현상금' },
  },
  rarities: ['N', 'R', 'SR', 'UR', 'LR'],
  patterns: ['rainbow', 'galaxy', 'sparkle', 'lines', 'vlines', 'cracked', 'sunburst', 'waves', 'checker', 'pixel',
    'hex', 'stars', 'hearts', 'rings', 'scales', 'diamonds', 'confetti', 'aurora', 'zigzag', 'dots',
    'lattice', 'petals', 'lightning', 'circuit', 'feathers', 'swirl', 'shards', 'bubbles', 'nova', 'weave', 'custom'],
  palettes: ['rainbow', 'gold', 'silver', 'aurora', 'fire', 'ice', 'pink', 'emerald', 'sunset', 'ocean', 'toxic', 'royal', 'candy', 'prism', 'blood', 'mono'],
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
async function sanitizeVariants(list, old) {
  const out = [];
  for (const v of (Array.isArray(list) ? list : []).slice(0, 16)) {
    if (!v || typeof v !== 'object') continue;
    const ov = old && (old.variants || []).find(x => x.id === v.id);
    const image = v.imageData ? await saveDataUrl(v.imageData) : (typeof v.image === 'string' && v.image.startsWith('/img/') ? v.image : '');
    const hd = await Promise.all((Array.isArray(v.holoData) ? v.holoData : []).slice(0, 2).map(d => (d ? saveDataUrl(d) : null)));
    out.push({ id: ov ? ov.id : 'v' + rid(6), name: str(v.name, 20) || '특별 일러스트', image,
      holo: sanitizeHolo(v.holo, hd), fx: META.cardFx.includes(v.fx) ? v.fx : '', frame: META.frames.includes(v.frame) ? v.frame : '',
      bg: color(v.bg) || '', weight: clampNum(v.weight, 0, 100, 5), max: clampInt(v.max, 0, 1e6, 0), serials: ov ? (ov.serials || 0) : 0 });
  }
  return out;
}
function sanitizeFrame(f) {
  if (!f || typeof f !== 'object') return null;
  return { c1: color(f.c1) || '#c89a2a', c2: color(f.c2) || '#3a2000', c3: color(f.c3) || '#fff0c0', gem: color(f.gem) || '', pattern: META.engraves.includes(f.pattern) ? f.pattern : 'lines',
    shine: clampNum(f.shine, 0, 1, 0.6), glow: !!f.glow };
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
  const type = c.type === 'magic' ? 'magic' : c.type === 'trap' ? 'trap' : 'monster';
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
    serials: old ? (old.serials || 0) : 0,
    fx: META.cardFx.includes(c.fx) ? c.fx : '',
    frame: META.frames.includes(c.frame) ? c.frame : '',
    frameCustom: sanitizeFrame(c.frameCustom),
    set: str(c.set, 30),
    variants: old ? (old.variants || []) : [],
    createdAt: old ? old.createdAt : Date.now(),
  };
  if (type === 'monster') {
    card.hp = clampInt(c.hp, 1, 99, 6);
    card.atk = clampInt(c.atk, 0, 99, 2);
    card.traits = (Array.isArray(c.traits) ? c.traits : []).filter(t => t && META.traits[t.kind]).slice(0, 5)
      .map(t => { const d = META.traits[t.kind], o = { kind: t.kind, value: d.novalue ? 1 : clampInt(t.value, 0, 99, 1) }; if (d.v2label) o.value2 = clampInt(t.value2, 0, 99, d.v2def); return o; });
    const ab = c.ability;
    card.ability = ab && META.abilities[ab.kind]
      ? (() => { const d = META.abilities[ab.kind], o = { kind: ab.kind, name: str(ab.name, 16) || d.label, value: clampInt(ab.value, 0, 99, 2), uses: clampInt(ab.uses, 0, 99, 0), free: !!ab.free || !!d.free };
          if (d.v2label) o.value2 = clampInt(ab.value2, 0, 99, d.v2def); return o; })() : null;
  } else if (type === 'trap') {
    const ef = c.effect || {}, tr = c.trigger || {};
    card.trigger = { kind: META.triggers[tr.kind] ? tr.kind : 'on_attacked' };
    card.effect = (META.trapEffects[ef.kind] || META.magics[ef.kind]) ? { kind: ef.kind, value: clampInt(ef.value, 0, 99, 1) } : { kind: 'negate_attack', value: 0 };
  } else {
    const ef = c.effect || {};
    card.effect = META.magics[ef.kind] ? { kind: ef.kind, value: clampInt(ef.value, 0, 99, 1) } : { kind: 'damage', value: 2 };
  }
  return card;
}
const canIssue = c => !c.limited || !c.maxCopies || (c.issued || 0) < c.maxCopies;
/* ---------- 실물처럼: 카드 한 장 한 장에 시리얼 번호 ---------- */
// print = { p: 고유ID, c: 카드ID, v: 바리에이션ID('' = 기본), n: 시리얼 번호, at, src }
// 특별 일러스트는 별개의 카드: 컬렉션·덱 키는 '카드ID~특별ID'
const keyOf = pr => (pr.v ? `${pr.c}~${pr.v}` : pr.c);
// 2:2: 덱·패의 카드 id 뒤에 '@0' / '@1' 로 주인(팀 안의 몇 번째 사람)을 붙여 둠
const bare = id => (typeof id === 'string' && id.includes('@') ? id.slice(0, id.indexOf('@')) : id);
const ownK = id => (typeof id === 'string' && id.includes('@') ? +id.slice(id.indexOf('@') + 1) : -1);
const cardOf = id0 => { const id = bare(id0); return db.cards[id] || (typeof id === 'string' && id.includes('~') ? db.cards[id.split('~')[0]] : undefined); };
const slotK = (kind, slot) => (kind === 'm' ? (slot < 3 ? 0 : 1) : (slot < 2 ? 0 : 1));       // 팀전: 이 자리의 주인
const ownIdx = (arr, k) => arr.reduce((a, id, i) => (ownK(id) === k ? (a.push(i), a) : a), []);
const winScore = g => g.ruleWin || (g.mode === 'team' ? RULES.TEAM_WIN : RULES.WIN_SCORE);
const turnLimit = g => (g.mode === 'team' || winScore(g) >= 8 ? 100 : RULES.TURN_LIMIT);   // 팀전·10점내기는 더 길게   // 팀전은 4명이 돌아가며 하니까 더 길게
function rollVariant(c) {
  const avail = (c.variants || []).filter(v => v.weight > 0 && (!v.max || (v.serials || 0) < v.max));
  let x = Math.random() * 100;
  for (const v of avail) { x -= v.weight; if (x < 0) return v.id; }
  return '';
}
function mintPrint(u, cardId, src = 'gift', variant = null) {
  const c = db.cards[cardId]; if (!c) return null;
  const v = variant === null ? (src === 'pack' ? rollVariant(c) : '') : variant;
  const tgt = (v && (c.variants || []).find(x => x.id === v)) || c;
  tgt.serials = (tgt.serials || 0) + 1;
  const pr = { p: rid(9), c: cardId, v: tgt === c ? '' : v, n: tgt.serials, at: Date.now(), src };
  addPrint(u, pr);
  return pr;
}
function addPrint(u, pr) {
  u.prints = u.prints || []; u.prints.push(pr);
  const k = keyOf(pr); u.collection[k] = (u.collection[k] || 0) + 1;
}
function takePrint(u, pid) {
  const i = (u.prints || []).findIndex(x => x.p === pid); if (i < 0) return null;
  const pr = u.prints.splice(i, 1)[0], k = keyOf(pr);
  u.collection[k] = Math.max(0, (u.collection[k] || 0) - 1);
  if (!u.collection[k]) delete u.collection[k];
  trimDeck(u);
  return pr;
}
function trimDeck(u) {
  for (const k of ['monsters', 'magics']) {
    const used = {};
    u.deck[k] = (u.deck[k] || []).filter(id => { used[id] = (used[id] || 0) + 1; return used[id] <= (u.collection[id] || 0); });
  }
}
// 예전 계정: 수량만 있던 카드에 시리얼을 붙여 줌
function ensurePrints(u) {
  u.prints = u.prints || [];
  const have = {}; for (const pr of u.prints) { const k = keyOf(pr); have[k] = (have[k] || 0) + 1; }
  for (const [id, n] of Object.entries(u.collection)) {
    if (id.includes('~')) continue;
    const c = db.cards[id]; if (!c) continue;
    // 예전엔 특별판도 기본 카드 수량에 합쳐 있었음
    const varN = u.prints.filter(p => p.c === id && p.v).length;
    for (let k = (have[id] || 0) + varN; k < n; k++) { c.serials = (c.serials || 0) + 1; u.prints.push({ p: rid(9), c: id, v: '', n: c.serials, at: u.createdAt || Date.now(), src: 'legacy' }); }
  }
  // 컬렉션 수량은 항상 실제 카드(프린트)에서 다시 셈 → 특별판은 별도 칸
  u.collection = {};
  for (const pr of u.prints) if (db.cards[pr.c]) { const k = keyOf(pr); u.collection[k] = (u.collection[k] || 0) + 1; }
  if (u.deck) trimDeck(u);
  u.st = u.st || {}; u.show = u.show || {}; u.titles = u.titles || []; u.claimed = u.claimed || []; u.packDone = u.packDone || [];
  u.pity = u.pity || {}; u.tickets = u.tickets || 0; u.daily = u.daily || { last: '', streak: 0 };
}
function giveCard(u, id, n = 1, src = 'gift') {
  const c = db.cards[id]; if (!c) return 0;
  let k = 0;
  for (let i = 0; i < n; i++) { if (!canIssue(c)) break; c.issued = (c.issued || 0) + 1; mintPrint(u, id, src); k++; }
  return k;
}
// 컬렉션 점수: 종류별 희귀도 + 특별판 + 특이 시리얼 + 숙련도 별
const SCORE_R = { N: 1, R: 3, SR: 8, UR: 20, LR: 50 };
function masteryLv(xp) { let l = 0; for (const t of META.mastery) if ((xp || 0) >= t) l++; return l; }
function scoreOf(u) {
  let sc = 0;
  for (const id of Object.keys(u.collection || {})) { const c = cardOf(id); if (c) sc += (SCORE_R[c.rarity] || 1) * (id.includes('~') ? 2 : 1); }
  for (const p of u.prints || []) { if (p.n === 1) sc += 30; else if (p.n <= 10) sc += 8; if ([7, 77, 777].includes(p.n)) sc += 10; }
  for (const xp of Object.values(u.mastery || {})) sc += masteryLv(xp) * 2;
  sc += ((u.packDone || []).length) * 50;
  return sc;
}
function statsOf(u) {
  const st = u.st || {}, prints = u.prints || [];
  return {
    pulls: st.pulls || 0, wins: u.wins || 0, games: (u.wins || 0) + (u.losses || 0) + (u.draws || 0),
    unique: Object.keys(u.collection).filter(id => cardOf(id)).length,
    lr: new Set(Object.keys(u.collection).filter(id => cardOf(id) && cardOf(id).rarity === 'LR').map(id => id.split('~')[0])).size,
    variants: prints.filter(p => p.v).length, serial1: prints.filter(p => p.n === 1).length,
    lucky: prints.filter(p => [7, 77, 777, 7777].includes(p.n)).length,
    trades: st.trades || 0, sales: st.sales || 0, tourWins: st.tourWins || 0, streakMax: st.streakMax || 0, packsDone: (u.packDone || []).length,
    mastery5: Object.values(u.mastery || {}).filter(x => x >= META.mastery[4]).length, score: scoreOf(u),
    aucWins: st.aucWins || 0, teamWins: st.teamWins || 0, aiWins: u.aiWins || 0, aiHard: st.aiHard || 0,
    cos: ((u.cos || {}).own || []).length,
  };
}

// 기본 함정 카드 (새 서버 + 기존 서버 모두 한 번 추가)
const TRAP_SEEDS = [
  ['반격의 거울', '🪞', '#4a2a6a', 'R', 'on_attacked', 'counter', 3, '네가 휘두른 칼날은 네게 돌아간다.'],
  ['얼음 덫', '🧊', '#2a5a8a', 'R', 'on_attacked', 'freeze_source', 2, '발을 디딘 순간, 끝이다.'],
  ['차원의 벽', '🛑', '#3a3a6a', 'SR', 'on_attacked', 'negate_attack', 0, '그 공격은 닿지 않는다.', [{ pattern: 'hex', palette: 'aurora', intensity: 0.6, area: 'art' }]],
  ['함정 구덩이', '🕳️', '#4a3a1a', 'N', 'on_summon', 'counter', 3, '어서 와, 구덩이는 처음이지?'],
  ['마력 차단', '⛔', '#5a1a3a', 'SR', 'on_magic', 'negate_magic', 0, '그 주문, 허락하지 않겠다.'],
  ['봉인의 사슬', '⛓️', '#3a2a2a', 'R', 'on_ability', 'negate_ability', 0, '힘을 쓰려는 순간 묶인다.'],
  ['파멸의 덫', '⚰️', '#2a1a2a', 'UR', 'on_attacked', 'destroy_source', 5, '덫을 밟은 자, 돌아오지 못한다.', [{ pattern: 'cracked', palette: 'fire', intensity: 0.7, area: 'all' }]],
  ['복수의 서약', '💀', '#5a1a1a', 'R', 'on_ally_death', 'aoe_damage', 2, '쓰러진 동료를 위하여.'],
  ['부활의 함정', '⚱️', '#3a4a2a', 'SR', 'on_ally_death', 'revive_field', 4, '죽음조차 계획의 일부.'],
  ['응급 결계', '🔰', '#2a4a6a', 'N', 'on_low_hp', 'shield', 4, '아직 쓰러질 때가 아니야.'],
  ['최후의 저항', '🔥', '#6a2a0a', 'UR', 'on_desperate', 'aoe_damage', 3, '끝났다고? 지금부터다.', [{ pattern: 'sunburst', palette: 'fire', intensity: 0.8, area: 'all' }]],
  ['시간의 모래', '⏳', '#6a5a2a', 'R', 'on_enemy_turn', 'heal_all', 2, '기다린 자에게 복이 있나니.'],
];
function addSeedTraps() {
  const ids = [];
  for (const [name, emoji, bg, rarity, trig, ek, ev, desc, holo] of TRAP_SEEDS) {
    const c = sanitizeCard({ type: 'trap', name, emoji, bg, rarity, trigger: { kind: trig }, effect: { kind: ek, value: ev }, desc, holo }, null);
    db.cards[c.id] = c; ids.push(c.id);
    if (rarity === 'N' || rarity === 'R') db.starter.push(c.id);
  }
  // 마법 팩 · 프리미엄 팩(모든 종류가 든 팩)에 넣기
  for (const p of Object.values(db.packs)) {
    const types = new Set(p.pool.map(id => db.cards[id] && db.cards[id].type));
    if (types.has('magic')) p.pool.push(...ids.filter(id => !p.pool.includes(id)));
  }
  // 이미 있는 유저에게도 기본(N·R) 함정 1장씩
  for (const u of Object.values(db.users)) for (const id of ids) if (['N', 'R'].includes(db.cards[id].rarity)) { if (u.prints) mintPrint(u, id, 'gift'); else u.collection[id] = (u.collection[id] || 0) + 1; }
  db.trapsSeeded = true;
  return ids.length;
}
// 🍋 유자왕 오리지널 — 마인크래프트에서 만든 원조 카드들 (수치는 게임 규격에 맞게 1/10)
function addYoujaSet() {
  const T = (kind, value = 1, value2) => (value2 != null ? { kind, value, value2 } : { kind, value });
  const A = (kind, name, value, extra = {}) => ({ kind, name, value, ...extra });
  const Mo = (name, emoji, bg, rarity, hp, atk, traits, ability, desc) => ({ type: 'monster', name, emoji, bg, rarity, hp, atk, traits, ability, desc, set: '유자왕 오리지널' });
  const Mg = (name, emoji, bg, rarity, kind, value, desc) => ({ type: 'magic', name, emoji, bg, rarity, effect: { kind, value }, desc, set: '유자왕 오리지널' });
  const Tr = (name, emoji, bg, rarity, trig, kind, value, desc) => ({ type: 'trap', name, emoji, bg, rarity, trigger: { kind: trig }, effect: { kind, value }, desc, set: '유자왕 오리지널' });
  const list = [
    Tr('유자왕', '👑', '#5a2a7a', 'SR', 'on_magic', 'negate_magic', 0, '상대방이 낸 마법 카드의 효과를 무효화한다. 사용 후 이 카드는 사라진다.'),
    Mg('욕망의 유자리', '🏺', '#6a3a8a', 'R', 'revive_random', 1, '자신의 묘지에서 카드를 1장 랜덤으로 뽑아 패로 가져온다.'),
    Mo('사각유자', '🟨', '#c8a21a', 'R', 8, 1, [T('taunt')], null, '이 카드가 필드에 있는 한 상대는 이 카드만 공격할 수 있다.'),
    Mo('울어라... 지옥유자도!!', '🗡️', '#7a1a1a', 'SR', 2, 7, [T('costly_evade', 50, 1)], null, '회피의 부작용으로 회피할 때마다 공격력이 떨어진다.'),
    Mo('what the youja', '😱', '#3a3a5a', 'SR', 6, 1, [], A('jumpscare', 'what the youja', 3, { uses: 3 }), '상대를 놀래킨 뒤 30 데미지! 한 판에 3번, 타겟팅 무시.'),
    Mo('주화입마의 자차', '😵‍💫', '#5a1a4a', 'SR', 8, 5, [T('frenzy', 2, 3)], null, '피가 30 이하가 되면 주화입마에 빠져 공격력이 20 상승한다.'),
    Mo('유발놈', '🤪', '#8a5a1a', 'R', 8, 4, [T('mock')], null, '더 열받는 도발로 상대의 타겟팅 능력을 무력화한다.'),
    Mo('뿅가는 폭팔의 악마 유제', '🧨', '#8a2a0a', 'SR', 8, 4, [T('adjblast', 2)], null, '상대를 공격하면 양옆 카드도 20의 폭발 피해를 받는다.'),
    Mo('폭주기관차', '🚂', '#3a2a2a', 'UR', 8, 5, [], A('kamikaze', '폭주 돌진', 8), '상대에게 돌진해 자폭하며 80 데미지. 그 턴엔 다른 공격 불가.'),
    Mg('아쎄이 함박아자차 해병님!', '🫡', '#2a5a3a', 'R', 'heal_lowest', 4, '체력이 가장 적은 아군을 40 회복시킨다.'),
    Mg('뭉탱자차의 복제술', '🪞', '#2a4a7a', 'R', 'draw_both', 1, '몬스터 팩과 마법 팩을 각각 1개씩 뽑는다.'),
    Mg('교장 정복자차의 이름으로!!', '📢', '#7a5a1a', 'SR', 'empower', 3, '아군 하나의 데미지를 30 늘린다. 단, 사용한 턴엔 바로 공격할 수 없다.'),
    Mg('유자시보의 오목포효', '🦁', '#5a3a1a', 'R', 'silence', 3, '상대 몬스터 하나의 특수능력을 3턴간 금지시킨다.'),
    Mg('호잇차 (원조)', '🍋', '#a8a21a', 'R', 'cling', 1, '3턴 동안 상대 카드에 달라붙어 턴마다 10 데미지. 회피 무시.'),
    Mo('유조 사토루', '🕶️', '#1a2a5a', 'UR', 10, 4, [T('rebirth'), T('last_guard', 40, 2)], null, '공격에 죽으면 반쪽으로 되살아나고, 체력 20 이하에선 40% 확률로 공격을 무력화한다.'),
    Mo('광란의 유자댄서', '💃', '#8a1a6a', 'SR', 6, 3, [], A('cling', '광란의 춤', 1), '3턴 동안 상대 카드에 달라붙어 턴마다 10 데미지. 회피 무시.'),
    Mo('오메가 유자', 'Ω', '#2a1a4a', 'UR', 7, 4, [], A('cling', '오메가 들러붙기', 2), '3턴 동안 상대 카드에 달라붙어 턴마다 데미지. 회피 무시.'),
    Mo('쌀포식자 유미르', '🍚', '#6a5a3a', 'SR', 6, 4, [T('bully', 1)], null, '자기보다 공격력이 낮은 카드를 공격하면 체력 10을 뺏어온다.'),
    Mo('뿅가는 쨍그랑의 악마 둔제', '🍾', '#3a5a6a', 'UR', 6, 3, [], A('last_stand', '쨍그랑', 5, { value2: 2, uses: 1 }), '한 판에 한 번, 50 데미지 + 아군 20 회복 후 산화한다.'),
    Mo('시그마 둔기', '🗿', '#4a4a4a', 'UR', 6, 3, [], A('sigma', '시그마 선택', 4, { value2: 3, uses: 1 }), '한 판에 한 번, 40 데미지 후 산화 / 또는 10 데미지 + 아군 30 회복 중 선택.'),
    Mg('변원의 밑장빼기', '🃏', '#2a2a3a', 'SR', 'swap_in', 2, '필드의 몬스터 하나를 패의 몬스터와 교체한다. 교체해 들어온 카드는 체력 20 감소.'),
    Tr('옥문도란', '⛓️', '#3a1a3a', 'SR', 'on_enemy_revive', 'block_revive', 0, '상대 몬스터가 부활하려 할 때 그 부활을 1번 막는다.'),
  ];
  const have = new Set(Object.values(db.cards).map(c => c.name));
  const ids = [];
  for (const raw of list) {
    if (have.has(raw.name)) { const ex = Object.values(db.cards).find(c => c.name === raw.name); if (ex) ids.push(ex.id); continue; }
    const c = sanitizeCard(raw, null); db.cards[c.id] = c; ids.push(c.id);
  }
  const oldPack = Object.values(db.packs).find(p => p.name === '🍋 유자왕 오리지널 팩');
  if (oldPack) oldPack.pool = [...new Set([...oldPack.pool, ...ids])];
  else {
    const id = 'p_' + rid(8);
    db.packs[id] = { id, name: '🍋 유자왕 오리지널 팩', desc: '마인크래프트에서 태어난 원조 유자왕 카드들!', pool: ids, color: '#d8b81a', price: 200, size: 5, rates: { N: 40, R: 35, SR: 17, UR: 7, LR: 1 }, createdAt: Date.now() };
  }
  db.youjaSeeded = true;
  return ids.length;
}
// ✨ 신비의 확장팩 — v8.3 새 능력 카드
function addMysticSet() {
  const T = (kind, value = 1) => ({ kind, value });
  const A = (kind, name, value, extra = {}) => ({ kind, name, value, ...extra });
  const S = '신비의 확장';
  const Mo = (name, emoji, bg, rarity, hp, atk, traits, ability, desc) => ({ type: 'monster', name, emoji, bg, rarity, hp, atk, traits, ability, desc, set: S });
  const Mg = (name, emoji, bg, rarity, kind, value, desc) => ({ type: 'magic', name, emoji, bg, rarity, effect: { kind, value }, desc, set: S });
  const list = [
    Mo('강철 선봉대', '🪖', '#4a5a6a', 'R', 7, 3, [T('vanguard'), T('armor', 1)], null, '첫 일격은 방패로 받아낸다.'),
    Mo('뼈다귀 하이에나', '🦴', '#7a6a4a', 'R', 6, 2, [T('scavenger', 1)], null, '전장에 쓰러지는 자가 많을수록 강해진다.'),
    Mo('시든 장미 마녀', '🥀', '#5a2a4a', 'SR', 6, 3, [T('wither', 1)], A('curse', '시드는 저주', 1), '닿는 것마다 시들어 간다.'),
    Mo('성벽 파괴자', '🔨', '#6a3a1a', 'SR', 8, 4, [T('shieldbreak')], null, '어떤 방패도 소용없다.'),
    Mo('번개 정령', '⚡', '#2a3a7a', 'SR', 6, 2, [T('evade', 15)], A('chain', '연쇄 번개', 3), '번개가 적에서 적으로 튄다.'),
    Mo('영혼 교환술사', '🔄', '#3a2a6a', 'UR', 5, 2, [T('mresist', 1)], A('lifeswap', '영혼 바꿔치기', 2), '네 생명과 내 생명, 바꿔 볼까?'),
    Mo('갈고리 해적', '🪝', '#1a4a5a', 'R', 7, 3, [], A('hook', '갈고리 던지기', 2), '숨어 봤자 끌려 나온다.'),
    Mo('나팔수 대장', '📯', '#7a5a1a', 'SR', 6, 2, [T('aura', 1)], A('rally', '긴급 소집', 2), '나팔 소리에 지원군이 달려온다.'),
    Mo('도박사 코인', '🪙', '#6a5a1a', 'SR', 6, 3, [T('crit', 20)], A('gamble', '올인!', 3), '인생은 한 방이야!'),
    Mo('거울 기사', '🪞', '#5a6a7a', 'UR', 8, 3, [T('thorns', 1)], A('mirror', '거울 방패', 2), '네 공격은 네게 돌아간다.'),
    Mo('과부하 골렘', '🔋', '#3a4a3a', 'UR', 9, 3, [T('armor', 1)], A('overload', '과부하 방출', 3), '전력을 쏟아낸 뒤엔 잠시 멈춘다.'),
    Mg('연쇄 낙뢰', '⚡', '#2a3a8a', 'R', 'chain', 3, '하늘에서 떨어진 번개가 줄줄이 튄다.'),
    Mg('반사의 거울', '🪞', '#4a5a7a', 'R', 'reflect', 1, '받은 만큼 돌려준다.'),
    Mg('현상수배 전단', '💰', '#6a4a1a', 'R', 'bounty', 2, 'WANTED! 잡으면 포상금!'),
    Mg('운명의 동전', '🪙', '#7a6a2a', 'SR', 'gamble', 3, '앞면이면 대박, 뒷면이면…'),
  ];
  const have = new Map(Object.values(db.cards).map(c => [c.name, c.id]));
  const ids = list.map(raw => have.get(raw.name) || (c => (db.cards[c.id] = c).id)(sanitizeCard(raw, null)));
  const old = Object.values(db.packs).find(p => p.name === '✨ 신비의 확장팩');
  if (old) old.pool = [...new Set([...old.pool, ...ids])];
  else { const id = 'p_' + rid(8); db.packs[id] = { id, name: '✨ 신비의 확장팩', desc: '반사·현상금·연쇄 번개… 새로운 능력이 가득!', pool: ids, color: '#7a5aff', price: 200, size: 5, rates: { N: 40, R: 35, SR: 17, UR: 7, LR: 1 }, createdAt: Date.now() }; }
  db.mysticSeeded = true; return ids.length;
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
const kstDay = (off = 0) => new Date(Date.now() + 9 * 3600e3 + off * 86400e3).toISOString().slice(0, 10);
const pubUser = u => ({ id: u.id, name: u.name, coins: u.coins, collection: u.collection, deck: u.deck, wins: u.wins, losses: u.losses, draws: u.draws || 0, google: !!u.googleSub, hasPassword: !!u.hash,
  prints: u.prints || [], show: u.show || {}, tickets: u.tickets || 0, title: u.title || '', titles: u.titles || [], claimed: u.claimed || [], packDone: u.packDone || [],
  pity: u.pity || {}, stats: statsOf(u), cos: cosOf(u), decks: decksOf(u).map(d => d && { name: d.name, monsters: d.monsters, magics: d.magics }), deckSlot: u.deckSlot, mastery: u.mastery || {}, showcase: u.showcase || [], aiDay: u.aiDay || null, daily: { ...(u.daily || {}), canClaim: (u.daily || {}).last !== kstDay() } });
function cosOf(u) {
  u.cos = u.cos || {}; u.cos.own = u.cos.own || [];
  if (!u.cos.back) u.cos.back = 'back_classic'; if (!u.cos.table) u.cos.table = 'table_emerald';
  return u.cos;
}
const cosDef = id => META.cosmetics.find(c => c.id === id);
const cosOwned = (u, id) => { const d = cosDef(id); return !!d && (d.price === 0 || cosOf(u).own.includes(id)); };
function decksOf(u) {
  if (!Array.isArray(u.decks)) { u.decks = [{ name: '덱 1', monsters: (u.deck || {}).monsters || [], magics: (u.deck || {}).magics || [] }]; u.deckSlot = 0; }
  if (u.deckSlot == null || !u.decks[u.deckSlot]) u.deckSlot = Math.max(0, u.decks.findIndex(Boolean));
  return u.decks;
}
function cleanDeck(u) {
  const ok = (id, type) => cardOf(id) && cardOf(id).type === type;
  u.deck.monsters = (u.deck.monsters || []).filter(id => ok(id, 'monster'));
  u.deck.magics = (u.deck.magics || []).filter(id => ok(id, 'magic') || ok(id, 'trap'));
  // 예전 덱(종류별 30장)이 합계 제한을 넘으면 많은 쪽부터 뒤에서 덜어냄
  while (u.deck.monsters.length + u.deck.magics.length > RULES.DECK_MAX) (u.deck.monsters.length >= u.deck.magics.length ? u.deck.monsters : u.deck.magics).pop();
}
function deckReady(u) { cleanDeck(u); return u.deck.monsters.length >= RULES.DECK_MIN && u.deck.magics.length >= RULES.DECK_MIN; }

/* ---------- 앱 ---------- */
const app = express();
app.use('/api/admin/import', express.json({ limit: '300mb' }));
app.use(express.json({ limit: '30mb' }));
app.use('/img', storage.imageMiddleware());
app.use('/vendor/jsm', express.static(path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm'), { maxAge: '30d' }));
app.use('/vendor', express.static(path.join(__dirname, 'node_modules', 'three', 'build'), { maxAge: '30d' }));
const APP_VERSION = 'v9.1.6 (2026-12-26 과부하·봉인의 사슬 수정)';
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
  ensurePrints(u);
  for (const id of db.starter) if (db.cards[id]) {
    mintPrint(u, id, 'starter');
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
  const u = newUser(name, { salt, hash: hashPw(pw, salt) });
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
  for (const id of mons) { if (!cardOf(id) || cardOf(id).type !== 'monster') return bad(res, '잘못된 몬스터 카드'); cnt[id] = (cnt[id] || 0) + 1; }
  for (const id of mags) { if (!cardOf(id) || cardOf(id).type === 'monster') return bad(res, '잘못된 마법·함정 카드'); cnt[id] = (cnt[id] || 0) + 1; }
  for (const [id, n] of Object.entries(cnt)) if ((u.collection[id] || 0) < n) return bad(res, `${cardOf(id).name} 카드가 부족합니다`);
  if (mons.length + mags.length > RULES.DECK_MAX) return bad(res, `덱은 몬스터·마법 합쳐서 최대 ${RULES.DECK_MAX}장입니다 (지금 ${mons.length + mags.length}장)`);
  // 📁 덱 프리셋: 고른 칸에 저장 (대전에 쓰는 칸이면 바로 반영)
  decksOf(u); const slot = clampInt(req.body.slot, 0, RULES.DECK_PRESETS - 1, u.deckSlot || 0);
  u.decks[slot] = { name: str(req.body.name, 20) || (u.decks[slot] || {}).name || `덱 ${slot + 1}`, monsters: mons.slice(), magics: mags.slice() };
  if (slot === u.deckSlot) u.deck = { monsters: mons, magics: mags };
  save();
  const ok = mons.length >= RULES.DECK_MIN && mags.length >= RULES.DECK_MIN;
  res.json({ user: pubUser(u), ready: ok, active: slot === u.deckSlot });
});
// 프리셋 고르기 (이 덱으로 대전) · 이름 바꾸기 · 지우기
app.post('/api/decks/use', auth, (req, res) => {
  const u = req.user, D = decksOf(u), slot = clampInt(req.body.slot, 0, RULES.DECK_PRESETS - 1, 0);
  if (!D[slot]) { D[slot] = { name: `덱 ${slot + 1}`, monsters: [], magics: [] }; }
  u.deckSlot = slot; u.deck = { monsters: D[slot].monsters.slice(), magics: D[slot].magics.slice() }; cleanDeck(u);
  D[slot].monsters = u.deck.monsters.slice(); D[slot].magics = u.deck.magics.slice();
  save(); res.json({ user: pubUser(u), ready: deckReady(u) });
});
app.post('/api/decks/rename', auth, (req, res) => {
  const u = req.user, D = decksOf(u), slot = clampInt(req.body.slot, 0, RULES.DECK_PRESETS - 1, 0);
  if (!D[slot]) return bad(res, '없는 덱입니다');
  D[slot].name = str(req.body.name, 20) || D[slot].name; save(); res.json({ user: pubUser(u) });
});
app.post('/api/decks/delete', auth, (req, res) => {
  const u = req.user, D = decksOf(u), slot = clampInt(req.body.slot, 0, RULES.DECK_PRESETS - 1, 0);
  if (D.filter(Boolean).length <= 1) return bad(res, '덱은 최소 1개는 있어야 해요');
  D[slot] = null;
  if (u.deckSlot === slot) { const n = D.findIndex(Boolean); u.deckSlot = n; u.deck = { monsters: D[n].monsters.slice(), magics: D[n].magics.slice() }; cleanDeck(u); }
  save(); res.json({ user: pubUser(u) });
});

function rollPack(pack, u) {
  const pool = pack.pool.map(id => db.cards[id]).filter(c => c && canIssue(c));
  if (!pool.length) return null;
  const out = [];
  u.pity = u.pity || {};
  for (let i = 0; i < pack.size; i++) {
    const avail = pool.filter(canIssue); if (!avail.length) break;
    const byR = {}; for (const c of avail) (byR[c.rarity] = byR[c.rarity] || []).push(c);
    let rs = Object.keys(byR);
    // 천장: 일정 횟수 동안 UR·LR이 안 나오면 확정
    const high = rs.filter(r => r === 'UR' || r === 'LR');
    if (high.length && (u.pity[pack.id] || 0) >= RULES.PITY - 1) rs = high;
    const total = rs.reduce((s, r) => s + Math.max(0, (pack.rates && pack.rates[r]) || 0), 0);
    let r = pick(rs);
    if (total > 0) { let x = Math.random() * total; for (const k of rs) { x -= Math.max(0, pack.rates[k] || 0); if (x < 0) { r = k; break; } } }
    if (!byR[r]) r = pick(rs);
    const c = pick(byR[r]); out.push(c.id);
    c.issued = (c.issued || 0) + 1;
    if (c.rarity === 'UR' || c.rarity === 'LR') u.pity[pack.id] = 0; else u.pity[pack.id] = (u.pity[pack.id] || 0) + 1;
  }
  return out;
}
app.post('/api/packs/:id/open', auth, (req, res) => {
  const pack = db.packs[req.params.id], u = req.user;
  if (!pack) return bad(res, '없는 카드팩입니다');
  const useTicket = !!req.body.ticket;
  if (useTicket ? !(u.tickets > 0) : u.coins < pack.price) return bad(res, useTicket ? '팩 교환권이 없습니다' : '코인이 부족합니다');
  const cards = rollPack(pack, u);
  if (!cards || !cards.length) return bad(res, '이 팩에서 나올 수 있는 카드가 없습니다 (매진)');
  if (useTicket) u.tickets--; else u.coins -= pack.price;
  const prints = cards.map(id => mintPrint(u, id, 'pack'));
  u.st = u.st || {}; u.st.pulls = (u.st.pulls || 0) + cards.length;
  save(true);
  res.json({ cards, prints, coins: u.coins, user: pubUser(u) });
});
app.post('/api/redeem', auth, (req, res) => {
  const code = str(req.body.code, 24).toUpperCase();
  const u = req.user; u.redeemed = u.redeemed || [];
  const c = code && Object.values(db.cards).find(x => x.code && x.code === code);
  if (!c) return bad(res, '없는 쿠폰 코드입니다');
  if (u.redeemed.includes(c.id)) return bad(res, '이미 받은 쿠폰입니다');
  if (!giveCard(u, c.id, 1, 'coupon')) return bad(res, '이 한정판 카드는 모두 소진되었습니다');
  u.redeemed.push(c.id); save(true);
  res.json({ card: c.id, user: pubUser(u) });
});

/* ---------- 수집 요소 ---------- */
// 대전에서 보여줄 일러스트(바리에이션) 고르기
app.post('/api/show', auth, (req, res) => {
  const u = req.user, id = String(req.body.cardId || ''), v = String(req.body.v || '');
  if (!u.prints.some(p => p.c === id && p.v === v)) return bad(res, '그 일러스트의 카드를 가지고 있지 않습니다');
  u.show = u.show || {}; if (v) u.show[id] = v; else delete u.show[id];
  save(); res.json({ user: pubUser(u) });
});
// 출석 보상
app.post('/api/daily', auth, (req, res) => {
  const u = req.user, today = kstDay(); u.daily = u.daily || { last: '', streak: 0 };
  if (u.daily.last === today) return bad(res, '오늘은 이미 출석했어요');
  u.daily.streak = u.daily.last === kstDay(-1) ? u.daily.streak + 1 : 1; u.daily.last = today;
  const day = u.daily.streak, coins = 100 + Math.min(day, 7) * 25 + (day % 7 === 0 ? 300 : 0), ticket = day % 7 === 0 ? 1 : 0;
  u.coins += coins; u.tickets = (u.tickets || 0) + ticket;
  u.st = u.st || {}; u.st.streakMax = Math.max(u.st.streakMax || 0, day);
  save(true); res.json({ coins, ticket, streak: day, user: pubUser(u) });
});
// 업적
app.post('/api/achieve/:id', auth, (req, res) => {
  const u = req.user, a = META.achievements.find(x => x.id === req.params.id);
  if (!a) return bad(res, '없는 업적');
  u.claimed = u.claimed || [];
  if (u.claimed.includes(a.id)) return bad(res, '이미 받은 보상입니다');
  if ((statsOf(u)[a.stat] || 0) < a.goal) return bad(res, '아직 달성하지 못했어요');
  u.claimed.push(a.id); u.coins += a.coins;
  if (a.title && !u.titles.includes(a.title)) u.titles.push(a.title);
  save(true); res.json({ user: pubUser(u), coins: a.coins, title: a.title || '' });
});
app.post('/api/title', auth, (req, res) => {
  const u = req.user, t = String(req.body.title || '');
  if (t && !(u.titles || []).includes(t)) return bad(res, '가지고 있지 않은 칭호입니다');
  u.title = t; save(); res.json({ user: pubUser(u) });
});
// 카드팩 도감 완성 보상
app.post('/api/packs/:id/complete', auth, (req, res) => {
  const u = req.user, p = db.packs[req.params.id]; if (!p) return bad(res, '없는 팩');
  u.packDone = u.packDone || [];
  if (u.packDone.includes(p.id)) return bad(res, '이미 받은 보상입니다');
  const need = p.pool.filter(id => db.cards[id]);
  if (!need.length || need.some(id => !u.prints.some(x => x.c === id))) return bad(res, '아직 모든 카드를 모으지 못했어요');
  u.packDone.push(p.id); const coins = Math.max(500, p.price * 5); u.coins += coins; u.tickets = (u.tickets || 0) + 1;
  save(true); res.json({ coins, user: pubUser(u) });
});

/* ---------- 🎨 꾸미기 상점 ---------- */
app.post('/api/cos/buy', auth, (req, res) => {
  const u = req.user, d = cosDef(String(req.body.id || ''));
  if (!d) return bad(res, '없는 아이템입니다');
  if (cosOwned(u, d.id)) return bad(res, '이미 가지고 있어요');
  if (u.coins < d.price) return bad(res, '코인이 부족합니다');
  u.coins -= d.price; cosOf(u).own.push(d.id);
  if (d.kind === 'back' || d.kind === 'table') u.cos[d.kind] = d.id;
  save(true); res.json({ ok: true, user: pubUser(u) });
});
app.post('/api/cos/equip', auth, (req, res) => {
  const u = req.user, d = cosDef(String(req.body.id || ''));
  if (!d || !['back', 'table'].includes(d.kind)) return bad(res, '장착할 수 없는 아이템');
  if (!cosOwned(u, d.id)) return bad(res, '먼저 구매해 주세요');
  cosOf(u)[d.kind] = d.id; save(); res.json({ ok: true, user: pubUser(u) });
});
// 🏆 쇼케이스: 내 바인더 맨 위에 자랑할 카드 3장
app.post('/api/showcase', auth, (req, res) => {
  const u = req.user, ids = (Array.isArray(req.body.pids) ? req.body.pids : []).map(String).slice(0, 3);
  u.showcase = ids.filter(pid => (u.prints || []).some(p => p.p === pid));
  save(); res.json({ ok: true, user: pubUser(u) });
});

/* ---------- 🔨 경매장 ---------- */
const aucView = a => ({ ...a, pr: prInfo(a.pr), top: a.top ? { name: a.top.name, amt: a.top.amt, mine: false, uid: a.top.uid } : null });
const minBid = a => (a.top ? a.top.amt + Math.max(1, Math.ceil(a.top.amt * 0.05)) : a.start);
function settleAuction(a, reason) {
  db.auctions = (db.auctions || []).filter(x => x !== a);
  const sel = db.users[a.seller], c = db.cards[a.pr.c], cn = c ? c.name : '카드';
  if (a.top && db.users[a.top.uid]) {
    const w = db.users[a.top.uid];
    addPrint(w, { ...a.pr, src: 'auction', at: Date.now() });
    w.st = w.st || {}; w.st.aucWins = (w.st.aucWins || 0) + 1; w.st.trades = (w.st.trades || 0) + 1;
    notify(w.id, { kind: 'trade', text: `🔨 [${cn}] No.${a.pr.n} 낙찰! (${a.top.amt} 코인)` });
    if (sel) { const got = Math.floor(a.top.amt * (1 - RULES.MARKET_FEE)); sel.coins += got; sel.st = sel.st || {}; sel.st.sales = (sel.st.sales || 0) + 1; notify(sel.id, { kind: 'sale', text: `🔨 경매 [${cn}] 이(가) ${got} 코인에 낙찰되었어요! ${reason || ''}` }); }
  } else if (sel) { addPrint(sel, a.pr); notify(sel.id, { kind: 'sale', text: `🔨 경매 [${cn}] 입찰자가 없어 돌아왔어요` }); }
  save(true);
}
setInterval(() => { if (!db) return; for (const a of [...(db.auctions || [])]) if (Date.now() >= a.ends) settleAuction(a); }, 15000);
app.get('/api/auctions', auth, (req, res) => res.json({ auctions: (db.auctions || []).filter(a => db.cards[a.pr.c]).map(a => { const v = aucView(a); if (v.top) v.top.mine = a.top.uid === req.user.id; delete (v.top || {}).uid; v.minBid = minBid(a); return v; }) }));
app.post('/api/auctions/create', auth, (req, res) => {
  const u = req.user, start = clampInt(req.body.start, 1, 1e7, 0), hours = [1, 6, 24].includes(+req.body.hours) ? +req.body.hours : 6;
  const buyout = clampInt(req.body.buyout, 0, 1e8, 0);
  if (!start) return bad(res, '시작가를 정해주세요');
  if (buyout && buyout <= start) return bad(res, '즉시 구매가는 시작가보다 높아야 해요');
  db.auctions = db.auctions || [];
  if (db.auctions.filter(a => a.seller === u.id).length >= 5) return bad(res, '경매는 한 번에 5개까지 올릴 수 있어요');
  const pr = takePrint(u, String(req.body.pid || '')); if (!pr) return bad(res, '그 카드를 가지고 있지 않습니다');
  db.auctions.unshift({ id: 'a_' + rid(8), seller: u.id, sellerName: u.name, pr, start, buyout, top: null, bids: 0, at: Date.now(), ends: Date.now() + hours * 3600e3 });
  save(true); res.json({ ok: true, user: pubUser(u) });
});
app.post('/api/auctions/bid', auth, (req, res) => {
  const u = req.user, a = (db.auctions || []).find(x => x.id === req.body.id);
  if (!a || Date.now() >= a.ends) return bad(res, '끝났거나 없는 경매입니다');
  if (a.seller === u.id) return bad(res, '내 경매에는 입찰할 수 없어요');
  let amt = clampInt(req.body.amount, 1, 1e8, 0);
  if (a.buyout && amt >= a.buyout) amt = a.buyout;
  if (amt < minBid(a)) return bad(res, `최소 ${minBid(a)} 코인 이상 불러야 해요`);
  const already = a.top && a.top.uid === u.id ? a.top.amt : 0;
  if (u.coins < amt - already) return bad(res, '코인이 부족합니다');
  u.coins -= amt - already;                                        // 입찰금은 맡겨둠 (밀리면 돌려받음)
  if (a.top && a.top.uid !== u.id) { const prev = db.users[a.top.uid]; if (prev) { prev.coins += a.top.amt; notify(prev.id, { kind: 'sale', text: `🔨 [${(db.cards[a.pr.c] || {}).name}] 경매에서 더 높은 입찰이 나왔어요 (${a.top.amt} 코인 환불)` }); } }
  a.top = { uid: u.id, name: u.name, amt }; a.bids++;
  if (a.ends - Date.now() < 60e3) a.ends = Date.now() + 60e3;     // 막판 입찰하면 1분 연장
  if (a.buyout && amt >= a.buyout) { settleAuction(a, '(즉시 구매)'); return res.json({ ok: true, won: true, user: pubUser(u) }); }
  save(true); res.json({ ok: true, user: pubUser(u) });
});
app.post('/api/auctions/cancel', auth, (req, res) => {
  const u = req.user, a = (db.auctions || []).find(x => x.id === req.body.id && x.seller === u.id);
  if (!a) return bad(res, '내 경매가 아닙니다');
  if (a.top) return bad(res, '입찰자가 있는 경매는 취소할 수 없어요');
  db.auctions = db.auctions.filter(x => x !== a); addPrint(u, a.pr); save(true); res.json({ ok: true, user: pubUser(u) });
});

/* ---------- 거래소 · 1:1 거래 ---------- */
const prInfo = pr => { const c = db.cards[pr.c]; const v = c && pr.v ? (c.variants || []).find(x => x.id === pr.v) : null; return { ...pr, max: v ? v.max : (c && c.limited ? c.maxCopies : 0) }; };
app.get('/api/market', auth, (req, res) => res.json({ listings: (db.market || []).filter(l => db.cards[l.pr.c]).map(l => ({ ...l, pr: prInfo(l.pr) })) }));
app.post('/api/market/list', auth, (req, res) => {
  const u = req.user, price = clampInt(req.body.price, 1, 1e7, 0);
  if (!price) return bad(res, '가격을 정해주세요');
  db.market = db.market || [];
  if (db.market.filter(l => l.seller === u.id).length >= RULES.MAX_LISTINGS) return bad(res, `최대 ${RULES.MAX_LISTINGS}장까지 올릴 수 있어요`);
  const pr = takePrint(u, String(req.body.pid || '')); if (!pr) return bad(res, '그 카드를 가지고 있지 않습니다');
  db.market.unshift({ id: 'l_' + rid(8), seller: u.id, sellerName: u.name, pr, price, at: Date.now() });
  save(true); res.json({ ok: true, user: pubUser(u) });
});
app.post('/api/market/buy', auth, (req, res) => {
  const u = req.user, i = (db.market || []).findIndex(l => l.id === req.body.id);
  if (i < 0) return bad(res, '이미 팔렸거나 내려간 카드입니다');
  const l = db.market[i];
  if (l.seller === u.id) return bad(res, '내가 올린 카드입니다');
  if (u.coins < l.price) return bad(res, '코인이 부족합니다');
  db.market.splice(i, 1);
  u.coins -= l.price; addPrint(u, { ...l.pr, src: 'market', at: Date.now() });
  const sel = db.users[l.seller];
  if (sel) { const got = Math.floor(l.price * (1 - RULES.MARKET_FEE)); sel.coins += got; sel.st = sel.st || {}; sel.st.sales = (sel.st.sales || 0) + 1; notify(sel.id, { kind: 'sale', text: `💰 [${db.cards[l.pr.c].name}] No.${l.pr.n} 이(가) ${got} 코인에 팔렸어요!` }); }
  u.st = u.st || {}; u.st.trades = (u.st.trades || 0) + 1;
  save(true); res.json({ ok: true, pr: l.pr, user: pubUser(u) });
});
app.post('/api/market/cancel', auth, (req, res) => {
  const u = req.user, i = (db.market || []).findIndex(l => l.id === req.body.id && l.seller === u.id);
  if (i < 0) return bad(res, '내 판매 목록에 없습니다');
  const l = db.market.splice(i, 1)[0]; addPrint(u, l.pr);
  save(true); res.json({ ok: true, user: pubUser(u) });
});
app.get('/api/players', auth, (req, res) => res.json({ players: Object.values(db.users).filter(x => x.id !== req.user.id)
  .map(x => ({ name: x.name, title: x.title || '', cards: (x.prints || []).length, wins: x.wins, score: scoreOf(x) })).sort((a, b) => b.score - a.score).slice(0, 300) }));
// 다른 사람의 바인더 (공개 수집첩)
app.get('/api/binder/:name', auth, (req, res) => {
  const t = Object.values(db.users).find(x => x.name.toLowerCase() === String(req.params.name).toLowerCase());
  if (!t) return bad(res, '없는 플레이어입니다', 404);
  res.json({ name: t.name, title: t.title || '', wins: t.wins, losses: t.losses, prints: (t.prints || []).map(prInfo), score: scoreOf(t), mastery: t.mastery || {},
    showcase: (t.showcase || []).map(pid => (t.prints || []).find(p => p.p === pid)).filter(Boolean).map(prInfo), back: cosOf(t).back });
});
const tradeView = t => ({ ...t, give: t.give.map(pid => { const pr = (db.users[t.from].prints || []).find(x => x.p === pid); return pr ? prInfo(pr) : { p: pid, gone: true }; }),
  want: t.want.map(pid => { const pr = ((db.users[t.to] || {}).prints || []).find(x => x.p === pid); return pr ? prInfo(pr) : { p: pid, gone: true }; }) });
app.get('/api/trades', auth, (req, res) => {
  const me = req.user.id;
  db.trades = (db.trades || []).filter(t => t.status === 'open' || Date.now() - t.at < 7 * 86400e3);
  res.json({ trades: db.trades.filter(t => (t.from === me || t.to === me) && db.users[t.from] && db.users[t.to]).map(tradeView) });
});
app.post('/api/trades', auth, (req, res) => {
  const u = req.user, b = req.body || {};
  const to = Object.values(db.users).find(x => x.name.toLowerCase() === String(b.to || '').toLowerCase());
  if (!to || to.id === u.id) return bad(res, '거래할 상대를 골라주세요');
  const give = [...new Set((b.give || []).map(String))].slice(0, 20), want = [...new Set((b.want || []).map(String))].slice(0, 20);
  const gc = clampInt(b.giveCoins, 0, 1e7, 0), wc = clampInt(b.wantCoins, 0, 1e7, 0);
  if (!give.length && !want.length && !gc && !wc) return bad(res, '주고받을 것을 골라주세요');
  if (give.some(p => !u.prints.some(x => x.p === p))) return bad(res, '내가 가진 카드만 줄 수 있어요');
  if (want.some(p => !(to.prints || []).some(x => x.p === p))) return bad(res, '상대가 가진 카드만 요청할 수 있어요');
  if (u.coins < gc) return bad(res, '코인이 부족합니다');
  db.trades = db.trades || [];
  if (db.trades.filter(t => t.from === u.id && t.status === 'open').length >= 10) return bad(res, '진행 중인 제안이 너무 많아요');
  const t = { id: 't_' + rid(8), from: u.id, fromName: u.name, to: to.id, toName: to.name, give, want, giveCoins: gc, wantCoins: wc, msg: str(b.msg, 80), status: 'open', at: Date.now() };
  db.trades.unshift(t); save(true);
  notify(to.id, { kind: 'trade', text: `🤝 ${u.name} 님이 거래를 제안했어요!` });
  res.json({ ok: true });
});
app.post('/api/trades/:id/:act', auth, (req, res) => {
  const u = req.user, t = (db.trades || []).find(x => x.id === req.params.id && x.status === 'open');
  if (!t) return bad(res, '이미 끝난 거래입니다');
  const A = db.users[t.from], Bu = db.users[t.to], act = req.params.act;
  if (act === 'cancel' && u.id === t.from) { t.status = 'cancelled'; save(true); return res.json({ ok: true, user: pubUser(u) }); }
  if (act === 'decline' && u.id === t.to) { t.status = 'declined'; save(true); notify(A.id, { kind: 'trade', text: `${Bu.name} 님이 거래를 거절했어요` }); return res.json({ ok: true, user: pubUser(u) }); }
  if (act !== 'accept' || u.id !== t.to) return bad(res, '권한이 없습니다');
  if (t.give.some(p => !A.prints.some(x => x.p === p)) || t.want.some(p => !Bu.prints.some(x => x.p === p))) { t.status = 'failed'; save(true); return bad(res, '카드가 이미 다른 곳으로 갔어요 (거래 무효)'); }
  if (A.coins < t.giveCoins || Bu.coins < t.wantCoins) return bad(res, '코인이 부족해서 거래할 수 없어요');
  for (const p of t.give) addPrint(Bu, { ...takePrint(A, p), src: 'trade', at: Date.now() });
  for (const p of t.want) addPrint(A, { ...takePrint(Bu, p), src: 'trade', at: Date.now() });
  A.coins += t.wantCoins - t.giveCoins; Bu.coins += t.giveCoins - t.wantCoins;
  for (const x of [A, Bu]) { x.st = x.st || {}; x.st.trades = (x.st.trades || 0) + 1; }
  t.status = 'done'; save(true);
  notify(A.id, { kind: 'trade', text: `🎉 ${Bu.name} 님이 거래를 수락했어요!` });
  res.json({ ok: true, user: pubUser(u) });
});

/* ---------- 토너먼트 ---------- */
const cName = id => (id && db.cards[id] ? db.cards[id].name : '');
const tView = t => ({ ...t, players: t.players.map(p => ({ name: p.name, uid: p.uid })), prizeCardName: cName(t.prizeCard), prize2CardName: cName(t.prize2Card), prize3CardName: cName(t.prize3Card),
  prize2: t.prize2 != null ? t.prize2 : Math.floor(t.prizeCoins / 2), prize3: t.prize3 != null ? t.prize3 : Math.floor(t.prizeCoins / 4), partCoins: t.partCoins != null ? t.partCoins : 100,
  live: (t.rounds || []).flat().filter(m => m.code && !m.w && rooms.get(m.code) && rooms.get(m.code).phase !== 'waiting').map(m => m.code) });
app.get('/api/tourneys', auth, (req, res) => res.json({ tourneys: Object.values(db.tourneys || {}).sort((a, b) => b.at - a.at).slice(0, 30).map(tView) }));
app.post('/api/tourneys/:id/join', auth, (req, res) => {
  const u = req.user, t = (db.tourneys || {})[req.params.id];
  if (!t || t.status !== 'open') return bad(res, '참가 신청이 닫힌 토너먼트입니다');
  if (t.players.some(p => p.uid === u.id)) return bad(res, '이미 참가했어요');
  if (t.players.length >= t.size) return bad(res, '정원이 다 찼어요');
  if (!deckReady(u)) return bad(res, `덱에 몬스터·마법 카드가 각각 ${RULES.DECK_MIN}장 이상 필요합니다`);
  if (u.coins < t.fee) return bad(res, '참가비가 부족합니다');
  u.coins -= t.fee; t.players.push({ uid: u.id, name: u.name });
  save(true); broadcastTourney(t); res.json({ ok: true, user: pubUser(u) });
});
app.post('/api/tourneys/:id/leave', auth, (req, res) => {
  const u = req.user, t = (db.tourneys || {})[req.params.id];
  if (!t || t.status !== 'open') return bad(res, '이미 시작했어요');
  const i = t.players.findIndex(p => p.uid === u.id); if (i < 0) return bad(res, '참가하지 않았어요');
  t.players.splice(i, 1); u.coins += t.fee; save(true); broadcastTourney(t); res.json({ ok: true, user: pubUser(u) });
});
function broadcastTourney(t) { try { io.emit('tourney:update', tView(t)); } catch (e) {} }
function tourneyRooms(t) {
  const round = t.rounds[t.rounds.length - 1];
  round.forEach((m, i) => {
    if (m.w || m.code) return;
    if (!m.a || !m.b) { m.w = (m.a || m.b || {}).uid || null; m.bye = true; return; }
    const code = newCode(), g = newGame(code);
    g.tourney = { tid: t.id, r: t.rounds.length - 1, i }; g.allowed = [m.a.uid, m.b.uid];
    if (t.winScore && t.winScore !== RULES.WIN_SCORE) g.ruleWin = t.winScore;
    rooms.set(code, g); m.code = code;
    for (const p of [m.a, m.b]) notify(p.uid, { kind: 'tourney', code, text: `🏆 [${t.name}] ${t.rounds.length}라운드 경기 준비! 상대: ${(p === m.a ? m.b : m.a).name}` });
  });
  advanceTourney(t);
}
function advanceTourney(t) {
  const round = t.rounds[t.rounds.length - 1];
  if (round.some(m => !m.w)) { save(true); broadcastTourney(t); return; }
  const winners = round.map(m => [m.a, m.b].find(p => p && p.uid === m.w)).filter(Boolean);
  if (winners.length <= 1) {
    const champ = winners[0]; t.status = 'done'; t.champion = champ ? champ.name : null;
    const final = round[0], runner = final && [final.a, final.b].find(p => p && p.uid !== final.w);
    if (champ) {
      const u = db.users[champ.uid];
      if (u) {
        u.coins += t.prizeCoins; u.st = u.st || {}; u.st.tourWins = (u.st.tourWins || 0) + 1;
        const ttl = `🏆 ${t.name} 우승`; u.titles = u.titles || []; if (!u.titles.includes(ttl)) u.titles.push(ttl);
        if (t.prizeCard && db.cards[t.prizeCard]) mintPrint(u, t.prizeCard, 'tourney');
        notify(u.id, { kind: 'tourney', text: `🏆🏆 [${t.name}] 우승!! 상금 ${t.prizeCoins} 코인${t.prizeCard && db.cards[t.prizeCard] ? ' + [' + db.cards[t.prizeCard].name + ']' : ''} · 칭호 획득` });
      }
      io.emit('notify', { kind: 'tourney', text: `🏆 [${t.name}] 우승자: ${champ.name}!` });
    }
    // 🥈 준우승 · 🥉 3위(준결승 패자 둘) · 🎗 참가상(나머지 모두)
    const total = t.rounds.length, semi = total >= 2 ? t.rounds[total - 2] : [];
    const thirds = semi.map(m => [m.a, m.b].find(p => p && m.w && p.uid !== m.w)).filter(Boolean);
    const give = (p, coins, card, title, text) => {
      const u = p && db.users[p.uid]; if (!u) return;
      if (coins) u.coins += coins;
      if (card && db.cards[card]) mintPrint(u, card, 'tourney');
      if (title) { u.titles = u.titles || []; if (!u.titles.includes(title)) u.titles.push(title); }
      notify(u.id, { kind: 'tourney', text: `${text}${coins ? ` 💰${coins}` : ''}${card && db.cards[card] ? ` + [${db.cards[card].name}]` : ''}${title ? ' · 칭호 획득' : ''}` });
    };
    const p2 = t.prize2 != null ? t.prize2 : Math.floor(t.prizeCoins / 2), p3 = t.prize3 != null ? t.prize3 : Math.floor(t.prizeCoins / 4), pp = t.partCoins != null ? t.partCoins : 100;
    if (runner) give(runner, p2, t.prize2Card, `🥈 ${t.name} 준우승`, `🥈 [${t.name}] 준우승!`);
    for (const p of thirds) give(p, p3, t.prize3Card, `🥉 ${t.name} 3위`, `🥉 [${t.name}] 공동 3위!`);
    const top = new Set([champ && champ.uid, runner && runner.uid, ...thirds.map(p => p.uid)]);
    for (const p of t.players) if (!top.has(p.uid)) give(p, pp, '', '', `🎗 [${t.name}] 참가상 — 수고했어요!`);
    t.places = { 1: champ ? champ.name : null, 2: runner ? runner.name : null, 3: thirds.map(p => p.name) };
    save(true); broadcastTourney(t); return;
  }
  const next = [];
  for (let i = 0; i < winners.length; i += 2) next.push({ a: winners[i], b: winners[i + 1] || null, w: null, code: null });
  t.rounds.push(next); tourneyRooms(t);
}
function tourneyRematch(g) {
  const t = (db.tourneys || {})[g.tourney.tid]; if (!t || t.status !== 'running') return;
  const m = t.rounds[g.tourney.r] && t.rounds[g.tourney.r][g.tourney.i]; if (!m || m.w) return;
  m.draws = (m.draws || 0) + 1; m.code = null;
  // 무승부 = 둘 다 탈락이 아니라 재경기! 두 선수를 새 경기방으로 자동으로 옮김
  const who = g.players.map(p => ({ uid: p.uid, name: p.name, sid: p.sid }));
  setTimeout(() => {
    tourneyRooms(t);
    const g2 = m.code && rooms.get(m.code); if (!g2 || g2.phase !== 'waiting') return;
    for (const p of who) {
      const sk = p.sid && io.sockets.sockets.get(p.sid); if (!sk || g2.players.some(x => x.uid === p.uid)) continue;
      leaveRoom(p.uid, sk);
      g2.players.push({ uid: p.uid, name: p.name, sid: p.sid, connected: true }); userRoom.set(p.uid, g2.code); sk.join(g2.code);
      sk.emit('notify', { kind: 'tourney', text: `🔁 [${t.name}] 무승부라 재경기! 자동으로 입장했어요` });
    }
    if (g2.players.length === 2) { log(g2, `🔁 재경기 (${m.draws}번째) — 토너먼트는 승자가 나올 때까지!`); startGame(g2); }
    push(g2);
  }, 4000);
}
function tourneyResult(g, winUid) {
  const t = (db.tourneys || {})[g.tourney.tid]; if (!t || t.status !== 'running') return;
  const m = t.rounds[g.tourney.r] && t.rounds[g.tourney.r][g.tourney.i]; if (!m || m.w) return;
  m.w = winUid; setTimeout(() => advanceTourney(t), 3000);
}
app.post('/api/admin/tourney', admin, (req, res) => {
  const b = req.body || {}; db.tourneys = db.tourneys || {};
  const t = { id: 'T' + rid(6), name: str(b.name, 30) || '해피 컵', size: [4, 8, 16, 32].includes(+b.size) ? +b.size : 8, fee: clampInt(b.fee, 0, 1e6, 0),
    prizeCoins: clampInt(b.prizeCoins, 0, 1e7, 1000), prizeCard: db.cards[b.prizeCard] ? b.prizeCard : '',
    winScore: [3, 5, 7, 10].includes(+b.winScore) ? +b.winScore : 5,
    prize2: clampInt(b.prize2, 0, 1e7, Math.floor(clampInt(b.prizeCoins, 0, 1e7, 1000) / 2)), prize3: clampInt(b.prize3, 0, 1e7, Math.floor(clampInt(b.prizeCoins, 0, 1e7, 1000) / 4)),
    partCoins: clampInt(b.partCoins, 0, 1e6, 100), prize2Card: db.cards[b.prize2Card] ? b.prize2Card : '', prize3Card: db.cards[b.prize3Card] ? b.prize3Card : '', status: 'open', players: [], rounds: [], champion: null, at: Date.now() };
  db.tourneys[t.id] = t; save(true); broadcastTourney(t);
  io.emit('notify', { kind: 'tourney', text: `🏆 새 토너먼트 [${t.name}] 참가 신청 시작! (${t.size}명)` });
  res.json({ tourney: tView(t) });
});
app.post('/api/admin/tourney/:id/start', admin, (req, res) => {
  const t = (db.tourneys || {})[req.params.id];
  if (!t || t.status !== 'open') return bad(res, '시작할 수 없는 토너먼트');
  if (t.players.length < 2) return bad(res, '2명 이상 필요합니다');
  const ps = [...t.players].sort(() => Math.random() - 0.5);
  // 차례로 둘씩 짝지음 — 인원이 홀수인 라운드에만 1명 부전승 (한 라운드에 부전승이 여러 명 생기지 않게)
  const r0 = []; for (let i = 0; i < ps.length; i += 2) r0.push({ a: ps[i], b: ps[i + 1] || null, w: null, code: null });
  t.rounds = [r0]; t.status = 'running'; tourneyRooms(t);
  res.json({ tourney: tView(t) });
});
app.post('/api/admin/tourney/:id/win', admin, (req, res) => {
  const t = (db.tourneys || {})[req.params.id]; if (!t || t.status !== 'running') return bad(res, '진행 중이 아님');
  const m = t.rounds[t.rounds.length - 1][clampInt(req.body.match, 0, 64, 0)];
  if (!m || m.w) return bad(res, '이미 끝난 경기');
  const p = [m.a, m.b].find(x => x && x.name === req.body.winner); if (!p) return bad(res, '그 선수는 이 경기에 없습니다');
  m.w = p.uid; m.forced = true;
  const g = m.code && rooms.get(m.code); if (g && g.phase !== 'over') { g.tourney = null; rooms.delete(m.code); }
  advanceTourney(t); res.json({ tourney: tView(t) });
});
app.delete('/api/admin/tourney/:id', admin, (req, res) => {
  const t = (db.tourneys || {})[req.params.id]; if (!t) return bad(res, '없음');
  if (t.status === 'open') for (const p of t.players) if (db.users[p.uid]) db.users[p.uid].coins += t.fee;
  delete db.tourneys[t.id]; save(true); res.json({ ok: true });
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
  if (old && (old.type === 'monster') !== (c.type !== 'magic' && c.type !== 'trap')) {
    for (const u of Object.values(db.users)) { u.deck.monsters = u.deck.monsters.filter(x => x !== old.id); u.deck.magics = u.deck.magics.filter(x => x !== old.id); }
  }
  const card = sanitizeCard(c, old, body.holoData);
  if (Array.isArray(c.variants)) card.variants = await sanitizeVariants(c.variants, old);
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
  db.market = (db.market || []).filter(l => l.pr.c !== id);
  for (const u of Object.values(db.users)) {
    u.prints = (u.prints || []).filter(p => p.c !== id);
    const gone = x => x === id || x.startsWith(id + '~');
    for (const k of Object.keys(u.collection)) if (gone(k)) delete u.collection[k];
    u.deck.monsters = u.deck.monsters.filter(x => !gone(x));
    u.deck.magics = u.deck.magics.filter(x => !gone(x));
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
const tv2 = (inst, k) => { const t = inst && inst.traits && inst.traits.find(x => x.kind === k); return t ? (t.value2 != null ? t.value2 : (META.traits[k].v2def || 0)) : 0; };
const nm = inst => (cardOf(inst.cardId) ? cardOf(inst.cardId).name : '???');
const pn = (g, p) => (g.mode === 'team' ? (g.actName && p === g.actSide ? g.actName : teamName(g, p)) : g.players[p] ? g.players[p].name : '?');
const teamOf = (g, side) => g.players.map((pl, i) => [pl, i]).filter(([pl]) => pl.team === side);
const teamName = (g, side) => (side === 0 ? '🔴 ' : '🔵 ') + teamOf(g, side).map(([pl]) => pl.name).join(' & ');
function log(g, m) { g.log.push({ t: Date.now(), m }); if (g.log.length > 150) g.log.shift(); }
function fx(g, f) { g.fx.push(f); }
const alive = s => s.field.m.map((m, i) => (m ? i : -1)).filter(i => i >= 0);

function effAtk(g, side, m) {
  let a = m.atk + (tv(m, 'rage') && m.hp * 2 <= m.maxHp ? tv(m, 'rage') : 0);
  if (tv(m, 'frenzy') && m.hp <= tv2(m, 'frenzy')) a += tv(m, 'frenzy');
  if (m.st.empT > 0) a += m.st.emp || 0;
  if (g && g.sides[side]) {
    for (const o of g.sides[side].field.m) if (o && o !== m) a += tv(o, 'aura');
    for (const o of g.sides[1 - side].field.m) if (o) a -= tv(o, 'hex');
  }
  return Math.max(0, a);
}
const isTaunt = m => m.st.taunt || !!tv(m, 'taunt');
const hasMock = (g, side) => g.sides[side] && g.sides[side].field.m.some(m => m && tv(m, 'mock'));
// side 진영 몬스터 중, 상대가 공격·능력으로 지정할 수 있는 슬롯 (free = 도발·은신 무시)
function targetable(g, side, free = false) {
  const s = g.sides[side];
  if (free) return alive(s);
  let l = alive(s).filter(i => !s.field.m[i].st.stealth);
  if (hasMock(g, 1 - side)) return l;                      // 조롱: 상대 도발 무시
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
  const c = cardOf(cardId); if (!c) return null;
  if (c.type === 'monster') {
    const m = { iid: rid(10), cardId, hp: c.hp, maxHp: c.hp, atk: c.atk, shield: 0, revived: false, endured: false,
      traits: c.traits.map(t => ({ ...t })), ability: c.ability ? { ...c.ability } : null,
      st: { poison: 0, burn: 0, burnT: 0, stun: 0, silence: 0, vuln: 0, taunt: false, stealth: false, fear: 0, cling: 0, clingT: 0, emp: 0, empT: 0, tired: 0, reflect: 0, bounty: 0, charge: 0 }, used: 0, half: false };
    m.shield = tv(m, 'barrier');
    m.st.stealth = !!tv(m, 'stealth');
    return m;
  }
  if (c.type === 'trap') return { iid: rid(10), cardId, trap: true, trigger: { ...c.trigger }, effect: { ...c.effect } };
  return { iid: rid(10), cardId, effect: { ...c.effect } };
}
function startGame(g) {
  if (g.mode === 'team') {
    g.ctl = [-1, -1];
    g.sides = [0, 1].map(side => {
      const mem = teamOf(g, side).map(([pl]) => { const u = db.users[pl.uid]; cleanDeck(u); return u.deck; });
      return { deckM: shuffle(mem.flatMap((d, k) => d.monsters.map(id => id + '@' + k))), deckG: shuffle(mem.flatMap((d, k) => d.magics.map(id => id + '@' + k))), drawnM: [], drawnG: [],
        field: { m: Array(6).fill(null), g: Array(4).fill(null) }, reserveM: [], reserveG: [], grave: [], score: 0, placed: false, placedBy: [false, false] };
    });
    g.phase = 'rps'; fx(g, { t: 'phase', phase: 'rps' });
    log(g, `👥 2:2 팀전! 각자 자기 덱에서 뽑고, 자기 몬스터 3자리·마법 2자리를 맡아요. 턴은 🔴→🔵→🔴→🔵 순서로 한 명씩 돌아가요. 먼저 ${RULES.TEAM_WIN}점이면 승리!`);
    return;
  }
  g.sides = g.players.map(pl => {
    let dk;
    if (pl.bot) dk = pl.deck; else { const u = db.users[pl.uid]; cleanDeck(u); dk = u.deck; }
    return { deckM: shuffle(dk.monsters.slice()), deckG: shuffle(dk.magics.slice()), drawnM: [], drawnG: [],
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
const NEG = ['poison', 'burn', 'stun', 'silence', 'fear'];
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
  else if (kind === 'fear') m.st.fear = 1;
  else if (kind === 'cling') { m.st.cling = Math.max(m.st.cling, v); m.st.clingT = 3; }
  else if (kind === 'emp') { m.st.emp += v; m.st.empT = 2; }
  else if (kind === 'tired') m.st.tired = 1;
  else if (kind === 'reflect') m.st.reflect = 1;
  else if (kind === 'bounty') m.st.bounty = Math.max(m.st.bounty || 0, v);
  fx(g, { t: 'status', iid: m.iid, s: kind, v });
  log(g, `${nm(m)}: ${META.statuses[kind].label}${v > 1 && kind !== 'stun' ? ' ' + v : ''}`);
  return true;
}
function cleanse(m) { m.st.poison = 0; m.st.burn = 0; m.st.burnT = 0; m.st.stun = 0; m.st.silence = 0; m.st.vuln = 0; m.st.fear = 0; m.st.cling = 0; m.st.clingT = 0; m.st.bounty = 0; }
function atkDown(g, m, v) { if (!m) return; const n = Math.min(v, m.atk); m.atk -= n; fx(g, { t: 'atk', iid: m.iid, v: -n }); }
function atkUp(g, m, v) { if (!m) return; m.atk += v; fx(g, { t: 'atk', iid: m.iid, v }); }

// o: { magic, attack, pierce, status }
function damage(g, src, dst, amt, o = {}) {
  const t = instAt(g, dst); if (!t) return -1;
  const a = instAt(g, src);
  if (!o.magic && !o.status && a && src.side !== dst.side && t.st.reflect) {     // 거울: 몬스터의 공격·능력을 되돌림
    t.st.reflect = 0; fx(g, { t: 'negate', iid: t.iid, label: '반사!' }); log(g, `🪞 ${nm(t)}: 반사! ${nm(a)}에게 ${amt} 되돌림`);
    damage(g, dst, src, amt, {}); return -1;
  }
  if (!o.status && amt > 0 && tv(t, 'vanguard') && !t.vgUsed) { t.vgUsed = true; fx(g, { t: 'negate', iid: t.iid, label: '선봉 방패!' }); log(g, `🪖 ${nm(t)}: 선봉 방패로 무효!`); return -1; }
  if (!o.magic && !o.pierce && !o.status) {
    const ev = tv(t, 'evade');
    if (ev && Math.random() * 100 < ev) { fx(g, { t: 'miss', iid: t.iid }); log(g, `${nm(t)} 회피!`); return -1; }
    const ce = tv(t, 'costly_evade');
    if (ce && Math.random() * 100 < ce) { fx(g, { t: 'miss', iid: t.iid }); log(g, `${nm(t)} 회피! 대가로 공격력 -${tv2(t, 'costly_evade')}`); atkDown(g, t, tv2(t, 'costly_evade')); return -1; }
  }
  if (!o.magic && !o.status && a) {
    const lg = tv(t, 'last_guard');
    if (lg && t.hp <= tv2(t, 'last_guard') && Math.random() * 100 < (t.half ? lg / 2 : lg)) { fx(g, { t: 'negate', iid: t.iid, label: '최후의 방어!' }); log(g, `${nm(t)}: 최후의 방어로 무효!`); return -1; }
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
  if (a && !o.status && t.shield > 0 && tv(a, 'shieldbreak')) { fx(g, { t: 'block', iid: t.iid, v: t.shield, label: '보호막 파괴!' }); log(g, `🔨 ${nm(t)}의 보호막 ${t.shield} 파괴`); t.shield = 0; }
  if (!o.status && t.shield > 0 && d > 0) { const b = Math.min(t.shield, d); t.shield -= b; d -= b; fx(g, { t: 'block', iid: t.iid, v: b }); }
  const hpBefore = t.hp;
  t.hp -= d;
  fx(g, { t: 'dmg', iid: t.iid, v: d, magic: !!o.magic, status: o.status || null });
  if (t.hp > 0 && t.hp * 2 <= t.maxHp && hpBefore * 2 > t.maxHp) fireTraps(g, dst.side, 'on_low_hp', { src: src && src.side !== dst.side ? src : null, ally: dst });
  if (a && o.attack && a.hp > 0) {
    if (d > 0 && tv(a, 'lifesteal')) heal(g, a, tv(a, 'lifesteal'));
    if (tv(a, 'bully') && t.hp > 0 && effAtk(g, dst.side, t) < effAtk(g, src.side, a)) {
      // 빼앗은 체력은 그대로 내 것: 최대 체력이 꽉 차 있어도 그만큼 최대 체력이 늘어남 (예전엔 꽉 차 있으면 0만 회복돼서 빼앗기만 하고 안 들어왔음)
      const n = Math.min(t.hp, tv(a, 'bully')); t.hp -= n; fx(g, { t: 'dmg', iid: t.iid, v: n });
      const room = a.maxHp - a.hp; if (n > room) a.maxHp += n - room; a.hp += n; fx(g, { t: 'heal', iid: a.iid, v: n });
      log(g, `🍚 ${nm(a)}: 약자 착취! ${nm(t)}의 체력 ${n} 빼앗음 (${a.hp}/${a.maxHp})`);
    }
    if (t.hp > 0) {
      if (tv(a, 'venom')) status(g, t, 'poison', tv(a, 'venom'));
      if (tv(a, 'ignite')) status(g, t, 'burn', tv(a, 'ignite'));
      if (tv(a, 'frostbite') && Math.random() * 100 < tv(a, 'frostbite')) status(g, t, 'stun', 1);
      if (tv(a, 'wither')) atkDown(g, t, tv(a, 'wither'));
    }
    const th = tv(t, 'thorns');
    if (th) { a.hp -= th; fx(g, { t: 'dmg', iid: a.iid, v: th, thorns: true }); log(g, `가시 반사! ${nm(a)} -${th}`); }
    if (t.hp > 0 && tv(t, 'counter') && a.hp > 0) {
      const cv = effAtk(g, dst.side, t); a.hp -= cv; fx(g, { t: 'dmg', iid: a.iid, v: cv, counter: true }); log(g, `${nm(t)} 반격! ${nm(a)} -${cv}`);
    }
    if (a.hp <= 0 && instAt(g, src) === a) kill(g, src.side, src.slot, {});
  }
  if (t.hp <= 0 && instAt(g, dst) === t) kill(g, dst.side, dst.slot, { magic: o.magic, killer: src, byAttack: !!o.attack });
  return d;
}
function kill(g, side, slot, o = {}) {
  const s = g.sides[side], t = s.field.m[slot];
  if (!t) return;
  if (!o.noRevive && tv(t, 'endure') && !t.endured) {
    t.endured = true; t.hp = 1; fx(g, { t: 'endure', iid: t.iid }); log(g, `${nm(t)} 버텼다!`); return;
  }
  const canRev = !o.magic && !o.noRevive && tv(t, 'revive') && !t.revived;
  const canReb = !o.noRevive && tv(t, 'rebirth') && !t.reborn && o.killer && o.killer.side !== side && o.byAttack;
  if (canRev || canReb) {
    // 상대가 '상대 부활 시' 함정을 깔아뒀다면 막힘
    const tr = fireTraps(g, 1 - side, 'on_enemy_revive', { src: { side, slot } });
    if (tr.negate) { log(g, `${nm(t)}의 부활이 봉쇄되었다!`); if (canRev) t.revived = true; if (canReb) t.reborn = true; }
    else if (canRev) {
      t.revived = true; t.hp = Math.min(t.maxHp, tv(t, 'revive')); t.shield = 0; cleanse(t);
      fx(g, { t: 'revive', iid: t.iid }); log(g, `${nm(t)} 부활!`); return;
    } else {
      t.reborn = true; t.half = true; t.maxHp = Math.max(1, Math.ceil(t.maxHp / 2)); t.hp = t.maxHp; t.atk = Math.max(0, Math.floor(t.atk / 2)); t.shield = 0; cleanse(t);
      fx(g, { t: 'revive', iid: t.iid }); log(g, `${nm(t)} 반쪽 부활! (체력·공격력 절반)`); return;
    }
  }
  s.field.m[slot] = null; s.grave.push(t.cardId);
  g.sides[1 - side].score++;
  fx(g, { t: 'death', iid: t.iid, side, slot });
  log(g, `${nm(t)} 사망 → ${pn(g, 1 - side)} +1점`);
  // 예비 몬스터가 없으면 몬스터 덱에서 1장을 자동으로 뽑아 그 자리를 채울 수 있게
  const kk = g.mode === 'team' ? slotK('m', slot) : -1, mineId = id => kk < 0 || ownK(id) === kk;
  if (!s.reserveM.some(mineId)) { const di = s.deckM.map(mineId).lastIndexOf(true); if (di >= 0) { s.reserveM.push(s.deckM.splice(di, 1)[0]); fx(g, { t: 'draw', side }); log(g, `${kk < 0 ? pn(g, side) : memberName(g, side, kk)}: 예비 몬스터가 없어 덱에서 1장 뽑음`); } }
  if (s.reserveM.some(mineId)) g.pending.push({ side, slot });
  const killer = o.killer && instAt(g, o.killer);
  if (killer && o.killer.side !== side && tv(killer, 'bloodlust')) { heal(g, killer, tv(killer, 'bloodlust')); atkUp(g, killer, 1); }
  for (const S of g.sides) for (const m of S.field.m) if (m && tv(m, 'scavenger') && (m.scav || 0) < 3) { m.scav = (m.scav || 0) + 1; atkUp(g, m, tv(m, 'scavenger')); }
  if (t.st.bounty) {
    const K = g.sides[1 - side]; let n = 0;
    for (let k = 0; k < t.st.bounty && K.deckM.length + K.deckG.length; k++) { const ks = [K.deckM.length ? 'M' : null, K.deckG.length ? 'G' : null].filter(Boolean); const X = pick(ks); K['reserve' + X].push(K['deck' + X].pop()); n++; }
    if (n) { fx(g, { t: 'draw', side: 1 - side }); log(g, `💰 현상금 획득! ${pn(g, 1 - side)} 예비 카드 +${n}`); }
  }
  const ve = tv(t, 'vengeance');
  if (ve) { log(g, `${nm(t)}의 복수!`); for (const i of alive(g.sides[1 - side])) damage(g, null, { side: 1 - side, slot: i }, ve, {}); }
  const dg = tv(t, 'deathgift');
  if (dg) for (let k = 0; k < dg; k++) {
    const ks = [s.deckM.length ? 'M' : null, s.deckG.length ? 'G' : null].filter(Boolean); if (!ks.length) break;
    const K = pick(ks); s['reserve' + K].push(s['deck' + K].pop()); fx(g, { t: 'draw', side });
  }
  if (dg && s.reserveM.length && !g.pending.some(p => p.side === side && p.slot === slot)) g.pending.push({ side, slot });
  fireTraps(g, side, 'on_ally_death', { src: o.killer && o.killer.side !== side ? o.killer : null });
  if (g.sides[1 - side].score === winScore(g) - 1) fireTraps(g, side, 'on_desperate', {});
}
function tidyPending(g) {
  const used = {};
  g.pending = g.pending.filter(pd => {
    const s = g.sides[pd.side], k = g.mode === 'team' ? slotK('m', pd.slot) : -1, key = pd.side + '|' + k;
    const have = k < 0 ? s.reserveM.length : s.reserveM.filter(id => ownK(id) === k).length;
    if (s.field.m[pd.slot] || (used[key] || 0) >= have) return false;
    used[key] = (used[key] || 0) + 1; return true;
  });
}
const memberName = (g, side, k) => { const m = teamOf(g, side)[k]; return m ? m[0].name : '?'; };
// 승패 판정 — 동시에 조건이 겹치면 무승부까지 공정하게
function checkWin(g) {
  if (g.phase !== 'battle') return;
  const [a, b] = g.sides, W = winScore(g);
  const reachA = a.score >= W, reachB = b.score >= W;
  if (reachA || reachB) {
    if (reachA && reachB) {               // 한 번에 둘 다 5점 도달 (가시·반격·광역·복수 등)
      if (a.score === b.score) return finish(g, -1, `동시에 ${W}점 달성`);
      return finish(g, a.score > b.score ? 0 : 1, `동시 달성 — 점수 ${Math.max(a.score, b.score)} : ${Math.min(a.score, b.score)}`);
    }
    return finish(g, reachA ? 0 : 1, `${W}점 달성`);
  }
  const gone = g.sides.map(s => !s.field.m.some(Boolean) && !s.reserveM.length);
  if (gone[0] && gone[1]) {               // 양쪽 몬스터가 동시에 전멸
    if (a.score === b.score) return finish(g, -1, '양쪽 몬스터 동시 전멸');
    return finish(g, a.score > b.score ? 0 : 1, `양쪽 동시 전멸 — 점수 ${Math.max(a.score, b.score)} : ${Math.min(a.score, b.score)}`);
  }
  if (gone[0] || gone[1]) return finish(g, gone[0] ? 1 : 0, '상대 몬스터 전멸');
}
// 턴 제한: 끝없이 이어지는 판 방지 (점수 높은 쪽 승, 같으면 무승부)
function checkTurnLimit(g) {
  if (g.phase !== 'battle' || g.turnNo <= turnLimit(g)) return false;
  const [a, b] = g.sides;
  if (a.score === b.score) finish(g, -1, `${turnLimit(g)}턴 종료 — 점수 동점`);
  else finish(g, a.score > b.score ? 0 : 1, `${turnLimit(g)}턴 종료 — 점수 ${Math.max(a.score, b.score)} : ${Math.min(a.score, b.score)}`);
  return true;
}
const magicLimit = g => 1 + g.magicBonus + g.sides[g.turn].field.m.filter(m => m && tv(m, 'manaflow')).length;
function startTurn(g) {
  g.turnNo++; g.magicUsed = 0; g.magicBonus = 0; g.drawOffer = null;
  if (checkTurnLimit(g)) return;
  if (g.turnNo === turnLimit(g) - 9) log(g, `⏳ ${turnLimit(g)}턴에 끝나요 — 남은 턴 10! (점수 높은 쪽 승리, 같으면 무승부)`);
  const p = g.turn, s = g.sides[p];
  fx(g, { t: 'turn', side: p, no: g.turnNo });
  log(g, `── ${pn(g, p)}의 턴 (${g.turnNo}) ──`);
  if (g.mode === 'team' && !g.sim) { g.ctl[p] = (g.ctl[p] + 1) % 2; const c = ctlOf(g, p); if (c >= 0) log(g, `🎮 이번 턴 조종: ${g.players[c].name}`); }
  fireTraps(g, 1 - p, 'on_enemy_turn', {});
  // 💣 지난 턴에 충전한 자폭 몬스터가 먼저 터짐
  for (let i = 0; i < s.field.m.length; i++) { const m = s.field.m[i]; if (m && m.st.charge) explode(g, p, i); }
  tidyPending(g); checkWin(g); if (g.phase !== 'battle') return;
  for (let i = 0; i < s.field.m.length; i++) {
    const m = s.field.m[i]; if (!m) continue;
    if (m.st.poison > 0) { damage(g, null, { side: p, slot: i }, m.st.poison, { status: 'poison' }); m.st.poison = Math.max(0, m.st.poison - 1); }
    if (s.field.m[i] !== m) continue;
    if (m.st.burnT > 0) { damage(g, null, { side: p, slot: i }, m.st.burn, { status: 'burn' }); m.st.burnT--; if (!m.st.burnT) m.st.burn = 0; }
    if (s.field.m[i] !== m) continue;
    if (m.st.clingT > 0) { damage(g, null, { side: p, slot: i }, m.st.cling, { status: 'cling' }); if (s.field.m[i] === m) { m.st.clingT--; if (!m.st.clingT) m.st.cling = 0; } }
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
  for (const m of g.sides[g.turn].field.m) if (m) {
    if (m.st.stun > 0) m.st.stun--; if (!m.st.stun) m.st.over = 0; if (m.st.silence > 0) m.st.silence--; m.st.tired = 0;
    if (m.st.empT > 0) { m.st.empT--; if (!m.st.empT) m.st.emp = 0; }
  }
  g.turn = 1 - g.turn; startTurn(g);
}
function post(g) { tidyPending(g); checkWin(g); }
function done(g) { tidyPending(g); checkWin(g); if (g.phase === 'battle') endTurn(g); }

/* ---- 함정 ---- */
// side 진영의 뒷면 함정 중 trigger 에 맞는 것을 발동. ctx = { src:{side,slot} 원인(상대) 몬스터, ally:{side,slot} 영향받은 내 몬스터 }
function fireTraps(g, side, trigger, ctx = {}) {
  const res = { negate: false };
  if (g.phase !== 'battle' || !g.sides[side]) return res;
  g.trapDepth = g.trapDepth || 0;
  if (g.trapDepth > 3) return res;
  const s = g.sides[side];
  for (let i = 0; i < s.field.g.length; i++) {
    const tc = s.field.g[i];
    if (!tc || !tc.trap || tc.trigger.kind !== trigger) continue;
    s.field.g[i] = null;
    const card = cardOf(tc.cardId);
    fx(g, { t: 'trap', iid: tc.iid, side, cardId: tc.cardId, name: card ? card.name : '함정', trigger });
    log(g, `⚠ ${pn(g, side)}의 함정 발동! [${nm(tc)}]`);
    g.trapDepth++;
    try { if (trapEffect(g, side, tc, ctx, trigger)) res.negate = true; } finally { g.trapDepth--; }
    s.grave.push(tc.cardId);
    tidyPending(g); checkWin(g);
    if (g.phase !== 'battle') break;
    if (res.negate) break;          // 이미 무효가 됐으면 같은 함정을 또 쓰지 않음 (예전엔 봉인의 사슬 2장이 한꺼번에 날아갔음)
  }
  return res;
}
function trapEffect(g, side, tc, ctx, trigger) {
  const ef = tc.effect, v = ef.value, op = g.sides[1 - side], me = g.sides[side];
  const srcAlive = ctx.src && ctx.src.side === 1 - side && instAt(g, ctx.src);
  const src = srcAlive ? ctx.src : null;
  switch (ef.kind) {
    case 'negate_attack': if (trigger === 'on_attacked') { fx(g, { t: 'negate', iid: srcAlive && srcAlive.iid, label: '공격 무효!' }); log(g, '공격이 무효가 되었다!'); return true; } return false;
    case 'negate_ability': if (trigger === 'on_ability') { fx(g, { t: 'negate', iid: srcAlive && srcAlive.iid, label: '능력 무효!' }); log(g, '특수능력이 무효가 되었다!'); return true; } return false;
    case 'block_revive': if (trigger === 'on_enemy_revive') { fx(g, { t: 'negate', label: '부활 봉쇄!' }); return true; } return false;
    case 'negate_magic': if (trigger === 'on_magic') { fx(g, { t: 'negate', label: '마법 무효!' }); log(g, '마법이 무효가 되었다!'); return true; } return false;
  }
  // 원인 몬스터가 없으면 무작위 적으로
  const pickEnemy = () => src || (alive(op).length ? { side: 1 - side, slot: pick(alive(op)) } : null);
  switch (ef.kind) {
    case 'counter': { const t = pickEnemy(); if (t) damage(g, null, t, v, { magic: true }); return false; }
    case 'freeze_source': { const t = pickEnemy(); if (t) { damage(g, null, t, v, { magic: true }); const m = instAt(g, t); if (m) status(g, m, 'stun', 1); } return false; }
    case 'destroy_source': {
      const t = pickEnemy(); const m = t && instAt(g, t); if (!m) return false;
      if (m.hp <= v) { fx(g, { t: 'dmg', iid: m.iid, v: m.hp, magic: true }); m.hp = 0; kill(g, t.side, t.slot, { magic: true, noRevive: true }); }
      else { fx(g, { t: 'fail', iid: m.iid }); log(g, '파멸의 덫이 버텨냈다 (체력이 너무 높음)'); }
      return false;
    }
    case 'curse_source': { const t = pickEnemy(); const m = t && instAt(g, t); if (m) { atkDown(g, m, v); status(g, m, 'silence', 1); } return false; }
  }
  // 그 밖의 마법 효과 — 대상 자동 지정
  const def = META.magics[ef.kind]; if (!def) return false;
  let ti = 0;
  if (def.target === 'enemy') { const t = pickEnemy(); if (!t) return false; ti = t.slot; }
  if (def.target === 'ally') {
    const a = ctx.ally && ctx.ally.side === side && instAt(g, ctx.ally) ? ctx.ally.slot
      : alive(me).sort((x, y) => me.field.m[x].hp / me.field.m[x].maxHp - me.field.m[y].hp / me.field.m[y].maxHp)[0];
    if (a == null) return false; ti = a;
  }
  useMagic(g, side, tc, ti);
  return false;
}

// w = 0/1 승자, -1 = 무승부
function finish(g, w, reason) {
  if (g.phase === 'over') return;
  if (g.sim) { g.phase = 'over'; g.winner = w; g.draw = w === -1; return; }   // AI 수읽기용 가상 판
  const draw = w === -1;
  g.phase = 'over'; g.winner = w; g.draw = draw; g.overReason = reason; g.pending = []; g.rewards = [0, 0]; g.drawOffer = null;
  g.rewardDetail = [[], []];
  const quit = /항복|나감|끊김/.test(reason);
  g.rewards = g.players.map(() => 0); g.rewardDetail = g.players.map(() => []);
  if (g.ai) { finishAi(g, w, draw, quit); }
  else g.players.forEach((pl, pi) => {
    const u = db.users[pl.uid]; if (!u) return;
    const i = g.mode === 'team' ? pl.team : pi;
    const my = g.sides[i] ? g.sides[i].score : 0, op = g.sides[1 - i] ? g.sides[1 - i].score : 0, D = g.rewardDetail[pi];
    if (g.mode === 'team' && i === w && !draw) { u.st = u.st || {}; u.st.teamWins = (u.st.teamWins || 0) + 1; }
    const add = (label, v) => { if (v > 0) D.push([label, v]); };
    if (draw) { add('무승부', RULES.DRAW_REWARD); add(`격파 ${my}점`, my * RULES.POINT_BONUS); u.streak = 0; }
    else if (i === w) {
      u.streak = (u.streak || 0) + 1;
      add('승리', RULES.WIN_REWARD);
      add(`격파 ${my}점`, my * RULES.POINT_BONUS);
      if (op === 0 && !quit) add('🌟 퍼펙트 승리 (상대 0점)', RULES.PERFECT_BONUS);
      if (u.streak >= 2) add(`🔥 ${u.streak}연승`, Math.min(u.streak - 1, RULES.STREAK_MAX) * RULES.STREAK_BONUS);
      if (g.tourney) add('🏆 토너먼트 승리', RULES.TOURNEY_WIN_BONUS);
    } else {
      u.streak = 0;
      add('참가', RULES.LOSE_REWARD);
      if (!quit) add(`격파 ${my}점`, my * RULES.POINT_BONUS);
    }
    const r = D.reduce((a, [, v]) => a + v, 0);
    u.coins += r; g.rewards[pi] = r;
    if (draw) u.draws = (u.draws || 0) + 1; else if (i === w) u.wins++; else u.losses++;
  });
  gainMastery(g, w);
  save(); fx(g, { t: 'over', winner: w, draw });
  log(g, draw ? `🤝 무승부! (${reason})` : `🏆 ${pn(g, w)} 승리! (${reason})`);
  if (g.tourney && draw) { log(g, '🏆 토너먼트는 승자가 필요해요 — 재경기 방이 열립니다'); tourneyRematch(g); }
  else if (g.tourney && g.players[w]) { log(g, '🏆 토너먼트 결과가 기록되었습니다'); tourneyResult(g, g.players[w].uid); }
  setTimeout(() => {
    if (rooms.get(g.code) !== g) return;
    g.players.forEach(pl => { if (userRoom.get(pl.uid) === g.code) userRoom.delete(pl.uid); });
    rooms.delete(g.code);
  }, 10 * 60 * 1000);
}
// ⭐ 카드 숙련도: 이번 판에 필드에 나왔던 내 카드들 (이기면 2배)
function gainMastery(g, w) {
  if (g.turnNo < 4) return;
  g.players.forEach((pl, pi) => {
    const u = !pl.bot && db.users[pl.uid]; if (!u) return;
    const side = g.mode === 'team' ? pl.team : pi, S = g.sides[side]; if (!S) return;
    const seen = new Set([...S.grave, ...S.field.m.filter(Boolean).map(m => m.cardId), ...S.field.g.filter(Boolean).map(m => m.cardId)]);
    u.mastery = u.mastery || {};
    for (const id0 of seen) { const id = bare(id0); if (!u.collection[id] || (g.mode === 'team' && ownK(id0) !== teamOf(g, side).findIndex(([q]) => q === pl))) continue;
      const before = masteryLv(u.mastery[id]); u.mastery[id] = (u.mastery[id] || 0) + (side === w ? 2 : 1);
      const after = masteryLv(u.mastery[id]);
      if (after > before) notify(u.id, { kind: 'mastery', text: `⭐ [${(cardOf(id) || {}).name}] 숙련도 ★${after}!` });
    }
  });
}
// 2:2 — 이번 턴을 조종하는 팀원 (나간 팀원은 건너뜀)
function ctlOf(g, side) {
  const mem = teamOf(g, side); if (!mem.length) return -1;
  const S = g.sides && g.sides[side];
  const active = k => !S || S.field.m.some((m, i) => m && slotK('m', i) === k) || S.field.g.some((m, i) => m && !m.trap && slotK('g', i) === k) || S.reserveM.concat(S.reserveG).some(id => ownK(id) === k);
  const c0 = (g.ctl && g.ctl[side]) || 0, k0 = ((c0 % mem.length) + mem.length) % mem.length, order = [k0, 1 - k0].filter(k => mem[k]);
  const ok = k => mem[k][0].connected && active(k);
  const pick = order.find(ok) ?? order.find(k => mem[k][0].connected) ?? k0;
  return mem[pick][1];
}

/* ===== 🤖 AI 대전 ===== */
function aiToday(u) {
  const d = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  if (!u.aiDay || u.aiDay.d !== d) u.aiDay = { d, coins: 0, games: 0 };
  return u.aiDay;
}
function finishAi(g, w, draw, quit) {
  const i = g.players.findIndex(p => !p.bot), pl = g.players[i], u = pl && db.users[pl.uid]; if (!u) return;
  const R = RULES.AI[g.ai] || RULES.AI.normal, D = g.rewardDetail[i], my = g.sides[i] ? g.sides[i].score : 0;
  const add = (label, v) => { if (v > 0) D.push([label, v]); };
  const played = g.turnNo >= 6;            // 바로 나가는 꼼수 방지: 6턴 이상 싸워야 보상
  if (quit && i !== w) { D.push(['중도 포기 — 보상 없음', 0]); }
  else if (draw) { add('🤖 무승부', Math.round(R.win / 2)); add(`격파 ${my}점`, my * RULES.AI_POINT_BONUS); }
  else if (i === w) { add(`🤖 AI(${R.label}) 승리`, R.win); add(`격파 ${my}점`, my * RULES.AI_POINT_BONUS); if (g.ai === 'hard') { u.st = u.st || {}; u.st.aiHard = (u.st.aiHard || 0) + 1; } }
  else if (played) { add('🤖 참가', R.lose); add(`격파 ${my}점`, my * RULES.AI_POINT_BONUS); }
  else D.push(['너무 빨리 끝나서 보상 없음 (6턴 이상)', 0]);
  let r = D.reduce((a, [, v]) => a + v, 0);
  const day = aiToday(u); day.games++;
  if (r > 0 && day.coins >= RULES.AI_DAILY_CAP) { const cut = r - Math.max(1, Math.round(r * 0.2)); D.push([`오늘 AI 보상 상한 ${RULES.AI_DAILY_CAP} 초과 (20%만)`, -cut]); r -= cut; }
  day.coins += r; u.coins += r; g.rewards[i] = r;
  if (draw) u.aiDraws = (u.aiDraws || 0) + 1; else if (i === w) u.aiWins = (u.aiWins || 0) + 1; else u.aiLosses = (u.aiLosses || 0) + 1;
}
function aiDeck(level) {
  const all = Object.values(db.cards).filter(c => !c.hidden);
  // 난이도별로 카드 힘(체력·공격·특성)을 기준으로 고른다: 어려움 = 상위권, 쉬움 = 하위권
  const band = { easy: [0.3, 1], normal: [0, 0.85], hard: [0, 0.45] }[level] || [0, 1];
  const mons = all.filter(c => c.type === 'monster').sort((x, y) => aiMonVal(y) - aiMonVal(x));
  const lo = Math.floor(mons.length * band[0]), hi = Math.max(lo + 4, Math.ceil(mons.length * band[1]));
  const pool = mons.slice(lo, hi), mags = all.filter(c => c.type === 'magic' || c.type === 'trap');
  const pickN = (arr, n) => Array.from({ length: n }, () => arr[Math.floor(Math.random() * arr.length)].id);
  return { monsters: pickN(pool.length ? pool : mons, 12), magics: mags.length ? pickN(mags, 10) : [] };
}
const SELF_KILL = new Set(['selfdestruct', 'kamikaze', 'last_stand', 'sacrifice', 'gamble']);
function aiMonVal(c) { return c ? (c.hp || 0) + (c.atk || 0) * 1.6 + (c.traits || []).length * 1.5 + (c.ability ? 2 : 0) : 0; }
function aiChoose(g, b) {
  const me = g.sides[b], op = g.sides[1 - b], lv = g.ai, R = Math.random;
  const noisy = lv === 'easy' ? 6 : lv === 'normal' ? 2 : 0.3;
  if (g.phase === 'rps') return [{ type: 'rps', choice: 'rps'[Math.floor(R() * 3)] }];
  if (g.phase === 'draw') return [{ type: 'pull', kind: me.drawnM.length < RULES.DRAW && me.deckM.length ? 'm' : 'g' }];
  if (g.phase === 'place') {
    const rank = (arr, f) => arr.map((id, i) => [i, f(cardOf(id)) + R() * noisy * 2]).sort((x, y) => y[1] - x[1]).map(x => x[0]);
    return [{ type: 'place', m: rank(me.drawnM, aiMonVal).slice(0, RULES.FIELD_M), g: rank(me.drawnG, c => (c && c.rarity ? 'NRSUL'.indexOf(c.rarity[0]) : 0)).slice(0, RULES.FIELD_G) }];
  }
  if (g.phase !== 'battle') return [];
  if (g.drawOffer === 1 - b) return [{ type: me.score < op.score ? 'draw_offer' : 'draw_decline' }];
  if (g.pending.length) {
    if (g.pending[0].side !== b) return [];
    const best = me.reserveM.map((id, i) => [i, aiMonVal(cardOf(id)) + R() * noisy]).sort((x, y) => y[1] - x[1]);
    return best.length ? [{ type: 'replace', idx: best[0][0] }] : [];
  }
  if (g.turn !== b) return [];
  const out = [];
  // 1) 빈 자리 채우기 (무료 행동)
  if (me.reserveM.length && me.field.m.some(x => !x)) out.push({ type: 'reserve', kind: 'm', idx: 0 });
  if (me.reserveG.length && me.field.g.some(x => !x)) out.push({ type: 'reserve', kind: 'g', idx: 0 });
  if (out.length) return out;
  const foes = alive(op), mine = alive(me), cands = [];
  const kills = (t, d) => d >= t.hp + (t.shield || 0);
  // 2) 마법
  if (g.magicUsed < magicLimit(g)) me.field.g.forEach((mc, sl) => {
    if (!mc || mc.trap) return;
    const def = META.magics[mc.effect.kind]; if (!def) return;
    const v = mc.effect.value || 0;
    if (def.pick && !me.reserveM.length) return;
    if (def.target === 'enemy') { if (!foes.length) return; const ti = foes.slice().sort((x, y) => op.field.m[x].hp - op.field.m[y].hp)[0]; cands.push([5 + (kills(op.field.m[ti], v) ? 6 : 0), { type: 'magic', slot: sl, target: ti }]); }
    else if (def.target === 'ally') {
      if (!mine.length) return;
      const hurt = mine.slice().sort((x, y) => (me.field.m[x].hp / me.field.m[x].maxHp) - (me.field.m[y].hp / me.field.m[y].maxHp))[0];
      const strong = mine.slice().sort((x, y) => me.field.m[y].atk - me.field.m[x].atk)[0];
      const ti = /heal|shield|cleanse|swap/.test(mc.effect.kind) ? hurt : strong;
      cands.push([mc.effect.kind === 'empower' ? 2 : 4, { type: 'magic', slot: sl, target: ti, pick: 0 }]);
    } else cands.push([4, { type: 'magic', slot: sl }]);
  });
  // 3) 공격·능력
  const tgt = targetable(g, 1 - b);
  for (const f of mine) {
    const u = me.field.m[f]; if (u.st.stun > 0 || u.st.tired > 0) continue;
    const atk = effAtk(g, b, u);
    for (const t of tgt) { const tg = op.field.m[t]; cands.push([(kills(tg, atk) ? 10 + tg.atk : atk * 0.8 + tg.atk * 0.2), { type: 'attack', from: f, target: t }]); }
    const ab = u.ability;
    if (ab && !(u.st.silence > 0) && !(ab.uses && (u.used || 0) >= ab.uses)) {
      const def = META.abilities[ab.kind]; if (!def) continue;
      const v = ab.value || 0, low = u.hp <= Math.max(2, u.maxHp * 0.35);
      let base = 6;
      if (SELF_KILL.has(ab.kind) || (ab.kind === 'sigma')) base = low ? 11 : (lv === 'easy' ? 4 : 1);
      if (def.target === 'enemy') {
        const tl = targetable(g, 1 - b, !!ab.free || !!def.free);
        for (const t of tl) { const tg = op.field.m[t]; cands.push([base + (kills(tg, v) ? 6 : 0) + Math.min(v, tg.hp) * 0.3, { type: 'ability', from: f, target: t, opt: ab.kind === 'sigma' && !low ? 'b' : 'a' }]); }
      } else if (def.target === 'ally') {
        const hurt = mine.slice().sort((x, y) => (me.field.m[x].hp / me.field.m[x].maxHp) - (me.field.m[y].hp / me.field.m[y].maxHp))[0];
        cands.push([base - 1, { type: 'ability', from: f, target: hurt }]);
      } else cands.push([base + (ab.kind === 'selfdestruct' ? foes.length * 2 - mine.length * 1.5 : 0), { type: 'ability', from: f }]);
    }
  }
  const sorted = cands.map(([sc, a]) => [sc + R() * noisy, a]).sort((x, y) => y[0] - x[0]).map(x => x[1]);
  sorted.push({ type: 'pass' });
  return sorted;
}
// AI 수읽기: 판을 복제해서 행동을 미리 해보고 결과 점수로 고른다
function aiClone(g) {
  const c = structuredClone({ ...g, botTimer: null, fx: [], log: [], players: g.players.map(p => ({ name: p.name, bot: !!p.bot, uid: p.uid })) });
  c.sim = true; return c;
}
function aiEval(g, b) {
  if (g.phase === 'over') return g.winner === b ? 1e4 : g.winner === -1 ? 0 : -1e4;
  const side = s => s.field.m.reduce((a, m) => a + (m ? m.hp + (m.shield || 0) * 0.8 + m.atk * 1.4 + (m.st.stun ? -2 : 0) + (m.st.poison || 0) * -0.7 + (m.st.burn ? -1 : 0) : 0), 0)
    + s.reserveM.length * 2.5 + s.field.g.filter(Boolean).length * 1.5 + s.reserveG.length;
  const me = g.sides[b], op = g.sides[1 - b];
  return (me.score - op.score) * 28 + side(me) - side(op) + (g.pending.length && g.pending[0].side === 1 - b ? 2 : 0);
}
function aiLook(g, b, list) {
  const lv = g.ai, tries = lv === 'hard' ? 3 : 1, cap = lv === 'hard' ? 40 : 18;
  const base = aiEval(g, b), scored = [];
  for (const a of list.slice(0, cap)) {
    let tot = 0, ok = 0;
    for (let k = 0; k < tries; k++) {
      const c = aiClone(g);
      try { act(c, b, a); ok++; tot += aiEval(c, b); } catch (e) { break; }
    }
    if (!ok) continue;
    let sc = tot / ok - base;
    if (a.type === 'magic') sc -= 1.2;            // 마법은 아껴 쓰기 (효과가 확실할 때만)
    if (a.type === 'pass') sc -= 0.5;
    scored.push([sc + (lv === 'normal' ? Math.random() * 3 : Math.random() * 0.4), a]);
  }
  scored.sort((x, y) => y[0] - x[0]);
  // 무료 행동(마법·배치)은 이득일 때만, 아니면 턴 행동으로
  const best = scored.filter(([sc, a]) => !(a.type === 'magic' && sc <= 0));
  return best.map(x => x[1]).concat(list);
}
function botTick(g) {
  try { botTick0(g); } catch (e) { console.error('AI tick', e); g.botTimer = null; }
}
function botTick0(g) {
  if (!g.ai || g.botTimer || g.phase === 'over' || g.phase === 'waiting') return;
  const b = g.players.findIndex(p => p.bot); if (b < 0) return;
  const want = aiChoose(g, b); if (!want.length) return;
  const fast = g.phase === 'draw' || want[0].type === 'reserve' || want[0].type === 'rps';
  g.botTimer = setTimeout(() => {
    g.botTimer = null;
    if (rooms.get(g.code) !== g || g.phase === 'over') return;
    let list = []; try { list = aiChoose(g, b); } catch (e) { console.error('AI choose', e); list = [{ type: 'pass' }]; }
    if (g.phase === 'battle' && g.ai !== 'easy' && list.length > 1) { try { list = aiLook(g, b, list); } catch (e) { console.error('AI look', e); } }
    for (const a of list) {
      try { act(g, b, a); if (process.env.AI_DEBUG) { g.aiStat = g.aiStat || {}; g.aiStat[a.type] = (g.aiStat[a.type] || 0) + 1; if (g.phase === 'over') console.log('AISTAT', g.ai, JSON.stringify(g.aiStat), g.sides.map(x => x.score)); } break; }
      catch (e) { g.fx = []; if (!(e instanceof Error) || !/^[가-힣]/.test(e.message)) { console.error('AI', e); } }
    }
    push(g);
  }, process.env.AI_FAST ? 4 : fast ? 260 + Math.random() * 200 : 750 + Math.random() * 650);
}

function uniqIdx(arr, len, n) {
  if (!Array.isArray(arr)) E('선택이 잘못되었습니다');
  const s = [...new Set(arr.map(x => x | 0))].filter(i => i >= 0 && i < len);
  if (s.length !== Math.min(n, len)) E(`정확히 ${Math.min(n, len)}장을 골라야 합니다`);
  return s;
}
const randomEnemies = (g, side, n) => shuffle(alive(g.sides[side])).slice(0, n);

// 놀람: 다음 행동이 50% 확률로 실패 (한 번 판정하면 풀림)
function frightened(g, u) {
  if (!u.st.fear) return false;
  u.st.fear = 0;
  if (Math.random() < 0.5) { fx(g, { t: 'fail', iid: u.iid }); log(g, `😱 ${nm(u)}이(가) 놀라서 얼어붙었다! (행동 실패)`); return true; }
  log(g, `${nm(u)}이(가) 놀람을 이겨냈다!`); return false;
}
// 🔋 과부하 과열: 다음 내 턴 동안 행동 불가 (내 턴 끝에 1, 다음 내 턴 끝에 0)
function overheat(g, u, negated) {
  u.st.stun = 2; u.st.over = 1; fx(g, { t: 'status', iid: u.iid, s: 'stun' });
  log(g, negated ? `🔋 ${nm(u)}: 능력은 막혔지만 과열! 다음 턴 행동 불가` : `🔋 ${nm(u)} 과열! 다음 턴 행동 불가`);
}
// 충전이 끝난 자폭 몬스터 폭발
function explode(g, p, f) {
  const me = g.sides[p], op = g.sides[1 - p], u = me.field.m[f]; if (!u) return;
  const v = u.chargeV || (u.ability || {}).value || 0, src = { side: p, slot: f }, pierce = !!tv(u, 'pierce');
  u.st.charge = 0;
  fx(g, { t: 'crit', iid: u.iid }); log(g, `💥 ${nm(u)} 대폭발!`);
  for (const i of alive(op)) damage(g, src, { side: 1 - p, slot: i }, v, { pierce });
  { const half = Math.ceil(v / 2); if (half > 0) for (const i of alive(me)) if (i !== f) damage(g, src, { side: p, slot: i }, half, {}); }
  if (me.field.m[f] === u) { u.hp = 0; kill(g, p, f, { noRevive: true }); }
}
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
    case 'selfdestruct':                                          // 💣 바로 안 터지고 한 턴 충전 → 다음 내 턴 시작에 폭발
      u.st.charge = 1; u.chargeV = v;
      fx(g, { t: 'status', iid: u.iid, s: 'charge' });
      log(g, `💣 ${nm(u)}: 폭발 충전 시작! 다음 내 턴 시작에 터집니다 (그 전에 쓰러뜨리면 불발)`);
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
    case 'chain': {
      damage(g, src, ts, v, { pierce });
      let d = v - 1;
      for (const i of alive(op)) { if (i === ti || d <= 0) continue; fx(g, { t: 'dmg', iid: op.field.m[i].iid, v: 0, label: '⚡' }); damage(g, src, { side: 1 - p, slot: i }, d, { pierce }); d--; }
      break;
    }
    case 'lifeswap': {
      u.swapped = true;
      const a1 = u.hp, b1 = t.hp; u.hp = Math.max(1, Math.min(u.maxHp, b1)); t.hp = Math.min(t.maxHp, a1);
      fx(g, { t: 'status', iid: u.iid, s: 'cleanse' }); fx(g, { t: 'dmg', iid: t.iid, v: Math.max(0, b1 - t.hp) });
      log(g, `🔄 ${nm(u)} ↔ ${nm(t)} 체력 교환! (${a1}→${u.hp}, ${b1}→${t.hp})`);
      if (v > 0) { u.shield += v; fx(g, { t: 'shield', iid: u.iid, v }); }
      if (t.hp <= 0) kill(g, 1 - p, ti, { killer: src });
      break;
    }
    case 'hook': t.st.stealth = false; if (t.shield) { fx(g, { t: 'block', iid: t.iid, v: t.shield, label: '벗겨냄!' }); t.shield = 0; } damage(g, src, ts, v, { pierce }); break;
    case 'rally': {
      const slot = me.field.m.findIndex(x => !x), id = me.reserveM.shift();
      const inst = mkInst(id);
      if (inst) { me.field.m[slot] = inst; inst.shield += v; log(g, `📯 ${nm(inst)} 긴급 소집!`); fx(g, { t: 'shield', iid: inst.iid, v }); fireTraps(g, 1 - p, 'on_summon', { src: { side: p, slot } }); }
      break;
    }
    case 'gamble':
      if (Math.random() < 0.5) { log(g, '🪙 앞면! 2배 데미지'); fx(g, { t: 'crit', iid: t.iid }); damage(g, src, ts, v * 2, { pierce }); }
      else { log(g, '🪙 뒷면… 반동!'); damage(g, null, src, v, { status: 'gamble' }); }
      break;
    case 'mirror': u.st.reflect = 1; fx(g, { t: 'status', iid: u.iid, s: 'reflect' }); u.shield += v; fx(g, { t: 'shield', iid: u.iid, v }); log(g, `🪞 ${nm(u)}: 거울 방패!`); break;
    case 'overload':
      for (const i of alive(op)) damage(g, src, { side: 1 - p, slot: i }, v, { pierce });
      if (self()) overheat(g, u);
      break;
    case 'jumpscare': status(g, t, 'fear', 1); damage(g, src, ts, v, { attack: true, pierce }); break;
    case 'kamikaze': fx(g, { t: 'attack', iid: u.iid, tiid: t.iid }); damage(g, src, ts, v, { attack: true, pierce }); if (self()) { u.hp = 0; kill(g, p, f, { noRevive: true }); } break;
    case 'cling': status(g, t, 'cling', v); break;
    case 'last_stand': {
      damage(g, src, ts, v, { attack: true, pierce });
      for (const i of alive(me)) if (i !== f) heal(g, me.field.m[i], ab.value2 || 0);
      if (self()) { u.hp = 0; kill(g, p, f, { noRevive: true }); }
      break;
    }
    case 'sigma': {
      if (u.abOpt === 'b') {
        damage(g, src, ts, Math.max(1, Math.round(v / 4)), { attack: true, pierce });
        const l = alive(me).map(i => me.field.m[i]).sort((x, y) => x.hp - y.hp)[0];
        if (l) heal(g, l, ab.value2 || 0);
        log(g, `${nm(u)}: 시그마의 선택 B (공격 + 회복)`);
      } else {
        log(g, `${nm(u)}: 시그마의 선택 A (일격 후 산화)`);
        damage(g, src, ts, v, { attack: true, pierce });
        if (self()) { u.hp = 0; kill(g, p, f, { noRevive: true }); }
      }
      break;
    }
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
    const idx = me.grave.map((id, i) => (cardOf(id) && (!onlyType || cardOf(id).type === onlyType) ? i : -1)).filter(i => i >= 0);
    if (!idx.length) break;
    const id = me.grave.splice(pick(idx), 1)[0], c = cardOf(id);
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
    case 'chain': {
      damage(g, null, ts, v, { magic: true }); let d = v - 1;
      for (const i of alive(op)) { if (i === ti || d <= 0) continue; damage(g, null, { side: 1 - p, slot: i }, d, { magic: true }); d--; }
      break;
    }
    case 'reflect': if (al) { al.st.reflect = 1; fx(g, { t: 'status', iid: al.iid, s: 'reflect' }); log(g, `🪞 ${nm(al)}: 반사 준비`); if (v > 0) { al.shield += v; fx(g, { t: 'shield', iid: al.iid, v }); } } break;
    case 'bounty': if (t) status(g, t, 'bounty', Math.max(1, v)); break;
    case 'gamble':
      if (Math.random() < 0.5) { log(g, '🪙 앞면! 2배 데미지'); damage(g, null, ts, v * 2, { magic: true }); }
      else { const l = alive(me); log(g, '🪙 뒷면… 반동!'); if (l.length) damage(g, null, { side: p, slot: pick(l) }, v, { magic: true }); }
      break;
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
    case 'heal_lowest': { const l = alive(me).map(i => me.field.m[i]).sort((x, y) => x.hp - y.hp)[0]; if (l) heal(g, l, v); else log(g, '회복할 아군이 없다'); break; }
    case 'draw_both':
      for (let k = 0; k < Math.max(1, v); k++) {
        if (me.deckM.length) { const id = me.deckM.pop(); me.reserveM.push(id); fx(g, { t: 'draw', side: p }); log(g, `몬스터 덱에서 [${cardOf(id) ? cardOf(id).name : '?'}] 뽑음`); }
        if (me.deckG.length) { const id = me.deckG.pop(); me.reserveG.push(id); fx(g, { t: 'draw', side: p }); log(g, `마법 덱에서 [${cardOf(id) ? cardOf(id).name : '?'}] 뽑음`); }
      }
      break;
    case 'empower': status(g, al, 'emp', v); status(g, al, 'tired', 1); break;
    case 'cling': status(g, t, 'cling', v); break;
    case 'swap_in': {
      if (!me.reserveM.length) { log(g, '예비 몬스터가 없어 교체 실패'); break; }
      const k = Math.max(0, Math.min(me.reserveM.length - 1, mc.pick | 0));
      const inId = me.reserveM.splice(k, 1)[0], inst = mkInst(inId); if (!inst) break;
      me.reserveM.push(al.cardId);
      fx(g, { t: 'return', side: p, name: nm(al) });
      me.field.m[ti] = inst; log(g, `🃏 밑장빼기! [${nm(al)}] ↔ [${nm(inst)}]`);
      if (v) { inst.hp = Math.max(1, inst.hp - v); fx(g, { t: 'dmg', iid: inst.iid, v }); }
      break;
    }
    case 'revive_field': {
      const idx = me.grave.map((id, i) => (cardOf(id) && cardOf(id).type === 'monster' ? i : -1)).filter(i => i >= 0);
      if (!idx.length) { log(g, '묘지에 몬스터가 없다…'); break; }
      if (fireTraps(g, 1 - p, 'on_enemy_revive', {}).negate) { log(g, '부활의 의식이 봉쇄되었다!'); break; }
      const id = me.grave.splice(pick(idx), 1)[0];
      const slot = me.field.m.findIndex(x => !x);
      if (slot < 0) { me.reserveM.push(id); fx(g, { t: 'return', side: p, name: cardOf(id).name }); log(g, `[${cardOf(id).name}] 예비로 부활`); break; }
      const inst = mkInst(id); inst.hp = Math.max(1, Math.min(inst.maxHp, v || inst.maxHp));
      me.field.m[slot] = inst; g.pending = g.pending.filter(x => !(x.side === p && x.slot === slot));
      fx(g, { t: 'return', side: p, name: cardOf(id).name }); log(g, `[${cardOf(id).name}] 필드에 부활!`);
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
  if (a.type === 'draw_offer') {
    if (g.phase !== 'battle') E('대전 중에만 할 수 있어요');
    if (g.drawOffer === 1 - p) { log(g, `🤝 ${pn(g, p)} 무승부 수락`); finish(g, -1, '서로 합의'); return; }
    if (g.drawOffer === p) E('이미 무승부를 제안했어요');
    g.drawAsked = g.drawAsked || [0, 0];
    if (g.drawAsked[p] >= 3) E('무승부 제안은 한 판에 3번까지예요');
    g.drawAsked[p]++; g.drawOffer = p; log(g, `🤝 ${pn(g, p)} 님이 무승부를 제안했어요`); return;
  }
  if (a.type === 'draw_decline') { if (g.drawOffer === 1 - p) { g.drawOffer = null; log(g, `${pn(g, p)} 님이 무승부를 거절했어요`); } return; }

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
        g.first = w; g.placeOrder = [1 - w, w]; g.placeIdx = 0; g.phase = 'draw';
        fx(g, { t: 'phase', phase: 'draw' }); log(g, `${pn(g, w)} 가위바위보 승리 → 선공 & 상대 배치를 보고 나중에 배치`);
      }
    }
    return;
  }
  if (g.phase === 'draw') {
    if (a.type !== 'pull') E('레버를 당겨주세요');
    const K = a.kind === 'g' ? 'G' : 'M';
    if (g.mode === 'team') {
      const k = g.actK, D = me['deck' + K], di = D.map(ownK).lastIndexOf(k);
      if (ownIdx(me['drawn' + K], k).length >= RULES.DRAW) E('이 오브는 다 뽑았습니다');
      if (di < 0) E('내 덱이 비었습니다');
      me['drawn' + K].push(D.splice(di, 1)[0]);
    } else {
      if (me['drawn' + K].length >= RULES.DRAW) E('이 레버는 다 당겼습니다');
      if (!me['deck' + K].length) E('덱이 비었습니다');
      me['drawn' + K].push(me['deck' + K].pop());
    }
    fx(g, { t: 'pull', side: p, kind: K === 'M' ? 'm' : 'g' });
    const doneK = (s, k) => ['M', 'G'].every(X => ownIdx(s['drawn' + X], k).length >= RULES.DRAW || !s['deck' + X].some(id => ownK(id) === k));
    const doneSide = g.mode === 'team' ? s => [0, 1].every(k => doneK(s, k))
      : s => (s.drawnM.length >= RULES.DRAW || !s.deckM.length) && (s.drawnG.length >= RULES.DRAW || !s.deckG.length);
    if (g.sides.every(doneSide)) { g.phase = 'place'; fx(g, { t: 'phase', phase: 'place' }); log(g, `카드 배치! ${pn(g, g.placeOrder[0])}부터 배치합니다.`); }
    return;
  }
  if (g.phase === 'place') {
    if (a.type !== 'place') E('카드를 배치해주세요');
    if (g.placeOrder[g.placeIdx] !== p) E('아직 배치 차례가 아닙니다');
    if (g.mode === 'team') {
      const k = g.actK; if (me.placedBy[k]) E('이미 배치했어요 — 팀원을 기다리는 중');
      const om = ownIdx(me.drawnM, k), og = ownIdx(me.drawnG, k);
      const mi = uniqIdx(a.m, om.length, RULES.FIELD_M).map(i => om[i]), gi = uniqIdx(a.g, og.length, RULES.FIELD_G).map(i => og[i]);
      for (let j = 0; j < 3; j++) me.field.m[k * 3 + j] = mi[j] != null ? mkInst(me.drawnM[mi[j]]) : null;
      for (let j = 0; j < 2; j++) me.field.g[k * 2 + j] = gi[j] != null ? mkInst(me.drawnG[gi[j]]) : null;
      me.reserveM.push(...om.filter(i => !mi.includes(i)).map(i => me.drawnM[i]));
      me.reserveG.push(...og.filter(i => !gi.includes(i)).map(i => me.drawnG[i]));
      me.drawnM = me.drawnM.filter(id => ownK(id) !== k); me.drawnG = me.drawnG.filter(id => ownK(id) !== k);
      me.placedBy[k] = true; fx(g, { t: 'placed', side: p }); log(g, `${g.actName} 배치 완료`);
      if (!me.placedBy.every(Boolean)) return;
      me.placed = true; g.placeIdx++;
      if (g.placeIdx >= 2) { g.phase = 'battle'; g.turn = g.first; fx(g, { t: 'phase', phase: 'battle' }); log(g, '⚔ 배틀 시작!'); startTurn(g); }
      return;
    }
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
    if (g.mode === 'team' && g.actK != null && slotK('m', pd.slot) !== g.actK) E('팀원이 쓰러진 자리에 낼 몬스터를 고르는 중이에요');
    if (a.type !== 'replace') E('쓰러진 자리에 낼 예비 몬스터를 먼저 고르세요');
    const i = a.idx | 0, id = me.reserveM[i];
    if (id == null) E('잘못된 카드');
    me.reserveM.splice(i, 1);
    const inst = mkInst(id);
    if (inst) { me.field.m[pd.slot] = inst; log(g, `${pn(g, p)}: ${nm(inst)} 등장`); }
    g.pending.shift();
    if (inst) fireTraps(g, 1 - p, 'on_summon', { src: { side: p, slot: pd.slot } });
    post(g); return;
  }
  if (g.turn !== p) E('상대의 턴입니다');
  if (g.mode === 'team' && g.actK != null) {                     // 팀전: 내 자리 카드만 조종
    if ((a.type === 'attack' || a.type === 'ability') && slotK('m', a.from | 0) !== g.actK) E('팀원의 몬스터는 조종할 수 없어요');
    if (a.type === 'magic' && slotK('g', a.slot | 0) !== g.actK) E('팀원의 마법 카드는 쓸 수 없어요');
  }

  switch (a.type) {
    case 'reserve': {
      const k = a.kind === 'g' ? 'g' : 'm', arr = k === 'm' ? me.reserveM : me.reserveG;
      const i = a.idx | 0, id = arr[i];
      if (id == null) E('잘못된 카드');
      const slot = me.field[k].findIndex((x, i) => !x && (g.mode !== 'team' || g.actK == null || slotK(k, i) === g.actK)); if (slot < 0) E('빈 자리가 없습니다');
      arr.splice(i, 1);
      const inst = mkInst(id); if (inst) { me.field[k][slot] = inst; log(g, `${pn(g, p)}: ${nm(inst)} 필드에 ${inst.trap ? '세트' : '배치'}`); }
      if (inst && k === 'm') fireTraps(g, 1 - p, 'on_summon', { src: { side: p, slot } });
      post(g); return;
    }
    case 'magic': {
      if (g.magicUsed >= magicLimit(g)) E('이번 턴에는 마법 카드를 더 쓸 수 없습니다');
      const sl = a.slot | 0, mc = me.field.g[sl];
      if (!mc) E('마법 카드가 없습니다');
      if (mc.trap) E('함정 카드는 조건이 맞으면 자동으로 발동됩니다');
      const def = META.magics[mc.effect.kind], ti = a.target | 0;
      if (def.target === 'enemy' && !op.field.m[ti]) E('적 몬스터를 골라주세요');
      if (def.target === 'ally' && !me.field.m[ti]) E('아군 몬스터를 골라주세요');
      fx(g, { t: 'magic', iid: mc.iid, name: nm(mc), cardId: mc.cardId, side: p }); log(g, `${pn(g, p)}: 마법 [${nm(mc)}] 사용`);
      if (def && def.pick && !me.reserveM.length) E('예비 몬스터가 없습니다');
      mc.pick = a.pick | 0;
      me.field.g[sl] = null; g.magicUsed++;
      const tr = fireTraps(g, 1 - p, 'on_magic', {});
      if (!tr.negate && g.phase === 'battle') useMagic(g, p, mc, ti);
      me.grave.push(mc.cardId);
      post(g); return;
    }
    case 'attack': {
      const f = a.from | 0, t = a.target | 0, u = me.field.m[f], tg = op.field.m[t];
      if (!u) E('공격할 몬스터를 골라주세요');
      if (u.st.stun > 0) E(u.st.over ? '과열 상태라 이번 턴엔 행동할 수 없습니다' : '빙결 상태라 행동할 수 없습니다');
      if (u.st.tired > 0) E('이번 턴엔 행동할 수 없습니다 (교장의 명령)');
      if (!tg) E('공격할 대상이 없습니다');
      if (!targetable(g, 1 - p).includes(t)) E(tg.st.stealth ? '은신 중인 몬스터는 노릴 수 없습니다' : '도발 중인 몬스터를 먼저 공격해야 합니다');
      log(g, `${pn(g, p)}: ${nm(u)} → ${nm(tg)} 공격`);
      if (frightened(g, u)) { done(g); return; }
      const tr = fireTraps(g, 1 - p, 'on_attacked', { src: { side: p, slot: f }, ally: { side: 1 - p, slot: t } });
      if (tr.negate || g.phase !== 'battle') { if (me.field.m[f] === u) u.st.stealth = false; done(g); return; }
      const times = tv(u, 'double') ? 2 : 1;
      for (let k = 0; k < times; k++) {
        if (me.field.m[f] !== u || op.field.m[t] !== tg) break;
        fx(g, { t: 'attack', iid: u.iid, tiid: tg.iid });
        damage(g, { side: p, slot: f }, { side: 1 - p, slot: t }, effAtk(g, p, u), { attack: true, pierce: !!tv(u, 'pierce') });
        const sp = tv(u, 'splash');
        if (sp && me.field.m[f] === u) for (const i of alive(op)) if (i !== t) damage(g, { side: p, slot: f }, { side: 1 - p, slot: i }, sp, {});
        const ab = tv(u, 'adjblast');
        if (ab && me.field.m[f] === u) for (const j of [t - 1, t + 1]) if (j >= 0 && j < 3 && op.field.m[j]) { fx(g, { t: 'dmg', iid: op.field.m[j].iid, v: 0, label: '폭발!' }); damage(g, { side: p, slot: f }, { side: 1 - p, slot: j }, ab, {}); }
      }
      if (me.field.m[f] === u) u.st.stealth = false;
      done(g); return;
    }
    case 'ability': {
      const f = a.from | 0, u = me.field.m[f];
      if (!u || !u.ability) E('특수능력이 없습니다');
      if (u.st.stun > 0) E(u.st.over ? '과열 상태라 이번 턴엔 행동할 수 없습니다' : '빙결 상태라 행동할 수 없습니다');
      if (u.st.silence > 0) E('특수능력이 봉인되었습니다');
      if (u.st.tired > 0) E('이번 턴엔 행동할 수 없습니다 (교장의 명령)');
      if (u.ability.uses && (u.used || 0) >= u.ability.uses) E(`이 능력은 한 판에 ${u.ability.uses}번까지만 쓸 수 있어요`);
      const def = META.abilities[u.ability.kind], ti = a.target | 0;
      if (def.target === 'enemy') {
        if (!op.field.m[ti]) E('적 몬스터를 골라주세요');
        if (!targetable(g, 1 - p, !!u.ability.free).includes(ti)) E('그 몬스터는 지금 지정할 수 없습니다 (은신/도발)');
      }
      if (u.ability.kind === 'rally' && (!me.reserveM.length || !me.field.m.some(x => !x))) E('빈 자리와 예비 몬스터가 있어야 긴급 소집할 수 있어요');
      if (u.ability.kind === 'lifeswap' && u.swapped) E('생명 교환은 한 판에 1번만 쓸 수 있어요');
      u.used = (u.used || 0) + 1; u.abOpt = a.opt === 'b' ? 'b' : 'a';
      if (frightened(g, u)) { done(g); return; }
      if (def.target === 'ally' && !me.field.m[ti]) E('아군 몬스터를 골라주세요');
      fx(g, { t: 'ability', iid: u.iid, name: u.ability.name, cardId: u.cardId });
      log(g, `${pn(g, p)}: ${nm(u)}의 특수능력 [${u.ability.name}]`);
      const tr = fireTraps(g, 1 - p, 'on_ability', { src: { side: p, slot: f }, ally: def.target === 'enemy' ? { side: 1 - p, slot: ti } : null });
      if (!tr.negate && g.phase === 'battle' && me.field.m[f] === u) useAbility(g, p, f, ti);
      else if (tr.negate && u.ability.kind === 'overload' && me.field.m[f] === u) overheat(g, u, true);   // 막혀도 힘을 끌어올린 대가(과열)는 받음
      done(g); return;
    }
    case 'pass': log(g, `${pn(g, p)} 턴 넘김`); endTurn(g); return;
    default: E('알 수 없는 행동');
  }
}

function view(g, me, pi = me) {
  const vr = () => '';
  const myK = g.mode === 'team' ? teamOf(g, me).findIndex(([, i]) => i === pi) : -1;
  const hand = (arr) => (myK < 0 ? arr : arr.filter(id => ownK(id) === myK)).map(bare);
  const mon = (m, side) => (m ? { iid: m.iid, cardId: bare(m.cardId), variant: vr(side, m.cardId), hp: m.hp, maxHp: m.maxHp, atk: m.atk, effAtk: effAtk(g, side, m), shield: m.shield,
    revived: m.revived, endured: m.endured, traits: m.traits, ability: m.ability, st: m.st, used: m.used || 0, half: !!m.half } : null);
  const mag = (m, side) => (!m ? null : m.trap
    ? (side === me ? { iid: m.iid, cardId: bare(m.cardId), variant: vr(side, m.cardId), trap: true, trigger: m.trigger, effect: m.effect } : { iid: m.iid, hidden: true })
    : { iid: m.iid, cardId: bare(m.cardId), variant: vr(side, m.cardId), effect: m.effect });
  return {
    code: g.code, phase: g.phase, me, first: g.first, turnNo: g.turnNo, mode: g.mode || 'duel',
    winScore: winScore(g), myK,
    teamNames: g.mode === 'team' ? [0, 1].map(sd => teamOf(g, sd).map(([pl]) => pl.name)) : null,
    ctlK: g.mode === 'team' && g.phase === 'battle' ? [0, 1].map(sd => { const c = ctlOf(g, sd); return teamOf(g, sd).findIndex(([, i]) => i === c); }) : null,
    // 2:2: 팀원이 조종하는 턴이면 내 화면에선 '대기' (조작 불가)
    turn: teamWait(g, me, pi) ? 1 - me : g.turn, teamWait: teamWait(g, me, pi) ? g.players[ctlOf(g, me)].name : '',
    ctlName: g.mode === 'team' && g.phase === 'battle' && ctlOf(g, g.turn) >= 0 ? g.players[ctlOf(g, g.turn)].name : '',
    backs: [0, 1].map(sd => backOfSide(g, sd)),
    tables: [0, 1].map(sd => backOfSide(g, sd, 'table')),
    magicUsed: g.magicUsed, magicLeft: g.phase === 'battle' ? Math.max(0, magicLimit(g) - g.magicUsed) : 0,
    winner: g.winner, overReason: g.overReason,
    rewards: g.rewards ? (g.mode === 'team' ? [0, 1].map(sd => sd === me ? g.rewards[pi] : (teamOf(g, sd)[0] ? g.rewards[teamOf(g, sd)[0][1]] : 0)) : g.rewards) : null,
    rewardDetail: g.rewardDetail ? g.rewardDetail[pi] : null,
    pending: g.pending[0] || null, placer: g.phase === 'place' ? g.placeOrder[g.placeIdx] : -1,
    rpsMine: !!g.rps[me], rpsOpp: !!g.rps[1 - me], rpsLast: g.rpsLast,
    players: g.mode === 'team' && g.phase !== 'waiting'
      ? [0, 1].map(sd => ({ name: teamName(g, sd), connected: teamOf(g, sd).some(([pl]) => pl.connected), title: '' }))
      : g.players.map(p => ({ name: p.name, connected: p.connected, title: (db.users[p.uid] || {}).title || '', team: p.team })),
    members: g.mode === 'team' ? g.players.map((p, i) => ({ name: p.name, team: p.team, connected: p.connected, me: i === pi })) : null,
    maxPlayers: g.mode === 'team' ? 4 : 2,
    ai: g.ai || '', aiToday: g.ai && g.players[me] && db.users[g.players[me].uid] ? aiToday(db.users[g.players[me].uid]).coins : 0, aiCap: RULES.AI_DAILY_CAP,
    tourney: g.tourney ? ((db.tourneys || {})[g.tourney.tid] || {}).name || '' : '',
    draw: !!g.draw, drawOffer: g.drawOffer == null ? -1 : g.drawOffer, turnLimit: turnLimit(g),
    sides: g.sides.map((s, i) => ({
      score: s.score, deckM: s.deckM.length, deckG: s.deckG.length, placed: i === me && myK >= 0 ? s.placedBy[myK] : s.placed,
      placedBy: s.placedBy || null,
      field: { m: s.field.m.map(m => mon(m, i)), g: s.field.g.map(m => mag(m, i)) },
      targetable: g.phase === 'battle' ? targetable(g, i) : [],
      targetableFree: g.phase === 'battle' ? targetable(g, i, true) : [],
      grave: s.grave.map(bare),
      reserveM: i === me ? hand(s.reserveM) : s.reserveM.length, reserveG: i === me ? hand(s.reserveG) : s.reserveG.length,
      drawnM: i === me ? hand(s.drawnM) : s.drawnM.length, drawnG: i === me ? hand(s.drawnG) : s.drawnG.length,
      mate: i === me && myK >= 0 ? { reserveM: s.reserveM.filter(id => ownK(id) === 1 - myK).length, reserveG: s.reserveG.filter(id => ownK(id) === 1 - myK).length,
        drawnM: s.drawnM.filter(id => ownK(id) === 1 - myK).length, drawnG: s.drawnG.filter(id => ownK(id) === 1 - myK).length } : null,
    })),
    log: g.log.slice(-70),
  };
}
let quickQ = [];
function unspectate(socket) { const g = socket.data.spec && rooms.get(socket.data.spec); if (g && g.specs) g.specs.delete(socket.id); socket.data.spec = null; }
// 관전자 화면: 어느 쪽 손패·함정도 안 보임
function specView(g) {
  const v = view(g, -1, -1);
  return { ...v, me: 0, spectator: true, specCount: g.specs ? g.specs.size : 0,
    players: g.mode === 'team' && g.phase !== 'waiting' ? v.players : g.players.map(p => ({ name: p.name, connected: p.connected, title: (db.users[p.uid] || {}).title || '' })),
    turn: g.turn, teamWait: '', rewards: null, rewardDetail: null };
}
app.get('/api/live', auth, (req, res) => res.json({ games: [...rooms.values()].filter(g => g.phase !== 'waiting' && g.phase !== 'over' && g.players.length >= 2).map(g => ({
  code: g.code, mode: g.mode || 'duel', ai: g.ai || '', phase: g.phase, turnNo: g.turnNo || 0,
  names: g.mode === 'team' ? [0, 1].map(sd => teamName(g, sd)) : g.players.map(p => p.name),
  scores: (g.sides || []).map(s => s.score), specs: g.specs ? g.specs.size : 0, tourney: g.tourney ? ((db.tourneys || {})[g.tourney.tid] || {}).name || '' : '', quick: !!g.quick,
})).sort((a, b) => (b.tourney ? 1 : 0) - (a.tourney ? 1 : 0) || b.specs - a.specs) }));
function teamWait(g, side, pi) { return g.mode === 'team' && g.phase === 'battle' && !g.pending.length && g.turn === side && ctlOf(g, side) !== pi; }
function backOfSide(g, side, kind = 'back') {
  const pl = g.mode === 'team' ? (teamOf(g, side)[0] || [])[0] : g.players[side];
  return pl && !pl.bot && db.users[pl.uid] ? cosOf(db.users[pl.uid])[kind] : kind === 'back' ? 'back_classic' : 'table_emerald';
}
const sideOf = (g, pi) => (g.mode === 'team' ? g.players[pi].team : pi);
function push(g) {
  const list = g.fx; g.fx = [];
  g.players.forEach((pl, i) => { const s = pl.sid && io.sockets.sockets.get(pl.sid); if (s) s.emit('game:state', view(g, sideOf(g, i), i), list); });
  if (g.specs && g.specs.size) { const sv = specView(g); for (const sid of g.specs) { const sk = io.sockets.sockets.get(sid); if (sk) sk.emit('game:state', sv, list); else g.specs.delete(sid); } }
  if (g.ai) botTick(g);
}
function notify(uid, msg) {
  try { for (const [, sk] of io.sockets.sockets) if (sk.data.uid === uid) sk.emit('notify', msg); } catch (e) {}
}
function leaveRoom(uid, socket) {
  const code = userRoom.get(uid); if (!code) return;
  userRoom.delete(uid); if (socket) socket.leave(code);
  const g = rooms.get(code); if (!g) return;
  const p = g.players.findIndex(x => x.uid === uid); if (p < 0) return;
  if (g.phase === 'waiting') { g.players.splice(p, 1); if (!g.players.length && !g.tourney) rooms.delete(code); else push(g); }
  else if (g.phase !== 'over' && g.mode === 'team') {
    const side = g.players[p].team; g.players[p].connected = false; log(g, `${g.players[p].name} 님이 나갔습니다`);
    if (!teamOf(g, side).some(([pl]) => pl.connected)) finish(g, 1 - side, '상대 팀이 나감');
    push(g);
  }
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
  socket.on('room:create', (data, cb) => {
    cb = reply(cb);
    const u = db.users[uid];
    if (!deckReady(u)) return cb({ error: `덱에 몬스터·마법 카드가 각각 ${RULES.DECK_MIN}장 이상 필요합니다` });
    leaveRoom(uid, socket);
    const code = newCode(), g = newGame(code);
    if (data && data.mode === 'team') g.mode = 'team';
    g.players.push({ uid, name: u.name, sid: socket.id, connected: true, team: g.mode === 'team' ? 0 : undefined });
    rooms.set(code, g); userRoom.set(uid, code); socket.join(code);
    cb({ ok: true, code }); push(g);
  });
  socket.on('room:ai', (data, cb) => {
    cb = reply(cb);
    const u = db.users[uid], lv = ['easy', 'normal', 'hard'].includes(data && data.level) ? data.level : 'normal';
    if (!deckReady(u)) return cb({ error: `덱에 몬스터·마법 카드가 각각 ${RULES.DECK_MIN}장 이상 필요합니다` });
    leaveRoom(uid, socket);
    const code = newCode(), g = newGame(code); g.ai = lv;
    g.players.push({ uid, name: u.name, sid: socket.id, connected: true });
    g.players.push({ uid: 'bot:' + code, name: `🤖 AI (${RULES.AI[lv].label})`, bot: true, connected: true, deck: aiDeck(process.env.AI_DECK || lv) });
    rooms.set(code, g); userRoom.set(uid, code); socket.join(code);
    cb({ ok: true, code }); startGame(g); push(g);
  });
  socket.on('room:join', (data, cb) => {
    cb = reply(cb);
    const u = db.users[uid], code = String((data && data.code) || '').toUpperCase().trim(), g = rooms.get(code);
    if (!g) return cb({ error: '없는 방 코드입니다' });
    if (g.players.some(x => x.uid === uid)) return cb({ ok: true, code });
    if (g.ai) return cb({ error: 'AI 대전 방에는 들어갈 수 없어요' });
    if (g.allowed && !g.allowed.includes(uid)) return cb({ error: '토너먼트 대진 선수만 들어올 수 있는 방입니다' });
    const MAX = g.mode === 'team' ? 4 : 2;
    if (g.phase !== 'waiting' || g.players.length >= MAX) return cb({ error: '이미 꽉 찬 방입니다' });
    if (!deckReady(u)) return cb({ error: `덱에 몬스터·마법 카드가 각각 ${RULES.DECK_MIN}장 이상 필요합니다` });
    leaveRoom(uid, socket);
    // 2:2: 인원이 적은 팀으로 (같으면 🔴)
    const team = g.mode === 'team' ? (g.players.filter(x => x.team === 0).length <= g.players.filter(x => x.team === 1).length ? 0 : 1) : undefined;
    g.players.push({ uid, name: u.name, sid: socket.id, connected: true, team });
    userRoom.set(uid, code); socket.join(code);
    cb({ ok: true, code });
    if (g.players.length === MAX) startGame(g);
    push(g);
  });
  socket.on('room:leave', (_, cb) => { unspectate(socket); leaveRoom(uid, socket); reply(cb)({ ok: true }); });
  // 2:2 대기실에서 팀 바꾸기
  socket.on('room:team', (_, cb) => {
    cb = reply(cb);
    const g = rooms.get(userRoom.get(uid)); if (!g || g.mode !== 'team' || g.phase !== 'waiting') return cb({ error: '팀을 바꿀 수 없어요' });
    const pl = g.players.find(x => x.uid === uid), to = 1 - pl.team;
    if (g.players.filter(x => x.team === to).length >= 2) return cb({ error: '그 팀은 꽉 찼어요' });
    pl.team = to; cb({ ok: true }); push(g);
  });
  // 😀 이모트 · 도발 대사
  socket.on('game:emote', (data, cb) => {
    cb = reply(cb);
    const g = rooms.get(userRoom.get(uid)), u = db.users[uid], d = cosDef(String((data && data.id) || ''));
    if (!g || !d || !['emote', 'taunt'].includes(d.kind)) return cb({ error: '보낼 수 없어요' });
    if (!cosOwned(u, d.id)) return cb({ error: '아직 없는 이모트예요' });
    const now = Date.now(); if (now - (socket.data.emoAt || 0) < 2500) return cb({ error: '조금 있다가 보내 주세요' });
    socket.data.emoAt = now;
    const pi = g.players.findIndex(x => x.uid === uid), side = sideOf(g, pi);
    g.players.forEach(pl => { const sk = pl.sid && io.sockets.sockets.get(pl.sid); if (sk) sk.emit('game:emote', { side, name: u.name, id: d.id }); });
    for (const sid of g.specs || []) { const sk = io.sockets.sockets.get(sid); if (sk) sk.emit('game:emote', { side, name: u.name, id: d.id }); }
    cb({ ok: true });
  });
  socket.on('game:act', (a, cb) => {
    cb = reply(cb);
    const g = rooms.get(userRoom.get(uid));
    if (!g) return cb({ error: '참가 중인 게임이 없습니다' });
    const pi = g.players.findIndex(x => x.uid === uid);
    let p = pi;
    if (process.env.ACT_DEBUG) console.log('ACT', g.code, g.phase, JSON.stringify(a));
    if (g.mode === 'team') {
      p = g.players[pi].team;
      const free = a && (a.type === 'surrender' || a.type === 'draw_offer' || a.type === 'draw_decline' || a.type === 'replace');
      if (!free && teamWait(g, p, pi)) return cb({ error: `지금은 팀원 ${g.players[ctlOf(g, p)].name} 님이 조종하는 차례예요` });
      // 내 손패 번호 → 실제 번호 (화면에는 내 카드만 보이므로)
      const k = teamOf(g, p).findIndex(([, i]) => i === pi), S = g.sides && g.sides[p];
      const map = (arr, i) => { const o = ownIdx(arr, k); return o[i | 0] ?? -1; };
      if (a && S) {
        if (a.type === 'reserve') a.idx = map(a.kind === 'g' ? S.reserveG : S.reserveM, a.idx);
        if (a.type === 'replace') a.idx = map(S.reserveM, a.idx);
        if (a.type === 'magic' && a.pick != null) a.pick = map(S.reserveM, a.pick);
      }
      g.actK = k; g.actSide = p; g.actName = g.players[pi].name;
    }
    try { act(g, p, a); cb({ ok: true }); }
    catch (e) { g.actK = g.actName = null; cb({ error: e.message || String(e) }); if (!(e instanceof Error) || !/^[가-힣]/.test(e.message)) console.error(e); g.fx = []; return; }
    g.actK = g.actName = null;
    push(g);
  });
  // ⚡ 빠른 결투: 대기열에서 다른 사람과 바로 1:1 매칭
  socket.on('quick:join', (_, cb) => {
    cb = reply(cb);
    const u = db.users[uid];
    if (!deckReady(u)) return cb({ error: `덱에 몬스터·마법 카드가 각각 ${RULES.DECK_MIN}장 이상 필요합니다` });
    leaveRoom(uid, socket);
    quickQ = quickQ.filter(q => q.uid !== uid && io.sockets.sockets.get(q.sid));
    const other = quickQ.shift();
    if (!other) { quickQ.push({ uid, sid: socket.id, at: Date.now() }); return cb({ ok: true, waiting: true, queue: quickQ.length }); }
    const os = io.sockets.sockets.get(other.sid), ou = db.users[other.uid];
    const code = newCode(), g = newGame(code); g.quick = true;
    g.players.push({ uid: other.uid, name: ou.name, sid: other.sid, connected: true });
    g.players.push({ uid, name: u.name, sid: socket.id, connected: true });
    rooms.set(code, g); userRoom.set(other.uid, code); userRoom.set(uid, code); os.join(code); socket.join(code);
    os.emit('quick:found', { code, op: u.name }); cb({ ok: true, found: true, op: ou.name, code });
    log(g, `⚡ 빠른 결투 매칭! ${ou.name} vs ${u.name}`);
    startGame(g); push(g);
  });
  // 👀 관전
  socket.on('room:spectate', (data, cb) => {
    cb = reply(cb);
    const code = String((data && data.code) || '').toUpperCase(), g = rooms.get(code);
    if (!g || g.phase === 'waiting') return cb({ error: '아직 시작하지 않았거나 없는 경기예요' });
    if (g.players.some(p => p.uid === uid)) return cb({ error: '내가 뛰는 경기는 관전할 수 없어요' });
    unspectate(socket); leaveRoom(uid, socket);
    g.specs = g.specs || new Set(); g.specs.add(socket.id); socket.data.spec = code;
    cb({ ok: true }); socket.emit('game:state', specView(g), []);
  });
  socket.on('room:unspectate', (_, cb) => { unspectate(socket); reply(cb)({ ok: true }); });
  socket.on('quick:leave', (_, cb) => { quickQ = quickQ.filter(q => q.uid !== uid); reply(cb)({ ok: true }); });
  socket.on('quick:count', (_, cb) => reply(cb)({ queue: quickQ.filter(q => io.sockets.sockets.get(q.sid)).length }));
  socket.on('disconnect', () => {
    quickQ = quickQ.filter(q => q.sid !== socket.id); unspectate(socket);
    const code = userRoom.get(uid), g = code && rooms.get(code); if (!g) return;
    const p = g.players.findIndex(x => x.uid === uid);
    if (p < 0 || g.players[p].sid !== socket.id) return;
    g.players[p].connected = false;
    if (g.phase === 'waiting') { leaveRoom(uid, null); return; }
    if (g.phase !== 'over' && g.mode === 'team') {
      const side = g.players[p].team;
      log(g, `${g.players[p].name} 연결 끊김 — 팀원이 대신 조종합니다`);
      g.players[p].dcTimer = setTimeout(() => { if (g.phase !== 'over' && !teamOf(g, side).some(([pl]) => pl.connected)) { finish(g, 1 - side, '상대 팀 연결 끊김'); push(g); } }, RULES.RECONNECT_SEC * 1000);
      push(g);
    } else if (g.phase !== 'over') {
      log(g, `${pn(g, p)} 연결 끊김 (${RULES.RECONNECT_SEC}초 안에 돌아오지 않으면 패배)`);
      g.players[p].dcTimer = setTimeout(() => { if (!g.players[p].connected && g.phase !== 'over') { finish(g, 1 - p, '상대 연결 끊김'); push(g); } }, RULES.RECONNECT_SEC * 1000);
      push(g);
    }
  });
});

// 예상 못한 오류 하나로 서버 전체가 꺼져 진행 중인 판이 다 사라지는 일을 막음
process.on('uncaughtException', e => console.error('uncaught', e));
process.on('unhandledRejection', e => console.error('unhandled', e));
async function shutdown() { try { clearTimeout(saveTimer); if (db) await storage.saveDb(db); await storage.close(); } catch (e) {} process.exit(0); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

async function start() {
  await storage.init();
  db = await storage.loadDb();
  if (!db) { seed(); await storage.saveDb(db); console.log('새 DB 생성 (기본 카드 시드)'); }
  db.users = db.users || {}; db.cards = db.cards || {}; db.packs = db.packs || {}; db.starter = db.starter || [];
  if (!db.trapsSeeded) { const n = addSeedTraps(); await storage.saveDb(db); console.log(`함정 카드 ${n}종 추가`); }
  if (!db.mysticSeeded) { const n = addMysticSet(); await storage.saveDb(db); console.log(`✨ 신비의 확장 ${n}종 추가`); }
  if (!db.youjaSeeded || db.youjaSeeded !== 2) { const n = addYoujaSet(); db.youjaSeeded = 2; await storage.saveDb(db); console.log(`🍋 유자왕 오리지널 ${n}종 추가`); }
  db.market = db.market || []; db.trades = db.trades || []; db.tourneys = db.tourneys || {};
  for (const c of Object.values(db.cards)) { c.variants = c.variants || []; if (c.serials == null) c.serials = 0; }
  let mig = 0; for (const u of Object.values(db.users)) { const before = (u.prints || []).length; ensurePrints(u); mig += u.prints.length - before; }
  if (mig) { await storage.saveDb(db); console.log(`기존 카드 ${mig}장에 시리얼 번호 부여`); }
  // 진행 중이던 토너먼트 경기방 다시 열기 (서버 재시작 대비)
  for (const t of Object.values(db.tourneys)) if (t.status === 'running') {
    const round = t.rounds[t.rounds.length - 1];
    round.forEach((m, i) => { if (!m.w && m.code && m.a && m.b && !rooms.has(m.code)) { const g = newGame(m.code); g.tourney = { tid: t.id, r: t.rounds.length - 1, i }; g.allowed = [m.a.uid, m.b.uid]; rooms.set(m.code, g); } });
  }
  rebuildTokens();
  console.log(`카드 ${Object.keys(db.cards).length}종 · 유저 ${Object.keys(db.users).length}명 · 카드팩 ${Object.keys(db.packs).length}개 불러옴`);
  server.listen(PORT, () => console.log(`HAPPY CARD ${APP_VERSION} 서버 실행: http://localhost:${PORT}  (운영자 비번: ${process.env.ADMIN_PASSWORD ? '환경변수' : '기본값 admin1234'})`));
}
if (require.main === module) start().catch(e => { console.error('시작 실패', e); process.exit(1); });
module.exports = { start, storage };
