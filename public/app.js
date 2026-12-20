import { state as CS, cardEl, describe, PATTERN_NAMES, PALETTE_NAMES, AREA_NAMES, RARITY_COLOR } from './cards.js';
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
  $('#tb-name').textContent = ME.name;
  $('#tb-rec').textContent = `${ME.wins}승 ${ME.losses}패`;
  $('#tb-coins').textContent = `💰 ${ME.coins}`;
  const sc = $('#sh-coins'); if (sc) sc.textContent = `💰 ${ME.coins}`;
}
function show(name) {
  cur = name;
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 'scr-' + name));
  B.setMode(name === 'game' ? 'game' : 'menu');
}
const muteIcon = () => { $('#btn-mute').textContent = muted ? '🔇' : '🔊'; $('#b-mute2').textContent = muted ? '🔇' : '🔊'; };

/* ================= 부팅 ================= */
async function boot() {
  B.init($('#gl'));
  B.onPick(onBoardPick); B.onContext(h => openViewerByHit(h));
  muteIcon();
  try { CS.META = await api('/api/meta'); await loadCards(); } catch (e) { toast('서버 연결 실패: ' + e.message, true); }
  B.demo();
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
$('#btn-login').onclick = () => doAuth(false);
$('#btn-register').onclick = () => doAuth(true);
$('#li-pass').addEventListener('keydown', e => { if (e.key === 'Enter') doAuth(false); });
$('#btn-logout').onclick = () => { localStorage.removeItem('ca_token'); token = null; ME = null; if (socket) socket.disconnect(); socket = null; show('login'); };
$('#btn-mute').onclick = $('#b-mute2').onclick = () => { setMuted(!muted); muteIcon(); };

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
  const b = $('#big-banner'); b.textContent = text; b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}
const PHASE_BANNER = { rps: '가위바위보!', draw: '레버를 당겨라!', place: '카드 배치', battle: '⚔ 배틀 시작!' };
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
    pp.append(h('div', { class: 'pt px' }, '레버를 당겨 카드를 뽑으세요'),
      h('div', { class: 'ps' }, `선공: ${v.first === myIdx ? '나' : '상대'} · 3D 필드 오른쪽의 레버를 눌러도 됩니다`),
      h('div', { class: 'row' },
        h('button', { class: 'danger', disabled: dm >= N, onclick: () => pull('m') }, `⚔ 몬스터 레버 ${dm}/${N}`),
        h('button', { class: 'teal', disabled: dg >= N, onclick: () => pull('g') }, `✦ 마법 레버 ${dg}/${N}`),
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
    else if (v.turn === myIdx) t = `내 몬스터 → 공격/특수능력 · 마법 카드 → 사용 (${v.magicUsed ? '이번 턴 마법 사용함' : '마법 1회 가능'}) · 우클릭: 자세히`;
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
  if (hit && hit.lever) { if (v.phase === 'draw' && hit.side === myIdx) pull(hit.lever); else if (v.phase === 'draw') toast('상대의 레버입니다'); return; }
  if (!hit || !hit.iid) { clearSel(); return; }
  if (targeting) {
    const ok = targeting.want === 'enemy' ? (hit.side !== myIdx && hit.kind === 'm') : (hit.side === myIdx && hit.kind === 'm');
    if (!ok) { toast('올바른 대상이 아닙니다', true); return; }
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
  const list = view.sides[side].field.m.filter(Boolean).map(m => m.iid);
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
    const hasEnemy = view.sides[1 - myIdx].field.m.some(Boolean);
    ap.append(h('button', { class: 'danger', disabled: !hasEnemy, onclick: () => startTargeting({ action: 'attack', from: hit.slot, want: 'enemy' }) }, `⚔ 공격 (${inst.effAtk})`));
    if (inst.ability) {
      const def = CS.META.abilities[inst.ability.kind];
      ap.append(h('button', { class: 'gold', title: def.desc.replace('{v}', inst.ability.value), onclick: () => {
        if (def.target === 'none') { if (confirm(`[${inst.ability.name}] 사용? (턴이 넘어갑니다)`)) { clearSel(); act({ type: 'ability', from: hit.slot }); } }
        else startTargeting({ action: 'ability', from: hit.slot, want: def.target });
      } }, `✦ ${inst.ability.name}`));
    }
  } else {
    const def = CS.META.magics[inst.effect.kind];
    ap.append(h('button', { class: 'teal', disabled: view.magicUsed, onclick: () => {
      if (def.target === 'none') { clearSel(); act({ type: 'magic', slot: hit.slot }); }
      else startTargeting({ action: 'magic', slot: hit.slot, want: def.target });
    } }, view.magicUsed ? '이번 턴 마법 사용함' : '✦ 마법 사용'));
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
  $('#over-panel').classList.add('hidden'); $('#tray-wrap').classList.add('hidden'); $('#phase-panel').classList.add('hidden');
  B.clearBoard(); setTimeout(() => B.demo(), 400);
  seenTray = new Set();
  show('menu'); refreshMe().catch(() => {});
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
  for (const d of describe(card)) info.append(h('div', { class: 'vi-ef' }, h('b', { style: `color:${d.c}` }, d.h), d.d));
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
async function openPack(p) {
  let res;
  try { res = await api(`/api/packs/${p.id}/open`, { body: {} }); } catch (e) { toast(e.message, true); return; }
  ME = res.user; updateTop(); sfx('coin');
  const ov = $('#opening'); ov.innerHTML = ''; ov.classList.remove('hidden');
  const pk = packEl(p, true); pk.append(h('div', { class: 'pack-tip' }, '눌러서 개봉!'));
  ov.append(pk);
  pk.onclick = () => {
    sfx('flip'); pk.classList.remove('shake'); pk.classList.add('tear');
    setTimeout(() => {
      pk.remove();
      const row = h('div', { class: 'open-row' });
      const RANK = { N: 0, R: 1, SR: 2, UR: 3, LR: 4 };
      const ws = res.cards.map((id, i) => {
        const c = CS.CARDS.get(id);
        const w = h('div', { class: 'open-card flipped', style: `animation-delay:${i * 110}ms` }, cardEl(c, { back: true }));
        w.onclick = () => {
          if (w.classList.contains('flipped')) {
            w.classList.remove('flipped');
            if (RANK[c.rarity] >= 2) { sfx('rare'); w.classList.add('rare-' + c.rarity); } else sfx('flip');
          } else openViewer(c);
        };
        row.append(w); return w;
      });
      ov.append(h('div', { class: 'dim' }, '카드를 눌러 뒤집으세요'), row,
        h('div', { class: 'open-btns' },
          h('button', { onclick: () => ws.forEach((w, i) => setTimeout(() => w.classList.contains('flipped') && w.click(), i * 160)) }, '모두 뒤집기'),
          h('button', { class: 'gold', onclick: () => { ov.classList.add('hidden'); } }, '확인'),
          h('button', { class: 'teal', onclick: () => { ov.classList.add('hidden'); openPack(p); } }, `한 팩 더 💰${p.price}`)));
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
function renderAdmin() {
  $$('#ad-tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === adTab));
  if (adTab === 'edit') renderEditor();
  else if (adTab === 'cards') renderCardList();
  else if (adTab === 'packs') renderPacks();
  else renderUsers();
}

const holoDefault = (i) => ({ on: false, pattern: i ? 'sparkle' : 'rainbow', palette: i ? 'gold' : 'rainbow', intensity: 0.7, area: i ? 'art' : 'all', custom: '', customData: null });
function blankEd(type = 'monster') {
  return { id: null, type, name: '', rarity: 'N', emoji: '🐲', bg: '#3a4a6a', desc: '', image: '', imageData: null, removeImage: false,
    hp: 6, atk: 2, traits: [], ability: null, effect: { kind: 'damage', value: 2 }, holo: [holoDefault(0), holoDefault(1)] };
}
function edFromCard(c) {
  const e = blankEd(c.type);
  Object.assign(e, { id: c.id, name: c.name, rarity: c.rarity, emoji: c.emoji, bg: c.bg, desc: c.desc || '', image: c.image || '' });
  if (c.type === 'monster') { e.hp = c.hp; e.atk = c.atk; e.traits = c.traits.map(t => ({ ...t })); e.ability = c.ability ? { ...c.ability } : null; }
  else e.effect = { ...c.effect };
  e.holo = [0, 1].map(i => c.holo && c.holo[i] ? { on: true, ...c.holo[i], customData: null } : holoDefault(i));
  return e;
}
let pvN = 0;
function edToCard(e, preview) {
  const c = { id: preview ? '__pv' : e.id, v: preview ? ++pvN : 0, type: e.type, name: e.name || '이름 없는 카드', rarity: e.rarity, emoji: e.emoji, bg: e.bg, desc: e.desc,
    image: preview ? (e.imageData || (e.removeImage ? '' : e.image)) : e.image,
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
function renderPreview() {
  const pv = $('#ad-pv'); if (!pv) return;
  pv.innerHTML = ''; pv.append(cardEl(edToCard(ed, true)));
}
const sel_ = (opts, val, on) => { const s = h('select', { onchange: e => on(e.target.value) }); for (const [k, v] of opts) s.append(h('option', { value: k, selected: k === val }, v)); return s; };
const num = (val, on, min = 0, max = 99) => h('input', { type: 'number', value: val, min, max, oninput: e => on(e.target.value) });
const fld = (label, el) => h('div', { class: 'fld' }, h('label', {}, label), el);

function renderEditor() {
  if (!ed) ed = blankEd();
  const M = CS.META, b = $('#ad-body'); b.innerHTML = '';
  const up = () => schedulePreview();
  const form = h('div', { class: 'ad-form' });
  form.append(h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, ed.id ? '카드 수정' : '새 카드 만들기'), ed.id ? h('button', { class: 'ghost sm', onclick: () => { ed = blankEd(); renderEditor(); } }, '+ 새 카드') : ''));
  form.append(h('div', { class: 'fgrid' },
    fld('종류', sel_([['monster', '몬스터 카드'], ['magic', '마법 카드']], ed.type, v => { ed.type = v; renderEditor(); })),
    fld('이름', h('input', { value: ed.name, maxlength: 20, oninput: e => { ed.name = e.target.value; up(); } })),
    fld('레어도', sel_(M.rarities.map(r => [r, r]), ed.rarity, v => { ed.rarity = v; up(); })),
    fld('이모지 (그림 없을 때)', h('input', { value: ed.emoji, maxlength: 8, oninput: e => { ed.emoji = e.target.value; up(); } })),
    fld('배경색', h('input', { type: 'color', value: ed.bg, oninput: e => { ed.bg = e.target.value; up(); } }))));
  const file = h('input', { type: 'file', accept: 'image/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; ed.imageData = await readImage(f, 900, 'image/webp'); ed.removeImage = false; up(); } });
  form.append(fld('카드 일러스트 (사진/그림 업로드)', h('div', { class: 'row' }, file, h('button', { class: 'ghost sm', onclick: () => { ed.imageData = null; ed.removeImage = true; file.value = ''; up(); } }, '그림 제거'))));
  form.append(fld('설명 (플레이버 텍스트)', h('textarea', { rows: 2, maxlength: 140, oninput: e => { ed.desc = e.target.value; up(); } }, ed.desc)));

  if (ed.type === 'monster') {
    const fs = h('fieldset', {}, h('legend', {}, '몬스터 능력치'));
    fs.append(h('div', { class: 'fgrid' }, fld('체력 HP', num(ed.hp, v => { ed.hp = v; up(); }, 1)), fld('공격력 ATK', num(ed.atk, v => { ed.atk = v; up(); }))));
    fs.append(h('label', { class: 'small dim' }, '특성 (상시 발동, 최대 4개)'));
    ed.traits.forEach((t, i) => {
      const d = M.traits[t.kind];
      fs.append(h('div', { class: 'trait-row' },
        sel_(Object.entries(M.traits).map(([k, v]) => [k, v.label + ' — ' + v.desc.replace('{v}', 'N')]), t.kind, v => { t.kind = v; renderEditor(); }),
        d.novalue ? '' : num(t.value, v => { t.value = v; up(); }),
        h('button', { class: 'ghost sm', onclick: () => { ed.traits.splice(i, 1); renderEditor(); } }, '✕')));
    });
    if (ed.traits.length < 4) fs.append(h('button', { class: 'ghost sm', onclick: () => { ed.traits.push({ kind: 'evade', value: 20 }); renderEditor(); } }, '+ 특성 추가'));
    fs.append(h('label', { class: 'small dim' }, '특수능력 (턴당 1회, 공격 취급)'));
    fs.append(h('div', { class: 'trait-row' },
      sel_([['', '없음'], ...Object.entries(M.abilities).map(([k, v]) => [k, v.label + ' — ' + v.desc.replace('{v}', 'N')])], ed.ability ? ed.ability.kind : '', v => {
        ed.ability = v ? { kind: v, name: (ed.ability && ed.ability.name) || M.abilities[v].label, value: (ed.ability && ed.ability.value) || 2 } : null; renderEditor();
      })));
    if (ed.ability) fs.append(h('div', { class: 'fgrid' }, fld('능력 이름', h('input', { value: ed.ability.name, maxlength: 16, oninput: e => { ed.ability.name = e.target.value; up(); } })), fld('수치 N', num(ed.ability.value, v => { ed.ability.value = v; up(); }))));
    form.append(fs);
  } else {
    const fs = h('fieldset', {}, h('legend', {}, '마법 효과'));
    fs.append(h('div', { class: 'trait-row' }, sel_(Object.entries(M.magics).map(([k, v]) => [k, v.label + ' — ' + v.desc.replace('{v}', 'N')]), ed.effect.kind, v => { ed.effect.kind = v; up(); }), num(ed.effect.value, v => { ed.effect.value = v; up(); })));
    form.append(fs);
  }

  const hf = h('fieldset', {}, h('legend', {}, '✨ 홀로 처리 (최대 2종 중첩)'));
  ed.holo.forEach((l, i) => {
    const row = h('div', { style: 'display:flex;flex-direction:column;gap:6px;padding:8px;background:rgba(255,255,255,.03);border-radius:4px' });
    row.append(h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: l.on, onchange: e => { l.on = e.target.checked; renderEditor(); } }), h('b', {}, `홀로 레이어 ${i + 1}`)));
    if (l.on) {
      row.append(h('div', { class: 'fgrid' },
        fld('무늬', sel_(M.patterns.map(p => [p, PATTERN_NAMES[p] || p]), l.pattern, v => { l.pattern = v; renderEditor(); })),
        fld('색상', sel_(M.palettes.map(p => [p, PALETTE_NAMES[p] || p]), l.palette, v => { l.palette = v; up(); })),
        fld('적용 범위', sel_(M.areas.map(a => [a, AREA_NAMES[a]]), l.area, v => { l.area = v; up(); })),
        fld(`세기 ${Math.round(l.intensity * 100)}%`, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: l.intensity, oninput: e => { l.intensity = +e.target.value; e.target.previousSibling.textContent = `세기 ${Math.round(l.intensity * 100)}%`; up(); } }))));
      if (l.pattern === 'custom') row.append(fld('홀로그램 모양 이미지 (밝은 부분이 빛남)', h('input', { type: 'file', accept: 'image/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; l.customData = await readImage(f, 700, 'image/png'); up(); } })));
    }
    hf.append(row);
  });
  form.append(hf);

  const prev = h('div', { class: 'ad-prev' },
    h('div', { class: 'dim small', style: 'text-align:center' }, '미리보기 — 마우스를 올려 홀로 확인'),
    h('div', { class: 'pv', id: 'ad-pv' }),
    h('button', { class: 'ghost', onclick: () => openViewer(edToCard(ed, true)) }, '🔍 크게 돌려보기'),
    h('button', { class: 'gold big', onclick: saveCard }, ed.id ? '💾 수정 저장' : '✚ 카드 생성'));
  b.append(h('div', { class: 'ad-split' }, form, prev));
  renderPreview();
}
async function saveCard() {
  const card = edToCard(ed, false);
  const holoData = ed.holo.filter(l => l.on).map(l => l.customData || null);
  if (ed.holo.some(l => l.on && l.pattern === 'custom' && !l.customData && !l.custom)) return toast('직접 업로드 홀로는 이미지를 올려주세요', true);
  try {
    const r = await api('/api/admin/card', { body: { card, imageData: ed.imageData, removeImage: ed.removeImage, holoData } });
    await loadCards(); ed = edFromCard(r.card); toast(`[${r.card.name}] 저장 완료`); sfx('coin'); renderEditor();
  } catch (e) { adminErr(e); }
}
function renderCardList() {
  const b = $('#ad-body'); b.innerHTML = '';
  const q = h('input', { placeholder: '이름 검색', oninput: () => draw() });
  const g = h('div', { class: 'grid' });
  b.append(h('div', { class: 'row' }, q, h('span', { class: 'dim' }, `총 ${CS.CARDS.size}종`)), g);
  const draw = () => {
    g.innerHTML = '';
    [...CS.CARDS.values()].filter(c => c.name.includes(q.value.trim())).sort((a, b) => a.type.localeCompare(b.type) || RANKS[a.rarity] - RANKS[b.rarity]).forEach(c => {
      g.append(h('div', { class: 'acard' }, cardEl(c),
        h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => { ed = edFromCard(c); adTab = 'edit'; renderAdmin(); } }, '수정'),
          h('button', { class: 'danger sm', onclick: async () => {
            if (!confirm(`[${c.name}] 카드를 완전히 삭제할까요?\n모든 유저의 보유·덱·카드팩에서도 사라집니다. 되돌릴 수 없습니다.`)) return;
            try { await api('/api/admin/card/' + c.id, { method: 'DELETE' }); await loadCards(); toast('삭제했습니다'); draw(); } catch (e) { adminErr(e); }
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
  b.append(h('div', { class: 'row', style: 'margin-bottom:10px' }, h('span', {}, '지급할 카드:'), cardSel), tb,
    h('p', { class: 'dim small', style: 'margin-top:12px' }, '신규 가입자에게는 UR 미만 기본 카드가 1장씩 지급됩니다.'));
}

window.__ca = { get view() { return view; }, get myIdx() { return myIdx; }, B };
boot();
