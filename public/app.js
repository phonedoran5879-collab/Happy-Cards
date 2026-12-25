import { state as CS, cardEl, describe, statusList, PATTERN_NAMES, PALETTE_NAMES, AREA_NAMES, RARITY_COLOR, renderCard, canvasUrl, prewarm, serialText, serialTags, FRAME_NAMES, FX_NAMES, ENGRAVE_NAMES, drawBack } from './cards.js';
import { openDraw } from './draw.js';
import * as B from './scene.js';
import { sfx, muted, setMuted } from './sound.js';
import * as BGM from './bgm.js';
import { openFit } from './fitart.js';
// 특별 일러스트는 '카드ID~특별ID' 로 된 별개의 카드 — 어디서든 조회되게
const VCACHE = new Map();
{
  const rawGet = Map.prototype.get.bind(CS.CARDS);
  CS.CARDS.get = id => {
    const c = rawGet(id); if (c || typeof id !== 'string' || !id.includes('~')) return c;
    let v = VCACHE.get(id);
    if (!v) { const [b, vid] = id.split('~'), base = rawGet(b); if (!base) return undefined; v = B.applyVariant(base, vid); VCACHE.set(id, v); }
    return v;
  };
  CS.CARDS.has = id => !!CS.CARDS.get(id);
}
const keyOf = pr => (pr.v ? `${pr.c}~${pr.v}` : pr.c);

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
function toast(msg, err) {
  const t = h('div', { class: 'toast' + (err ? ' err' : '') }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('out'), 2300); setTimeout(() => t.remove(), 2800);
}

let token = localStorage.getItem('ca_token');
let adminToken = sessionStorage.getItem('ca_admin');
let ME = null, socket = null, view = null, myIdx = 0, cur = '', PACKS = [];
let chain = Promise.resolve();

async function api(path, { body, method } = {}) {
  const r = await fetch(path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', 'x-token': token || '', 'x-admin': adminToken || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || '서버 오류'); e.status = r.status; throw e; }
  return j;
}
async function loadCards() {
  const r = await api('/api/cards');
  CS.CARDS.clear(); VCACHE.clear(); r.cards.forEach(c => CS.CARDS.set(c.id, c));
}
async function refreshMe() { ME = (await api('/api/me')).user; updateTop(); }
function updateTop() {
  if (!ME) return;
  $('#btn-glink').classList.toggle('hidden', !!ME.google || !GCFG.googleClientId);
  $('#tb-name').textContent = ME.name;
  $('#tb-rec').textContent = `${ME.wins}승 ${ME.losses}패`;
  $('#tb-coins').textContent = `💰 ${ME.coins}`;
  if (cur !== 'game' && ME.cos) { try { B.setSkins(ME.cos); } catch (e) {} }
  $('#tb-tix').textContent = `🎫 ${ME.tickets || 0}`;
  $$('.mk-coins').forEach(x => x.textContent = `💰 ${ME.coins}`);
  if (ME.title) { $('#tb-name').innerHTML = ''; $('#tb-name').append(h('span', { class: 'ttl' }, ME.title), ME.name); }
  const st = ME.stats || {}, claimable = (CS.META && CS.META.achievements || []).some(a => !(ME.claimed || []).includes(a.id) && (st[a.stat] || 0) >= a.goal);
  $('#ach-dot').classList.toggle('hidden', !((ME.daily && ME.daily.canClaim) || claimable));
  const sc = $('#sh-coins'); if (sc) sc.textContent = `💰 ${ME.coins}`;
}
function show(name) {
  cur = name;
  document.body.classList.toggle('hud-on', name === 'game');
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 'scr-' + name));
  B.setMode(name === 'game' ? 'game' : 'menu');
  if (name !== 'login') BGM.play(name === 'game' ? 'battle' : 'menu');
  if (name !== 'game') { BGM.setOpen(true); BGM.setIntensity(1); }
}
const muteIcon = () => { $('#btn-mute').textContent = muted ? '🔇' : '🔊'; $('#b-mute2').textContent = muted ? '🔇' : '🔊'; };

/* ================= 부팅 ================= */
function makeSparkles() {
  const box = h('div', { id: 'sparkles' });
  for (let i = 0; i < 46; i++) {
    const s = 2 + Math.random() * 5;
    box.append(h('i', { style: `left:${Math.random() * 100}%;--s:${s}px;--d:${9 + Math.random() * 12}s;--dl:${-Math.random() * 20}s;--dx:${(Math.random() - 0.5) * 120}px` }));
  }
  document.body.insertBefore(box, document.getElementById('ui'));
}
// 화면 위 입자 폭발 (팩 개봉 · 레어 카드)
function confetti(x, y, colors, n = 60, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, d = (120 + Math.random() * 380) * power;
    const p = h('i', { class: 'burst-p' + (Math.random() < 0.4 ? ' sq' : ''), style: `left:${x}px;top:${y}px;--s:${3 + Math.random() * 7}px;--c:${colors[i % colors.length]};--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d + 120 * power}px;--r:${Math.random() * 720}deg;--d:${0.8 + Math.random() * 0.9}s` });
    document.body.append(p); setTimeout(() => p.remove(), 1900);
  }
}
async function boot() {
  makeSparkles(); initGoogle();
  fetch('/api/version').then(r => r.json()).then(j => { $('#ver').textContent = '버전 ' + j.version; }).catch(() => {});
  B.init($('#gl'));
  B.onPick(onBoardPick); B.onContext(h => openViewerByHit(h)); B.onHover(onHoverCard);
  muteIcon(); qIcon();
  try { CS.META = await api('/api/meta'); await loadCards(); } catch (e) { toast('서버 연결 실패: ' + e.message, true); }
  B.demo();
  setTimeout(() => $('#loading').classList.add('gone'), 300); setTimeout(() => $('#loading').remove(), 1200);
  if (token) {
    try { await refreshMe(); connect(); show('menu'); return; } catch (e) { token = null; localStorage.removeItem('ca_token'); }
  }
  show('login');
}

/* ================= 로그인 ================= */
async function doAuth(reg) {
  const name = $('#li-name').value.trim(), password = $('#li-pass').value;
  try {
    const r = await api(reg ? '/api/register' : '/api/login', { body: { name, password } });
    token = r.token; localStorage.setItem('ca_token', token); ME = r.user; updateTop();
    connect(); show('menu'); sfx('coin');
    if (reg) toast('가입 완료! 기본 덱이 지급되었습니다');
  } catch (e) { toast(e.message, true); }
}
/* ---------- 구글 로그인 ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
let GCFG = {}, gMode = 'login';
async function initGoogle() {
  try { GCFG = await api('/api/config'); } catch (e) {}
  if (!GCFG.googleClientId) return;
  const ready = () => window.google && google.accounts && google.accounts.id;
  for (let i = 0; i < 60 && !ready(); i++) await sleep(200);
  if (!ready()) return;
  google.accounts.id.initialize({ client_id: GCFG.googleClientId, callback: r => onGoogle(r.credential), ux_mode: 'popup' });
  google.accounts.id.renderButton($('#g-btn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'ko', width: 300 });
  $('#g-wrap').classList.remove('hidden');
  updateTop();
}
async function onGoogle(credential) {
  if (gMode === 'link') {
    try { const r = await api('/api/google/link', { body: { credential } }); ME = r.user; updateTop(); toast('구글 계정이 연결되었습니다'); sfx('coin'); }
    catch (e) { toast(e.message, true); }
    gMode = 'login'; $('#glink').classList.add('hidden'); return;
  }
  let name;
  for (;;) {
    const r = await fetch('/api/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential, name }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409 && j.needName) {
      name = prompt('처음 오셨네요! 게임에서 쓸 닉네임을 정해주세요 (2~12자)\n(구글 실명은 다른 플레이어에게 보이지 않아요)');
      if (!name) return; name = name.trim(); continue;
    }
    if (!r.ok) {
      toast(j.error || '구글 로그인 실패', true);
      if (name && /닉네임/.test(j.error || '')) { name = prompt('다른 닉네임을 입력해주세요 (2~12자)'); if (!name) return; name = name.trim(); continue; }
      return;
    }
    token = j.token; localStorage.setItem('ca_token', token); ME = j.user; updateTop();
    connect(); show('menu'); sfx('coin');
    toast(name ? '가입 완료! 기본 덱이 지급되었습니다' : `${ME.name}님 환영합니다`);
    return;
  }
}
$('#btn-glink').onclick = () => {
  if (!window.google || !GCFG.googleClientId) return toast('구글 로그인을 쓸 수 없습니다', true);
  gMode = 'link'; $('#g-link-btn').innerHTML = '';
  google.accounts.id.renderButton($('#g-link-btn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', locale: 'ko', width: 280 });
  $('#glink').classList.remove('hidden');
};
$('#glink-close').onclick = () => { gMode = 'login'; $('#glink').classList.add('hidden'); };
$('#btn-login').onclick = () => doAuth(false);
$('#btn-register').onclick = () => doAuth(true);
$('#li-pass').addEventListener('keydown', e => { if (e.key === 'Enter') doAuth(false); });
$('#btn-logout').onclick = () => { try { window.google && google.accounts.id.disableAutoSelect(); } catch (e) {} localStorage.removeItem('ca_token'); token = null; ME = null; if (socket) socket.disconnect(); socket = null; show('login'); };
$('#btn-mute').onclick = $('#b-mute2').onclick = () => { setMuted(!muted); muteIcon(); BGM.refresh(); };
// 🎵 배경음악: 누를 때마다 크게 → 보통 → 작게 → 끔
const BGM_STEPS = [[0.85, '🎵 크게'], [0.55, '🎵 보통'], [0.3, '🎵 작게'], [0, '🎵 끔']];
const bgmIcon = () => { const t = BGM.bgmOff ? '🎵̸' : '🎵'; $('#btn-bgm').textContent = t; $('#b-bgm2').textContent = t; $('#btn-bgm').classList.toggle('off', BGM.bgmOff); $('#b-bgm2').classList.toggle('off', BGM.bgmOff); };
$('#btn-bgm').onclick = $('#b-bgm2').onclick = () => {
  const cur_ = BGM.bgmOff ? 3 : BGM_STEPS.findIndex(x => Math.abs(x[0] - BGM.bgmVol) < 0.05);
  const [v, label] = BGM_STEPS[(cur_ + 1) % 4];
  if (v === 0) BGM.setOff(true); else { BGM.setVol(v); if (BGM.bgmOff) BGM.setOff(false); }
  toast('배경음악: ' + label.replace('🎵 ', '')); bgmIcon();
};
bgmIcon();
const QN = { high: '높음', mid: '중간', low: '낮음' };
function qIcon() { $('#btn-q').textContent = `그래픽: ${QN[B.quality]}`; }
$('#btn-q').onclick = () => { const order = ['high', 'mid', 'low']; B.setQuality(order[(order.indexOf(B.quality) + 1) % 3]); qIcon(); toast(`그래픽 품질: ${QN[B.quality]}`); };
$('#m-coupon').onclick = async () => {
  const code = prompt('쿠폰 코드를 입력하세요 (한정판 카드 등)');
  if (!code) return;
  try { const r = await api('/api/redeem', { body: { code } }); ME = r.user; await loadCards(); updateTop(); sfx('rare'); const c = CS.CARDS.get(r.card); toast(`🎉 [${c ? c.name : '카드'}] 획득!`); if (c) openViewer(c); }
  catch (e) { toast(e.message, true); }
};

/* ================= 메뉴 ================= */
$('#m-battle').onclick = () => { sfx('click'); show('lobby'); renderLive(); };
// 👀 관전: 지금 진행 중인 경기 목록
async function renderLive() {
  const box = $('#lb-live'); if (!box) return;
  let G = []; try { G = (await api('/api/live')).games; } catch (e) { box.textContent = e.message; return; }
  box.innerHTML = '';
  if (!G.length) return box.append(h('div', { class: 'dim small' }, '지금 진행 중인 경기가 없어요'));
  for (const g of G) box.append(h('div', { class: 'live-row' },
    h('span', { class: 'live-tag' }, g.tourney ? '🏆' : g.mode === 'team' ? '👥' : g.ai ? '🤖' : g.quick ? '⚡' : '⚔'),
    h('b', { class: 'grow' }, `${g.names[0]}  vs  ${g.names[1]}`),
    h('span', { class: 'dim small' }, g.phase === 'battle' ? `${g.scores[0]} : ${g.scores[1]} · ${g.turnNo}턴` : { rps: '가위바위보', draw: '카드 뽑는 중', place: '배치 중' }[g.phase] || ''),
    g.specs ? h('span', { class: 'small' }, `👀${g.specs}`) : '',
    h('button', { class: 'teal xs', onclick: () => spectate(g.code) }, '관전')));
}
function spectate(code) { socket.emit('room:spectate', { code }, r => { if (r.error) toast(r.error, true); else { sfx('click'); toast('👀 관전을 시작해요'); } }); }
$('#lb-live-r').onclick = renderLive;
$('#spec-out').onclick = () => leaveGame();
$('#m-shop').onclick = () => { sfx('click'); openShop(); };
$('#m-coll').onclick = () => { sfx('click'); openColl('coll'); };
$('#m-deck').onclick = () => { sfx('click'); openColl('deck'); };
$('#m-cos').onclick = () => { sfx('click'); openCos(); };
$('#m-rules').onclick = $('#b-rules').onclick = () => $('#rules').classList.remove('hidden');
$('#rules-close').onclick = () => $('#rules').classList.add('hidden');
$('#m-admin').onclick = () => { sfx('click'); openAdmin(); };
$('#m-market').onclick = () => { sfx('click'); openMarket(); };
$('#m-tour').onclick = () => { sfx('click'); openTour(); };
$('#m-ach').onclick = () => { sfx('click'); openAch(); };
$$('[data-back]').forEach(b => b.onclick = () => { sfx('click'); show('menu'); refreshMe().catch(() => {}); });

/* ================= 로비 / 소켓 ================= */
function connect() {
  if (socket) socket.disconnect();
  socket = io({ auth: { token } });
  socket.on('game:state', (v, fx) => onState(v, fx));
  socket.on('game:emote', m => { if (cur === 'game') showEmote(m); });
  socket.on('quick:found', m => { clearInterval(quickT); if (quickModal) { quickModal.remove(); quickModal = null; } sfx('fanfare'); toast(`⚡ 매칭! 상대: ${m.op}`); });
  socket.on('notify', onNotify);
  socket.on('tourney:update', () => { if (cur === 'tour') renderTour(); });
  socket.on('connect_error', e => { if (e.message === 'auth') { toast('다시 로그인해주세요', true); $('#btn-logout').click(); } });
  socket.on('disconnect', () => { if (cur === 'game') toast('서버 연결이 끊겼습니다. 재접속 중…', true); });
}
function onNotify(m) {
  toast(m.text);
  if (m.kind === 'sale' || m.kind === 'trade') { sfx('coin'); refreshMe().catch(() => {}); if (cur === 'market') renderMarket(); }
  if (m.kind === 'tourney') {
    sfx('fanfare');
    if (m.code) modal('🏆 토너먼트 경기', h('div', {}, m.text), [['지금 입장', 'gold', () => joinCode(m.code)], ['나중에', 'ghost']]);
    if (cur === 'tour') renderTour();
  }
}
function joinCode(code) { socket.emit('room:join', { code }, r => { if (r.error) toast(r.error, true); }); }
// 간단한 모달
function modal(title, body, btns = [['확인', 'gold']]) {
  const ov = h('div', { class: 'modal mdl' });
  const box = h('div', { class: 'panel mdl-box' }, h('h3', { class: 'px' }, title), body);
  const row = h('div', { class: 'row', style: 'justify-content:center;margin-top:10px' });
  for (const [l, c, f] of btns) row.append(h('button', { class: c, onclick: async () => { if (f && (await f()) === false) return; ov.remove(); } }, l));
  box.append(row); ov.append(box); document.body.append(ov);
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  return ov;
}
$('#lb-back').onclick = () => show('menu');
// ⚡ 빠른 결투
let quickModal = null, quickT = null;
function quickStart() {
  sfx('click');
  socket.emit('quick:join', {}, r => {
    if (r.error) return toast(r.error, true);
    if (r.found) return toast(`⚡ 매칭! 상대: ${r.op}`);
    const t0 = Date.now(), sec = h('b', {}, '0'), q = h('span', { class: 'dim small' }, ''), aiB = h('button', { class: 'teal hidden', onclick: () => { quickStop(); socket.emit('room:ai', { level: 'normal' }, x => { if (x.error) toast(x.error, true); }); } }, '🤖 기다리는 동안 AI(보통)와 하기');
    quickModal = modal('⚡ 빠른 결투', h('div', { class: 'qm' }, h('div', { class: 'qm-spin' }, '⚔'), h('div', {}, '상대를 찾는 중… ', sec, '초'), q, aiB), [['취소', 'ghost', () => quickStop()]]);
    clearInterval(quickT);
    quickT = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); sec.textContent = s; if (s >= 20) aiB.classList.remove('hidden');
      if (s % 3 === 0) socket.emit('quick:count', {}, x => { q.textContent = x && x.queue > 1 ? `대기 중 ${x.queue}명` : '다른 사람이 빠른 결투를 누르면 바로 시작해요'; }); }, 1000);
  });
}
function quickStop() { clearInterval(quickT); socket.emit('quick:leave', {}); if (quickModal) { quickModal.remove(); quickModal = null; } }
$('#lb-quick').onclick = quickStart;
$('#m-quick').onclick = () => { show('lobby'); quickStart(); };
$('#lb-create').onclick = () => socket.emit('room:create', {}, r => { if (r.error) toast(r.error, true); });
$('#lb-team').onclick = () => socket.emit('room:create', { mode: 'team' }, r => { if (r.error) toast(r.error, true); });
$('#rm-swap').onclick = () => socket.emit('room:team', {}, r => { if (r.error) toast(r.error, true); });
document.querySelectorAll('[data-ai]').forEach(b => { b.onclick = () => socket.emit('room:ai', { level: b.dataset.ai }, r => { if (r.error) toast(r.error, true); }); });
$('#lb-join').onclick = () => socket.emit('room:join', { code: $('#lb-code').value }, r => { if (r.error) toast(r.error, true); });
$('#lb-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#lb-join').click(); });
$('#rm-leave').onclick = () => { socket.emit('room:leave', {}); view = null; show('lobby'); };
$('#rm-copy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(view ? view.code : ''); toast('코드를 복사했습니다'); };

function renderRoom() {
  $('#rm-code').textContent = view.code;
  $('#rm-players').innerHTML = '';
  const team = view.mode === 'team';
  $('#rm-swap').classList.toggle('hidden', !team);
  $('#rm-wait').textContent = team ? `4명이 모이면 바로 시작합니다… (${view.members.length}/4)` : '상대가 들어오면 바로 시작합니다…';
  if (team) {
    for (const t of [0, 1]) {
      const mem = view.members.filter(m => m.team === t);
      $('#rm-players').append(h('div', { class: 'rm-team t' + t }, h('b', {}, t ? '🔵 블루 팀' : '🔴 레드 팀'),
        ...[0, 1].map(k => mem[k] ? h('div', { class: 'rm-p' }, `${mem[k].name}${mem[k].me ? ' (나)' : ''}`) : h('div', { class: 'rm-p empty' }, '빈 자리'))));
    }
  } else view.players.forEach((p, i) => $('#rm-players').append(h('div', { class: 'rm-p' }, `${i === 0 ? '👑 ' : ''}${p.name}${i === view.me ? ' (나)' : ''}`)));
}

/* ================= 게임 상태 ================= */
let lastTurnNo = -1, lastPhase = '', lastRps = 0, overShown = false;
let sel = null, targeting = null, placeSel = { m: new Set(), g: new Set() }, lastDrawn = 0, trayKey = '';
function onState(v, fx) {
  const prev = view; view = v; myIdx = v.me;
  if (v.phase === 'waiting') { renderRoom(); if (cur !== 'room') show('room'); return; }
  if (cur !== 'game') {
    show('game'); B.clearBoard(); clearSel();
    lastTurnNo = -1; lastPhase = ''; overShown = false; placeSel = { m: new Set(), g: new Set() }; lastDrawn = 0; trayKey = ''; seenTray = new Set();
    $('#over-panel').classList.add('hidden'); $('#log-panel').classList.add('hidden'); $('#over-back').classList.add('hidden');
    trayEls = new Map();
    // 덱 카드를 미리 그려둬서 레버 당길 때 멈칫하지 않게
    if (ME && ME.deck) prewarm([...ME.deck.monsters, ...ME.deck.magics].map(id => CS.CARDS.get(id)));
  }
  chain = chain.then(() => { combo = [0, 0]; return B.playFx(fx || [], myIdx); }).then(() => { B.sync(v, myIdx); renderHud(v); renderTeamCtl(v); }).catch(e => console.error(e));
}
// 2:2 — 이번 턴 누가 조종하는지
// 2:2: 각 팀원 구역 위 이름표 (지금 조종 중인 사람은 반짝)
function renderMemberTags(v) {
  let box = $('#mtags'); if (!box) { box = h('div', { id: 'mtags' }); $('#scr-game').append(box); }
  box.innerHTML = '';
  if (v.mode !== 'team' || !v.teamNames || cur !== 'game') return;
  for (const side of [0, 1]) for (const k of [0, 1]) {
    const nm = v.teamNames[side][k]; if (!nm) continue;
    const sgn = side === myIdx ? 1 : -1, p = B.memberAnchor(sgn, k);
    const ctl = v.phase === 'battle' && v.ctlK && v.ctlK[side] === k && (v.turn === side || (v.teamWait && side === myIdx));
    box.append(h('div', { class: `mtag t${side === myIdx ? 'me' : 'op'}${ctl ? ' ctl' : ''}${side === myIdx && k === v.myK ? ' mine' : ''}`, style: `left:${p.x}px;top:${p.y}px` }, ctl ? '🎮 ' : '', nm, side === myIdx && k === v.myK ? ' (나)' : ''));
  }
}
addEventListener('resize', () => view && renderMemberTags(view));
setInterval(() => { if (cur === 'game' && view && view.mode === 'team') renderMemberTags(view); }, 700);
// ⚰️ 묘지 보기 (내 묘지 / 상대 묘지)
function openGrave(side = myIdx) {
  const v = view; if (!v || !v.sides || !v.sides[side]) return;
  sfx('click');
  const body = h('div', { class: 'grave-v' });
  const draw = sd => {
    body.innerHTML = '';
    const G = (v.sides[sd].grave || []).slice().reverse();      // 최근에 쓰러진 카드부터
    body.append(h('div', { class: 'tabs sm' }, ...[[myIdx, v.spectator ? `${v.players[myIdx].name}` : '내 묘지'], [1 - myIdx, v.spectator ? `${v.players[1 - myIdx].name}` : '상대 묘지']].map(([s0, l]) =>
      h('button', { class: s0 === sd ? 'on' : '', onclick: () => draw(s0) }, `${l} (${(v.sides[s0].grave || []).length})`))));
    if (!G.length) { body.append(h('div', { class: 'dim', style: 'padding:20px;text-align:center' }, '아직 묘지에 카드가 없어요')); return; }
    body.append(h('div', { class: 'dim small' }, '왼쪽부터 최근에 묘지로 간 카드 · 클릭하면 자세히'));
    const g = h('div', { class: 'grave-grid' });
    G.forEach((id, k) => { const c = CS.CARDS.get(id); if (!c) return; const w = h('div', { class: 'gcard' + (k === 0 ? ' last' : '') }, cardEl(c), h('div', { class: 'gname' }, c.name)); w.onclick = () => openViewer(c); g.append(w); });
    body.append(g);
  };
  draw(side);
  modal('⚰️ 묘지', body, [['닫기', 'ghost']]);
}
$('#b-grave').onclick = () => openGrave(myIdx);
function renderTeamCtl(v) {
  renderMemberTags(v);
  const el = $('#team-ctl');
  if (v.mode !== 'team' || v.phase !== 'battle') return el.classList.add('hidden');
  el.classList.remove('hidden');
  el.className = v.teamWait ? 'wait' : v.turn === v.me ? 'mine' : 'op';
  el.textContent = v.teamWait ? `🤝 팀원 ${v.teamWait} 님이 조종하는 중 — 같이 작전을 짜 보세요!` : v.turn === v.me ? '🎮 내가 조종할 차례!' : `⏳ 상대 팀 (${v.ctlName}) 차례`;
}
function banner(text, kind = '') {
  const b = $('#big-banner'); b.innerHTML = ''; b.className = 'px ' + kind; b.append(h('i', { class: 'bn-lines' }), h('span', {}, text)); void b.offsetWidth; b.classList.add('go');
}
/* ---------------- 화면 연출 (컷인 · 함정 · KO …) ---------------- */
const fxLayer = () => $('#fx-layer');
function fxNode(cls, dur, ...kids) {
  const n = h('div', { class: 'fxo ' + cls }, ...kids); fxLayer().append(n);
  setTimeout(() => { if (!window.__keepFx) n.remove(); }, dur); return n;
}
async function cardImg(cardId, variant) {
  const c = CS.CARDS.get(cardId); if (!c) return h('div');
  const cv = await renderCard(B.applyVariant(c, variant), null);
  return h('img', { class: 'fx-card', src: canvasUrl(cv) });
}
function speedLines(n = 26) {
  const w = h('div', { class: 'speed' });
  for (let i = 0; i < n; i++) w.append(h('i', { style: `top:${Math.random() * 100}%;animation-delay:${Math.random() * 0.25}s;width:${30 + Math.random() * 50}%;opacity:${0.3 + Math.random() * 0.6}` }));
  return w;
}
// 점수 핍 (연출 중 실시간으로도 올라감)
const winS = () => (view && view.winScore) || CS.META.rules.WIN_SCORE;
const slotK = (kind, slot) => (kind === 'm' ? (slot < 3 ? 0 : 1) : (slot < 2 ? 0 : 1));
const isTeam = () => view && view.mode === 'team';
const myPending = v => v.pending && v.pending.side === myIdx && (v.mode !== 'team' || slotK('m', v.pending.slot) === v.myK);
function setPips(el, n) { const old = +(el.dataset.n || 0); el.dataset.n = n; el.innerHTML = ''; for (let i = 0; i < winS(); i++) el.append(h('div', { class: 'pip' + (i < n ? ' on' : '') + (i < n && i >= old && old <= n && cur === 'game' && el.dataset.init ? ' pop' : '') })); el.dataset.init = 1; }
let combo = [0, 0];
const COMBO = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUADRA KILL', 'PENTA KILL'];
async function onFxEvent(f) {
  if (cur !== 'game') return;
  if (['trap', 'death', 'crit', 'ability', 'negate'].includes(f.t)) BGM.duck(f.t === 'trap' ? 1.6 : 0.8, f.t === 'trap' ? 0.12 : 0.35);
  const mine = f.side === myIdx;
  switch (f.t) {
    case 'trap': {
      const c = CS.CARDS.get(f.cardId), tr = CS.META.triggers[f.trigger] || {};
      const ef = c ? (CS.META.trapEffects[c.effect.kind] || CS.META.magics[c.effect.kind]) : null;
      const img = await cardImg(f.cardId);
      fxNode('trap', 2100,
        h('div', { class: 'tp-stripe top' }), h('div', { class: 'tp-stripe bot' }),
        h('div', { class: 'tp-title', 'data-t': 'TRAP!' }, 'TRAP!'),
        h('div', { class: 'tp-sub' }, mine ? '⚠ 나의 함정 발동!' : '⚠ 상대의 함정 발동!'),
        h('div', { class: 'tp-card' }, img),
        h('div', { class: 'tp-info' }, h('b', {}, f.name), h('span', {}, `${tr.icon || ''} ${tr.label || ''} → ${ef ? ef.icon + ' ' + ef.label : ''}`)));
      break;
    }
    case 'ability': {
      const inst = findIid(f.iid);
      const img = await cardImg(f.cardId || (inst && inst.cardId), inst && inst.variant);
      sfx('cutin');
      fxNode('cutin ' + (mine ? 'l' : 'r'), 1150, speedLines(), h('div', { class: 'ci-band' }, h('div', { class: 'ci-art' }, img), h('div', { class: 'ci-name', 'data-t': f.name }, f.name)), h('div', { class: 'ci-tag' }, mine ? 'SKILL' : 'ENEMY SKILL'));
      break;
    }
    case 'magic': {
      const img = await cardImg(f.cardId);
      fxNode('magicz', 1100, h('div', { class: 'mz-rays' }), h('div', { class: 'mz-card' }, img), h('div', { class: 'mz-name' }, '✦ ' + f.name));
      break;
    }
    case 'death': {
      // 쓰러진 카드마다 상대에게 1점 — 한 번에 여러 장이면 콤보!
      const n = ++combo[f.side], scorer = 1 - f.side, el = $(scorer === myIdx ? '#h-me-pips' : '#h-op-pips');
      setPips(el, Math.min(winS(), +(el.dataset.n || 0) + 1));
      const good = f.side !== myIdx, big = n >= 2;
      fxNode('ko ' + (good ? 'good' : 'bad') + (big ? ' combo' : ''), big ? 1300 : 1000,
        big ? h('div', { class: 'combo-txt' }, COMBO[Math.min(n, 5)] || `${n} KILL`) : '',
        h('div', { class: 'ko-txt', 'data-t': '격파!' }, '격파!'),
        h('div', { class: 'ko-sub' }, good ? (big ? `+1 POINT · 이번 공격 총 +${n}점!` : '+1 POINT') : (big ? `아군 ${n}장째 쓰러졌다 · 상대 +${n}점` : '아군이 쓰러졌다 · 상대 +1점')));
      setTimeout(() => sfx('ko'), 80);
      if (big) setTimeout(() => sfx(good ? 'fanfare' : 'lose'), 250);
      break;
    }
    case 'crit': fxNode('crit', 800, h('div', { class: 'cr-txt' }, 'CRITICAL!')); break;
    case 'negate': fxNode('negz', 800, h('div', { class: 'ng-hex' }), h('div', { class: 'ng-txt' }, f.label || '무효!')); break;
    case 'revive': fxNode('revz', 900, h('div', { class: 'rv-txt' }, '부활!')); break;
  }
}
function findIid(iid) { if (!view || !view.sides) return null; for (const s of view.sides) for (const x of [...s.field.m, ...s.field.g]) if (x && x.iid === iid) return x; return null; }
B.onFxEvent(onFxEvent);
const PHASE_BANNER = { rps: '가위바위보!', draw: '카드 소환!', place: '카드 배치', battle: '⚔ 배틀 시작!' };
const RPS_E = { r: '✊', p: '🖐️', s: '✌️' };

function renderHud(v) {
  if (view !== v && view.phase !== v.phase) { /* 최신 상태가 이미 도착 */ }
  const me = v.sides[myIdx], op = v.sides[1 - myIdx];
  const P = v.players;
  $('#h-me-name').innerHTML = ''; $('#h-me-name').append(P[myIdx].title ? h('span', { class: 'ttl' }, P[myIdx].title) : '', P[myIdx].name, ' (나)', v.tourney ? h('span', { class: 'tour-tag' }, '🏆 ' + v.tourney) : '');
  $('#h-op-name').innerHTML = ''; $('#h-op-name').append(P[1 - myIdx] && P[1 - myIdx].title ? h('span', { class: 'ttl' }, P[1 - myIdx].title) : '', P[1 - myIdx] ? P[1 - myIdx].name : '?', P[1 - myIdx] && !P[1 - myIdx].connected ? h('span', { class: 'off' }, '연결 끊김') : '');
  const pips = setPips;
  BGM.setIntensity(Math.max(me.score, op.score) >= winS() - 1 ? 2 : 1);
  BGM.setOpen(v.phase !== 'battle' || v.turn === myIdx);
  const _unused = (el, n) => { const old = +(el.dataset.n || 0); el.dataset.n = n; el.innerHTML = ''; for (let i = 0; i < winS(); i++) el.append(h('div', { class: 'pip' + (i < n ? ' on' : '') + (i < n && i >= old && old <= n && cur === 'game' && el.dataset.init ? ' pop' : '') })); el.dataset.init = 1; };
  pips($('#h-me-pips'), me.score); pips($('#h-op-pips'), op.score);
  const cnt = s => Array.isArray(s) ? s.length : s;
  $('#h-me-sub').textContent = `덱 ${me.deckM}/${me.deckG} · 예비 ${cnt(me.reserveM)}/${cnt(me.reserveG)} · 묘지 ${me.grave.length}`;
  $('#h-op-sub').textContent = `덱 ${op.deckM}/${op.deckG} · 예비 ${cnt(op.reserveM)}/${cnt(op.reserveG)} · 묘지 ${op.grave.length}`;
  const myTurn = v.phase === 'battle' && v.turn === myIdx;
  $('.pbox.me').classList.toggle('turn', myTurn);
  $('.pbox.op').classList.toggle('turn', v.phase === 'battle' && v.turn !== myIdx);
  const pill = $('#turn-pill');
  pill.className = 'hud-i' + (myTurn ? ' mine' : '');
  const left = v.turnLimit ? v.turnLimit - v.turnNo + 1 : 99;
  pill.textContent = v.phase === 'battle' ? (myTurn ? `나의 턴 · ${v.turnNo}` : `상대의 턴 · ${v.turnNo}`) + (left <= 10 ? ` · ⏳ 남은 턴 ${left}` : '') : ({ rps: '가위바위보', draw: '카드 뽑기', place: '카드 배치', over: '게임 종료' }[v.phase] || '');
  B.setLamps(v.phase === 'battle' ? (myTurn ? 1 : -1) : 0);

  if (v.phase !== lastPhase) { if (PHASE_BANNER[v.phase]) { banner(PHASE_BANNER[v.phase]); sfx('turn'); } lastPhase = v.phase; clearSel(); }
  // 무승부 제안
  const da = $('#draw-ask'), offer = v.phase === 'battle' ? v.drawOffer : -1;
  $('#b-draw').textContent = offer === myIdx ? '🤝 제안 보냄…' : '🤝 무승부 제안'; $('#b-draw').disabled = offer === myIdx || v.phase !== 'battle';
  if (offer === 1 - myIdx) {
    if (da.classList.contains('hidden')) { sfx('turn'); da.innerHTML = ''; da.append(h('b', {}, `🤝 ${(v.players[1 - myIdx] || {}).name || '상대'} 님이 무승부를 제안했어요`),
      h('div', { class: 'row' }, h('button', { class: 'gold sm', onclick: () => act({ type: 'draw_offer' }) }, '수락'), h('button', { class: 'ghost sm', onclick: () => act({ type: 'draw_decline' }) }, '거절'))); }
    da.classList.remove('hidden');
  } else da.classList.add('hidden');
  if (v.phase === 'battle' && v.turnNo !== lastTurnNo && left === 10) setTimeout(() => toast(`⏳ ${v.turnLimit}턴에 끝나요! 그때 점수가 높은 쪽 승리, 같으면 무승부`), 1800);
  if (v.phase === 'battle' && v.turnNo !== lastTurnNo) {
    if (lastTurnNo !== -1 || v.turnNo > 1) setTimeout(() => { banner(myTurn ? 'YOUR TURN' : 'ENEMY TURN', myTurn ? 'mine' : 'enemy'); sfx(myTurn ? 'cutin' : 'turn'); }, lastTurnNo === -1 ? 1500 : 0);
    lastTurnNo = v.turnNo; clearSel();
  }
  renderPhasePanel(v);
  renderTray(v);
  renderHint(v);
  $('#b-pass').disabled = !(myTurn && !v.pending);
  $('#b-pass').style.display = v.phase === 'battle' ? '' : 'none';
  renderLog(v);
  if (hoverHit) onHoverCard(hoverHit);
  if (v.phase === 'over' && !overShown) showOver(v);
  // 관전 모드: 조작 UI 숨기고 관전 표시줄만
  const sp = !!v.spectator;
  $('#spec-bar').classList.toggle('hidden', !sp); if (sp) $('#spec-n').textContent = v.specCount > 1 ? `함께 보는 사람 ${v.specCount}명` : '';
  for (const sel0 of ['#b-pass', '#b-surr', '#b-draw', '#b-emote']) { const el = $(sel0); if (el) el.style.display = sp ? 'none' : (sel0 === '#b-pass' && v.phase !== 'battle' ? 'none' : ''); }
  if (sp) { $('#phase-panel').classList.add('hidden'); $('#tray-wrap').classList.add('hidden'); $('#action-panel').classList.add('hidden'); $('#hint').textContent = '👀 관전 중 — 카드를 우클릭(길게 누르기)하면 자세히 볼 수 있어요'; }
}

function renderPhasePanel(v) {
  const pp = $('#phase-panel'); pp.innerHTML = '';
  if (v.spectator) { pp.classList.add('hidden'); return; }
  const me = v.sides[myIdx], op = v.sides[1 - myIdx];
  if (v.phase === 'rps') {
    pp.classList.remove('hidden');
    pp.append(h('div', { class: 'pt px' }, '가위바위보!'), h('div', { class: 'ps' }, '이긴 사람이 선공! 카드는 진 사람이 먼저 내고, 이긴 사람은 그걸 보고 나중에 냅니다.'));
    if (v.rpsLast && v.rpsLast.result === 'draw') {
      pp.append(h('div', { class: 'rps-res' }, h('div', {}, RPS_E[v.rpsLast.choices[myIdx]], h('small', {}, '나')), 'VS', h('div', {}, RPS_E[v.rpsLast.choices[1 - myIdx]], h('small', {}, '상대'))), h('div', { class: 'ps' }, '비겼습니다! 다시 내세요'));
      if (v.rpsLast.n !== lastRps) { lastRps = v.rpsLast.n; sfx('miss'); }
    }
    if (v.rpsMine) pp.append(h('div', { class: 'ps' }, '냈습니다! 상대를 기다리는 중…'));
    else pp.append(h('div', { class: 'rps-row' }, ...['r', 's', 'p'].map(c => h('button', { class: 'rps-btn', onclick: () => act({ type: 'rps', choice: c }) }, RPS_E[c]))));
    if (v.rpsOpp && !v.rpsMine) pp.append(h('div', { class: 'ps dim' }, '상대는 이미 냈습니다'));
  } else if (v.phase === 'draw') {
    pp.classList.remove('hidden');
    if (v.rpsLast && v.rpsLast.n !== lastRps) {
      lastRps = v.rpsLast.n; const win = v.rpsLast.winner === myIdx;
      toast(`가위바위보 ${RPS_E[v.rpsLast.choices[myIdx]]} vs ${RPS_E[v.rpsLast.choices[1 - myIdx]]} — ${win ? '승리! 내가 선공' : '패배… 상대가 선공'}`);
    }
    const dm = me.drawnM.length, dg = me.drawnG.length, N = CS.META.rules.DRAW;
    pp.append(h('div', { class: 'pt px' }, '소환 오브를 눌러 카드를 뽑으세요'),
      h('div', { class: 'ps' }, `선공: ${v.first === myIdx ? '나' : '상대'} · 테이블 오른쪽의 빛나는 오브를 눌러도 됩니다`),
      h('div', { class: 'row' },
        h('button', { class: 'danger', disabled: dm >= N, onclick: () => pull('m') }, `⚔ 몬스터 소환 ${dm}/${N}`),
        h('button', { class: 'teal', disabled: dg >= N, onclick: () => pull('g') }, `✦ 마법 소환 ${dg}/${N}`),
        h('button', { class: 'ghost', disabled: dm >= N && dg >= N, onclick: autoPull }, '⚡ 한번에')),
      v.mode === 'team' && me.mate ? h('div', { class: 'ps' }, `🤝 팀원 ${v.teamNames[myIdx][1 - v.myK]}: 몬스터 ${me.mate.drawnM}/${N} · 마법 ${me.mate.drawnG}/${N}`) : '',
      h('div', { class: 'ps dim' }, v.mode === 'team' ? `상대 팀 합계: 몬스터 ${op.drawnM}/${N * 2} · 마법 ${op.drawnG}/${N * 2}` : `상대: 몬스터 ${op.drawnM}/${N} · 마법 ${op.drawnG}/${N}`));
  } else if (v.phase === 'place') {
    pp.classList.remove('hidden');
    const nm = placeSel.m.size, ng = placeSel.g.size;
    const needM = Math.min(3, me.drawnM.length || 3), needG = Math.min(2, me.drawnG.length || 2);
    if (me.placed) pp.append(h('div', { class: 'pt px' }, '배치 완료!'), h('div', { class: 'ps' }, v.mode === 'team' && v.placer === myIdx && me.placedBy && !me.placedBy.every(Boolean) ? `팀원 ${v.teamNames[myIdx][1 - v.myK]} 님이 배치하는 중…` : '상대가 배치하는 중…'));
    else {
      pp.append(h('div', { class: 'pt px' }, v.mode === 'team' ? `내 자리(${v.myK === 0 ? '왼쪽' : '오른쪽'} 3칸)에 낼 카드를 고르세요` : '필드에 낼 카드를 고르세요'),
        h('div', { class: 'ps' }, `몬스터 ${nm}/${needM} · 마법 ${ng}/${needG} — 남은 카드는 예비 카드가 됩니다`));
      if (v.placer === myIdx) pp.append(h('button', { class: 'gold', disabled: nm !== needM || ng !== needG, onclick: confirmPlace }, '✔ 배치 확정'));
      else pp.append(h('div', { class: 'ps dim' }, '상대가 먼저 배치하는 중… (미리 골라두세요)'));
    }
  } else if (v.phase === 'battle' && v.pending) {
    pp.classList.remove('hidden');
    if (myPending(v)) pp.append(h('div', { class: 'pt px' }, '몬스터가 쓰러졌다!'), h('div', { class: 'ps' }, '아래 예비 몬스터 중 하나를 골라 빈자리에 내보내세요'));
    else if (v.pending.side === myIdx) pp.append(h('div', { class: 'ps' }, `팀원 ${v.teamNames[myIdx][slotK('m', v.pending.slot)]} 님이 새 몬스터를 고르는 중…`));
    else pp.append(h('div', { class: 'ps' }, '상대가 새 몬스터를 고르는 중…'));
  } else pp.classList.add('hidden');
}
function renderHint(v) {
  let t = '';
  if (v.phase === 'battle' && !v.pending) {
    if (targeting) t = targeting.want === 'enemy' ? '🎯 공격할 적 몬스터를 클릭하세요 (ESC 취소)' : '🎯 대상 아군 몬스터를 클릭하세요 (ESC 취소)';
    else if (v.turn === myIdx) t = `내 몬스터 → 공격/특수능력 · 마법 카드 → 사용 (${v.magicLeft > 0 ? `마법 ${v.magicLeft}회 가능` : '이번 턴 마법 다 씀'}) · 우클릭: 자세히`;
    else t = '상대의 턴입니다… 카드를 우클릭하면 자세히 볼 수 있어요';
  }
  $('#hint').textContent = t;
}
function renderLog(v) {
  const lp = $('#log-panel'); lp.innerHTML = '';
  v.log.slice().reverse().forEach(l => lp.append(h('div', {}, l.m)));
}
$('#b-log').onclick = () => $('#log-panel').classList.toggle('hidden');
$('#b-pass').onclick = () => { clearSel(); act({ type: 'pass' }); };
$('#b-draw').onclick = () => { if (view && view.phase === 'battle') act({ type: 'draw_offer' }); };
$('#b-surr').onclick = () => { if (view && view.phase !== 'over' && confirm('정말 항복할까요?')) act({ type: 'surrender' }); };

function act(a, cb) {
  socket.emit('game:act', a, r => {
    if (r && r.error === '참가 중인 게임이 없습니다' && cur === 'game') {
      toast('서버가 다시 시작되어 진행 중이던 판이 사라졌어요 (GitHub에 파일을 올리면 Render가 서버를 재시작해요). 로비로 돌아갑니다.', true);
      leaveGame(); cb && cb(r); return;
    }
    if (r && r.error) { toast(r.error, true); } cb && cb(r);
  });
}
function pull(kind) { sfx('lever'); act({ type: 'pull', kind }); }
async function autoPull() {
  const N = CS.META.rules.DRAW;
  for (const kind of ['m', 'g']) {
    const k = kind === 'm' ? 'drawnM' : 'drawnG';
    for (let i = view.sides[myIdx][k].length; i < N; i++) {
      await new Promise(res => act({ type: 'pull', kind }, res));
      await new Promise(r => setTimeout(r, 160));
    }
  }
}
function confirmPlace() {
  act({ type: 'place', m: [...placeSel.m], g: [...placeSel.g] });
}

/* ---------------- 트레이 ---------------- */
function trayCard(id, label, kind, opts = {}) {
  const c = CS.CARDS.get(id);
  const w = h('div', { class: 'tcard' + (opts.sel ? ' sel' : '') + (opts.anim ? ' flipin' : '') + (opts.dim ? ' dimmed' : '') });
  if (label) w.append(h('div', { class: 'tlabel ' + kind }, label));
  w.append(cardEl(c, { tilt: true }));
  w.addEventListener('contextmenu', e => { e.preventDefault(); openViewer(c); });
  let lp; w.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') lp = setTimeout(() => { lp = 'done'; openViewer(c); }, 520); });
  w.addEventListener('pointerup', () => { if (lp !== 'done') { clearTimeout(lp); opts.onclick && opts.onclick(); } lp = null; });
  return w;
}
function renderTray(v) {
  if (v.spectator) { $('#tray-wrap').classList.add('hidden'); return; }
  const me = v.sides[myIdx];
  const wrap = $('#tray-wrap'), tray = $('#tray'), title = $('#tray-title');
  let items = [], ttl = '', key = '';
  if (v.phase === 'draw' || (v.phase === 'place' && !me.placed)) {
    key = `${v.phase}|${me.drawnM.join()}|${me.drawnG.join()}|${[...placeSel.m]}|${[...placeSel.g]}`;
    ttl = v.phase === 'draw' ? `뽑은 카드 (몬스터 ${me.drawnM.length} · 마법 ${me.drawnG.length})` : '클릭해서 필드에 낼 카드 선택 (몬스터 3 · 마법 2)';
    const total = me.drawnM.length + me.drawnG.length;
    // 새로 뽑힌 카드에만 등장 애니메이션
    const fresh = v.phase === 'draw' ? new Set(trayFresh([...me.drawnM.map((_, i) => 'm' + i), ...me.drawnG.map((_, i) => 'g' + i)])) : new Set();
    items = [
      ...me.drawnM.map((id, i) => ({ id, label: '몬스터', kind: 'm', sel: placeSel.m.has(i), anim: fresh.has('m' + i), onclick: () => togglePlace('m', i) })),
      'sep',
      ...me.drawnG.map((id, i) => ({ id, label: '마법', kind: 'g', sel: placeSel.g.has(i), anim: fresh.has('g' + i), onclick: () => togglePlace('g', i) })),
    ];
    if (v.phase === 'draw' && total > lastDrawn) sfx('flip');
    lastDrawn = total;
  } else if (v.phase === 'battle') {
    const pend = v.pending && v.pending.side === myIdx;
    key = `b|${me.reserveM.join()}|${me.reserveG.join()}|${pend}|${v.turn}`;
    ttl = pend ? '⬇ 빈자리에 낼 예비 몬스터를 고르세요' : `예비 카드 — 내 턴에 클릭하면 빈자리에 배치 (몬스터 ${me.reserveM.length} · 마법 ${me.reserveG.length})`;
    items = [
      ...me.reserveM.map((id, i) => ({ id, label: '예비 몬스터', kind: 'm', onclick: () => useReserve('m', i) })),
      ...(me.reserveM.length && me.reserveG.length ? ['sep'] : []),
      ...me.reserveG.map((id, i) => ({ id, label: '예비 마법', kind: 'g', dim: pend, onclick: () => useReserve('g', i) })),
    ];
  }
  if (!items.filter(x => x !== 'sep').length) { wrap.classList.add('hidden'); document.documentElement.style.setProperty('--trayH', '0px'); trayKey = ''; return; }
  wrap.classList.remove('hidden'); title.textContent = ttl;
  if (key !== trayKey) {
    trayKey = key;
    // 이미 만든 카드 칸은 다시 만들지 않고 재사용 (뽑을 때마다 전부 다시 그리던 렉 제거)
    const next = new Map(), frag = document.createDocumentFragment();
    items.forEach((it, n) => {
      if (it === 'sep') { frag.append(h('div', { class: 'tsep' })); return; }
      const k = `${v.phase === 'battle' ? 'b' : 'd'}|${it.kind}|${it.label}|${it.id}|${n}|${it.sel ? 1 : 0}|${it.dim ? 1 : 0}`;
      let el = trayEls.get(k);
      if (!el) el = trayCard(it.id, it.label, it.kind, it); else el.classList.remove('flipin');
      next.set(k, el); frag.append(el);
    });
    trayEls = next; tray.replaceChildren(frag);
  }
  tray.classList.toggle('pick-now', v.phase === 'battle' && myPending(v));
  requestAnimationFrame(() => document.documentElement.style.setProperty('--trayH', wrap.offsetHeight + 'px'));
}
let seenTray = new Set(), trayEls = new Map();
function trayFresh(order) { const f = order.filter(k => !seenTray.has(k)); order.forEach(k => seenTray.add(k)); return f; }
function togglePlace(kind, i) {
  const v = view, me = v.sides[myIdx];
  if (v.phase !== 'place' || me.placed) { openViewer(CS.CARDS.get(kind === 'm' ? me.drawnM[i] : me.drawnG[i])); return; }
  const s = placeSel[kind], max = kind === 'm' ? 3 : 2;
  if (s.has(i)) s.delete(i);
  else { if (s.size >= max) { toast(kind === 'm' ? '몬스터는 3장까지' : '마법은 2장까지'); return; } s.add(i); }
  sfx('click'); renderHud(view);
}
function useReserve(kind, i) {
  const v = view;
  if (v.pending && v.pending.side === myIdx && !myPending(v)) return toast('팀원이 새 몬스터를 고르는 중이에요', true);
  if (v.pending && v.pending.side === myIdx) {
    if (kind !== 'm') return toast('먼저 몬스터를 내야 합니다', true);
    act({ type: 'replace', idx: i }); return;
  }
  if (v.turn !== myIdx) return toast('내 턴에만 배치할 수 있습니다', true);
  act({ type: 'reserve', kind, idx: i });
}

/* ---------------- 보드 상호작용 ---------------- */
function clearSel() {
  sel = null; targeting = null;
  $('#action-panel').classList.add('hidden');
  B.setSelected(null); B.setTargets([]);
  if (view && view.sides && view.sides.length) renderHint(view);
}
function findInst(side, kind, slot) { const s = view.sides[side]; return s && s.field[kind][slot]; }
function onBoardPick(hit) {
  const v = view; if (!v || !v.sides || !v.sides.length) return;
  if (hit && hit.pile === 'grave') return openGrave(hit.side);
  if (v.spectator) { if (hit && hit.iid && !hit.hidden) openViewerByHit(hit); return; }   // 관전 중엔 보기만
  if (hit && hit.lever) { if (v.phase === 'draw' && hit.side === myIdx) pull(hit.lever); else if (v.phase === 'draw') toast('상대의 소환 오브입니다'); return; }
  if (!hit || !hit.iid) { clearSel(); return; }
  if (targeting) {
    const ok = (targeting.want === 'enemy' ? (hit.side !== myIdx && hit.kind === 'm') : (hit.side === myIdx && hit.kind === 'm')) && targeting.slots.includes(hit.slot);
    if (!ok) { toast(hit.side !== myIdx && targeting.want === 'enemy' ? '그 몬스터는 노릴 수 없습니다 (도발·은신)' : '올바른 대상이 아닙니다', true); return; }
    const t = targeting; clearSel();
    if (t.action === 'attack') act({ type: 'attack', from: t.from, target: hit.slot });
    else if (t.action === 'ability') act({ type: 'ability', from: t.from, target: hit.slot, opt: t.opt });
    else if (t.action === 'magic') act({ type: 'magic', slot: t.slot, target: hit.slot, pick: t.pick });
    return;
  }
  const myTurn = v.phase === 'battle' && v.turn === myIdx && !v.pending;
  if (myTurn && hit.side === myIdx) { selectOwn(hit); return; }
  openViewerByHit(hit);
}
function startTargeting(t) {
  targeting = t;
  const side = t.want === 'enemy' ? 1 - myIdx : myIdx;
  const fm = view.sides[side].field.m;
  const slots = t.want === 'enemy' && t.action !== 'magic' ? (t.free ? view.sides[side].targetableFree : view.sides[side].targetable) : fm.map((m, i) => (m ? i : -1)).filter(i => i >= 0);
  t.slots = slots;
  const list = slots.map(i => fm[i] && fm[i].iid).filter(Boolean);
  if (!list.length) { toast('대상이 없습니다', true); clearSel(); return; }
  B.setTargets(list);
  const ap = $('#action-panel'); ap.innerHTML = '';
  ap.append(h('span', { class: 'ap-name' }, t.want === 'enemy' ? '🎯 적 몬스터를 고르세요' : '🎯 아군 몬스터를 고르세요'), h('button', { class: 'ghost sm', onclick: clearSel }, '취소'));
  renderHint(view);
}
function selectOwn(hit) {
  if (isTeam() && slotK(hit.kind, hit.slot) !== view.myK) { const inst = findInst(myIdx, hit.kind, hit.slot); toast(`팀원 ${view.teamNames[myIdx][1 - view.myK]} 님의 카드예요 (자세히 보기만 가능)`); if (inst) openViewer(CS.CARDS.get(inst.cardId), inst); return; }
  sfx('click');
  const inst = findInst(myIdx, hit.kind, hit.slot); if (!inst) return;
  const card = CS.CARDS.get(inst.cardId) || { name: '?' };
  sel = hit; B.setSelected(inst.iid); B.setTargets([]);
  const ap = $('#action-panel'); ap.innerHTML = ''; ap.classList.remove('hidden');
  ap.append(h('span', { class: 'ap-name' }, card.name));
  if (hit.kind === 'm') {
    const hasEnemy = view.sides[1 - myIdx].targetable.length > 0, stun = inst.st && inst.st.stun > 0, sil = inst.st && inst.st.silence > 0;
    const tired0 = !!(inst.st && inst.st.tired);
    if (stun) ap.append(h('span', { class: 'ap-warn' }, '❄ 빙결 — 이번 턴 행동 불가'));
    if (tired0) ap.append(h('span', { class: 'ap-warn' }, '💤 교장의 명령 — 이번 턴은 대기 (다음 턴에 강화된 공격!)'));
    if (inst.st && inst.st.fear) ap.append(h('span', { class: 'ap-warn' }, '😱 놀람 — 다음 행동이 50% 확률로 실패'));
    ap.append(h('button', { class: 'danger', disabled: !hasEnemy || stun || tired0, onclick: () => startTargeting({ action: 'attack', from: hit.slot, want: 'enemy' }) }, `⚔ 공격 (${inst.effAtk})`));
    if (inst.ability) {
      const def = CS.META.abilities[inst.ability.kind], ab = inst.ability;
      const left = ab.uses ? ab.uses - (inst.used || 0) : Infinity, tired = !!(inst.st && inst.st.tired);
      const free = !!ab.free || !!def.free;
      const go = opt => {
        if (def.target === 'none') { if (confirm(`[${ab.name}] 사용? (턴이 넘어갑니다)`)) { clearSel(); act({ type: 'ability', from: hit.slot }); } }
        else startTargeting({ action: 'ability', from: hit.slot, want: def.target, free, opt });
      };
      ap.append(h('button', { class: 'gold', disabled: stun || sil || tired || left <= 0 || (def.target === 'enemy' && !hasEnemy && !free), title: def.desc.replace(/\{v\}/g, ab.value).replace(/\{vh\}/g, Math.ceil(ab.value / 2)).replace(/\{v2\}/g, ab.value2 != null ? ab.value2 : def.v2def).replace(/\{v4\}/g, Math.max(1, Math.round(ab.value / 4))), onclick: () => {
        if (def.choice) {
          const v = ab.value, v2 = ab.value2 != null ? ab.value2 : def.v2def;
          modal(`🗿 ${ab.name}`, h('div', {}, '어느 쪽을 고를까요?'), [
            [`A: 적에게 ${v} 데미지 후 산화`, 'danger', () => { go('a'); }],
            [`B: 적에게 ${Math.max(1, Math.round(v / 4))} + 아군 ${v2} 회복`, 'teal', () => { go('b'); }], ['취소', 'ghost']]);
        } else go();
      } }, sil ? `🔇 ${ab.name} (봉인)` : tired ? `💤 ${ab.name}` : left <= 0 ? `✦ ${ab.name} (다 씀)` : `✦ ${ab.name}${ab.uses ? ` (${left}/${ab.uses})` : ''}`));
    }
  } else if (inst.trap) {
    const tr = CS.META.triggers[inst.trigger.kind], ef = CS.META.trapEffects[inst.effect.kind] || CS.META.magics[inst.effect.kind];
    ap.append(h('span', { class: 'ap-trap' }, `⚠ 세트된 함정 · ${tr ? tr.icon + ' ' + tr.label : ''} → ${ef ? ef.label : ''} (자동 발동)`));
  } else {
    const def = CS.META.magics[inst.effect.kind];
    ap.append(h('button', { class: 'teal', disabled: view.magicLeft <= 0, onclick: () => {
      if (def.target === 'none') { clearSel(); act({ type: 'magic', slot: hit.slot }); }
      else if (def.pick) {
        const res = (view.sides[myIdx].reserveM || []);
        if (!res.length) return toast('예비 몬스터가 없어요', true);
        const row = h('div', { class: 'row wrap', style: 'justify-content:center' });
        const ov = modal(`${def.icon} ${def.label} — 들여보낼 예비 몬스터`, row, [['취소', 'ghost']]);
        res.forEach((id, k) => { const c = CS.CARDS.get(id); if (!c) return; const w = h('div', { class: 'gcard pick-res' }, cardEl(c), h('div', { class: 'gname' }, c.name));
          w.onclick = () => { ov.remove(); startTargeting({ action: 'magic', slot: hit.slot, want: 'ally', pick: k }); }; row.append(w); });
      }
      else startTargeting({ action: 'magic', slot: hit.slot, want: def.target });
    } }, view.magicLeft <= 0 ? '이번 턴 마법 다 씀' : `✦ ${def.icon} ${def.label} 사용`));
  }
  ap.append(h('button', { class: 'ghost sm', onclick: () => openViewer(card, inst) }, '🔍'), h('button', { class: 'ghost sm', onclick: clearSel }, '✕'));
}
const vCard = (id, v) => { const c = CS.CARDS.get(id); return c ? B.applyVariant(c, v) : null; };
function openViewerByHit(hit) {
  if (hit && hit.hidden) { toast('🂠 뒷면으로 세트된 카드… 함정일지도 모릅니다!'); return; }
  if (!hit || !hit.cardId) return;
  const inst = view && view.sides && view.sides[hit.side] ? findInst(hit.side, hit.kind, hit.slot) : null;
  openViewer(vCard(hit.cardId, inst && inst.variant), inst && inst.cardId === hit.cardId && hit.kind === 'm' ? inst : null);
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#viewer').classList.contains('hidden')) closeViewer();
    else if (!$('#rules').classList.contains('hidden')) $('#rules').classList.add('hidden');
    else clearSel();
  }
});

function showOver(v) {
  overShown = true;
  BGM.stop(); setTimeout(() => { if (cur === 'game' || cur === 'menu') BGM.play('menu'); }, 3500);
  const draw = v.winner === -1 || v.draw, win = !draw && v.winner === myIdx;
  if (v.spectator) {
    const op0 = $('#over-panel'); op0.innerHTML = ''; op0.classList.remove('hidden');
    op0.append(h('div', { class: 'ot px', style: 'color:#ffd77a' }, draw ? '🤝 무승부' : `🏆 ${v.players[v.winner] ? v.players[v.winner].name : ''} 승리!`), h('div', {}, v.overReason),
      h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => { op0.classList.add('hidden'); $('#over-back').classList.remove('hidden'); } }, '필드 보기'), h('button', { class: 'gold', onclick: leaveGame }, '로비로')));
    sfx('fanfare'); return;
  }
  sfx(win ? 'fanfare' : draw ? 'revive' : 'lose');
  const big = draw ? 'DRAW' : win ? 'VICTORY' : 'DEFEAT';
  const fl = fxNode('over ' + (draw ? 'draw' : win ? 'win' : 'lose'), 3200, h('div', { class: 'ov-rays' }), h('div', { class: 'ov-txt', 'data-t': big }, big));
  if (win) { const cf = h('div', { class: 'confetti' }); for (let i = 0; i < 90; i++) cf.append(h('i', { style: `left:${Math.random() * 100}%;background:hsl(${Math.random() * 360},90%,60%);animation-delay:${Math.random() * 0.8}s;animation-duration:${2 + Math.random() * 1.5}s` })); fl.append(cf); }
  const op = $('#over-panel'); op.innerHTML = ''; op.classList.add('hidden'); setTimeout(() => op.classList.remove('hidden'), 1800);
  op.append(h('div', { class: 'ot px', style: `color:${draw ? '#bfe3ff' : win ? '#ffd77a' : '#ff8a7a'}` }, draw ? '🤝 무승부' : win ? '🏆 승리!' : '패배…'),
    h('div', {}, v.overReason),
    v.tourney && draw ? h('div', { class: 'tour-rematch' }, '🔁 토너먼트는 무승부면 둘 다 탈락이 아니라 재경기예요! 잠시 뒤 새 경기방으로 자동 입장합니다') : '',
    h('div', { class: 'coins rw-total' }, `+💰 ${v.rewards ? v.rewards[myIdx] : 0}`),
    v.rewardDetail && v.rewardDetail.length ? h('div', { class: 'rw-list' }, ...v.rewardDetail.map(([l, c]) => h('div', { class: 'rw-it' }, h('span', {}, l), h('b', {}, c >= 0 ? `+${c}` : `${c}`)))) : '',
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => { op.classList.add('hidden'); $('#over-back').classList.remove('hidden'); } }, '필드 보기'), h('button', { class: 'gold', onclick: leaveGame }, '로비로'),
      v.ai ? h('button', { class: 'teal', onclick: () => { const lv = v.ai; leaveGame(); setTimeout(() => socket.emit('room:ai', { level: lv }, r => { if (r.error) toast(r.error, true); }), 150); } }, '🤖 한 판 더') : ''),
    v.ai ? h('div', { class: 'small dim' }, `오늘 AI 보상 ${v.aiToday} / ${v.aiCap}`) : '');
}
$('#ob-lobby').onclick = () => leaveGame();
$('#ob-result').onclick = () => { $('#over-back').classList.add('hidden'); $('#over-panel').classList.remove('hidden'); };
function leaveGame() {
  socket.emit('room:leave', {}); view = null; clearSel(); $('#over-back').classList.add('hidden');
  $('#over-panel').classList.add('hidden'); $('#tray-wrap').classList.add('hidden'); $('#phase-panel').classList.add('hidden'); $('#hover-card').classList.add('hidden');
  B.clearBoard(); setTimeout(() => B.demo(), 400);
  seenTray = new Set();
  show('menu'); refreshMe().catch(() => {});
}

/* ================= 호버 미리보기 ================= */
let hoverKey = '', hoverT = null, hoverHit = null;
function onHoverCard(hit) {
  const hc = $('#hover-card'); hoverHit = hit;
  clearTimeout(hoverT);
  if (hit && hit.hidden && cur === 'game') {
    hc.innerHTML = ''; hoverKey = 'hidden'; hc.append(h('div', { class: 'hc-back' }, h('b', {}, '?'), h('span', {}, '세트된 카드')), h('div', { class: 'hc-side' }, '상대의 함정일지도…'));
    hc.classList.remove('hidden'); return;
  }
  if (!hit || !hit.cardId || cur !== 'game') { hc.classList.add('hidden'); hoverKey = ''; return; }
  hoverT = setTimeout(() => {
    const inst = view && view.sides && view.sides[hit.side] ? findInst(hit.side, hit.kind, hit.slot) : null;
    const card = vCard(hit.cardId, inst && inst.variant); if (!card) return;
    const mi = hit.kind === 'm' && inst && inst.cardId === hit.cardId ? inst : null;
    const key = hit.iid + JSON.stringify(mi || {});
    if (key !== hoverKey) {
      hoverKey = key; hc.innerHTML = '';
      hc.append(cardEl(card, { inst: mi, tilt: false }));
      const sts = statusList(mi);
      if (sts.length) hc.append(h('div', { class: 'hc-sts' }, ...sts.map(s => h('span', { style: `color:${s.c}` }, `${s.i} ${s.l}`))));
      hc.append(h('div', { class: 'hc-side' }, hit.side === myIdx ? '내 카드' : '상대 카드'));
    }
    hc.classList.remove('hidden');
  }, 120);
}

/* ================= 카드 뷰어 ================= */
function closeViewer() { $('#viewer').classList.add('hidden'); }
$('#viewer .v-close').onclick = closeViewer;
$('#viewer').addEventListener('pointerdown', e => { if (e.target.id === 'viewer') closeViewer(); });
function openViewer(card, inst, print = null, vopt = {}) {
  if (!card) return;
  sfx('flip');
  const V = $('#viewer'); V.classList.remove('hidden');
  const spin = V.querySelector('.v-spin'); spin.innerHTML = '';
  const el = cardEl(card, { inst, back: true, tilt: false, print }); spin.append(el);
  el.classList.toggle('missing-v', !!vopt.missing);
  let ry = 0, rx = 0, drag = null, hov = { x: 0, y: 0 };
  el.classList.add('vt');                         // 뷰어에선 홀로가 오직 기울기를 따라감
  const apply = (anim) => {
    const tr = anim ? 'transform .7s cubic-bezier(.2,.9,.3,1.15)' : 'none';
    el.style.transition = tr;
    const RY = ry + hov.x * 22, RX = rx - hov.y * 18;   // 마우스를 올린 쪽이 살짝 눌림
    el.style.transform = `perspective(1100px) rotateX(${RX}deg) rotateY(${RY}deg)`;
    // 기울인 각도만큼 무지개 띠가 카드 위를 지나가고, 많이 기울일수록 진하게
    const sy = Math.sin(RY * Math.PI / 180), sx = Math.sin(RX * Math.PI / 180);
    const tilt = Math.min(1, Math.hypot(sy, sx) * 2.4);
    for (const n of el.querySelectorAll('.holo, .glare')) n.style.transition = anim ? 'background-position .7s, opacity .7s' : 'none';
    // 홀로 그라데이션이 한 장 안에서만 움직이게 0~100%로 부드럽게 눌러줌 (넘어가면 이음매가 끊겨 보였음)
    const soft = v => 50 + 50 * Math.tanh(v * 2.2);
    el.style.setProperty('--px', soft(sy).toFixed(1) + '%');
    el.style.setProperty('--py', soft(sx).toFixed(1) + '%');
    el.style.setProperty('--pxn', soft(sy).toFixed(1)); el.style.setProperty('--pyn', soft(sx).toFixed(1));
    el.style.setProperty('--gx', (100 - soft(sy)).toFixed(1) + '%');
    el.style.setProperty('--gy', (100 - soft(sx)).toFixed(1) + '%');
    el.style.setProperty('--hi', (0.18 + 1.0 * tilt).toFixed(3));
    el.style.setProperty('--ga', (0.15 + 0.75 * tilt).toFixed(3));
  };
  apply(false);
  spin.onpointerdown = e => { e.preventDefault(); hov = { x: 0, y: 0 }; drag = { x: e.clientX, y: e.clientY }; spin.setPointerCapture(e.pointerId); spin.style.cursor = 'grabbing'; };
  spin.onpointermove = e => {
    if (drag) { ry += (e.clientX - drag.x) * 0.6; rx = Math.max(-55, Math.min(55, rx - (e.clientY - drag.y) * 0.5)); /* 잡고 끄는 방향대로: 아래로 끌면 윗면이 앞으로 */ drag = { x: e.clientX, y: e.clientY }; apply(false); }
    else { const r = spin.getBoundingClientRect(); hov = { x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 }; apply(false); }
  };
  spin.onpointercancel = spin.onpointerup = () => { if (!drag) return; drag = null; spin.style.cursor = 'grab'; ry = Math.round(ry / 180) * 180; rx = 0; apply(true); };
  spin.onpointerleave = () => { if (!drag) { hov = { x: 0, y: 0 }; apply(true); } };

  const info = V.querySelector('.v-info'); info.innerHTML = '';
  const rc = RARITY_COLOR[card.rarity] || '#aaa';
  info.append(h('div', { class: 'vi-name' }, card.name),
    h('div', {}, h('span', { class: 'vi-tag', style: `background:${rc};color:#111` }, card.rarity), h('span', { class: 'vi-tag', style: `background:${card.type === 'trap' ? '#b02a6a' : card.type === 'magic' ? '#17a892' : '#b8352a'}` }, card.type === 'trap' ? '함정 카드' : card.type === 'magic' ? '마법 카드' : '몬스터 카드'),
      (card.holo || []).length ? h('span', { class: 'vi-tag', style: 'background:linear-gradient(90deg,#ff7ab6,#7ab6ff);color:#111' }, '✨ 홀로') : ''));
  if (card.type === 'monster') {
    info.append(h('div', { class: 'vi-stat' }, h('span', { style: 'color:#ff8a7a' }, `❤ ${inst ? `${inst.hp}/${inst.maxHp}` : card.hp}`), h('span', { style: 'color:#ffc36b' }, `⚔ ${inst ? inst.effAtk : card.atk}`), inst && inst.shield ? h('span', { style: 'color:#8fd0ff' }, `🛡 ${inst.shield}`) : ''));
  }
  const sts = statusList(inst);
  if (sts.length) info.append(h('div', { class: 'vi-sts' }, ...sts.map(s => h('span', { style: `border-color:${s.c};color:${s.c}` }, `${s.i} ${s.l}`))));
  for (const d of describe(card)) info.append(h('div', { class: 'vi-ef' }, h('b', { style: `color:${d.c}` }, `${d.i || ''} ${d.tag ? '[' + d.tag + '] ' : ''}${d.h}`), d.d));
  if (card.limited) info.append(h('div', { class: 'vi-lim' }, `🎀 한정판${card.maxCopies ? ` — 전체 ${card.maxCopies}장 중 ${card.issued || 0}장 배포됨` : ''}`));
  if (card.type === 'monster' && card.ability) info.append(h('div', { class: 'dim small' }, '특수능력은 자기 턴에 1번 사용할 수 있으며 공격으로 취급되어 턴이 넘어갑니다.'));
  if (card.desc) info.append(h('div', { class: 'dim', style: 'font-style:italic' }, card.desc));
  if (vopt.missing) {
    const inPacks = PACKS.filter(p => p.pool.includes(card.id)).map(p => p.name);
    info.append(h('div', { class: 'vi-miss' }, '🔒 아직 없는 카드예요', inPacks.length ? h('div', { class: 'small' }, `나오는 곳: ${inPacks.join(', ')}`) : h('div', { class: 'small dim' }, '이벤트·한정 카드일 수 있어요')));
  } else if (!inst && ME && ME.collection[card.id]) {
    const xp = (ME.mastery || {})[card.id] || 0, lv = mastLv(card.id), T = CS.META.mastery || [], nx = T[lv];
    info.append(h('div', { class: 'vi-mast' }, h('b', {}, '⭐ 숙련도 ', h('span', { class: 'mstars-in m' + lv }, '★'.repeat(lv) + '☆'.repeat(5 - lv))),
      h('div', { class: 'small dim' }, nx ? `대전에 낼수록 올라요 (이기면 2배) — 다음 별까지 ${nx - xp}` : '최고 숙련도! 황금 별 달성')));
  }
  const baseId = card.id.split('~')[0], base = CS.CARDS.get(baseId) || card;
  if (card.variantName) info.append(h('div', { class: 'vi-var' }, `★ 특별 일러스트 「${card.variantName}」`));
  if (card.set) info.append(h('div', { class: 'dim small' }, `📦 ${card.set}`));
  if (card.fx || card.frame) info.append(h('div', { class: 'dim small' }, [card.frame ? `🖼 ${FRAME_NAMES[card.frame]} 프레임` : '', card.fx ? `${FX_NAMES[card.fx]} 이펙트` : ''].filter(Boolean).join(' · ')));
  if (print) info.append(h('div', { class: 'vi-serial' }, h('b', {}, serialText(print)), ...serialTags(print).map(([t, k]) => h('span', { class: 'stag-in st-' + k }, t)),
    h('div', { class: 'dim small' }, `획득: ${{ pack: '카드팩', starter: '스타터', gift: '선물', coupon: '쿠폰', market: '거래소', trade: '1:1 거래', tourney: '토너먼트 상품', legacy: '기존 보유' }[print.src] || print.src} · ${new Date(print.at).toLocaleDateString()}`)));
  // 보유한 시리얼 목록
  const mine = ME ? (ME.prints || []).filter(p => keyOf(p) === card.id).sort((a, b) => a.n - b.n) : [];
  if (mine.length && !inst) {
    const list = h('div', { class: 'pr-list' });
    const SRC = { pack: '카드팩', starter: '스타터', gift: '선물', coupon: '쿠폰', market: '거래소', trade: '거래', tourney: '토너먼트', legacy: '기존' };
    for (const p of mine) {
      const pr = prMax(p);
      list.append(h('div', { class: 'pr-row' + (print && print.p === p.p ? ' on' : '') + (p.v ? ' var' : '') },
        h('b', { class: 'pr-n', onclick: () => openViewer(card, null, pr) }, serialText(pr)),
        ...serialTags(pr).map(([t, k]) => h('span', { class: 'stag-in st-' + k }, t)),
        h('span', { class: 'pr-v' }, SRC[p.src] || ''),
        h('span', { class: 'grow' }),
        h('button', { class: 'ghost xs' + ((ME.showcase || []).includes(p.p) ? ' on' : ''), title: '내 바인더 맨 위에 자랑하기 (최대 3장)', onclick: () => toggleShowcase(p.p, card, pr) }, (ME.showcase || []).includes(p.p) ? '🏆 해제' : '🏆 자랑'),
        h('button', { class: 'ghost xs', onclick: () => sellPrint(pr, base) }, '🏷 판매'),
        h('button', { class: 'ghost xs', onclick: () => auctionPrint(pr, base) }, '🔨 경매')));
    }
    info.append(h('div', { class: 'small', style: 'margin-top:6px' }, `보유 ${mine.length}장 — 번호를 눌러 그 카드 보기`), list);
  }
}
async function toggleShowcase(pid, card, pr) {
  let sc = (ME.showcase || []).slice();
  if (sc.includes(pid)) sc = sc.filter(x => x !== pid); else { if (sc.length >= 3) return toast('쇼케이스는 3장까지예요. 하나를 먼저 해제하세요', true); sc.push(pid); }
  try { ME = (await api('/api/showcase', { body: { pids: sc } })).user; toast(sc.includes(pid) ? '🏆 쇼케이스에 올렸어요 — 다른 사람이 내 바인더를 보면 맨 위에 보여요' : '쇼케이스에서 내렸어요'); openViewer(card, null, pr); if (cur === 'coll' && collMode === 'coll') renderCollView(); } catch (e) { toast(e.message, true); }
}
// 시리얼 표시용: 발행 한도(한정판·특별판) 붙이기
function prMax(p) { const base = CS.CARDS.get(p.c); if (!base) return p; const v = p.v ? (base.variants || []).find(x => x.id === p.v) : null; return { ...p, max: v ? v.max : (base.limited ? base.maxCopies : 0) }; }
function sellPrint(pr, card) {
  const inp = h('input', { type: 'number', min: 1, value: { N: 30, R: 80, SR: 250, UR: 800, LR: 3000 }[card.rarity] || 100 });
  modal('🏷 거래소에 판매', h('div', {}, h('div', {}, `${card.name} · ${serialText(pr)}`), h('div', { class: 'dim small' }, `판매되면 수수료 ${Math.round(CS.META.rules.MARKET_FEE * 100)}%를 뺀 코인을 받아요. 판매 중엔 덱에서 빠집니다.`), fld('가격 (코인)', inp)),
    [['판매 등록', 'gold', async () => { try { ME = (await api('/api/market/list', { body: { pid: pr.p, price: +inp.value } })).user; updateTop(); toast('거래소에 올렸어요'); closeViewer(); if (cur === 'coll') { deckEdit = { monsters: ME.deck.monsters.slice(), magics: ME.deck.magics.slice() }; renderColl(); } } catch (e) { toast(e.message, true); return false; } }], ['취소', 'ghost']]);
}

function auctionPrint(pr, card) {
  const base = { N: 30, R: 80, SR: 250, UR: 800, LR: 3000 }[card.rarity] || 100;
  const st = h('input', { type: 'number', min: 1, value: Math.round(base * 0.6) }), bo = h('input', { type: 'number', min: 0, value: base * 3 });
  const hr = sel_([['1', '1시간'], ['6', '6시간'], ['24', '24시간']], '6', () => {});
  modal('🔨 경매에 올리기', h('div', {}, h('div', {}, `${card.name} · ${serialText(pr)}`),
    h('div', { class: 'dim small' }, `가장 높게 부른 사람에게 팔려요. 입찰금은 미리 맡겨두고, 밀리면 바로 돌려받아요. 끝나기 1분 전 입찰이 들어오면 1분 연장! (수수료 ${Math.round(CS.META.rules.MARKET_FEE * 100)}%)`),
    fld('시작가', st), fld('즉시 구매가 (0 = 없음)', bo), fld('기간', hr)),
    [['경매 시작', 'gold', async () => { try { ME = (await api('/api/auctions/create', { body: { pid: pr.p, start: +st.value, buyout: +bo.value, hours: +hr.value } })).user; updateTop(); toast('🔨 경매를 시작했어요'); closeViewer(); if (cur === 'coll') openColl(); } catch (e) { toast(e.message, true); return false; } }], ['취소', 'ghost']]);
}
const leftTime = ms => { if (ms <= 0) return '마감'; const m = Math.floor(ms / 60e3); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : m >= 1 ? `${m}분` : `${Math.ceil(ms / 1000)}초`; };
async function renderAuctions(b) {
  let L = []; try { L = (await api('/api/auctions')).auctions; } catch (e) { return toast(e.message, true); }
  let flt = 'all';
  const g = h('div', { class: 'grid' });
  const tabs = h('div', { class: 'tabs sm' }, ...[['all', '전체'], ['ending', '⏰ 곧 마감'], ['mine', '내 경매'], ['bid', '내 입찰']].map(([k, l]) => h('button', { class: k === flt ? 'on' : '', onclick: e => { flt = k; [...tabs.children].forEach(x => x.classList.toggle('on', x === e.target)); draw(); } }, l)));
  b.append(h('div', { class: 'row wrap' }, tabs, h('span', { class: 'dim small' }, '컬렉션에서 카드를 열고 🔨 경매 버튼으로 올릴 수 있어요. 최고가보다 5% 이상 더 불러야 해요.')), g);
  const draw = () => {
    g.innerHTML = '';
    let ls = L.filter(a => flt === 'mine' ? a.sellerName === ME.name : flt === 'bid' ? a.top && a.top.mine : flt === 'ending' ? a.ends - Date.now() < 3600e3 : true).sort((x, y) => x.ends - y.ends);
    if (!ls.length) g.append(h('div', { class: 'dim' }, '진행 중인 경매가 없어요.'));
    for (const a of ls) {
      const mine = a.sellerName === ME.name, inp = h('input', { type: 'number', class: 'auc-in', value: a.minBid, min: a.minBid, onclick: e => e.stopPropagation() });
      g.append(prTile(a.pr, [
        h('div', { class: 'auc-top' }, a.top ? `🔨 ${a.top.amt} ${a.top.mine ? '(내 입찰!)' : '· ' + a.top.name}` : `시작가 ${a.start}`),
        h('div', { class: 'auc-t dim small', 'data-ends': a.ends }, `⏳ ${leftTime(a.ends - Date.now())} · 입찰 ${a.bids}회`),
        a.buyout ? h('div', { class: 'small', style: 'color:#8aff9a' }, `즉시 구매 ${a.buyout}`) : '',
        mine ? (a.top ? h('div', { class: 'dim small' }, '내 경매') : h('button', { class: 'ghost xs', onclick: async e => { e.stopPropagation(); try { ME = (await api('/api/auctions/cancel', { body: { id: a.id } })).user; toast('경매를 취소했어요'); renderMarket(); } catch (er) { toast(er.message, true); } } }, '취소'))
          : h('div', { class: 'row auc-row', onclick: e => e.stopPropagation() }, inp, h('button', { class: 'gold xs', onclick: async () => {
            try { const r = await api('/api/auctions/bid', { body: { id: a.id, amount: +inp.value } }); ME = r.user; updateTop(); sfx(r.won ? 'rare' : 'coin'); toast(r.won ? '🎉 즉시 구매 성공!' : '입찰했어요! 밀리면 코인은 돌려받아요'); renderMarket(); } catch (er) { toast(er.message, true); } } }, '입찰'),
            a.buyout ? h('button', { class: 'teal xs', onclick: async () => { if (!confirm(`${a.buyout} 코인에 바로 살까요?`)) return; try { const r = await api('/api/auctions/bid', { body: { id: a.id, amount: a.buyout } }); ME = r.user; updateTop(); sfx('rare'); toast('🎉 즉시 구매 성공!'); renderMarket(); } catch (er) { toast(er.message, true); } } }, '즉구') : '')]));
    }
  };
  draw();
  clearInterval(renderAuctions.t); renderAuctions.t = setInterval(() => { if (cur !== 'market' || mkTab !== 'auc') return clearInterval(renderAuctions.t); $$('.auc-t').forEach(el => { el.firstChild.textContent = `⏳ ${leftTime(+el.dataset.ends - Date.now())}` + el.firstChild.textContent.replace(/^⏳ [^·]*/, ''); }); }, 1000);
}

/* ================= 상점 ================= */
async function openShop() {
  show('shop'); updateTop();
  try { PACKS = (await api('/api/packs')).packs; } catch (e) { toast(e.message, true); }
  const L = $('#shop-list'); L.innerHTML = '';
  if (!PACKS.length) L.append(h('div', { class: 'dim' }, '판매 중인 카드팩이 없습니다. 운영자 모드에서 만들어 주세요.'));
  for (const p of PACKS) {
    const pk = packEl(p);
    const rates = Object.entries(p.rates || {}).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(' · ');
    const pool = p.pool.filter(id => CS.CARDS.has(id)), have = pool.filter(id => ME.collection[id]).length, done = (ME.packDone || []).includes(p.id);
    const hasHigh = pool.some(id => ['UR', 'LR'].includes(CS.CARDS.get(id).rarity)), pity = (ME.pity || {})[p.id] || 0, PITY = CS.META.rules.PITY;
    L.append(h('div', { class: 'pack-card' }, pk,
      h('div', { class: 'pack-desc' }, p.desc || ''),
      h('div', { class: 'pack-meta' }, `${p.size}장 · ${pool.length}종 수록`),
      h('div', { class: 'rates' }, rates),
      h('div', { class: 'bar-l' }, `📖 도감 ${have}/${pool.length}`, h('div', { class: 'bar' }, h('i', { style: `width:${pool.length ? have / pool.length * 100 : 0}%` }))),
      hasHigh ? h('div', { class: 'bar-l pity' }, `⭐ 천장 ${pity}/${PITY} (UR 이상 확정까지)`, h('div', { class: 'bar' }, h('i', { style: `width:${Math.min(100, pity / PITY * 100)}%` }))) : '',
      have === pool.length && pool.length && !done ? h('button', { class: 'teal sm', onclick: async () => { try { const r = await api(`/api/packs/${p.id}/complete`, { body: {} }); ME = r.user; updateTop(); sfx('fanfare'); toast(`📖 도감 완성! 💰${r.coins} + 🎫1`); openShop(); } catch (e) { toast(e.message, true); } } }, '🎉 도감 완성 보상 받기') : done ? h('div', { class: 'small', style: 'color:#8aff9a' }, '✔ 도감 완성') : '',
      h('div', { class: 'row' }, h('button', { class: 'ghost sm', onclick: () => showPool(p) }, '구성 보기'),
        ME.tickets > 0 ? h('button', { class: 'teal sm', onclick: () => openPack(p, true) }, `🎫 교환권 (${ME.tickets})`) : '',
        h('button', { class: 'gold', onclick: () => openPack(p) }, `개봉 💰${p.price}`))));
  }
}
function packEl(p, big) {
  const el = h('div', { class: 'pack' + (big ? ' big shake' : ''), style: `--pc:${p.color}` },
    h('div', { class: 'pack-foil' }), h('div', { class: 'pack-emb' }, '🃏'), h('div', { class: 'pack-name px' }, p.name));
  el.addEventListener('pointermove', e => { const r = el.getBoundingClientRect(); el.style.setProperty('--ry', ((e.clientX - r.left) / r.width - 0.5) * 24 + 'deg'); el.style.setProperty('--rx', (0.5 - (e.clientY - r.top) / r.height) * 18 + 'deg'); });
  el.addEventListener('pointerleave', () => { el.style.removeProperty('--ry'); el.style.removeProperty('--rx'); });
  return el;
}
function showPool(p) {
  const ov = $('#opening'); ov.innerHTML = ''; ov.classList.remove('hidden');
  const g = h('div', { class: 'grid', style: 'width:min(1000px,94vw);max-height:76vh;overflow:auto' });
  p.pool.map(id => CS.CARDS.get(id)).filter(Boolean).sort((a, b) => 'NRSRURLR'.indexOf(b.rarity) - 'NRSRURLR'.indexOf(a.rarity)).forEach(c => {
    const w = h('div', { class: 'gcard', onclick: () => openViewer(c) }, cardEl(c), h('div', { class: 'gname' }, c.name)); g.append(w);
  });
  ov.append(h('h2', { class: 'px' }, p.name + ' 구성'), g, h('button', { class: 'gold', onclick: () => ov.classList.add('hidden') }, '닫기'));
}
let packBusy = false, packSession = 0;
async function openPack(p, ticket = false) {
  if (packBusy) return;            // 개봉 버튼 연타로 두 번 구매되는 것 방지
  packBusy = true;
  let res;
  try { res = await api(`/api/packs/${p.id}/open`, { body: { ticket } }); }
  catch (e) { toast(e.message, true); packBusy = false; return; }
  packBusy = false;
  ME = res.user; updateTop(); sfx('coin');
  const session = ++packSession;   // 이전 개봉 연출이 새 화면에 끼어들지 않게
  const ov = $('#opening'); ov.innerHTML = ''; ov.classList.remove('hidden');
  const pk = packEl(p, true); pk.append(h('div', { class: 'pack-tip' }, '눌러서 개봉!'));
  ov.append(pk);
  let torn = false;
  pk.onclick = () => {
    if (torn) return;              // 팩을 여러 번 눌러도 한 번만 개봉
    torn = true; pk.onclick = null;
    sfx('flip'); pk.classList.remove('shake'); pk.classList.add('tear');
    { const r = pk.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + r.height / 2, ['#ffe08a', '#fff', p.color, '#ff8fc0', '#7ad6ff'], 90, 1.2); }
    setTimeout(() => {
      if (session !== packSession) return;
      ov.innerHTML = '';
      const row = h('div', { class: 'open-row' });
      const RANK = { N: 0, R: 1, SR: 2, UR: 3, LR: 4 };
      const ws = res.cards.map((id, i) => {
        const pr = (res.prints || [])[i], c0 = CS.CARDS.get(id), c = pr && pr.v ? B.applyVariant(c0, pr.v) : c0;
        const vv = pr && pr.v ? (c0.variants || []).find(x => x.id === pr.v) : null;
        const prx = pr ? { ...pr, max: vv ? vv.max : (c0.limited ? c0.maxCopies : 0) } : null;
        const special = !!(pr && (pr.v || pr.n === 1 || serialTags(prx).length));
        const BC = pr && pr.v ? '#7affd8' : { SR: '#c77dff', UR: '#ffd75e', LR: '#ff6fa5' }[c.rarity] || '#fff';
        const w = h('div', { class: 'open-card flipped' + (pr && pr.v ? ' has-var' : ''), style: `animation-delay:${i * 110}ms;--bc:${BC}` }, h('div', { class: 'beam' }), cardEl(c, { back: true, print: prx }));
        w.onclick = () => {
          if (w.classList.contains('flipped')) {
            w.classList.remove('flipped');
            if (pr && pr.v) { w.append(h('div', { class: 'var-burst' }, '✦ SPECIAL ART ✦')); }
            if (special && RANK[c.rarity] < 2) { sfx('rare'); const r = w.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + r.height / 2, ['#7affd8', '#fff', '#ffe08a'], 50, 0.8); }
            else if (RANK[c.rarity] >= 2) {
              sfx('rare'); w.classList.add('rare-' + c.rarity);
              const r = w.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + r.height / 2, c.rarity === 'LR' ? ['#ff7ab6', '#ffd56a', '#7affc8', '#7ab6ff', '#c87aff'] : [BC, '#fff', '#ffe08a'], c.rarity === 'SR' ? 40 : 80, c.rarity === 'SR' ? 0.6 : 1);
            } else sfx('flip');
          } else openViewer(c, null, prx);
        };
        row.append(w); return w;
      });
      const again = h('button', { class: 'teal', onclick: () => { again.disabled = true; openPack(p); } }, `한 팩 더 💰${p.price}`);
      ov.append(h('div', { class: 'dim' }, `카드를 눌러 뒤집으세요 · ${res.cards.length}장`), row,
        h('div', { class: 'open-btns' },
          h('button', { onclick: () => ws.forEach((w, i) => setTimeout(() => w.classList.contains('flipped') && w.click(), i * 160)) }, '모두 뒤집기'),
          h('button', { class: 'gold', onclick: () => { ov.classList.add('hidden'); } }, '확인'),
          again));
    }, 560);
  };
}

/* ================= 컬렉션 / 덱 ================= */
let deckEdit = null, collFilter = 'all', collMode = 'coll', collQ = '', editSlot = 0;
// 📁 덱 프리셋 줄: 칸 고르기 · 새 덱 · 이름 바꾸기 · 지우기 · 이 덱으로 대전
function renderPresets() {
  const box = $('#dk-presets'); if (!box) return; box.innerHTML = '';
  const D = ME.decks || [], MAXP = CS.META.rules.DECK_PRESETS || 8;
  const dirty = () => { const d = D[editSlot]; return !d || d.monsters.join() !== deckEdit.monsters.join() || d.magics.join() !== deckEdit.magics.join(); };
  const go = async i => {
    if (i === editSlot) return;
    if (dirty() && !confirm('지금 덱에 저장 안 한 변경이 있어요. 버리고 다른 덱으로 갈까요?')) return;
    if (!D[i]) { try { ME = (await api('/api/decks/use', { body: { slot: i } })).user; } catch (e) { return toast(e.message, true); } }
    editSlot = i; const d = ME.decks[i]; deckEdit = { monsters: d.monsters.slice(), magics: d.magics.slice() }; sfx('flip'); renderColl();
  };
  D.forEach((d, i) => { if (d) box.append(h('button', { class: 'dkp' + (i === editSlot ? ' on' : '') + (i === ME.deckSlot ? ' act' : ''), title: i === ME.deckSlot ? '대전에 쓰는 덱' : '', onclick: () => go(i) }, i === ME.deckSlot ? '⚔ ' : '', d.name, h('small', {}, ` ${d.monsters.length + d.magics.length}`))); });
  const free = [...Array(MAXP).keys()].find(i => !D[i]);
  if (free != null) box.append(h('button', { class: 'dkp add', onclick: () => go(free) }, '＋ 새 덱'));
  const cur0 = D[editSlot];
  box.append(h('div', { class: 'dkp-tools' },
    h('button', { class: 'ghost xs', onclick: async () => { const n = prompt('덱 이름', cur0 ? cur0.name : ''); if (!n) return; try { ME = (await api('/api/decks/rename', { body: { slot: editSlot, name: n } })).user; renderColl(); } catch (e) { toast(e.message, true); } } }, '✏ 이름'),
    h('button', { class: 'ghost xs', onclick: async () => { if (!confirm(`[${cur0 ? cur0.name : ''}] 덱을 지울까요?`)) return; try { ME = (await api('/api/decks/delete', { body: { slot: editSlot } })).user; editSlot = ME.deckSlot; deckEdit = { monsters: ME.deck.monsters.slice(), magics: ME.deck.magics.slice() }; renderColl(); } catch (e) { toast(e.message, true); } } }, '🗑 지우기'),
    editSlot !== ME.deckSlot ? h('button', { class: 'teal xs', onclick: async () => {
      if (dirty()) return toast('먼저 💾 덱 저장을 눌러 주세요', true);
      try { const r = await api('/api/decks/use', { body: { slot: editSlot } }); ME = r.user; toast(r.ready ? `⚔ 이제 [${ME.decks[editSlot].name}] 덱으로 대전해요` : '이 덱은 아직 카드가 부족해서 대전할 수 없어요', !r.ready); renderColl(); } catch (e) { toast(e.message, true); } } }, '⚔ 이 덱으로 대전') : h('span', { class: 'small dkp-act' }, '⚔ 대전에 쓰는 덱')));
}
async function openColl(mode) {
  if (mode) collMode = mode;
  show('coll');
  await refreshMe();
  if (!PACKS.length) { try { PACKS = (await api('/api/packs')).packs; } catch (e) {} }
  editSlot = ME.deckSlot || 0;
  deckEdit = { monsters: ME.deck.monsters.slice(), magics: ME.deck.magics.slice() };
  setCollMode(collMode);
}
function setCollMode(m) {
  collMode = m;
  $$('#cl-mode button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  $('#cl-view-coll').classList.toggle('hidden', m !== 'coll'); $('#cl-view-deck').classList.toggle('hidden', m !== 'deck');
  $('#cl-title').textContent = m === 'coll' ? '📚 컬렉션' : '🃏 덱 편집';
  sfx('flip'); m === 'coll' ? renderCollView() : renderColl();
}
$$('#cl-mode button').forEach(b => b.onclick = () => setCollMode(b.dataset.m));
$('#cl-q').oninput = e => { collQ = e.target.value.trim().toLowerCase(); collMode === 'coll' ? renderCollView() : renderColl(); };
$('#cv-missing').onchange = () => renderCollView();
$('#cv-sort').onchange = () => renderCollView();
const mastLv = id => { let l = 0; for (const t of CS.META.mastery || []) if (((ME.mastery || {})[id] || 0) >= t) l++; return l; };
const starsEl = id => { const l = mastLv(id); return l ? h('div', { class: 'mstars m' + l, title: `숙련도 ★${l} (${(ME.mastery || {})[id] || 0}경험)` }, '★'.repeat(l)) : ''; };
const passFilter = c => c && (collFilter === 'all' || (collFilter === 'special' ? !!c.variantName : c.type === collFilter)) && (!collQ || c.name.toLowerCase().includes(collQ));
// 📚 보는 용도의 컬렉션: 전체 도감 + 수집률 + 세트 + 숙련도
function renderCollView() {
  const all = [...CS.CARDS.values()].filter(c => !c.id.includes('~') && !c.hidden);
  const ownedBase = new Set(Object.keys(ME.collection).map(k => k.split('~')[0]));
  const R = ['N', 'R', 'SR', 'UR', 'LR'], st = $('#cv-stats'); st.innerHTML = '';
  const have = all.filter(c => ownedBase.has(c.id)).length, pct = all.length ? Math.round(have / all.length * 100) : 0;
  st.append(
    h('div', { class: 'cv-big' }, h('div', { class: 'cv-ring', style: `--p:${pct}` }, h('b', {}, pct + '%')), h('div', {}, h('div', { class: 'px' }, `수집 ${have} / ${all.length}`), h('div', { class: 'dim small' }, '서로 다른 카드 기준'))),
    h('div', { class: 'cv-rar' }, ...R.map(r => { const t = all.filter(c => c.rarity === r), n = t.filter(c => ownedBase.has(c.id)).length; return t.length ? h('div', { class: 'cv-rb' }, h('span', { style: `color:${RARITY_COLOR[r]}` }, r), h('i', {}, h('u', { style: `width:${n / t.length * 100}%;background:${RARITY_COLOR[r]}` })), h('small', {}, `${n}/${t.length}`)) : ''; })),
    h('div', { class: 'cv-score' }, h('div', { class: 'dim small' }, '컬렉션 점수'), h('div', { class: 'px gold-t' }, (ME.stats.score || 0).toLocaleString()), h('div', { class: 'small' }, `⭐ ★5 카드 ${ME.stats.mastery5 || 0}장 · 특별판 ${ME.stats.variants || 0}장`)));
  // 세트(카드팩) 앨범
  const sets = $('#cv-sets'); sets.innerHTML = '';
  for (const p of PACKS) {
    const pool = p.pool.filter(id => CS.CARDS.get(id)); if (!pool.length) continue;
    const n = pool.filter(id => ownedBase.has(id)).length, done = (ME.packDone || []).includes(p.id);
    sets.append(h('div', { class: 'cv-set' + (done ? ' done' : ''), style: `--pc:${p.color || '#8a5a2b'}` }, h('b', {}, p.name), h('i', {}, h('u', { style: `width:${n / pool.length * 100}%` })), h('small', {}, done ? '✔ 완성' : `${n}/${pool.length}`),
      n === pool.length && !done ? h('button', { class: 'teal sm', onclick: async () => { try { const r = await api(`/api/packs/${p.id}/complete`, { body: {} }); ME = r.user; updateTop(); sfx('fanfare'); toast(`📖 세트 완성! 💰${r.coins} + 🎫1`); renderCollView(); } catch (e) { toast(e.message, true); } } }, '🎉 보상') : ''));
  }
  // 도감 그리드
  const G = $('#cv-grid'); G.innerHTML = '';
  const showMissing = $('#cv-missing').checked, sort = $('#cv-sort').value;
  const lastAt = id => Math.max(0, ...(ME.prints || []).filter(p => keyOf(p) === id).map(p => p.at || 0));
  let items = [];
  for (const c of all) {
    if (!passFilter(c)) continue;
    const keys = Object.keys(ME.collection).filter(k => k === c.id || k.startsWith(c.id + '~'));
    if (!keys.length) { if (showMissing && collFilter !== 'special') items.push({ c, n: 0 }); continue; }
    for (const k of keys) { const kc = CS.CARDS.get(k); if (kc && passFilter(kc)) items.push({ c: kc, n: ME.collection[k] }); }
  }
  const S = { rar: (a, b) => RANKS[a.c.rarity] - RANKS[b.c.rarity] || a.c.name.localeCompare(b.c.name), name: (a, b) => a.c.name.localeCompare(b.c.name),
    mast: (a, b) => mastLv(b.c.id) - mastLv(a.c.id) || ((ME.mastery || {})[b.c.id] || 0) - ((ME.mastery || {})[a.c.id] || 0), cnt: (a, b) => b.n - a.n, new: (a, b) => lastAt(b.c.id) - lastAt(a.c.id) };
  items.sort((a, b) => (!!b.n - !!a.n) || S[sort](a, b));
  if (!items.length) G.append(h('div', { class: 'dim' }, '조건에 맞는 카드가 없어요'));
  for (const { c, n } of items) {
    if (!n) {
      const w = h('div', { class: 'gcard missing' }, h('div', { class: 'miss-card', style: `--rc:${RARITY_COLOR[c.rarity]}` }, h('div', { class: 'miss-q' }, '?'), h('div', { class: 'miss-r' }, c.rarity)), h('div', { class: 'gname dim' }, c.name));
      w.onclick = () => openViewer(c, null, null, { missing: true }); G.append(w); continue;
    }
    const best = (ME.prints || []).filter(p => keyOf(p) === c.id).sort((a, b) => a.n - b.n)[0], bpr = best ? prMax(best) : null;
    const w = h('div', { class: 'gcard view r-' + c.rarity }, h('div', { class: 'cnt' }, `x${n}`), c.variantName ? h('div', { class: 'varcnt' }, '★ 특별') : '', starsEl(c.id),
      (ME.showcase || []).some(pid => (ME.prints || []).some(p => p.p === pid && keyOf(p) === c.id)) ? h('div', { class: 'sc-badge', title: '쇼케이스' }, '🏆') : '',
      cardEl(c, { print: bpr }), h('div', { class: 'gname' }, c.name));
    w.onclick = () => openViewer(c, null, bpr);
    G.append(w);
  }
}
$$('#cl-filter button').forEach(b => b.onclick = () => { collFilter = b.dataset.f; $$('#cl-filter button').forEach(x => x.classList.toggle('on', x === b)); collMode === 'coll' ? renderCollView() : renderColl(); });
const RANKS = { LR: 0, UR: 1, SR: 2, R: 3, N: 4 };
function usedCount(id) { return deckEdit.monsters.filter(x => x === id).length + deckEdit.magics.filter(x => x === id).length; }
function renderColl() {
  const G = $('#cl-grid'); G.innerHTML = '';
  const owned = Object.entries(ME.collection).map(([id, n]) => ({ c: CS.CARDS.get(id), n })).filter(x => passFilter(x.c))
    .sort((a, b) => (a.c.type === b.c.type ? 0 : a.c.type === 'monster' ? -1 : 1) || RANKS[a.c.rarity] - RANKS[b.c.rarity] || a.c.name.localeCompare(b.c.name));
  if (!owned.length) G.append(h('div', { class: 'dim' }, '카드가 없습니다. 카드팩을 뽑아보세요!'));
  for (const { c, n } of owned) {
    const used = usedCount(c.id);
    const best = (ME.prints || []).filter(p => keyOf(p) === c.id).sort((a, b) => a.n - b.n)[0];
    const bpr = best ? prMax(best) : null;
    const look = e => { e.stopPropagation(); openViewer(c, null, bpr); };
    const w = h('div', { class: 'gcard' + (used >= n ? ' full' : '') }, h('div', { class: 'cnt' }, `x${n}`), c.variantName ? h('div', { class: 'varcnt' }, '★ 특별') : '', used ? h('div', { class: 'indeck' }, `덱 ${used}`) : '',
      starsEl(c.id), cardEl(c, { print: bpr }), h('div', { class: 'gname' }, c.name), h('button', { class: 'g-look', title: '자세히 보기 · 시리얼 목록', onclick: look, onpointerdown: e => e.stopPropagation() }, '🔍'));
    w.onclick = () => {
      if (usedCount(c.id) >= n) return toast('보유한 장수를 모두 넣었습니다', true);
      const arr = c.type === 'monster' ? deckEdit.monsters : deckEdit.magics;
      if (deckEdit.monsters.length + deckEdit.magics.length >= CS.META.rules.DECK_MAX) return toast(`덱은 몬스터·마법 합쳐서 최대 ${CS.META.rules.DECK_MAX}장이에요`, true);
      arr.push(c.id); sfx('click'); renderColl();
    };
    w.addEventListener('contextmenu', e => { e.preventDefault(); openViewer(c, null, bpr); });
    let lp; w.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') lp = setTimeout(() => openViewer(c, null, bpr), 520); });
    w.addEventListener('pointerup', () => clearTimeout(lp));
    G.append(w);
  }
  const list = (arr, el, cntEl) => {
    el.innerHTML = '';
    const cnt = {}; arr.forEach(id => cnt[id] = (cnt[id] || 0) + 1);
    Object.entries(cnt).forEach(([id, n]) => {
      const c = CS.CARDS.get(id); if (!c) return;
      el.append(h('div', { class: 'deck-row', style: `border-left-color:${RARITY_COLOR[c.rarity]}`, title: '클릭해서 1장 빼기', onclick: () => { arr.splice(arr.indexOf(id), 1); renderColl(); } },
        h('span', {}, c.emoji || ''), h('span', {}, c.name), h('span', { class: 'n' }, `x${n}`)));
    });
    const N = arr.length, ok = N >= CS.META.rules.DECK_MIN;
    cntEl.textContent = `${N}장`; cntEl.style.color = ok ? '#8aff9a' : '#ff8a7a';
  };
  list(deckEdit.monsters, $('#dk-m'), $('#dk-mc'));
  list(deckEdit.magics, $('#dk-g'), $('#dk-gc'));
  renderPresets();
  const tot = deckEdit.monsters.length + deckEdit.magics.length, MX = CS.META.rules.DECK_MAX;
  $('#dk-tot').textContent = `${tot} / ${MX}장`; $('#dk-tot').style.color = tot >= MX ? '#ffd75e' : '#cfe8ff';
}
$('#dk-save').onclick = async () => {
  try { const r = await api('/api/deck', { body: { ...deckEdit, slot: editSlot, name: ((ME.decks || [])[editSlot] || {}).name } }); ME = r.user; toast(!r.ready ? '저장했지만 몬스터·마법 각각 5장 이상이어야 대전할 수 있어요' : r.active ? '덱 저장 완료! 이 덱으로 대전해요' : '덱 저장 완료! (대전에 쓰려면 ⚔ 이 덱으로 대전)'); sfx('coin'); renderColl(); }
  catch (e) { toast(e.message, true); }
};
$('#dk-auto').onclick = () => {
  for (const [id, n] of Object.entries(ME.collection)) {
    const c = CS.CARDS.get(id); if (!c) continue;
    const arr = c.type === 'monster' ? deckEdit.monsters : deckEdit.magics;
    while (usedCount(id) < n && deckEdit.monsters.length + deckEdit.magics.length < CS.META.rules.DECK_MAX) arr.push(id);
  }
  renderColl();
};
$('#dk-clear').onclick = () => { deckEdit = { monsters: [], magics: [] }; renderColl(); };

/* ================= 🎨 꾸미기 상점 ================= */
let cosTab = 'back';
$$('#cos-tabs button').forEach(b => b.onclick = () => { cosTab = b.dataset.k; $$('#cos-tabs button').forEach(x => x.classList.toggle('on', x === b)); renderCos(); });
async function openCos() { show('cos'); await refreshMe(); renderCos(); }
const ownsCos = d => d.price === 0 || ((ME.cos || {}).own || []).includes(d.id);
function renderCos() {
  $('.cos-coins').textContent = `💰 ${ME.coins}`;
  const G = $('#cos-grid'); G.innerHTML = '';
  const list = (CS.META.cosmetics || []).filter(d => d.kind === cosTab);
  G.append(h('div', { class: 'cos-help dim small' }, { back: '카드 뒷면은 내 덱 더미·뒤집힌 함정·뽑는 카드에 보이고, 상대도 내 뒷면을 봐요.', table: '테이블 펠트는 내 쪽 판의 색이에요. 상대 쪽은 상대가 고른 색으로 보여요.', emote: '대전 중 😀 이모트 버튼으로 보낼 수 있어요.', taunt: '대전 중 상대에게 말풍선으로 날리는 도발 대사예요.' }[cosTab]));
  for (const d of list) {
    const own = ownsCos(d), eq = (ME.cos || {})[d.kind] === d.id;
    let prev;
    if (d.kind === 'back') { const cv = drawBack(d, 180, 252); prev = h('img', { class: 'cos-back', src: cv.toDataURL() }); }
    else if (d.kind === 'table') prev = h('div', { class: 'cos-table', style: `background:radial-gradient(ellipse at 50% 35%,${d.c1},${d.c2})` }, h('i', {}), h('i', {}), h('i', {}));
    else if (d.kind === 'emote') prev = h('div', { class: 'cos-emo' }, h('span', {}, d.icon), h('small', {}, d.name));
    else prev = h('div', { class: 'cos-taunt' }, `“${d.name}”`);
    G.append(h('div', { class: 'cos-item' + (eq ? ' eq' : '') + (own ? ' own' : '') }, prev, h('div', { class: 'cos-name' }, d.kind === 'emote' || d.kind === 'taunt' ? (own ? '✔ 보유' : '') : d.name),
      own ? (['back', 'table'].includes(d.kind) ? (eq ? h('div', { class: 'cos-eq' }, '✔ 사용 중') : h('button', { class: 'teal sm', onclick: () => cosAct('equip', d) }, '장착')) : h('div', { class: 'cos-eq' }, d.price ? '보유 중' : '기본'))
        : h('button', { class: 'gold sm', disabled: ME.coins < d.price, onclick: () => cosAct('buy', d) }, `💰 ${d.price}`)));
  }
}
async function cosAct(kind, d) {
  if (kind === 'buy' && !confirm(`[${d.name}] 을(를) ${d.price} 코인에 살까요?`)) return;
  try { ME = (await api('/api/cos/' + kind, { body: { id: d.id } })).user; updateTop(); sfx(kind === 'buy' ? 'rare' : 'click'); toast(kind === 'buy' ? '🎨 구매 완료!' : '장착했어요'); B.setSkins && B.setSkins(ME.cos); renderCos(); } catch (e) { toast(e.message, true); }
}

/* ================= 😀 이모트 ================= */
let emoMuted = localStorage.getItem('hc_emo_mute') === '1';
$('#b-emote').onclick = () => {
  const W = $('#emote-wheel'); if (!W.classList.contains('hidden')) return W.classList.add('hidden');
  W.innerHTML = '';
  const mine = (CS.META.cosmetics || []).filter(d => (d.kind === 'emote' || d.kind === 'taunt') && ownsCos(d));
  W.append(h('div', { class: 'ew-emo' }, ...mine.filter(d => d.kind === 'emote').map(d => h('button', { class: 'ew-b', title: d.name, onclick: () => sendEmote(d) }, d.icon))),
    h('div', { class: 'ew-tau' }, ...mine.filter(d => d.kind === 'taunt').map(d => h('button', { class: 'ew-t', onclick: () => sendEmote(d) }, d.name))),
    h('label', { class: 'small dim' }, h('input', { type: 'checkbox', checked: emoMuted, onchange: e => { emoMuted = e.target.checked; localStorage.setItem('hc_emo_mute', emoMuted ? '1' : '0'); } }), ' 상대 이모트 숨기기'),
    h('div', { class: 'small dim' }, '🎨 꾸미기 상점에서 더 많은 이모트·도발 대사를 살 수 있어요'));
  W.classList.remove('hidden');
};
function sendEmote(d) { $('#emote-wheel').classList.add('hidden'); socket.emit('game:emote', { id: d.id }, r => { if (r && r.error) toast(r.error, true); }); }
function showEmote(m) {
  const mine = m.side === myIdx; if (!mine && emoMuted) return;
  const d = (CS.META.cosmetics || []).find(x => x.id === m.id); if (!d) return;
  const el = $(mine ? '#emo-me' : '#emo-op');
  el.innerHTML = ''; el.append(d.kind === 'emote' ? h('span', { class: 'eb-i' }, d.icon) : h('span', { class: 'eb-t' }, d.name), h('small', {}, m.name));
  el.classList.remove('hidden', 'pop'); void el.offsetWidth; el.classList.add('pop'); sfx(d.kind === 'emote' ? 'click' : 'whoosh');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

/* ================= 거래소 ================= */
let mkTab = 'buy', mkQ = '', trDraft = null;
$$('#mk-tabs button').forEach(b => b.onclick = () => { mkTab = b.dataset.t; renderMarket(); });
async function openMarket() { show('market'); await refreshMe(); renderMarket(); }
const prCard = pr => { const c = CS.CARDS.get(pr.c); return c ? B.applyVariant(c, pr.v) : null; };
function prTile(pr, extra = [], onclick) {
  const c = prCard(pr); if (!c) return h('div');
  const w = h('div', { class: 'gcard mk-tile' + (pr.v ? ' var' : '') }, cardEl(c, { print: pr }), h('div', { class: 'gname' }, c.name), ...extra);
  w.onclick = onclick || (() => openViewer(c, null, pr));
  return w;
}
async function renderMarket() {
  $$('#mk-tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === mkTab));
  const b = $('#mk-body'); b.innerHTML = ''; updateTop();
  if (mkTab === 'buy' || mkTab === 'sell') {
    let L = []; try { L = (await api('/api/market')).listings; } catch (e) { toast(e.message, true); }
    const mine = mkTab === 'sell';
    L = L.filter(l => mine ? l.seller === ME.id : l.seller !== ME.id);
    let flt = 'all', sort = 'new';
    const q = h('input', { placeholder: '🔎 카드 이름', value: mkQ, oninput: e => { mkQ = e.target.value; draw(); } });
    const tabs = h('div', { class: 'tabs' }, ...[['all', '전체'], ['var', '✦ 특별 일러스트'], ['low', '🥇 낮은 번호(≤10)'], ['UR', 'UR+']].map(([k, l]) => h('button', { class: k === flt ? 'on' : '', onclick: e => { flt = k; tabs.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === e.target)); draw(); } }, l)));
    const so = sel_([['new', '최신순'], ['cheap', '싼 순'], ['exp', '비싼 순'], ['num', '번호순']], sort, v => { sort = v; draw(); });
    const g = h('div', { class: 'grid' });
    b.append(h('div', { class: 'row wrap' }, q, tabs, so, h('span', { class: 'dim small' }, mine ? '내가 올린 카드 — 눌러서 판매 취소' : `판매 수수료 ${Math.round(CS.META.rules.MARKET_FEE * 100)}% · 시리얼 번호는 그대로 옮겨갑니다`)), g);
    const draw = () => {
      g.innerHTML = '';
      let ls = L.filter(l => { const c = CS.CARDS.get(l.pr.c); if (!c) return false; if (mkQ && !c.name.includes(mkQ.trim())) return false;
        if (flt === 'var') return !!l.pr.v; if (flt === 'low') return l.pr.n <= 10; if (flt === 'UR') return ['UR', 'LR'].includes(c.rarity); return true; });
      ls.sort((a, b) => sort === 'cheap' ? a.price - b.price : sort === 'exp' ? b.price - a.price : sort === 'num' ? a.pr.n - b.pr.n : b.at - a.at);
      if (!ls.length) g.append(h('div', { class: 'dim' }, mine ? '판매 중인 카드가 없어요. 컬렉션에서 카드를 길게 눌러 🏷 판매하세요.' : '올라온 카드가 없어요.'));
      for (const l of ls) g.append(prTile(l.pr, [h('div', { class: 'mk-price' }, `💰 ${l.price}`), h('div', { class: 'mk-seller dim small' }, mine ? '' : l.sellerName),
        mine ? h('button', { class: 'ghost xs', onclick: async e => { e.stopPropagation(); try { ME = (await api('/api/market/cancel', { body: { id: l.id } })).user; toast('판매를 취소했어요'); renderMarket(); } catch (er) { toast(er.message, true); } } }, '판매 취소')
          : h('button', { class: 'gold xs', disabled: ME.coins < l.price, onclick: async e => { e.stopPropagation();
            const c = CS.CARDS.get(l.pr.c); if (!confirm(`[${c.name}] ${serialText(l.pr)} 을(를) ${l.price} 코인에 살까요?`)) return;
            try { ME = (await api('/api/market/buy', { body: { id: l.id } })).user; sfx('rare'); toast('구매 완료!'); openViewer(prCard(l.pr), null, l.pr); renderMarket(); } catch (er) { toast(er.message, true); } } }, '구매')]));
    };
    draw();
  } else if (mkTab === 'auc') renderAuctions(b);
  else if (mkTab === 'trade') renderTrades(b);
  else renderPlayers(b);
}
async function renderPlayers(b, pick) {
  let P = []; try { P = (await api('/api/players')).players; } catch (e) { toast(e.message, true); }
  const q = h('input', { placeholder: '🔎 닉네임' }), list = h('div', { class: 'pl-list' });
  const draw = () => { list.innerHTML = ''; for (const p of P.filter(p => !q.value || p.name.toLowerCase().includes(q.value.toLowerCase())))
    list.append(h('div', { class: 'pl-row', onclick: () => openBinder(p.name) }, p.title ? h('span', { class: 'ttl' }, p.title) : '', h('b', {}, p.name), h('span', { class: 'dim small' }, ` 카드 ${p.cards}장 · ${p.wins}승`), h('span', { class: 'grow' }), h('span', { class: 'pl-score' }, `💯 ${(p.score || 0).toLocaleString()}`))); };
  q.oninput = draw; draw();
  b.append(h('div', { class: 'dim small' }, '다른 플레이어의 바인더(수집첩)를 구경하고 원하는 카드로 거래를 제안할 수 있어요.'), q, list);
}
async function openBinder(name) {
  let r; try { r = await api('/api/binder/' + encodeURIComponent(name)); } catch (e) { return toast(e.message, true); }
  const b = $('#mk-body'); b.innerHTML = '';
  const g = h('div', { class: 'grid' });
  const sorted = r.prints.filter(p => CS.CARDS.has(p.c)).sort((a, b) => (b.v ? 1 : 0) - (a.v ? 1 : 0) || RANKS[CS.CARDS.get(a.c).rarity] - RANKS[CS.CARDS.get(b.c).rarity] || a.n - b.n);
  for (const p of sorted) g.append(prTile(p));
  const sc = (r.showcase || []).filter(p => CS.CARDS.has(p.c));
  const show = sc.length ? h('div', { class: 'showcase' }, h('div', { class: 'sc-t px' }, '🏆 쇼케이스'), h('div', { class: 'sc-row' }, ...sc.map(p => prTile(p)))) : '';
  b.append(h('div', { class: 'row wrap' }, h('button', { class: 'ghost sm', onclick: () => renderMarket() }, '← 목록'), h('h3', { style: 'margin:0' }, `📒 ${r.title ? '[' + r.title + '] ' : ''}${r.name}의 바인더`), h('span', { class: 'dim' }, `${r.prints.length}장 · ${r.wins}승 ${r.losses}패`),
    h('span', { class: 'pl-score' }, `💯 컬렉션 ${(r.score || 0).toLocaleString()}점`),
    h('span', { class: 'grow' }), h('button', { class: 'gold', onclick: () => tradeComposer(r) }, '🤝 이 사람과 거래 제안')), show, g);
}
function tradeComposer(other) {
  const give = new Set(), want = new Set();
  const gc = h('input', { type: 'number', min: 0, value: 0 }), wc = h('input', { type: 'number', min: 0, value: 0 }), msg = h('input', { placeholder: '한마디 (선택)', maxlength: 80 });
  const pick = (prints, set) => {
    const g = h('div', { class: 'grid pick-grid' });
    for (const p of prints.filter(p => CS.CARDS.has(p.c))) {
      const t = prTile(p, [], () => { set.has(p.p) ? set.delete(p.p) : set.add(p.p); t.classList.toggle('picked', set.has(p.p)); sfx('click'); });
      g.append(t);
    }
    return g;
  };
  const body = h('div', { class: 'tr-comp' },
    h('div', { class: 'tr-col' }, h('h4', {}, '🎁 내가 줄 카드'), pick(ME.prints, give), fld('+ 코인', gc)),
    h('div', { class: 'tr-col' }, h('h4', {}, `🙏 ${other.name}에게 받을 카드`), pick(other.prints, want), fld('+ 코인', wc)), msg);
  const ov = modal(`🤝 ${other.name}에게 거래 제안`, body, [['제안 보내기', 'gold', async () => {
    try { await api('/api/trades', { body: { to: other.name, give: [...give], want: [...want], giveCoins: +gc.value, wantCoins: +wc.value, msg: msg.value } }); toast('거래를 제안했어요!'); sfx('coin'); mkTab = 'trade'; renderMarket(); }
    catch (e) { toast(e.message, true); return false; } }], ['취소', 'ghost']]);
  ov.classList.add('wide');
}
async function renderTrades(b) {
  let T = []; try { T = (await api('/api/trades')).trades; } catch (e) { toast(e.message, true); }
  b.append(h('div', { class: 'row' }, h('span', { class: 'dim small grow' }, '거래 상대를 찾으려면 "👥 바인더 구경" 탭에서 플레이어를 고르세요.'), h('button', { class: 'ghost sm', onclick: () => { mkTab = 'players'; renderMarket(); } }, '👥 거래 상대 찾기')));
  if (!T.length) b.append(h('div', { class: 'dim', style: 'margin-top:20px' }, '진행 중인 거래가 없어요.'));
  const ST = { open: '대기 중', done: '✅ 완료', declined: '거절됨', cancelled: '취소됨', failed: '무효' };
  for (const t of T) {
    const inc = t.to === ME.id;
    const side = (arr, coins) => h('div', { class: 'tr-side' }, ...arr.map(p => p.gone ? h('div', { class: 'dim small' }, '(사라진 카드)') : prTile(p)), coins ? h('div', { class: 'coins' }, `💰 ${coins}`) : '', !arr.length && !coins ? h('div', { class: 'dim small' }, '없음') : '');
    b.append(h('div', { class: 'panel tr-card' + (t.status === 'open' ? '' : ' closed') },
      h('div', { class: 'row' }, h('b', {}, inc ? `📥 ${t.fromName} → 나` : `📤 나 → ${t.toName}`), h('span', { class: 'dim small' }, new Date(t.at).toLocaleString()), h('span', { class: 'grow' }), h('span', { class: 'tr-st' }, ST[t.status])),
      t.msg ? h('div', { class: 'dim' }, `“${t.msg}”`) : '',
      h('div', { class: 'tr-sides' }, h('div', {}, h('div', { class: 'small' }, `${t.fromName} 이(가) 줌`), side(t.give, t.giveCoins)), h('div', { class: 'tr-arrow' }, '⇄'), h('div', {}, h('div', { class: 'small' }, `${t.toName} 이(가) 줌`), side(t.want, t.wantCoins))),
      t.status === 'open' ? h('div', { class: 'row' }, ...(inc ? [
        h('button', { class: 'gold', onclick: async () => { try { ME = (await api(`/api/trades/${t.id}/accept`, { body: {} })).user; sfx('fanfare'); toast('거래 성사!'); renderMarket(); } catch (e) { toast(e.message, true); } } }, '✔ 수락'),
        h('button', { class: 'danger', onclick: async () => { try { await api(`/api/trades/${t.id}/decline`, { body: {} }); renderMarket(); } catch (e) { toast(e.message, true); } } }, '거절')]
        : [h('button', { class: 'ghost', onclick: async () => { try { await api(`/api/trades/${t.id}/cancel`, { body: {} }); renderMarket(); } catch (e) { toast(e.message, true); } } }, '제안 취소')])) : ''));
  }
}

/* ================= 토너먼트 ================= */
async function openTour() { show('tour'); await refreshMe(); renderTour(); }
async function renderTour() {
  const b = $('#tr-body'); let T = [];
  try { T = (await api('/api/tourneys')).tourneys; } catch (e) { toast(e.message, true); }
  b.innerHTML = '';
  if (!T.length) b.append(h('div', { class: 'dim', style: 'margin:30px;text-align:center' }, '아직 열린 토너먼트가 없어요. 운영자가 열면 알림이 와요!'));
  for (const t of T) {
    const inn = t.players.some(p => p.uid === ME.id);
    const box = h('div', { class: 'panel tour-card ' + t.status },
      h('div', { class: 'row wrap' }, h('h3', { class: 'px', style: 'margin:0' }, `🏆 ${t.name}`),
        h('span', { class: 'tour-st' }, { open: '참가 모집 중', running: '진행 중', done: '종료' }[t.status]),
        h('span', { class: 'dim' }, `${t.players.length}/${t.size}명 · 참가비 💰${t.fee}`),
        h('span', { class: 'tour-rule' }, `🎯 ${t.winScore || 5}점내기`),
        h('span', { class: 'grow' }),
        t.status === 'open' ? (inn ? h('button', { class: 'ghost', onclick: async () => { try { ME = (await api(`/api/tourneys/${t.id}/leave`, { body: {} })).user; updateTop(); renderTour(); } catch (e) { toast(e.message, true); } } }, '참가 취소')
          : h('button', { class: 'gold', onclick: async () => { try { ME = (await api(`/api/tourneys/${t.id}/join`, { body: {} })).user; updateTop(); sfx('coin'); toast('참가 신청 완료! 시작하면 알림이 와요'); renderTour(); } catch (e) { toast(e.message, true); } } }, '참가 신청')) : ''),
      h('div', { class: 'tour-prizes' },
        h('span', { class: 'tp g1' }, `🥇 우승 💰${t.prizeCoins}${t.prizeCardName ? ' + 🃏' + t.prizeCardName : ''}`),
        h('span', { class: 'tp g2' }, `🥈 준우승 💰${t.prize2}${t.prize2CardName ? ' + 🃏' + t.prize2CardName : ''}`),
        h('span', { class: 'tp g3' }, `🥉 3위(2명) 💰${t.prize3}${t.prize3CardName ? ' + 🃏' + t.prize3CardName : ''}`),
        h('span', { class: 'tp gp' }, `🎗 참가상 💰${t.partCoins}`)),
      t.places ? h('div', { class: 'tour-champ' }, `👑 우승 ${t.places[1] || '-'}  ·  🥈 ${t.places[2] || '-'}  ·  🥉 ${(t.places[3] || []).join(', ') || '-'}`) : t.champion ? h('div', { class: 'tour-champ' }, `👑 우승: ${t.champion}`) : '',
      t.status === 'open' ? h('div', { class: 'dim small' }, '참가자: ' + (t.players.map(p => p.name).join(', ') || '아직 없음')) : '');
    if (t.rounds && t.rounds.length) {
      const br = h('div', { class: 'bracket' });
      let total = 0; for (let n0 = t.players.length; n0 > 1; n0 = Math.ceil(n0 / 2)) total++;   // 전체 라운드 수 (홀수면 1명 부전승)
      t.rounds.forEach((r, ri) => {
        const col = h('div', { class: 'br-col' }, h('div', { class: 'br-h' }, ri === total - 1 ? '결승' : ri === total - 2 ? '준결승' : `${ri + 1}라운드`));
        r.forEach(m => {
          const me = (m.a && m.a.uid === ME.id) || (m.b && m.b.uid === ME.id);
          const pl = p => h('div', { class: 'br-p' + (p && m.w === p.uid ? ' win' : m.w && p ? ' lose' : '') + (p && p.uid === ME.id ? ' me' : '') }, p ? p.name : '— 부전승 —');
          col.append(h('div', { class: 'br-m' + (me ? ' mine' : '') }, pl(m.a), pl(m.b),
            me && !m.w && m.code ? h('button', { class: 'gold xs', onclick: () => joinCode(m.code) }, '⚔ 경기 입장') : '',
            !me && !m.w && m.code && (t.live || []).includes(m.code) ? h('button', { class: 'teal xs', onclick: () => spectate(m.code) }, '👀 관전') : ''));
        });
        br.append(col);
      });
      box.append(br);
    }
    b.append(box);
  }
}

/* ================= 출석 · 업적 · 칭호 ================= */
async function openAch() { show('ach'); await refreshMe(); renderAch(); }
function renderAch() {
  const b = $('#ac-body'); b.innerHTML = ''; updateTop();
  const d = ME.daily || {}, streak = d.canClaim ? ((d.last && d.last === new Date(Date.now() + 9 * 3600e3 - 86400e3).toISOString().slice(0, 10)) ? d.streak : 0) : d.streak;
  const days = h('div', { class: 'daily-row' });
  for (let i = 1; i <= 7; i++) {
    const got = i <= (streak % 7 || (streak && !d.canClaim ? 7 : 0)) && !(d.canClaim && streak % 7 === 0 && streak);
    days.append(h('div', { class: 'daily-d' + (got ? ' got' : '') + (i === 7 ? ' big' : '') }, h('b', {}, `${i}일`), h('span', {}, i === 7 ? '💰+🎫' : `💰${100 + i * 25}`)));
  }
  b.append(h('div', { class: 'panel ach-daily' }, h('h3', { class: 'px' }, '📅 출석 체크'), h('div', { class: 'dim small' }, `연속 ${d.streak || 0}일 · 7일마다 팩 교환권 🎫 지급`), days,
    h('button', { class: 'gold big', disabled: !d.canClaim, onclick: async () => { try { const r = await api('/api/daily', { body: {} }); ME = r.user; sfx('fanfare'); toast(`출석 ${r.streak}일차! 💰${r.coins}${r.ticket ? ' + 🎫 교환권' : ''}`); confetti(innerWidth / 2, innerHeight / 3, ['#ffe08a', '#fff', '#7affd8'], 70, 1); renderAch(); } catch (e) { toast(e.message, true); } } }, d.canClaim ? '✔ 오늘 출석하기' : '오늘 출석 완료')));
  // 칭호
  const tsel = sel_([['', '(칭호 없음)'], ...(ME.titles || []).map(t => [t, t])], ME.title || '', async v => { try { ME = (await api('/api/title', { body: { title: v } })).user; toast('칭호를 바꿨어요'); updateTop(); } catch (e) { toast(e.message, true); } });
  b.append(h('div', { class: 'panel ach-title' }, h('h3', { class: 'px' }, '🏷 내 칭호'), h('div', { class: 'dim small' }, '업적과 토너먼트 우승으로 칭호를 얻어요. 대전 화면에 내 이름 위에 표시됩니다.'), tsel));
  // 업적
  const st = ME.stats || {}, list = h('div', { class: 'ach-list' });
  for (const a of CS.META.achievements) {
    const v = st[a.stat] || 0, got = (ME.claimed || []).includes(a.id), can = !got && v >= a.goal;
    list.append(h('div', { class: 'ach-it' + (got ? ' got' : can ? ' can' : '') },
      h('div', { class: 'ach-i' }, a.icon), h('div', { class: 'grow' }, h('b', {}, a.label), h('div', { class: 'dim small' }, a.desc + (a.title ? ` · 칭호 「${a.title}」` : '')),
        h('div', { class: 'bar' }, h('i', { style: `width:${Math.min(100, v / a.goal * 100)}%` })), h('div', { class: 'small dim' }, `${Math.min(v, a.goal)} / ${a.goal}`)),
      got ? h('span', { class: 'small', style: 'color:#8aff9a' }, '✔ 받음') : h('button', { class: can ? 'gold sm' : 'ghost sm', disabled: !can, onclick: async () => { try { const r = await api(`/api/achieve/${a.id}`, { body: {} }); ME = r.user; sfx('fanfare'); toast(`🎖️ ${a.label} 달성! 💰${r.coins}${r.title ? ` · 칭호 「${r.title}」` : ''}`); renderAch(); } catch (e) { toast(e.message, true); } } }, `💰${a.coins}`)));
  }
  b.append(h('h3', { class: 'px', style: 'margin:14px 4px 6px' }, `🎖️ 업적 ${(ME.claimed || []).length}/${CS.META.achievements.length}`), list);
}

/* ================= 운영자 ================= */
let adTab = 'edit', ed = null, adPack = null;
async function openAdmin() {
  show('admin');
  if (!adminToken) return renderAdminLogin();
  renderAdmin();
}
function renderAdminLogin() {
  const b = $('#ad-body'); b.innerHTML = '';
  const inp = h('input', { type: 'password', placeholder: '운영자 비밀번호' });
  const go = async () => {
    try { const r = await api('/api/admin/login', { body: { password: inp.value } }); adminToken = r.adminToken; sessionStorage.setItem('ca_admin', adminToken); toast('운영자 모드 진입'); renderAdmin(); }
    catch (e) { toast(e.message, true); }
  };
  inp.addEventListener('keydown', e => e.key === 'Enter' && go());
  b.append(h('div', { class: 'panel login-box', style: 'margin:10vh auto' }, h('h2', { class: 'px' }, '운영자 인증'), inp, h('button', { class: 'gold', onclick: go }, '들어가기')));
}
$$('#ad-tabs button').forEach(b => b.onclick = () => { adTab = b.dataset.t; renderAdmin(); });
function adminErr(e) { if (e.status === 403) { adminToken = null; sessionStorage.removeItem('ca_admin'); renderAdminLogin(); } toast(e.message, true); }
async function renderAdmin() {
  $$('#ad-tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === adTab));
  if (!ADM_CARDS.length || adTab !== 'edit') await adminLoad();
  if (!adminToken) return;
  if (adTab === 'edit') renderEditor();
  else if (adTab === 'cards') renderCardList();
  else if (adTab === 'packs') await renderPacks();
  else if (adTab === 'data') await renderData();
  else if (adTab === 'tour') await renderAdminTour();
  else await renderUsers();
  if (adTab !== 'data') storageWarn();
}

const holoDefault = (i) => ({ on: false, pattern: i ? 'sparkle' : 'rainbow', palette: i ? 'gold' : 'rainbow', intensity: 0.7, area: i ? 'art' : 'all', custom: '', customData: null });
function blankEd(type = 'monster') {
  return { id: null, type, name: '', rarity: 'N', emoji: '🐲', bg: '#3a4a6a', desc: '', image: '', imageData: null, removeImage: false,
    hp: 6, atk: 2, traits: [], ability: null, effect: type === 'trap' ? { kind: 'counter', value: 3 } : { kind: 'damage', value: 2 }, trigger: { kind: 'on_attacked' }, holo: [holoDefault(0), holoDefault(1)],
    limited: false, maxCopies: 0, code: '', packIds: [], starter: false, issued: 0, fx: '', frame: '', frameCustom: null, set: '', variants: [], pvVar: -1 };
}
const blankVar = () => ({ id: null, name: '특별 일러스트', image: '', imageData: null, weight: 5, max: 0, fx: 'sparkle', frame: 'gold', bg: '', holo: [{ ...holoDefault(0), on: true }], serials: 0 });
function edFromCard(c) {
  const e = blankEd(c.type);
  Object.assign(e, { id: c.id, name: c.name, rarity: c.rarity, emoji: c.emoji, bg: c.bg, desc: c.desc || '', image: c.image || '',
    limited: !!c.limited, maxCopies: c.maxCopies || 0, code: c.code || '', issued: c.issued || 0, fx: c.fx || '', frame: c.frame || '', frameCustom: c.frameCustom || null, set: c.set || '',
    variants: (c.variants || []).map(v => ({ ...v, imageData: null, holo: [0].map(i => v.holo && v.holo[i] ? { on: true, ...v.holo[i], customData: null } : { ...holoDefault(0), on: false }) })) });
  if (c.type === 'monster') { e.hp = c.hp; e.atk = c.atk; e.traits = c.traits.map(t => ({ ...t })); e.ability = c.ability ? { ...c.ability } : null; }
  else { e.effect = { ...c.effect }; if (c.trigger) e.trigger = { ...c.trigger }; }
  e.holo = [0, 1].map(i => c.holo && c.holo[i] ? { on: true, ...c.holo[i], customData: null } : holoDefault(i));
  e.packIds = PACKS.filter(p => p.pool.includes(c.id)).map(p => p.id);
  e.starter = ADM_STARTER.includes(c.id);
  return e;
}
let pvN = 0, ADM_STARTER = [], ADM_CARDS = [];
const DEF_FRAME = () => ({ c1: '#d8a02a', c2: '#3a2000', c3: '#fff0c0', gem: '#ffd75e', pattern: 'vine', shine: 0.6, glow: false });
function edToCard(e, preview) {
  const c = { id: preview ? '__pv' : e.id, v: preview ? ++pvN : 0, type: e.type, name: e.name || '이름 없는 카드', rarity: e.rarity, emoji: e.emoji, bg: e.bg, desc: e.desc,
    image: preview ? (e.imageData || (e.removeImage ? '' : e.image)) : e.image,
    limited: e.limited, maxCopies: +e.maxCopies || 0, code: e.code, issued: e.issued,
    holo: e.holo.filter(l => l.on).map(l => ({ pattern: l.pattern, palette: l.palette, intensity: +l.intensity, area: l.area, custom: preview ? (l.customData || l.custom) : l.custom })),
    fx: e.fx, frame: e.frame, frameCustom: e.frame === 'custom' ? (e.frameCustom || DEF_FRAME()) : null, set: e.set,
    variants: e.variants.map(v => ({ id: v.id, name: v.name, weight: +v.weight, max: +v.max, fx: v.fx, frame: v.frame, bg: v.bg,
      image: preview ? (v.imageData || v.image) : v.image, imageData: preview ? undefined : v.imageData,
      holo: v.holo.filter(l => l.on).map(l => ({ pattern: l.pattern, palette: l.palette, intensity: +l.intensity, area: l.area, custom: preview ? (l.customData || l.custom) : l.custom })),
      holoData: preview ? undefined : v.holo.filter(l => l.on).map(l => l.customData || null), serials: v.serials || 0 })) };
  if (e.type === 'monster') { c.hp = +e.hp; c.atk = +e.atk; c.traits = e.traits.map(t => (t.value2 != null ? { kind: t.kind, value: +t.value, value2: +t.value2 } : { kind: t.kind, value: +t.value })); c.ability = e.ability ? { ...e.ability, value: +e.ability.value } : null; }
  else { c.effect = { kind: e.effect.kind, value: +e.effect.value }; if (e.type === 'trap') c.trigger = { kind: e.trigger.kind }; }
  return c;
}
function readImage(file, max, type) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => { const im = new Image(); im.onload = () => {
      const s = Math.min(1, max / Math.max(im.width, im.height));
      const c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL(type, 0.92));
    }; im.onerror = rej; im.src = fr.result; };
    fr.onerror = rej; fr.readAsDataURL(file);
  });
}
let pvTimer = null;
function schedulePreview() { clearTimeout(pvTimer); pvTimer = setTimeout(renderPreview, 120); }
// 홀로를 칠할 때 밑그림으로 깔 카드 (홀로 없이)
async function guideUrl(vi) {
  const prev = ed.pvVar; ed.pvVar = vi; const c = { ...pvCard(), holo: [] }; ed.pvVar = prev;
  return canvasUrl(await renderCard({ ...c, id: c.id + '_guide' + Date.now() }, null));
}
function pvCard() { const c = edToCard(ed, true); const v = c.variants[ed.pvVar]; return v ? { ...c, id: c.id + '~' + ed.pvVar + '_' + pvN, image: v.image || c.image, holo: v.holo.length ? v.holo : c.holo, fx: v.fx || c.fx, frame: v.frame || c.frame, bg: v.bg || c.bg, variantName: v.name } : c; }
function renderPreview() {
  const pv = $('#ad-pv'); if (!pv) return; pv.innerHTML = ''; pv.append(cardEl(pvCard()));
  const vs = $('#ad-pvsel'); if (vs) { vs.innerHTML = ''; [['-1', '기본 일러스트'], ...ed.variants.map((v, i) => [String(i), '★ ' + v.name])].forEach(([k, l]) => vs.append(h('button', { class: 'xs ' + (String(ed.pvVar) === k ? 'gold' : 'ghost'), onclick: () => { ed.pvVar = +k; renderPreview(); } }, l))); }
}
const sel_ = (opts, val, on) => { const s = h('select', { onchange: e => on(e.target.value) }); for (const [k, v] of opts) s.append(h('option', { value: k, selected: k === val }, v)); return s; };
const num = (val, on, min = 0, max = 99) => h('input', { type: 'number', value: val, min, max, oninput: e => on(e.target.value) });
const fld = (label, el) => h('div', { class: 'fld' }, h('label', {}, label), el);
// 효과 고르기: 아이콘 + 이름 + 설명이 보이는 큰 선택 목록
function effectPicker(dict, val, on, allowNone) {
  const wrap = h('div', { class: 'efp' });
  const q = h('input', { placeholder: '🔎 효과 검색 (예: 독, 회복, 은신)', class: 'efp-q' });
  const list = h('div', { class: 'efp-list' });
  const draw = () => {
    list.innerHTML = '';
    const items = Object.entries(dict).filter(([k, d]) => !q.value || (d.label + d.desc).includes(q.value.trim()));
    if (allowNone) list.append(h('div', { class: 'efp-it' + (!val ? ' on' : ''), onclick: () => on('') }, h('span', { class: 'efp-i' }, '∅'), h('div', {}, h('b', {}, '없음'))));
    for (const [k, d] of items) list.append(h('div', { class: 'efp-it' + (k === val ? ' on' : ''), onclick: () => on(k) },
      h('span', { class: 'efp-i' }, d.icon || '•'), h('div', {}, h('b', {}, d.label, d.target ? h('small', { class: 'efp-t' }, { enemy: '적 지정', ally: '아군 지정', none: '대상 없음' }[d.target]) : ''), h('div', { class: 'small dim' }, d.desc.replace(/\{v\}/g, 'N').replace(/\{vh\}/g, 'N/2').replace(/\{v2\}/g, 'M').replace(/\{v4\}/g, 'N/4')))));
  };
  q.oninput = draw; draw();
  wrap.append(q, list); return wrap;
}

function renderEditor() {
  if (!ed) ed = blankEd();
  const M = CS.META, b = $('#ad-body'); b.innerHTML = '';
  const up = () => schedulePreview();
  const form = h('div', { class: 'ad-form' });
  form.append(h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, ed.id ? `✏️ 카드 수정 — ${ed.name}` : '✚ 새 카드 만들기'),
    h('div', { class: 'grow' }), ed.id ? h('button', { class: 'ghost sm', onclick: () => { ed = blankEd(); renderEditor(); } }, '+ 새 카드') : '',
    h('button', { class: 'ghost sm', onclick: () => { adTab = 'cards'; renderAdmin(); } }, '기존 카드 불러와 수정')));

  // 1. 기본 정보
  const s1 = h('fieldset', {}, h('legend', {}, '① 기본 정보'));
  s1.append(h('div', { class: 'fgrid' },
    fld('종류', sel_([['monster', '⚔ 몬스터 카드'], ['magic', '✦ 마법 카드'], ['trap', '⚠ 함정 카드']], ed.type, v => {
      const was = ed.type; ed.type = v;
      if (v === 'trap' && was !== 'trap') ed.effect = { kind: 'counter', value: 3 };
      if (v === 'magic' && !M.magics[ed.effect.kind]) ed.effect = { kind: 'damage', value: 2 };
      renderEditor(); })),
    fld('카드 이름 (길이 제한 없음)', h('input', { value: ed.name, placeholder: '예: 해피 드래곤', oninput: e => { ed.name = e.target.value; up(); } })),
    fld('레어도', sel_(M.rarities.map(r => [r, r]), ed.rarity, v => { ed.rarity = v; up(); })),
    fld('배경색', h('input', { type: 'color', value: ed.bg, oninput: e => { ed.bg = e.target.value; up(); } }))));
  s1.append(h('div', { class: 'fgrid' },
    fld('시리즈 / 세트 이름 (카드 하단 표기)', h('input', { value: ed.set, maxlength: 30, placeholder: '예: HC1 · 해피 스타트', oninput: e => { ed.set = e.target.value; up(); } })),
    fld('🖼 특별 프레임', sel_(Object.entries(FRAME_NAMES), ed.frame, v => { ed.frame = v; if (v === 'custom' && !ed.frameCustom) ed.frameCustom = DEF_FRAME(); renderEditor(); })),
    fld('✨ 카드 이펙트 (필드·컬렉션에서 움직임)', sel_(Object.entries(FX_NAMES), ed.fx, v => { ed.fx = v; up(); }))));
  if (ed.frame === 'custom') {
    const F = ed.frameCustom = ed.frameCustom || DEF_FRAME();
    const col = (k, l) => fld(l, h('input', { type: 'color', value: F[k] || '#ffffff', oninput: e => { F[k] = e.target.value; up(); } }));
    const PRE = [['황금', ['#d8a02a', '#3a2000', '#fff0c0']], ['로즈골드', ['#e8a090', '#4a1a15', '#fff0ea']], ['민트', ['#4ae0b0', '#043a2a', '#e0fff4']], ['라벤더', ['#a88aff', '#20104a', '#f0e8ff']],
      ['블랙골드', ['#1a1a1a', '#000000', '#e8c060']], ['체리', ['#ff3a5a', '#3a0010', '#ffd0da']], ['딥씨', ['#1a6aaa', '#020a1a', '#a0e0ff']], ['라임', ['#a8e020', '#203a00', '#f8ffd0']]];
    s1.append(h('div', { class: 'frame-ed' }, h('b', {}, '🎨 맞춤 프레임 만들기'),
      h('div', { class: 'row wrap fp-pre' }, ...PRE.map(([n, [a, b, c]]) => h('button', { class: 'ghost xs', style: `background:linear-gradient(120deg,${b},${a},${c},${a})`, onclick: () => { Object.assign(F, { c1: a, c2: b, c3: c }); renderEditor(); } }, n))),
      h('div', { class: 'fgrid' }, col('c1', '메인 금속색'), col('c2', '어두운 색 (그림자)'), col('c3', '하이라이트 색'), col('gem', '보석·테두리 강조색'),
        fld('각인 무늬', sel_(Object.entries(ENGRAVE_NAMES), F.pattern || 'lines', v => { F.pattern = v; up(); })),
        fld(`금속 광택 ${Math.round((F.shine ?? 0.6) * 100)}%`, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: F.shine ?? 0.6, oninput: e => { F.shine = +e.target.value; up(); } })),
        h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: !!F.glow, onchange: e => { F.glow = e.target.checked; up(); } }), '✨ 안쪽 테두리 빛나게'))));
  }
  s1.append(fld('설명 (플레이버 텍스트)', h('textarea', { rows: 2, maxlength: 140, oninput: e => { ed.desc = e.target.value; up(); } }, ed.desc)));
  form.append(s1);

  // 2. 일러스트
  const s2 = h('fieldset', {}, h('legend', {}, '② 카드 일러스트'));
  // 올린 원본은 편집 중에 보관 → 몇 번이고 다시 크기·위치 조정 가능
  const fitInto = async (o, src, fresh) => {
    const r = await openFit({ src, title: '일러스트 크기·위치 맞추기', state: fresh ? null : o.artFit });
    if (!r) return false;
    o.artSrc = src; o.artFit = r.state; o.imageData = r.data; return true;
  };
  ed._fitInto = fitInto;
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async e => { const f = e.target.files[0]; if (!f) return; file.value = '';
    const src = await readImage(f, 2400, 'image/webp');
    if (await fitInto(ed, src, true)) { ed.removeImage = false; up(); toast('일러스트를 칸에 맞춰 넣었어요'); } } });
  s2.append(h('div', { class: 'row wrap' },
    h('button', { class: 'gold', onclick: async () => {
      const base = ed.imageData || (ed.removeImage ? '' : ed.image);
      const r = await openDraw({ base, mode: 'art', title: `${ed.name || '새 카드'} 일러스트 그리기` });
      if (r) { ed.imageData = r; ed.artSrc = null; ed.artFit = null; ed.removeImage = false; up(); toast('그림을 카드에 넣었습니다'); }
    } }, '🎨 직접 그리기'),
    h('button', { onclick: () => file.click() }, '🖼️ 사진/그림 업로드'), file,
    h('button', { class: 'teal', onclick: async () => {
      const src = ed.artSrc || ed.imageData || (ed.removeImage ? '' : ed.image);
      if (!src) return toast('먼저 그림을 올리거나 그려주세요', true);
      if (await fitInto(ed, src, !ed.artSrc)) { ed.removeImage = false; up(); }
    } }, '✂️ 크기·위치 맞추기'),
    h('button', { class: 'ghost sm', onclick: () => { ed.imageData = null; ed.removeImage = true; file.value = ''; up(); } }, '그림 제거'),
    fld('그림 없을 때 이모지', h('input', { value: ed.emoji, maxlength: 8, style: 'width:90px', oninput: e => { ed.emoji = e.target.value; up(); } }))));
  s2.append(h('div', { class: 'small dim' }, '✂️ 크기·위치 맞추기: 그림을 원하는 만큼 확대·축소·이동·회전해서 일러스트 칸에 맞춰요 (드래그·휠·두 손가락). 업로드하면 자동으로 열려요.'));
  s2.append(h('div', { class: 'small dim' }, '직접 그리기: 붓·연필(픽셀)·스프레이·빛 붓·채우기·도형·그라데이션·대칭·되돌리기 지원. 기존 그림 위에 덧그릴 수도 있어요.'));
  form.append(s2);

  // 3. 능력
  const s3 = h('fieldset', {}, h('legend', {}, ed.type === 'monster' ? '③ 능력치 · 특성 · 특수능력' : ed.type === 'trap' ? '③ 함정: 발동 조건 · 효과' : '③ 마법 효과'));
  if (ed.type === 'monster') {
    s3.append(h('div', { class: 'fgrid' }, fld('❤ 체력 HP', num(ed.hp, v => { ed.hp = v; up(); }, 1)), fld('⚔ 공격력 ATK', num(ed.atk, v => { ed.atk = v; up(); }))));
    s3.append(h('div', { class: 'sub-t' }, `◆ 특성 (상시 발동) — ${ed.traits.length}/5`));
    ed.traits.forEach((t, i) => {
      const d = M.traits[t.kind];
      if (d.v2label && t.value2 == null) t.value2 = d.v2def;
      s3.append(h('div', { class: 'trait-chip' }, h('span', { class: 'efp-i' }, d.icon), h('b', {}, d.label), h('span', { class: 'small dim grow' }, d.desc.replace(/\{v\}/g, d.novalue ? '' : t.value).replace(/\{v2\}/g, t.value2)),
        d.novalue ? '' : num(t.value, v => { t.value = v; up(); renderPreview(); }),
        d.v2label ? h('span', { class: 'small dim' }, d.v2label) : '', d.v2label ? num(t.value2, v => { t.value2 = v; up(); renderPreview(); }) : '',
        h('button', { class: 'ghost sm', onclick: () => { ed.traits.splice(i, 1); renderEditor(); } }, '✕')));
    });
    if (ed.traits.length < 5) {
      const box = h('div', { class: 'hidden' });
      box.append(effectPicker(M.traits, '', k => { if (k) { ed.traits.push({ kind: k, value: M.traits[k].unit === '%' ? 25 : 1 }); renderEditor(); } }));
      s3.append(h('button', { class: 'ghost sm', onclick: () => box.classList.toggle('hidden') }, `+ 특성 추가 (${Object.keys(M.traits).length}종)`), box);
    }
    s3.append(h('div', { class: 'sub-t' }, `✦ 특수능력 (자기 턴 1회, 공격 취급) — ${Object.keys(M.abilities).length}종`));
    if (ed.ability) s3.append(h('div', { class: 'fgrid' },
      fld('능력 이름', h('input', { value: ed.ability.name, maxlength: 16, oninput: e => { ed.ability.name = e.target.value; up(); } })),
      fld('수치 N', num(ed.ability.value, v => { ed.ability.value = v; up(); })),
      M.abilities[ed.ability.kind].v2label ? fld(M.abilities[ed.ability.kind].v2label, num(ed.ability.value2 != null ? ed.ability.value2 : M.abilities[ed.ability.kind].v2def, v => { ed.ability.value2 = v; up(); })) : '',
      fld('한 판 사용 횟수 (0 = 매 턴 가능)', num(ed.ability.uses || 0, v => { ed.ability.uses = v; up(); }, 0)),
      M.abilities[ed.ability.kind].target === 'enemy' && !M.abilities[ed.ability.kind].free ? h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: !!ed.ability.free, onchange: e => { ed.ability.free = e.target.checked; up(); } }), '🎯 도발·은신 무시하고 지정') : ''));
    s3.append(effectPicker(M.abilities, ed.ability ? ed.ability.kind : '', k => {
      ed.ability = k ? { kind: k, name: (ed.ability && ed.ability.name && ed.ability.kind === k) ? ed.ability.name : M.abilities[k].label, value: (ed.ability && ed.ability.value) || 2 } : null; renderEditor();
    }, true));
  } else if (ed.type === 'trap') {
    s3.append(h('div', { class: 'small dim' }, '함정은 마법 칸에 뒷면으로 세트됩니다. 상대에겐 뒷면만 보이고, 조건이 맞는 순간 자동으로 뒤집히며 발동해요. (대상은 자동 지정)'));
    s3.append(h('div', { class: 'sub-t' }, `⚠ 발동 조건 — ${Object.keys(M.triggers).length}종`));
    s3.append(effectPicker(M.triggers, ed.trigger.kind, k => { if (k) { ed.trigger.kind = k; renderEditor(); } }));
    s3.append(h('div', { class: 'sub-t' }, '💥 발동 효과 — 함정 전용'));
    s3.append(effectPicker(M.trapEffects, M.trapEffects[ed.effect.kind] ? ed.effect.kind : '', k => { if (k) { ed.effect.kind = k; renderEditor(); } }));
    s3.append(h('div', { class: 'sub-t' }, '✦ 또는 마법 효과 아무거나'));
    s3.append(effectPicker(M.magics, M.magics[ed.effect.kind] ? ed.effect.kind : '', k => { if (k) { ed.effect.kind = k; renderEditor(); } }));
    s3.append(h('div', { class: 'fgrid' }, fld('수치 N', num(ed.effect.value, v => { ed.effect.value = v; up(); }))));
  } else {
    s3.append(h('div', { class: 'fgrid' }, fld('수치 N', num(ed.effect.value, v => { ed.effect.value = v; up(); }))));
    s3.append(effectPicker(M.magics, ed.effect.kind, k => { ed.effect.kind = k; renderEditor(); }));
  }
  form.append(s3);

  // 4. 홀로
  const hf = h('fieldset', {}, h('legend', {}, '④ ✨ 홀로 처리 (최대 2종 중첩)'));
  ed.holo.forEach((l, i) => {
    const row = h('div', { class: 'holo-row' });
    row.append(h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: l.on, onchange: e => { l.on = e.target.checked; renderEditor(); } }), h('b', {}, `홀로 레이어 ${i + 1}`)));
    if (l.on) {
      const pats = h('div', { class: 'pat-grid' });
      for (const p of M.patterns) pats.append(h('button', { class: 'pat' + (p === l.pattern ? ' on' : ''), onclick: () => { l.pattern = p; renderEditor(); } }, PATTERN_NAMES[p] || p));
      row.append(pats);
      row.append(h('div', { class: 'fgrid' },
        fld('색상', sel_(M.palettes.map(p => [p, PALETTE_NAMES[p] || p]), l.palette, v => { l.palette = v; up(); })),
        fld('적용 범위', sel_(M.areas.map(a => [a, AREA_NAMES[a]]), l.area, v => { l.area = v; up(); })),
        fld(`세기 ${Math.round(l.intensity * 100)}%`, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: l.intensity, oninput: e => { l.intensity = +e.target.value; e.target.previousSibling.textContent = `세기 ${Math.round(l.intensity * 100)}%`; up(); } }))));
      if (l.pattern === 'custom') {
        const hfile = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async e => { const f = e.target.files[0]; if (!f) return; l.customData = await readImage(f, 700, 'image/png'); up(); } });
        row.append(h('div', { class: 'row wrap' },
          h('button', { class: 'gold sm', onclick: async () => { const r = await openDraw({ base: l.customData || l.custom, mode: 'mask', guide: await guideUrl(-1), title: '홀로그램 모양 — 카드 위에 직접 칠하기' }); if (r) { l.customData = r; up(); } } }, '🎨 홀로 모양 직접 그리기'),
          h('button', { class: 'sm', onclick: () => hfile.click() }, '🖼️ 모양 이미지 업로드'), hfile,
          h('span', { class: 'small dim' }, '밝은 부분이 빛납니다')));
      }
    }
    hf.append(row);
  });
  form.append(hf);

  // 4-2. 특별 일러스트 (같은 카드의 다른 그림 · 시리얼)
  const sv = h('fieldset', {}, h('legend', {}, `④-2 ★ 특별 일러스트 (바리에이션) — ${ed.variants.length}종`));
  sv.append(h('div', { class: 'small dim' }, '같은 카드인데 그림·홀로·프레임·이펙트가 다른 특별판이에요. 카드팩에서 이 카드가 나올 때 정한 확률로 대신 나오고, 특별판마다 시리얼 번호가 따로 매겨집니다 (예: 황금판 No.3 / 100). 성능은 같아요.'));
  ed.variants.forEach((v, i) => {
    const vh = v.holo[0];
    const row = h('div', { class: 'var-row' },
      h('div', { class: 'row wrap' }, h('b', {}, `★ ${i + 1}`),
        fld('이름', h('input', { value: v.name, maxlength: 20, oninput: e => { v.name = e.target.value; up(); } })),
        fld('등장 확률 %', num(v.weight, x => { v.weight = x; }, 0, 100)),
        fld('발행 한도 (0=무제한)', num(v.max, x => { v.max = x; }, 0, 1000000)),
        v.id ? h('span', { class: 'small dim' }, `발행 ${v.serials || 0}장`) : '',
        h('button', { class: 'ghost xs', onclick: () => { ed.pvVar = i; renderPreview(); } }, '👁 미리보기'),
        h('button', { class: 'danger xs', onclick: () => { if (v.serials && !confirm('이미 발행된 특별판이에요. 지우면 그 카드들은 기본 그림으로 보입니다. 지울까요?')) return; ed.variants.splice(i, 1); ed.pvVar = -1; renderEditor(); } }, '✕')),
      h('div', { class: 'row wrap' },
        h('button', { class: 'gold sm', onclick: async () => { const r = await openDraw({ base: v.imageData || v.image || ed.imageData || ed.image, mode: 'art', title: `★ ${v.name} 일러스트` }); if (r) { v.imageData = r; v.artSrc = null; v.artFit = null; ed.pvVar = i; up(); } } }, '🎨 그림 그리기'),
        h('button', { class: 'sm', onclick: () => { const f = h('input', { type: 'file', accept: 'image/*' }); f.onchange = async () => { if (f.files[0]) { const src = await readImage(f.files[0], 2400, 'image/webp'); if (await ed._fitInto(v, src, true)) { ed.pvVar = i; up(); } } }; f.click(); } }, '🖼️ 업로드'),
        h('button', { class: 'teal sm', onclick: async () => { const src = v.artSrc || v.imageData || v.image; if (!src) return toast('먼저 그림을 올리거나 그려주세요', true); if (await ed._fitInto(v, src, !v.artSrc)) { ed.pvVar = i; up(); } } }, '✂️ 맞추기'),
        fld('프레임', sel_(Object.entries(FRAME_NAMES), v.frame, x => { v.frame = x; ed.pvVar = i; up(); })),
        fld('이펙트', sel_(Object.entries(FX_NAMES), v.fx, x => { v.fx = x; ed.pvVar = i; up(); })),
        h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: vh.on, onchange: e => { vh.on = e.target.checked; ed.pvVar = i; renderEditor(); } }), '홀로')),
      vh.on ? h('div', { class: 'row wrap' },
        fld('홀로 무늬', sel_(CS.META.patterns.map(p => [p, PATTERN_NAMES[p] || p]), vh.pattern, x => { vh.pattern = x; ed.pvVar = i; renderEditor(); })),
        fld('색', sel_(CS.META.palettes.map(p => [p, PALETTE_NAMES[p] || p]), vh.palette, x => { vh.palette = x; ed.pvVar = i; up(); })),
        fld('범위', sel_(CS.META.areas.map(a => [a, AREA_NAMES[a]]), vh.area, x => { vh.area = x; ed.pvVar = i; up(); })),
        vh.pattern === 'custom' ? h('button', { class: 'gold xs', onclick: async () => { const r = await openDraw({ base: vh.customData || vh.custom, mode: 'mask', guide: await guideUrl(i), title: '★ 홀로 모양 — 카드 위에 직접 칠하기' }); if (r) { vh.customData = r; ed.pvVar = i; up(); } } }, '🎨 홀로 직접 그리기') : '') : '');
    sv.append(row);
  });
  if (ed.variants.length < 16) sv.append(h('button', { class: 'ghost sm', onclick: () => { ed.variants.push(blankVar()); ed.pvVar = ed.variants.length - 1; renderEditor(); } }, '+ 특별 일러스트 추가'));
  form.append(sv);

  // 5. 출현 방식
  const s5 = h('fieldset', {}, h('legend', {}, '⑤ 어디서 얻을 수 있나'));
  s5.append(h('div', { class: 'row wrap' },
    h('label', { class: 'radio' + (!ed.limited ? ' on' : '') }, h('input', { type: 'radio', name: 'lim', checked: !ed.limited, onchange: () => { ed.limited = false; renderEditor(); } }), '🎁 카드팩에서 등장'),
    h('label', { class: 'radio' + (ed.limited ? ' on' : '') }, h('input', { type: 'radio', name: 'lim', checked: ed.limited, onchange: () => { ed.limited = true; ed.packIds = []; renderEditor(); } }), '🎀 한정판')));
  if (!ed.limited) {
    const pg = h('div', { class: 'pool-grid', style: 'max-height:none' });
    if (!PACKS.length) pg.append(h('div', { class: 'dim small' }, '카드팩이 없습니다. "카드팩" 탭에서 먼저 만들어 주세요.'));
    for (const p of PACKS) {
      const on = ed.packIds.includes(p.id);
      pg.append(h('div', { class: 'pool-item' + (on ? ' on' : ''), style: `border-left-color:${p.color}`, onclick: () => { ed.packIds = on ? ed.packIds.filter(x => x !== p.id) : [...ed.packIds, p.id]; renderEditor(); } },
        h('input', { type: 'checkbox', checked: on }), `🃏 ${p.name}`, h('span', { class: 'small dim' }, ` 💰${p.price}`)));
    }
    s5.append(h('div', { class: 'small dim' }, '이 카드가 나올 카드팩을 고르세요 (여러 개 가능). 아무것도 안 고르면 운영자 지급으로만 얻을 수 있어요.'), pg);
  } else {
    s5.append(h('div', { class: 'fgrid' },
      fld('총 발행 수량 (0 = 무제한)', num(ed.maxCopies, v => { ed.maxCopies = v; up(); }, 0, 1000000)),
      fld('쿠폰 코드 (유저가 입력하면 1장 지급)', h('input', { value: ed.code, maxlength: 24, placeholder: '예: HAPPY2027', oninput: e => { ed.code = e.target.value.toUpperCase(); } }))));
    s5.append(h('div', { class: 'small dim' }, `한정판은 카드팩에서 나오지 않습니다. 쿠폰 코드 또는 "유저" 탭에서 지급하세요. ${ed.id ? `현재 ${ed.issued || 0}장 배포됨.` : ''}`));
  }
  s5.append(h('label', { class: 'row small', style: 'margin-top:6px' }, h('input', { type: 'checkbox', checked: ed.starter, onchange: e => { ed.starter = e.target.checked; } }), '신규 가입자에게 기본 지급 (스타터)'));
  form.append(s5);

  const prev = h('div', { class: 'ad-prev' },
    h('div', { class: 'dim small', style: 'text-align:center' }, '실시간 미리보기 — 마우스를 올려 홀로 확인'),
    h('div', { class: 'pv', id: 'ad-pv' }),
    h('div', { class: 'row wrap', id: 'ad-pvsel', style: 'justify-content:center' }),
    h('button', { class: 'ghost', onclick: () => openViewer(pvCard()) }, '🔍 크게 돌려보기'),
    h('button', { class: 'gold big', onclick: saveCard }, ed.id ? '💾 수정 저장' : '✚ 카드 생성'),
    ed.id ? h('button', { class: 'ghost sm', onclick: () => { ed = { ...edFromCard(edToCard(ed, false)), id: null, name: ed.name + ' 사본', issued: 0, code: '' }; renderEditor(); } }, '⧉ 복제해서 새 카드로') : '');
  b.append(h('div', { class: 'ad-split' }, form, prev));
  renderPreview();
}
async function adminLoad() {
  try {
    PACKS = (await api('/api/packs')).packs;
    ADM_STARTER = (await api('/api/admin/starter')).starter;
    ADM_CARDS = (await api('/api/admin/cards')).cards;
  } catch (e) { adminErr(e); }
}
async function renderAdminTour() {
  const b = $('#ad-body'); b.innerHTML = '';
  let T = []; try { T = (await api('/api/tourneys')).tourneys; } catch (e) { return adminErr(e); }
  const f = { name: '해피 컵', size: 8, fee: 0, prizeCoins: 1000, prizeCard: '', prize2: 500, prize3: 250, partCoins: 100, prize2Card: '', prize3Card: '', winScore: 5 };
  const cardSel = k => sel_([['', '(없음)'], ...ADM_CARDS.map(c => [c.id, `${c.rarity} ${c.name}${c.limited ? ' 🎀' : ''}`])], '', v => f[k] = v);
  b.append(h('fieldset', {}, h('legend', {}, '🏆 새 토너먼트 열기'),
    h('div', { class: 'fgrid' },
      fld('이름', h('input', { value: f.name, maxlength: 30, oninput: e => f.name = e.target.value })),
      fld('정원', sel_([['4', '4명'], ['8', '8명'], ['16', '16명'], ['32', '32명']], '8', v => f.size = +v)),
      fld('참가비 💰', num(f.fee, v => f.fee = +v, 0, 1e6)),
      fld('🎯 승리 점수 (경기 룰)', sel_([['3', '3점내기 (빠른 경기)'], ['5', '5점내기 (기본)'], ['7', '7점내기'], ['10', '10점내기 (긴 승부)']], '5', v => f.winScore = +v)),
      fld('🥇 우승 상금 💰', num(f.prizeCoins, v => f.prizeCoins = +v, 0, 1e7)),
      fld('🥇 우승 상품 카드', cardSel('prizeCard')),
      fld('🥈 준우승 상금 💰', num(f.prize2, v => f.prize2 = +v, 0, 1e7)),
      fld('🥈 준우승 상품 카드', cardSel('prize2Card')),
      fld('🥉 3위 상금 💰 (준결승 패자 2명 각각)', num(f.prize3, v => f.prize3 = +v, 0, 1e7)),
      fld('🥉 3위 상품 카드', cardSel('prize3Card')),
      fld('🎗 참가상 💰 (나머지 모두)', num(f.partCoins, v => f.partCoins = +v, 0, 1e6))),
    h('div', { class: 'small dim' }, '열면 모든 접속자에게 알림이 가요. 참가자가 모이면 "시작"을 누르세요 — 대진이 자동으로 짜이고, 선수들에게 경기방 입장 알림이 갑니다. 이긴 사람은 자동으로 다음 라운드로 올라가요.'),
    h('button', { class: 'gold', onclick: async () => { try { await api('/api/admin/tourney', { body: f }); toast('토너먼트를 열었어요'); renderAdminTour(); } catch (e) { adminErr(e); } } }, '🏆 토너먼트 열기')));
  for (const t of T) {
    const box = h('fieldset', {}, h('legend', {}, `${t.name} — ${{ open: '모집 중', running: '진행 중', done: '종료' }[t.status]}`),
      h('div', { class: 'small' }, `참가 ${t.players.length}/${t.size}: ${t.players.map(p => p.name).join(', ') || '없음'}${t.champion ? ` · 👑 ${t.champion}` : ''}`));
    const row = h('div', { class: 'row wrap' });
    if (t.status === 'open') row.append(h('button', { class: 'gold sm', onclick: async () => { try { await api(`/api/admin/tourney/${t.id}/start`, { body: {} }); toast('시작!'); renderAdminTour(); } catch (e) { adminErr(e); } } }, '▶ 시작 (대진 생성)'));
    row.append(h('button', { class: 'danger sm', onclick: async () => { if (!confirm('삭제할까요? (모집 중이면 참가비 환불)')) return; try { await api(`/api/admin/tourney/${t.id}`, { method: 'DELETE' }); renderAdminTour(); } catch (e) { adminErr(e); } } }, '삭제'));
    box.append(row);
    if (t.status === 'running') {
      const r = t.rounds[t.rounds.length - 1];
      r.forEach((m, i) => { if (m.w || !m.a || !m.b) return;
        box.append(h('div', { class: 'row small' }, `경기 ${i + 1}: ${m.a.name} vs ${m.b.name} (방 ${m.code})`, h('span', { class: 'dim' }, ' — 안 나타나면 운영자 판정:'),
          ...[m.a, m.b].map(p => h('button', { class: 'ghost xs', onclick: async () => { if (!confirm(`${p.name} 승리로 처리할까요?`)) return; try { await api(`/api/admin/tourney/${t.id}/win`, { body: { match: i, winner: p.name } }); renderAdminTour(); } catch (e) { adminErr(e); } } }, `${p.name} 승`)))); });
    }
    b.append(box);
  }
}
async function saveCard() {
  const card = edToCard(ed, false);
  const holoData = ed.holo.filter(l => l.on).map(l => l.customData || null);
  if (ed.holo.some(l => l.on && l.pattern === 'custom' && !l.customData && !l.custom)) return toast('직접 만든 홀로는 모양을 그리거나 올려주세요', true);
  if (ed.variants.some(v => v.holo[0].on && v.holo[0].pattern === 'custom' && !v.holo[0].customData && !v.holo[0].custom)) return toast('특별 일러스트의 직접 홀로 모양을 그려주세요', true);
  try {
    const r = await api('/api/admin/card', { body: { card, imageData: ed.imageData, removeImage: ed.removeImage, holoData, packIds: ed.limited ? [] : ed.packIds, starter: ed.starter } });
    await loadCards(); await adminLoad();
    ed = edFromCard(ADM_CARDS.find(c => c.id === r.card.id) || r.card);
    toast(`[${r.card.name}] 저장 완료`); sfx('rare'); renderEditor();
  } catch (e) { adminErr(e); }
}
function renderCardList() {
  const b = $('#ad-body'); b.innerHTML = '';
  const q = h('input', { placeholder: '이름 검색', oninput: () => draw() });
  let flt = 'all';
  const tabs = h('div', { class: 'tabs' }, ...[['all', '전체'], ['monster', '몬스터'], ['magic', '마법'], ['limited', '한정판']].map(([k, l]) => h('button', { class: k === flt ? 'on' : '', onclick: e => { flt = k; tabs.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === e.target)); draw(); } }, l)));
  const g = h('div', { class: 'grid' });
  b.append(h('div', { class: 'row wrap' }, q, tabs, h('span', { class: 'dim' }, `총 ${ADM_CARDS.length}종 — 카드를 눌러 수정`)), g);
  const draw = () => {
    g.innerHTML = '';
    ADM_CARDS.filter(c => c.name.includes(q.value.trim()) && (flt === 'all' || (flt === 'limited' ? c.limited : c.type === flt)))
      .sort((a, b) => a.type.localeCompare(b.type) || RANKS[a.rarity] - RANKS[b.rarity]).forEach(c => {
        const packs = PACKS.filter(p => p.pool.includes(c.id)).map(p => p.name);
        g.append(h('div', { class: 'acard' }, h('div', { style: 'cursor:pointer', onclick: () => { ed = edFromCard(c); adTab = 'edit'; renderAdmin(); } }, cardEl(c)),
          h('div', { class: 'small dim acard-info' }, c.limited ? `🎀 한정판 ${c.issued || 0}/${c.maxCopies || '∞'}${c.code ? ` · 쿠폰 ${c.code}` : ''}` : packs.length ? `🃏 ${packs.join(', ')}` : '팩 없음 (지급 전용)'),
          h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => { ed = edFromCard(c); adTab = 'edit'; renderAdmin(); } }, '✏️ 수정'),
            h('button', { class: 'danger sm', onclick: async () => {
              if (!confirm(`[${c.name}] 카드를 완전히 삭제할까요?\n모든 유저의 보유·덱·카드팩에서도 사라집니다. 되돌릴 수 없습니다.`)) return;
              try { await api('/api/admin/card/' + c.id, { method: 'DELETE' }); await loadCards(); await adminLoad(); toast('삭제했습니다'); renderCardList(); } catch (e) { adminErr(e); }
            } }, '삭제'))));
      });
  };
  draw();
}
async function renderPacks() {
  const b = $('#ad-body'); b.innerHTML = '';
  try { PACKS = (await api('/api/packs')).packs; } catch (e) { return adminErr(e); }
  if (!adPack) adPack = PACKS[0] ? JSON.parse(JSON.stringify(PACKS[0])) : null;
  const list = h('div', { class: 'pack-list' });
  PACKS.forEach(p => list.append(h('div', { class: 'pack-li' + (adPack && adPack.id === p.id ? ' on' : ''), style: `border-left-color:${p.color}`, onclick: () => { adPack = JSON.parse(JSON.stringify(p)); renderPacks(); } }, p.name, h('div', { class: 'small dim' }, `💰${p.price} · ${p.pool.length}종`))));
  list.append(h('button', { class: 'ghost', onclick: () => { adPack = { id: null, name: '새 카드팩', desc: '', color: '#8a5a2b', price: 100, size: 5, rates: { N: 60, R: 27, SR: 9, UR: 3, LR: 1 }, pool: [] }; renderPacks(); } }, '+ 새 카드팩'));
  const form = h('div', { class: 'ad-form' });
  if (adPack) {
    const P = adPack;
    form.append(h('div', { class: 'fgrid' },
      fld('팩 이름', h('input', { value: P.name, oninput: e => P.name = e.target.value })),
      fld('가격 (코인)', num(P.price, v => P.price = +v, 0, 100000)),
      fld('팩당 카드 수', num(P.size, v => P.size = +v, 1, 15)),
      fld('팩 색상', h('input', { type: 'color', value: P.color, oninput: e => P.color = e.target.value }))));
    form.append(fld('설명', h('input', { value: P.desc, oninput: e => P.desc = e.target.value })));
    form.append(h('fieldset', {}, h('legend', {}, '레어도별 확률 가중치 (수록 카드가 있는 레어도만 적용)'),
      h('div', { class: 'fgrid' }, ...CS.META.rarities.map(r => fld(r, num(P.rates[r] || 0, v => P.rates[r] = +v, 0, 1000))))));
    const pool = new Set(P.pool);
    const pg = h('div', { class: 'pool-grid' });
    const drawPool = () => {
      pg.innerHTML = '';
      [...CS.CARDS.values()].sort((a, b) => a.type.localeCompare(b.type) || RANKS[a.rarity] - RANKS[b.rarity]).forEach(c => {
        pg.append(h('div', { class: 'pool-item' + (pool.has(c.id) ? ' on' : ''), style: `border-left-color:${RARITY_COLOR[c.rarity]}`, onclick: () => { pool.has(c.id) ? pool.delete(c.id) : pool.add(c.id); P.pool = [...pool]; drawPool(); } },
          h('input', { type: 'checkbox', checked: pool.has(c.id) }), `${c.emoji} ${c.name}`, h('span', { class: 'small dim' }, ` ${c.rarity}·${c.type === 'trap' ? '함정' : c.type === 'magic' ? '마법' : '몬스터'}`)));
      });
    };
    drawPool();
    const setAll = f => { pool.clear(); [...CS.CARDS.values()].filter(f).forEach(c => pool.add(c.id)); P.pool = [...pool]; drawPool(); };
    form.append(h('fieldset', {}, h('legend', {}, `수록 카드`),
      h('div', { class: 'row' }, h('button', { class: 'ghost sm', onclick: () => setAll(c => c.type === 'monster') }, '몬스터 전부'), h('button', { class: 'ghost sm', onclick: () => setAll(c => c.type === 'magic') }, '마법 전부'), h('button', { class: 'ghost sm', onclick: () => setAll(c => c.type === 'trap') }, '함정 전부'),
        h('button', { class: 'ghost sm', onclick: () => setAll(() => true) }, '전체'), h('button', { class: 'ghost sm', onclick: () => setAll(() => false) }, '해제')), pg));
    form.append(h('div', { class: 'row' },
      h('button', { class: 'gold grow', onclick: async () => { try { const r = await api('/api/admin/pack', { body: P }); adPack = r.pack; toast('카드팩 저장 완료'); renderPacks(); } catch (e) { adminErr(e); } } }, '💾 카드팩 저장'),
      P.id ? h('button', { class: 'danger', onclick: async () => { if (!confirm(`[${P.name}] 카드팩을 삭제할까요?`)) return; try { await api('/api/admin/pack/' + P.id, { method: 'DELETE' }); adPack = null; renderPacks(); } catch (e) { adminErr(e); } } }, '삭제') : ''));
  }
  b.append(h('div', { class: 'ad-split' }, list, form));
}
async function storageWarn() {
  try {
    const st = await api('/api/admin/storage');
    $$('.store-warn').forEach(x => x.remove());
    if (!st.persistent) $('#ad-body').prepend(h('div', { class: 'store-warn' }, '⚠️ 지금은 서버 디스크에만 저장 중이라, Render 무료 플랜에서는 서버가 재시작되면 만든 카드가 사라질 수 있어요. ',
      h('button', { class: 'sm gold', onclick: () => { adTab = 'data'; renderAdmin(); } }, '영구 저장 설정 보기')));
  } catch (e) {}
}
async function renderData() {
  const b = $('#ad-body'); b.innerHTML = '';
  let st; try { st = await api('/api/admin/storage'); } catch (e) { return adminErr(e); }
  const ok = st.persistent;
  b.append(h('div', { class: 'data-card ' + (ok ? 'ok' : 'bad') },
    h('div', { class: 'data-big' }, ok ? '✅ 영구 저장 중' : '⚠️ 임시 저장 중'),
    h('div', {}, st.mode === 'mongo' ? 'MongoDB 데이터베이스에 저장하고 있어요. 서버가 재시작·재배포돼도 카드·카드팩·유저·그림이 그대로 남습니다.'
      : '서버 디스크에 저장하고 있어요. Render 무료 플랜은 재시작·재배포 때 디스크가 초기화되어 데이터가 사라집니다.'),
    st.lastError ? h('div', { class: 'small', style: 'color:#ff8a7a' }, st.lastError) : '',
    h('div', { class: 'data-stats' }, ...[['카드', st.cards], ['카드팩', st.packs], ['유저', st.users], ['그림', st.images]].map(([k, v]) => h('div', {}, h('b', {}, v), h('span', {}, k))))));
  if (!ok) b.append(h('div', { class: 'panel', style: 'padding:16px;margin:14px 0;display:flex;flex-direction:column;gap:6px' },
    h('h3', { style: 'margin:0' }, '무료로 영구 저장 켜는 법 (MongoDB Atlas)'),
    h('ol', { class: 'steps' },
      h('li', {}, 'mongodb.com/atlas 에 가입 → 무료(M0) 클러스터 만들기'),
      h('li', {}, 'Database Access에서 사용자(아이디·비밀번호) 만들기'),
      h('li', {}, 'Network Access에서 0.0.0.0/0 (모든 곳 허용) 추가'),
      h('li', {}, 'Connect → Drivers 에서 mongodb+srv://… 로 시작하는 주소 복사 (<password> 자리에 비밀번호 넣기)'),
      h('li', {}, 'Render 대시보드 → 이 서비스 → Environment → MONGODB_URI 에 그 주소 붙여넣고 저장 (자동 재시작)')),
    h('div', { class: 'small dim' }, '연결되면 지금 디스크에 있는 데이터가 자동으로 옮겨집니다. 그래도 연결 전에 아래 백업 파일을 한 번 받아두세요.')));
  b.append(h('div', { class: 'panel', style: 'padding:16px;margin-top:14px;display:flex;flex-direction:column;gap:10px' },
    h('h3', { style: 'margin:0' }, '백업 파일'),
    h('div', { class: 'small dim' }, '카드·카드팩·유저·그림을 파일 하나로 내려받아 보관하고, 언제든 다시 불러올 수 있어요. 다른 서버로 옮길 때도 써요.'),
    h('div', { class: 'row wrap' },
      h('button', { class: 'gold', onclick: async () => {
        toast('백업 파일 만드는 중…');
        const r = await fetch('/api/admin/export', { headers: { 'x-admin': adminToken } });
        if (!r.ok) return toast('백업 실패', true);
        const blob = await r.blob(), url = URL.createObjectURL(blob);
        const a2 = h('a', { href: url, download: `happy-card-backup-${new Date().toISOString().slice(0, 10)}.json` }); document.body.append(a2); a2.click(); a2.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } }, '⬇️ 백업 파일 내려받기'),
      importBtn('cards', '⬆️ 카드·카드팩만 불러오기', ''),
      importBtn('all', '⬆️ 전체 복원 (유저 포함, 현재 데이터 덮어쓰기)', 'danger'))));
}
function importBtn(mode, label, cls) {
  const f = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async e => {
    const file = e.target.files[0]; if (!file) return;
    if (mode === 'all' && !confirm('현재 서버의 모든 카드·카드팩·유저를 백업 파일 내용으로 바꿉니다. 지금 데이터는 서버 백업에 한 번 저장됩니다. 계속할까요?')) return;
    try {
      toast('불러오는 중…');
      const r = await fetch('/api/admin/import?mode=' + mode, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin': adminToken }, body: await file.text() });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || '실패');
      await loadCards(); await adminLoad(); toast(`복원 완료 — 카드 ${j.cards}종, 유저 ${j.users}명`); renderData();
    } catch (err) { toast(err.message, true); }
  } });
  return h('span', {}, h('button', { class: cls, onclick: () => f.click() }, label), f);
}
async function renderUsers() {
  const b = $('#ad-body'); b.innerHTML = '';
  let users;
  try { users = (await api('/api/admin/users')).users; } catch (e) { return adminErr(e); }
  const cardSel = h('select', {}, ...[...CS.CARDS.values()].map(c => h('option', { value: c.id }, `${c.name} (${c.rarity})`)));
  const tb = h('table', {}, h('tr', {}, h('th', {}, '닉네임'), h('th', {}, '코인'), h('th', {}, '전적'), h('th', {}, '카드'), h('th', {}, '지급')));
  users.forEach(u => {
    const coin = async amt => { try { const r = await api(`/api/admin/users/${u.id}/coins`, { body: { amount: amt } }); u.coins = r.coins; renderUsersRow(); } catch (e) { adminErr(e); } };
    const tr = h('tr'); const renderUsersRow = () => {
      tr.innerHTML = '';
      tr.append(h('td', {}, u.name), h('td', {}, `💰${u.coins}`), h('td', {}, `${u.wins}승 ${u.losses}패`), h('td', {}, `${u.cards}장`),
        h('td', {}, h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => coin(100) }, '+100'), h('button', { class: 'sm', onclick: () => coin(1000) }, '+1000'), h('button', { class: 'sm ghost', onclick: () => coin(-100) }, '-100'),
          h('button', { class: 'sm teal', onclick: async () => { try { await api(`/api/admin/users/${u.id}/card`, { body: { cardId: cardSel.value, count: 1 } }); u.cards++; toast(`${u.name}에게 카드 지급`); renderUsersRow(); } catch (e) { adminErr(e); } } }, '선택 카드 지급'))));
    };
    renderUsersRow(); tb.append(tr);
  });
  b.append(h('div', { class: 'row wrap', style: 'margin-bottom:10px' }, h('span', {}, '지급할 카드:'), cardSel,
    h('button', { class: 'gold sm', onclick: async () => { const c = CS.CARDS.get(cardSel.value); if (!confirm(`모든 유저에게 [${c.name}] 1장씩 지급할까요?`)) return; try { const r = await api('/api/admin/give-all', { body: { cardId: cardSel.value } }); toast(`${r.given}명에게 지급했습니다`); } catch (e) { adminErr(e); } } }, '📢 전체 유저에게 지급')), tb,
    h('p', { class: 'dim small', style: 'margin-top:12px' }, '신규 가입자에게는 UR 미만 기본 카드가 1장씩 지급됩니다.'));
}

window.__ca = { openDraw, onGoogle, show: s => show(s), fx: f => onFxEvent(f), get view() { return view; }, get myIdx() { return myIdx; }, B };
boot();
