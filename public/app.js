import { state as CS, cardEl, describe, statusList, PATTERN_NAMES, PALETTE_NAMES, AREA_NAMES, RARITY_COLOR } from './cards.js';
import { openDraw } from './draw.js';
import * as B from './scene.js';
import { sfx, muted, setMuted } from './sound.js';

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
  CS.CARDS.clear(); r.cards.forEach(c => CS.CARDS.set(c.id, c));
}
async function refreshMe() { ME = (await api('/api/me')).user; updateTop(); }
function updateTop() {
  if (!ME) return;
  $('#btn-glink').classList.toggle('hidden', !!ME.google || !GCFG.googleClientId);
  $('#tb-name').textContent = ME.name;
  $('#tb-rec').textContent = `${ME.wins}승 ${ME.losses}패`;
  $('#tb-coins').textContent = `💰 ${ME.coins}`;
  const sc = $('#sh-coins'); if (sc) sc.textContent = `💰 ${ME.coins}`;
}
function show(name) {
  cur = name;
  document.body.classList.toggle('hud-on', name === 'game');
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 'scr-' + name));
  B.setMode(name === 'game' ? 'game' : 'menu');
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
$('#btn-mute').onclick = $('#b-mute2').onclick = () => { setMuted(!muted); muteIcon(); };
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
$('#m-battle').onclick = () => { sfx('click'); show('lobby'); };
$('#m-shop').onclick = () => { sfx('click'); openShop(); };
$('#m-coll').onclick = () => { sfx('click'); openColl(); };
$('#m-rules').onclick = $('#b-rules').onclick = () => $('#rules').classList.remove('hidden');
$('#rules-close').onclick = () => $('#rules').classList.add('hidden');
$('#m-admin').onclick = () => { sfx('click'); openAdmin(); };
$$('[data-back]').forEach(b => b.onclick = () => { sfx('click'); show('menu'); refreshMe().catch(() => {}); });

/* ================= 로비 / 소켓 ================= */
function connect() {
  if (socket) socket.disconnect();
  socket = io({ auth: { token } });
  socket.on('game:state', (v, fx) => onState(v, fx));
  socket.on('connect_error', e => { if (e.message === 'auth') { toast('다시 로그인해주세요', true); $('#btn-logout').click(); } });
  socket.on('disconnect', () => { if (cur === 'game') toast('서버 연결이 끊겼습니다. 재접속 중…', true); });
}
$('#lb-back').onclick = () => show('menu');
$('#lb-create').onclick = () => socket.emit('room:create', {}, r => { if (r.error) toast(r.error, true); });
$('#lb-join').onclick = () => socket.emit('room:join', { code: $('#lb-code').value }, r => { if (r.error) toast(r.error, true); });
$('#lb-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#lb-join').click(); });
$('#rm-leave').onclick = () => { socket.emit('room:leave', {}); view = null; show('lobby'); };
$('#rm-copy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(view ? view.code : ''); toast('코드를 복사했습니다'); };

function renderRoom() {
  $('#rm-code').textContent = view.code;
  $('#rm-players').innerHTML = '';
  view.players.forEach((p, i) => $('#rm-players').append(h('div', { class: 'rm-p' }, `${i === 0 ? '👑 ' : ''}${p.name}${i === view.me ? ' (나)' : ''}`)));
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
    $('#over-panel').classList.add('hidden'); $('#log-panel').classList.add('hidden');
  }
  chain = chain.then(() => B.playFx(fx || [], myIdx)).then(() => { B.sync(v, myIdx); renderHud(v); }).catch(e => console.error(e));
}
function banner(text) {
  const b = $('#big-banner'); b.innerHTML = ''; b.append(h('span', {}, text)); b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}
const PHASE_BANNER = { rps: '가위바위보!', draw: '카드 소환!', place: '카드 배치', battle: '⚔ 배틀 시작!' };
const RPS_E = { r: '✊', p: '🖐️', s: '✌️' };

function renderHud(v) {
  if (view !== v && view.phase !== v.phase) { /* 최신 상태가 이미 도착 */ }
  const me = v.sides[myIdx], op = v.sides[1 - myIdx];
  const P = v.players;
  $('#h-me-name').innerHTML = ''; $('#h-me-name').append(P[myIdx].name, ' (나)');
  $('#h-op-name').innerHTML = ''; $('#h-op-name').append(P[1 - myIdx] ? P[1 - myIdx].name : '?', P[1 - myIdx] && !P[1 - myIdx].connected ? h('span', { class: 'off' }, '연결 끊김') : '');
  const pips = (el, n) => { el.innerHTML = ''; for (let i = 0; i < CS.META.rules.WIN_SCORE; i++) el.append(h('div', { class: 'pip' + (i < n ? ' on' : '') })); };
  pips($('#h-me-pips'), me.score); pips($('#h-op-pips'), op.score);
  const cnt = s => Array.isArray(s) ? s.length : s;
  $('#h-me-sub').textContent = `덱 ${me.deckM}/${me.deckG} · 예비 ${cnt(me.reserveM)}/${cnt(me.reserveG)} · 묘지 ${me.grave.length}`;
  $('#h-op-sub').textContent = `덱 ${op.deckM}/${op.deckG} · 예비 ${cnt(op.reserveM)}/${cnt(op.reserveG)} · 묘지 ${op.grave.length}`;
  const myTurn = v.phase === 'battle' && v.turn === myIdx;
  $('.pbox.me').classList.toggle('turn', myTurn);
  $('.pbox.op').classList.toggle('turn', v.phase === 'battle' && v.turn !== myIdx);
  const pill = $('#turn-pill');
  pill.className = 'hud-i' + (myTurn ? ' mine' : '');
  pill.textContent = v.phase === 'battle' ? (myTurn ? `나의 턴 · ${v.turnNo}` : `상대의 턴 · ${v.turnNo}`) : ({ rps: '가위바위보', draw: '카드 뽑기', place: '카드 배치', over: '게임 종료' }[v.phase] || '');
  B.setLamps(v.phase === 'battle' ? (myTurn ? 1 : -1) : 0);

  if (v.phase !== lastPhase) { if (PHASE_BANNER[v.phase]) { banner(PHASE_BANNER[v.phase]); sfx('turn'); } lastPhase = v.phase; clearSel(); }
  if (v.phase === 'battle' && v.turnNo !== lastTurnNo) {
    if (lastTurnNo !== -1 || v.turnNo > 1) setTimeout(() => { banner(myTurn ? '나의 턴!' : '상대의 턴'); sfx('turn'); }, lastTurnNo === -1 ? 1500 : 0);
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
}

function renderPhasePanel(v) {
  const pp = $('#phase-panel'); pp.innerHTML = '';
  const me = v.sides[myIdx], op = v.sides[1 - myIdx];
  if (v.phase === 'rps') {
    pp.classList.remove('hidden');
    pp.append(h('div', { class: 'pt px' }, '가위바위보!'), h('div', { class: 'ps' }, '이긴 사람이 선공이고, 카드도 먼저 배치합니다.'));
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
      h('div', { class: 'ps dim' }, `상대: 몬스터 ${op.drawnM}/${N} · 마법 ${op.drawnG}/${N}`));
  } else if (v.phase === 'place') {
    pp.classList.remove('hidden');
    const nm = placeSel.m.size, ng = placeSel.g.size;
    const needM = Math.min(3, me.drawnM.length || 3), needG = Math.min(2, me.drawnG.length || 2);
    if (me.placed) pp.append(h('div', { class: 'pt px' }, '배치 완료!'), h('div', { class: 'ps' }, '상대가 배치하는 중…'));
    else {
      pp.append(h('div', { class: 'pt px' }, '필드에 낼 카드를 고르세요'),
        h('div', { class: 'ps' }, `몬스터 ${nm}/${needM} · 마법 ${ng}/${needG} — 남은 카드는 예비 카드가 됩니다`));
      if (v.placer === myIdx) pp.append(h('button', { class: 'gold', disabled: nm !== needM || ng !== needG, onclick: confirmPlace }, '✔ 배치 확정'));
      else pp.append(h('div', { class: 'ps dim' }, '가위바위보 승자가 먼저 배치하는 중… (미리 골라두세요)'));
    }
  } else if (v.phase === 'battle' && v.pending) {
    pp.classList.remove('hidden');
    if (v.pending.side === myIdx) pp.append(h('div', { class: 'pt px' }, '몬스터가 쓰러졌다!'), h('div', { class: 'ps' }, '아래 예비 몬스터 중 하나를 골라 빈자리에 내보내세요'));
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
$('#b-surr').onclick = () => { if (view && view.phase !== 'over' && confirm('정말 항복할까요?')) act({ type: 'surrender' }); };

function act(a, cb) {
  socket.emit('game:act', a, r => { if (r && r.error) { toast(r.error, true); } cb && cb(r); });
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
    trayKey = key; tray.innerHTML = '';
    for (const it of items) tray.append(it === 'sep' ? h('div', { class: 'tsep' }) : trayCard(it.id, it.label, it.kind, it));
  }
  requestAnimationFrame(() => document.documentElement.style.setProperty('--trayH', wrap.offsetHeight + 'px'));
}
let seenTray = new Set();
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
  if (hit && hit.lever) { if (v.phase === 'draw' && hit.side === myIdx) pull(hit.lever); else if (v.phase === 'draw') toast('상대의 소환 오브입니다'); return; }
  if (!hit || !hit.iid) { clearSel(); return; }
  if (targeting) {
    const ok = (targeting.want === 'enemy' ? (hit.side !== myIdx && hit.kind === 'm') : (hit.side === myIdx && hit.kind === 'm')) && targeting.slots.includes(hit.slot);
    if (!ok) { toast(hit.side !== myIdx && targeting.want === 'enemy' ? '그 몬스터는 노릴 수 없습니다 (도발·은신)' : '올바른 대상이 아닙니다', true); return; }
    const t = targeting; clearSel();
    if (t.action === 'attack') act({ type: 'attack', from: t.from, target: hit.slot });
    else if (t.action === 'ability') act({ type: 'ability', from: t.from, target: hit.slot });
    else if (t.action === 'magic') act({ type: 'magic', slot: t.slot, target: hit.slot });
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
  const slots = t.want === 'enemy' && t.action !== 'magic' ? view.sides[side].targetable : fm.map((m, i) => (m ? i : -1)).filter(i => i >= 0);
  t.slots = slots;
  const list = slots.map(i => fm[i] && fm[i].iid).filter(Boolean);
  if (!list.length) { toast('대상이 없습니다', true); clearSel(); return; }
  B.setTargets(list);
  const ap = $('#action-panel'); ap.innerHTML = '';
  ap.append(h('span', { class: 'ap-name' }, t.want === 'enemy' ? '🎯 적 몬스터를 고르세요' : '🎯 아군 몬스터를 고르세요'), h('button', { class: 'ghost sm', onclick: clearSel }, '취소'));
  renderHint(view);
}
function selectOwn(hit) {
  sfx('click');
  const inst = findInst(myIdx, hit.kind, hit.slot); if (!inst) return;
  const card = CS.CARDS.get(inst.cardId) || { name: '?' };
  sel = hit; B.setSelected(inst.iid); B.setTargets([]);
  const ap = $('#action-panel'); ap.innerHTML = ''; ap.classList.remove('hidden');
  ap.append(h('span', { class: 'ap-name' }, card.name));
  if (hit.kind === 'm') {
    const hasEnemy = view.sides[1 - myIdx].targetable.length > 0, stun = inst.st && inst.st.stun > 0, sil = inst.st && inst.st.silence > 0;
    if (stun) ap.append(h('span', { class: 'ap-warn' }, '❄ 빙결 — 이번 턴 행동 불가'));
    ap.append(h('button', { class: 'danger', disabled: !hasEnemy || stun, onclick: () => startTargeting({ action: 'attack', from: hit.slot, want: 'enemy' }) }, `⚔ 공격 (${inst.effAtk})`));
    if (inst.ability) {
      const def = CS.META.abilities[inst.ability.kind];
      ap.append(h('button', { class: 'gold', disabled: stun || sil || (def.target === 'enemy' && !hasEnemy), title: def.desc.replace(/\{v\}/g, inst.ability.value), onclick: () => {
        if (def.target === 'none') { if (confirm(`[${inst.ability.name}] 사용? (턴이 넘어갑니다)`)) { clearSel(); act({ type: 'ability', from: hit.slot }); } }
        else startTargeting({ action: 'ability', from: hit.slot, want: def.target });
      } }, sil ? `🔇 ${inst.ability.name} (봉인)` : `✦ ${inst.ability.name}`));
    }
  } else {
    const def = CS.META.magics[inst.effect.kind];
    ap.append(h('button', { class: 'teal', disabled: view.magicLeft <= 0, onclick: () => {
      if (def.target === 'none') { clearSel(); act({ type: 'magic', slot: hit.slot }); }
      else startTargeting({ action: 'magic', slot: hit.slot, want: def.target });
    } }, view.magicLeft <= 0 ? '이번 턴 마법 다 씀' : `✦ ${def.icon} ${def.label} 사용`));
  }
  ap.append(h('button', { class: 'ghost sm', onclick: () => openViewer(card, inst) }, '🔍'), h('button', { class: 'ghost sm', onclick: clearSel }, '✕'));
}
function openViewerByHit(hit) {
  if (!hit || !hit.cardId) return;
  const inst = view && view.sides && view.sides[hit.side] ? findInst(hit.side, hit.kind, hit.slot) : null;
  openViewer(CS.CARDS.get(hit.cardId), inst && inst.cardId === hit.cardId && hit.kind === 'm' ? inst : null);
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
  const win = v.winner === myIdx;
  sfx(win ? 'win' : 'lose');
  const op = $('#over-panel'); op.innerHTML = ''; op.classList.remove('hidden');
  op.append(h('div', { class: 'ot px', style: `color:${win ? '#ffd77a' : '#ff8a7a'}` }, win ? '🏆 승리!' : '패배…'),
    h('div', {}, v.overReason),
    h('div', { class: 'coins' }, `+💰 ${v.rewards ? v.rewards[myIdx] : 0}`),
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => op.classList.add('hidden') }, '필드 보기'), h('button', { class: 'gold', onclick: leaveGame }, '로비로')));
}
function leaveGame() {
  socket.emit('room:leave', {}); view = null; clearSel();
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
  if (!hit || !hit.cardId || cur !== 'game') { hc.classList.add('hidden'); hoverKey = ''; return; }
  hoverT = setTimeout(() => {
    const card = CS.CARDS.get(hit.cardId); if (!card) return;
    const inst = view && view.sides && view.sides[hit.side] ? findInst(hit.side, hit.kind, hit.slot) : null;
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
function openViewer(card, inst) {
  if (!card) return;
  sfx('flip');
  const V = $('#viewer'); V.classList.remove('hidden');
  const spin = V.querySelector('.v-spin'); spin.innerHTML = '';
  const el = cardEl(card, { inst, back: true, tilt: false }); spin.append(el);
  let ry = 0, rx = 0, drag = null, hov = { x: 0, y: 0 };
  const apply = (anim) => {
    el.style.transition = anim ? 'transform .7s cubic-bezier(.2,.9,.3,1.15)' : 'none';
    const RY = ry + hov.x * 18, RX = rx + hov.y * -14;
    el.style.transform = `rotateX(${RX}deg) rotateY(${RY}deg)`;
    const s = Math.sin(RY * Math.PI / 180);
    el.style.setProperty('--px', (50 + s * 50).toFixed(1) + '%');
    el.style.setProperty('--py', (50 - RX * 1.6).toFixed(1) + '%');
    el.style.setProperty('--gx', (50 + s * 70).toFixed(1) + '%');
    el.style.setProperty('--gy', (50 - RX * 2.2).toFixed(1) + '%');
    el.style.setProperty('--ga', '0.85'); el.style.setProperty('--hi', '1');
  };
  apply(false);
  spin.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY }; spin.setPointerCapture(e.pointerId); spin.style.cursor = 'grabbing'; };
  spin.onpointermove = e => {
    if (drag) { ry += (e.clientX - drag.x) * 0.6; rx = Math.max(-45, Math.min(45, rx - (e.clientY - drag.y) * 0.4)); drag = { x: e.clientX, y: e.clientY }; apply(false); }
    else { const r = spin.getBoundingClientRect(); hov = { x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 }; apply(false); }
  };
  spin.onpointerup = () => { if (!drag) return; drag = null; spin.style.cursor = 'grab'; ry = Math.round(ry / 180) * 180; rx = 0; apply(true); };
  spin.onpointerleave = () => { if (!drag) { hov = { x: 0, y: 0 }; apply(true); } };

  const info = V.querySelector('.v-info'); info.innerHTML = '';
  const rc = RARITY_COLOR[card.rarity] || '#aaa';
  info.append(h('div', { class: 'vi-name' }, card.name),
    h('div', {}, h('span', { class: 'vi-tag', style: `background:${rc};color:#111` }, card.rarity), h('span', { class: 'vi-tag', style: `background:${card.type === 'magic' ? '#17a892' : '#b8352a'}` }, card.type === 'magic' ? '마법 카드' : '몬스터 카드'),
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
  if (ME && ME.collection[card.id]) info.append(h('div', { class: 'small' }, `보유: ${ME.collection[card.id]}장`));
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
    L.append(h('div', { class: 'pack-card' }, pk,
      h('div', { class: 'pack-desc' }, p.desc || ''),
      h('div', { class: 'pack-meta' }, `${p.size}장 · ${p.pool.length}종 수록`),
      h('div', { class: 'rates' }, rates),
      h('div', { class: 'row' }, h('button', { class: 'ghost sm', onclick: () => showPool(p) }, '구성 보기'),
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
async function openPack(p) {
  if (packBusy) return;            // 개봉 버튼 연타로 두 번 구매되는 것 방지
  packBusy = true;
  let res;
  try { res = await api(`/api/packs/${p.id}/open`, { body: {} }); }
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
        const c = CS.CARDS.get(id);
        const BC = { SR: '#c77dff', UR: '#ffd75e', LR: '#ff6fa5' }[c.rarity] || '#fff';
        const w = h('div', { class: 'open-card flipped', style: `animation-delay:${i * 110}ms;--bc:${BC}` }, h('div', { class: 'beam' }), cardEl(c, { back: true }));
        w.onclick = () => {
          if (w.classList.contains('flipped')) {
            w.classList.remove('flipped');
            if (RANK[c.rarity] >= 2) {
              sfx('rare'); w.classList.add('rare-' + c.rarity);
              const r = w.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + r.height / 2, c.rarity === 'LR' ? ['#ff7ab6', '#ffd56a', '#7affc8', '#7ab6ff', '#c87aff'] : [BC, '#fff', '#ffe08a'], c.rarity === 'SR' ? 40 : 80, c.rarity === 'SR' ? 0.6 : 1);
            } else sfx('flip');
          } else openViewer(c);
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
let deckEdit = null, collFilter = 'all';
async function openColl() {
  show('coll');
  await refreshMe();
  deckEdit = { monsters: ME.deck.monsters.slice(), magics: ME.deck.magics.slice() };
  renderColl();
}
$$('#cl-filter button').forEach(b => b.onclick = () => { collFilter = b.dataset.f; $$('#cl-filter button').forEach(x => x.classList.toggle('on', x === b)); renderColl(); });
const RANKS = { LR: 0, UR: 1, SR: 2, R: 3, N: 4 };
function usedCount(id) { return deckEdit.monsters.filter(x => x === id).length + deckEdit.magics.filter(x => x === id).length; }
function renderColl() {
  const G = $('#cl-grid'); G.innerHTML = '';
  const owned = Object.entries(ME.collection).map(([id, n]) => ({ c: CS.CARDS.get(id), n })).filter(x => x.c && (collFilter === 'all' || x.c.type === collFilter))
    .sort((a, b) => (a.c.type === b.c.type ? 0 : a.c.type === 'monster' ? -1 : 1) || RANKS[a.c.rarity] - RANKS[b.c.rarity] || a.c.name.localeCompare(b.c.name));
  if (!owned.length) G.append(h('div', { class: 'dim' }, '카드가 없습니다. 카드팩을 뽑아보세요!'));
  for (const { c, n } of owned) {
    const used = usedCount(c.id);
    const w = h('div', { class: 'gcard' + (used >= n ? ' full' : '') }, h('div', { class: 'cnt' }, `x${n}`), used ? h('div', { class: 'indeck' }, `덱 ${used}`) : '', cardEl(c), h('div', { class: 'gname' }, c.name));
    w.onclick = () => {
      if (usedCount(c.id) >= n) return toast('보유한 장수를 모두 넣었습니다', true);
      const arr = c.type === 'monster' ? deckEdit.monsters : deckEdit.magics;
      if (arr.length >= CS.META.rules.DECK_MAX) return toast(`최대 ${CS.META.rules.DECK_MAX}장`, true);
      arr.push(c.id); sfx('click'); renderColl();
    };
    w.addEventListener('contextmenu', e => { e.preventDefault(); openViewer(c); });
    let lp; w.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') lp = setTimeout(() => openViewer(c), 520); });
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
}
$('#dk-save').onclick = async () => {
  try { const r = await api('/api/deck', { body: deckEdit }); ME = r.user; toast(r.ready ? '덱 저장 완료! 대전 가능' : '저장했지만 몬스터·마법 각각 5장 이상이어야 대전할 수 있어요'); sfx('coin'); renderColl(); }
  catch (e) { toast(e.message, true); }
};
$('#dk-auto').onclick = () => {
  for (const [id, n] of Object.entries(ME.collection)) {
    const c = CS.CARDS.get(id); if (!c) continue;
    const arr = c.type === 'monster' ? deckEdit.monsters : deckEdit.magics;
    while (usedCount(id) < n && arr.length < CS.META.rules.DECK_MAX) arr.push(id);
  }
  renderColl();
};
$('#dk-clear').onclick = () => { deckEdit = { monsters: [], magics: [] }; renderColl(); };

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
  else await renderUsers();
  if (adTab !== 'data') storageWarn();
}

const holoDefault = (i) => ({ on: false, pattern: i ? 'sparkle' : 'rainbow', palette: i ? 'gold' : 'rainbow', intensity: 0.7, area: i ? 'art' : 'all', custom: '', customData: null });
function blankEd(type = 'monster') {
  return { id: null, type, name: '', rarity: 'N', emoji: '🐲', bg: '#3a4a6a', desc: '', image: '', imageData: null, removeImage: false,
    hp: 6, atk: 2, traits: [], ability: null, effect: { kind: 'damage', value: 2 }, holo: [holoDefault(0), holoDefault(1)],
    limited: false, maxCopies: 0, code: '', packIds: [], starter: false, issued: 0 };
}
function edFromCard(c) {
  const e = blankEd(c.type);
  Object.assign(e, { id: c.id, name: c.name, rarity: c.rarity, emoji: c.emoji, bg: c.bg, desc: c.desc || '', image: c.image || '',
    limited: !!c.limited, maxCopies: c.maxCopies || 0, code: c.code || '', issued: c.issued || 0 });
  if (c.type === 'monster') { e.hp = c.hp; e.atk = c.atk; e.traits = c.traits.map(t => ({ ...t })); e.ability = c.ability ? { ...c.ability } : null; }
  else e.effect = { ...c.effect };
  e.holo = [0, 1].map(i => c.holo && c.holo[i] ? { on: true, ...c.holo[i], customData: null } : holoDefault(i));
  e.packIds = PACKS.filter(p => p.pool.includes(c.id)).map(p => p.id);
  e.starter = ADM_STARTER.includes(c.id);
  return e;
}
let pvN = 0, ADM_STARTER = [], ADM_CARDS = [];
function edToCard(e, preview) {
  const c = { id: preview ? '__pv' : e.id, v: preview ? ++pvN : 0, type: e.type, name: e.name || '이름 없는 카드', rarity: e.rarity, emoji: e.emoji, bg: e.bg, desc: e.desc,
    image: preview ? (e.imageData || (e.removeImage ? '' : e.image)) : e.image,
    limited: e.limited, maxCopies: +e.maxCopies || 0, code: e.code, issued: e.issued,
    holo: e.holo.filter(l => l.on).map(l => ({ pattern: l.pattern, palette: l.palette, intensity: +l.intensity, area: l.area, custom: preview ? (l.customData || l.custom) : l.custom })) };
  if (e.type === 'monster') { c.hp = +e.hp; c.atk = +e.atk; c.traits = e.traits.map(t => ({ kind: t.kind, value: +t.value })); c.ability = e.ability ? { ...e.ability, value: +e.ability.value } : null; }
  else c.effect = { kind: e.effect.kind, value: +e.effect.value };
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
function renderPreview() { const pv = $('#ad-pv'); if (!pv) return; pv.innerHTML = ''; pv.append(cardEl(edToCard(ed, true))); }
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
      h('span', { class: 'efp-i' }, d.icon || '•'), h('div', {}, h('b', {}, d.label, d.target ? h('small', { class: 'efp-t' }, { enemy: '적 지정', ally: '아군 지정', none: '대상 없음' }[d.target]) : ''), h('div', { class: 'small dim' }, d.desc.replace(/\{v\}/g, 'N')))));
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
    fld('종류', sel_([['monster', '⚔ 몬스터 카드'], ['magic', '✦ 마법 카드']], ed.type, v => { ed.type = v; renderEditor(); })),
    fld('카드 이름 (길이 제한 없음)', h('input', { value: ed.name, placeholder: '예: 해피 드래곤', oninput: e => { ed.name = e.target.value; up(); } })),
    fld('레어도', sel_(M.rarities.map(r => [r, r]), ed.rarity, v => { ed.rarity = v; up(); })),
    fld('배경색', h('input', { type: 'color', value: ed.bg, oninput: e => { ed.bg = e.target.value; up(); } }))));
  s1.append(fld('설명 (플레이버 텍스트)', h('textarea', { rows: 2, maxlength: 140, oninput: e => { ed.desc = e.target.value; up(); } }, ed.desc)));
  form.append(s1);

  // 2. 일러스트
  const s2 = h('fieldset', {}, h('legend', {}, '② 카드 일러스트'));
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async e => { const f = e.target.files[0]; if (!f) return; ed.imageData = await readImage(f, 1000, 'image/webp'); ed.removeImage = false; up(); } });
  s2.append(h('div', { class: 'row wrap' },
    h('button', { class: 'gold', onclick: async () => {
      const base = ed.imageData || (ed.removeImage ? '' : ed.image);
      const r = await openDraw({ base, mode: 'art', title: `${ed.name || '새 카드'} 일러스트 그리기` });
      if (r) { ed.imageData = r; ed.removeImage = false; up(); toast('그림을 카드에 넣었습니다'); }
    } }, '🎨 직접 그리기'),
    h('button', { onclick: () => file.click() }, '🖼️ 사진/그림 업로드'), file,
    h('button', { class: 'ghost sm', onclick: () => { ed.imageData = null; ed.removeImage = true; file.value = ''; up(); } }, '그림 제거'),
    fld('그림 없을 때 이모지', h('input', { value: ed.emoji, maxlength: 8, style: 'width:90px', oninput: e => { ed.emoji = e.target.value; up(); } }))));
  s2.append(h('div', { class: 'small dim' }, '직접 그리기: 붓·연필(픽셀)·스프레이·빛 붓·채우기·도형·그라데이션·대칭·되돌리기 지원. 기존 그림 위에 덧그릴 수도 있어요.'));
  form.append(s2);

  // 3. 능력
  const s3 = h('fieldset', {}, h('legend', {}, ed.type === 'monster' ? '③ 능력치 · 특성 · 특수능력' : '③ 마법 효과'));
  if (ed.type === 'monster') {
    s3.append(h('div', { class: 'fgrid' }, fld('❤ 체력 HP', num(ed.hp, v => { ed.hp = v; up(); }, 1)), fld('⚔ 공격력 ATK', num(ed.atk, v => { ed.atk = v; up(); }))));
    s3.append(h('div', { class: 'sub-t' }, `◆ 특성 (상시 발동) — ${ed.traits.length}/5`));
    ed.traits.forEach((t, i) => {
      const d = M.traits[t.kind];
      s3.append(h('div', { class: 'trait-chip' }, h('span', { class: 'efp-i' }, d.icon), h('b', {}, d.label), h('span', { class: 'small dim grow' }, d.desc.replace(/\{v\}/g, d.novalue ? '' : t.value)),
        d.novalue ? '' : num(t.value, v => { t.value = v; up(); renderPreview(); }),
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
      fld('수치 N', num(ed.ability.value, v => { ed.ability.value = v; up(); }))));
    s3.append(effectPicker(M.abilities, ed.ability ? ed.ability.kind : '', k => {
      ed.ability = k ? { kind: k, name: (ed.ability && ed.ability.name && ed.ability.kind === k) ? ed.ability.name : M.abilities[k].label, value: (ed.ability && ed.ability.value) || 2 } : null; renderEditor();
    }, true));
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
          h('button', { class: 'gold sm', onclick: async () => { const r = await openDraw({ base: l.customData || l.custom, mode: 'mask', title: '홀로그램 모양 그리기' }); if (r) { l.customData = r; up(); } } }, '🎨 홀로 모양 직접 그리기'),
          h('button', { class: 'sm', onclick: () => hfile.click() }, '🖼️ 모양 이미지 업로드'), hfile,
          h('span', { class: 'small dim' }, '밝은 부분이 빛납니다')));
      }
    }
    hf.append(row);
  });
  form.append(hf);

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
    h('button', { class: 'ghost', onclick: () => openViewer(edToCard(ed, true)) }, '🔍 크게 돌려보기'),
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
async function saveCard() {
  const card = edToCard(ed, false);
  const holoData = ed.holo.filter(l => l.on).map(l => l.customData || null);
  if (ed.holo.some(l => l.on && l.pattern === 'custom' && !l.customData && !l.custom)) return toast('직접 만든 홀로는 모양을 그리거나 올려주세요', true);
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
          h('input', { type: 'checkbox', checked: pool.has(c.id) }), `${c.emoji} ${c.name}`, h('span', { class: 'small dim' }, ` ${c.rarity}·${c.type === 'magic' ? '마법' : '몬스터'}`)));
      });
    };
    drawPool();
    const setAll = f => { pool.clear(); [...CS.CARDS.values()].filter(f).forEach(c => pool.add(c.id)); P.pool = [...pool]; drawPool(); };
    form.append(h('fieldset', {}, h('legend', {}, `수록 카드`),
      h('div', { class: 'row' }, h('button', { class: 'ghost sm', onclick: () => setAll(c => c.type === 'monster') }, '몬스터 전부'), h('button', { class: 'ghost sm', onclick: () => setAll(c => c.type === 'magic') }, '마법 전부'),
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

window.__ca = { openDraw, onGoogle, get view() { return view; }, get myIdx() { return myIdx; }, B };
boot();
