// 해피 카드 배경음악 — 전부 WebAudio로 실시간 합성 (음원 파일 없음, 저작권 걱정 없음)
// 둠(킥) 칫(클랩/하이햇) 둠둠칫! 4/4 일렉트로닉 비트 + 펌핑 베이스 + 슈퍼소 코드 + 아르페지오 + 드롭 멜로디
import { audio, muted, outBus } from './sound.js';

const LS_OFF = 'hc_bgm_off', LS_VOL = 'hc_bgm_vol';
export let bgmOff = localStorage.getItem(LS_OFF) === '1';
export let bgmVol = +(localStorage.getItem(LS_VOL) || 0.55);

let lastErr = "";
let A = null, out, muffle, comp, duckG, rev, dly, noiseBuf;
let track = null, want = null, step = 0, nextT = 0, timer = null, intensity = 1, fadeTimer = null;
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

function setup() {
  if (A) return true;
  try { A = audio(); } catch (e) { return false; }
  comp = A.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
  comp.connect(outBus());
  muffle = A.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000; muffle.Q.value = 0.7; muffle.connect(comp);
  out = A.createGain(); out.gain.value = 0; out.connect(muffle);
  duckG = A.createGain(); duckG.connect(out);                     // 킥에 맞춰 출렁이는 사이드체인 버스
  // 리버브 (생성한 잔향)
  rev = A.createConvolver();
  const len = Math.floor(A.sampleRate * 1.4), ir = A.createBuffer(2, len, A.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
  rev.buffer = ir; const rg = A.createGain(); rg.gain.value = 0.32; rev.connect(rg); rg.connect(out);
  // 딜레이 (점8분)
  dly = A.createDelay(1); const fb = A.createGain(), dl = A.createBiquadFilter(), dg = A.createGain();
  fb.gain.value = 0.38; dl.type = 'lowpass'; dl.frequency.value = 3000; dg.gain.value = 0.3;
  dly.connect(dl); dl.connect(fb); fb.connect(dly); dl.connect(dg); dg.connect(out);
  // 노이즈 원본
  noiseBuf = A.createBuffer(1, A.sampleRate * 2, A.sampleRate);
  const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return true;
}
// 브라우저 자동재생 정책: 첫 터치/클릭 때 오디오를 깨움
const unlock = () => { if (want && !bgmOff && !muted) { setup(); if (A.state !== 'running') A.resume().catch(() => {}); if (!track) start(want); } };
addEventListener('pointerdown', unlock, { passive: true }); addEventListener('keydown', unlock);

/* ---------------- 악기 ---------------- */
function env(g, t, a, peak, d, end = 0.0008) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(end, t + a + d); }
function noiseSrc(t, dur, rate = 1) { const s = A.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = rate; s.start(t, Math.random() * 1.5, dur + 0.05); return s; }
function kick(t, v = 1) {
  const o = A.createOscillator(), g = A.createGain();
  o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.1);
  env(g, t, 0.002, v, 0.42); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.5);
  const c = noiseSrc(t, 0.02), cf = A.createBiquadFilter(), cg = A.createGain(); cf.type = 'highpass'; cf.frequency.value = 2500; env(cg, t, 0.001, 0.25 * v, 0.02);
  c.connect(cf); cf.connect(cg); cg.connect(out);
  // 사이드체인: 킥 칠 때 베이스·코드가 "후웁" 하고 눌렸다 올라옴
  duckG.gain.cancelScheduledValues(t); duckG.gain.setValueAtTime(1, t); duckG.gain.linearRampToValueAtTime(0.22, t + 0.012); duckG.gain.linearRampToValueAtTime(1, t + 0.24);
}
function clap(t, v = 0.55) {
  const f = A.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 0.9;
  const g = A.createGain(); g.gain.setValueAtTime(0.0001, t);
  for (const o of [0, 0.011, 0.023]) { g.gain.setValueAtTime(v, t + o); g.gain.exponentialRampToValueAtTime(v * 0.25, t + o + 0.01); }
  g.gain.exponentialRampToValueAtTime(0.0008, t + 0.2);
  const s = noiseSrc(t, 0.22); s.connect(f); f.connect(g); g.connect(out);
  const rs = A.createGain(); rs.gain.value = 0.35; g.connect(rs); rs.connect(rev);
}
function snare(t, v = 0.4) {
  const s = noiseSrc(t, 0.14), f = A.createBiquadFilter(), g = A.createGain(); f.type = 'bandpass'; f.frequency.value = 2000; f.Q.value = 0.6;
  env(g, t, 0.001, v, 0.12); s.connect(f); f.connect(g); g.connect(out);
  const o = A.createOscillator(), og = A.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.06);
  env(og, t, 0.001, v * 0.5, 0.07); o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.1);
}
function hat(t, open = false, v = 0.14) {
  const s = noiseSrc(t, open ? 0.3 : 0.05, 1.3), f = A.createBiquadFilter(), g = A.createGain(); f.type = 'highpass'; f.frequency.value = open ? 6500 : 8000;
  env(g, t, 0.001, v, open ? 0.28 : 0.045); s.connect(f); f.connect(g); g.connect(out);
}
function crash(t, v = 0.22) {
  const s = noiseSrc(t, 1.8, 0.9), f = A.createBiquadFilter(), g = A.createGain(); f.type = 'highpass'; f.frequency.value = 4500;
  env(g, t, 0.003, v, 1.7); s.connect(f); f.connect(g); g.connect(out); const r = A.createGain(); r.gain.value = 0.5; g.connect(r); r.connect(rev);
}
function riser(t, dur, v = 0.16) {
  const s = noiseSrc(t, dur), f = A.createBiquadFilter(), g = A.createGain(); f.type = 'bandpass'; f.Q.value = 2.5;
  f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(9000, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + dur * 0.95); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
  s.connect(f); f.connect(g); g.connect(out); const r = A.createGain(); r.gain.value = 0.4; g.connect(r); r.connect(rev);
  // 위로 끌려 올라가는 사이렌
  const o = A.createOscillator(), og = A.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(1760, t + dur);
  g.gain.value; og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.03, t + dur * 0.95); og.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.03);
  const of = A.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 2500; o.connect(of); of.connect(og); og.connect(out); o.start(t); o.stop(t + dur + 0.1);
}
function bass(t, m, dur, cut = 700, v = 0.22) {
  const f = A.createBiquadFilter(), g = A.createGain(); f.type = 'lowpass'; f.Q.value = 6;
  f.frequency.setValueAtTime(cut * 3, t); f.frequency.exponentialRampToValueAtTime(cut, t + Math.min(dur, 0.15));
  for (const det of [-9, 9]) { const o = A.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + 0.05); }
  const sub = A.createOscillator(), sg = A.createGain(); sub.frequency.value = mtof(m - 12); sg.gain.value = 1.4; sub.connect(sg); sg.connect(g); sub.start(t); sub.stop(t + dur + 0.05);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.006); g.gain.setValueAtTime(v, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  f.connect(g); g.connect(duckG);
}
function stab(t, ms, dur, bright = 1, v = 0.07) {
  const f = A.createBiquadFilter(), g = A.createGain(); f.type = 'lowpass'; f.Q.value = 2;
  f.frequency.setValueAtTime(5500 * bright, t); f.frequency.exponentialRampToValueAtTime(1200 * bright, t + dur);
  for (const m of ms) for (const det of [-11, 11]) { const o = A.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + 0.05); }
  env(g, t, 0.004, v * 1.35, dur); f.connect(g); g.connect(duckG); const r = A.createGain(); r.gain.value = 0.45; g.connect(r); r.connect(rev);
}
function pad(t, ms, dur, v = 0.035) {
  const f = A.createBiquadFilter(), g = A.createGain(); f.type = 'lowpass'; f.frequency.value = 1400;
  for (const m of ms) for (const det of [-10, 10]) { const o = A.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + 0.6); }
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + dur * 0.3); g.gain.setValueAtTime(v, t + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.5);
  f.connect(g); g.connect(duckG); const r = A.createGain(); r.gain.value = 0.7; g.connect(r); r.connect(rev);
}
function pluck(t, m, dur = 0.18, v = 0.06, type = 'square') {
  const o = A.createOscillator(), f = A.createBiquadFilter(), g = A.createGain(); o.type = type; o.frequency.value = mtof(m);
  f.type = 'lowpass'; f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(500, t + dur);
  env(g, t, 0.003, v, dur); o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  const d = A.createGain(); d.gain.value = 0.6; g.connect(d); d.connect(dly);
}
function lead(t, m, dur, v = 0.07) {
  const f = A.createBiquadFilter(), g = A.createGain(); f.type = 'lowpass'; f.frequency.value = 3800; f.Q.value = 1.5;
  const lfo = A.createOscillator(), lg = A.createGain(); lfo.frequency.value = 5.5; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(18, t + Math.max(0.12, dur * 0.6)); lfo.connect(lg);
  for (const [type, det] of [['sawtooth', -7], ['square', 7], ['sawtooth', 1200]]) {
    const o = A.createOscillator(); o.type = type; o.frequency.value = mtof(m); o.detune.value = det; lg.connect(o.detune);
    const og = A.createGain(); og.gain.value = det === 1200 ? 0.35 : 1; o.connect(og); og.connect(f); o.start(t); o.stop(t + dur + 0.1);
  }
  lfo.start(t); lfo.stop(t + dur + 0.1);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.012); g.gain.setValueAtTime(v * 0.85, t + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.08);
  f.connect(g); g.connect(out);
  const r = A.createGain(); r.gain.value = 0.5; g.connect(r); r.connect(rev); const d = A.createGain(); d.gain.value = 0.45; g.connect(d); d.connect(dly);
}

/* ---------------- 곡 ---------------- */
const _ = null;
const TRACKS = {
  // ⚔ 대전: D단조, 128BPM — 인트로 → 그루브 → 빌드업 → 드롭!
  battle: {
    bpm: 128,
    chords: [[62, 65, 69], [62, 65, 70], [60, 65, 69], [60, 64, 67]],   // Dm  B♭  F  C
    roots: [38, 34, 41, 36],
    lead: [
      [74, _, _, 74, _, _, 77, _, 76, _, 74, _, 72, _, 74, _],
      [74, _, _, 74, _, _, 77, _, 79, _, 77, _, 76, _, 74, _],
      [72, _, _, 72, _, _, 76, _, 77, _, 76, _, 72, _, 69, _],
      [67, _, _, 69, _, _, 72, _, 76, _, _, _, 74, _, 73, _],
    ],
    // 섹션 순서 (8마디씩): 처음 한 번만 인트로
    form: ['intro', 'groove', 'build', 'drop', 'drop2', 'groove', 'build', 'drop'],
    loopFrom: 1,
  },
  // 🏠 메뉴·상점: A단조, 110BPM — 그루비하고 세련된 하우스
  menu: {
    bpm: 110,
    chords: [[57, 60, 64, 67], [57, 60, 65, 69], [55, 60, 64, 67], [55, 59, 62, 67]],  // Am7  F  C  G
    roots: [33, 29, 36, 31],
    lead: [
      [76, _, _, _, 79, _, 76, _, _, _, 74, _, 72, _, _, _],
      [72, _, _, _, 74, _, 76, _, _, _, 77, _, 76, _, _, _],
      [76, _, _, _, 79, _, 81, _, _, _, 79, _, 76, _, _, _],
      [74, _, _, _, 71, _, 74, _, _, _, 79, _, 74, _, _, _],
    ],
    form: ['chill', 'house', 'house2', 'chill'],
    loopFrom: 1,
  },
};

function playStep(t, s) {
  const T = TRACKS[track], spb = 60 / T.bpm / 4;
  const bar = Math.floor(s / 16), st = s % 16, ci = bar % 4;
  let sec = T.form[Math.floor(bar / 8) < T.form.length ? Math.floor(bar / 8) : T.loopFrom + (Math.floor(bar / 8) - T.loopFrom) % (T.form.length - T.loopFrom)];
  const barIn = bar % 8;
  if (track === 'battle' && intensity >= 2 && sec !== 'build') sec = barIn < 6 || sec === 'drop' || sec === 'drop2' ? 'drop2' : 'build';   // 매치포인트! 계속 드롭
  const ch = T.chords[ci], root = T.roots[ci], last = barIn === 7;

  if (track === 'battle') {
    const drums = sec !== 'build' || barIn < 7;
    const kickOn = st % 4 === 0 && (sec !== 'build' || barIn < 6 || (barIn === 6 && st < 8));
    if (kickOn) kick(t, sec === 'intro' ? 0.85 : 1);                                   // 둠
    if ((st === 4 || st === 12) && sec !== 'intro' && drums) clap(t);                 // 칫
    if (st % 4 === 2) hat(t, sec === 'drop' || sec === 'drop2', sec === 'intro' ? 0.1 : 0.14);
    else if (sec !== 'intro' && drums) hat(t, false, 0.06 + (st % 2) * 0.02);
    // 베이스: 인트로·그루브는 둠칫 오프비트, 드롭은 굴러가는 16비트
    if (sec === 'drop' || sec === 'drop2') { if (st % 4 !== 0) bass(t, root + (st % 8 === 6 ? 12 : 0), spb * 0.9, 900); }
    else if (st % 4 === 2) bass(t, root, spb * 1.7, sec === 'intro' ? 350 + barIn * 60 : 650);
    // 코드 스탭
    if (sec === 'groove' && (st === 0 || st === 6 || st === 10)) stab(t, ch, spb * 2.2, 0.7, 0.05);
    if ((sec === 'drop' || sec === 'drop2') && [0, 3, 6, 10, 12].includes(st)) stab(t, ch.map(m => m + 12), spb * 1.6, 1, 0.055);
    if (sec === 'build' && st === 0) pad(t, ch, spb * 16, 0.03 + barIn * 0.004);
    // 아르페지오
    if (sec === 'groove' || sec === 'build' || sec === 'drop2') { const arp = [...ch, ...ch.map(m => m + 12)]; pluck(t, arp[(st * 3 + bar) % arp.length] + 12, spb * 0.9, sec === 'build' ? 0.03 + barIn * 0.005 : 0.04); }
    // 멜로디
    if (sec === 'drop' || sec === 'drop2') {
      const row = T.lead[ci], m = row[st];
      if (m) { let k = st + 1; while (k < 16 && !row[k]) k++; lead(t, m + (sec === 'drop2' ? 12 : 0), spb * (k - st) * 0.95, sec === 'drop2' ? 0.05 : 0.065); }
    }
    // 빌드업: 스네어가 점점 빨라지며 휘몰아침
    if (sec === 'build') {
      const div = barIn < 4 ? 4 : barIn < 6 ? 2 : 1;
      if (st % div === 0) snare(t, 0.12 + barIn * 0.04);
      if (barIn === 6 && st === 0) riser(t, spb * 32);
    }
    if (st === 0 && barIn === 0 && (sec === 'drop' || sec === 'drop2' || sec === 'groove')) crash(t);
    if (last && st === 14 && sec !== 'build') snare(t, 0.3), snare(t + spb / 2, 0.35);
  } else {
    // 메뉴 하우스
    const soft = sec === 'chill';
    if (st % 4 === 0 && !(soft && st === 4) && !(soft && st === 12)) kick(t, soft ? 0.7 : 0.85);
    if ((st === 4 || st === 12) && !soft) clap(t, 0.35);
    if (st % 4 === 2) hat(t, !soft && st === 14, 0.11);
    else if (!soft && st % 2 === 1) hat(t, false, 0.04);
    if (st === 3 || st === 6 || st === 10 || st === 14) bass(t, root + (st === 10 ? 12 : 0), spb * 1.4, 500, 0.2);
    if ([2, 7, 10].includes(st)) stab(t, ch, spb * 1.4, 0.55, soft ? 0.035 : 0.045);
    if (st === 0) pad(t, ch.map(m => m + 12), spb * 16, 0.02);
    if (!soft) { const m = T.lead[ci][st]; if (m) pluck(t, m, spb * 3, 0.05, 'triangle'); }
    if (st === 0 && barIn === 0 && !soft) crash(t, 0.12);
  }
}

// 화면(3D)이 무거워 타이머가 늦게 와도 끊기지 않게: 기기 상태에 맞춰 미리 예약하는 시간을 늘림
let lastTick = 0, ahead = 0.35;
function tick() {
  if (!A || !track) return;
  if (A.state !== 'running') { A.resume().catch(() => {}); return; }
  const now = performance.now(), gap = lastTick ? (now - lastTick) / 1000 : 0; lastTick = now;
  ahead = Math.min(0.9, Math.max(0.3, ahead * 0.995, gap * 1.6));
  const spb = 60 / TRACKS[track].bpm / 4, t = A.currentTime;
  // 늦었으면 박자 칸을 지키면서 건너뜀 (몰아서 한꺼번에 울리지 않음)
  if (nextT < t + 0.02) { const miss = Math.ceil((t + 0.02 - nextT) / spb); nextT += miss * spb; step += miss; }
  while (nextT < t + ahead) { try { playStep(nextT, step); } catch (e) { lastErr = String(e); } nextT += spb; step++; }
}
// 다른 앱에 갔다 오거나 화면이 꺼졌다 켜지면 오디오를 다시 깨움 (iOS 'interrupted' 포함)
document.addEventListener('visibilitychange', () => { if (!document.hidden && A && track && A.state !== 'running') A.resume().catch(() => {}); });
function level() { return muted || bgmOff ? 0 : bgmVol * 0.6; }
function start(name) {
  if (!setup()) return;
  if (A.state !== 'running') A.resume().catch(() => {});
  clearTimeout(fadeTimer);
  track = name; step = 0; nextT = A.currentTime + 0.08; lastTick = 0;
  dly.delayTime.value = 60 / TRACKS[name].bpm * 0.75;
  out.gain.cancelScheduledValues(A.currentTime); out.gain.setValueAtTime(0.0001, A.currentTime); out.gain.linearRampToValueAtTime(level(), A.currentTime + 0.5);
  if (!timer) timer = setInterval(tick, 25);
}
// 화면에 맞는 곡 틀기 (같은 곡이면 그대로)
export function play(name) {
  want = name;
  if (bgmOff || muted) return stop();
  if (!A || A.state !== 'running') { if (A) A.resume(); }
  if (track === name) return;
  if (!track) return start(name);
  clearTimeout(fadeTimer);
  out.gain.cancelScheduledValues(A.currentTime); out.gain.setValueAtTime(out.gain.value, A.currentTime); out.gain.linearRampToValueAtTime(0.0001, A.currentTime + 0.6);
  fadeTimer = setTimeout(() => start(want), 650);
}
export function stop() {
  clearTimeout(fadeTimer);
  if (timer) { clearInterval(timer); timer = null; }
  if (A && out) { out.gain.cancelScheduledValues(A.currentTime); out.gain.setValueAtTime(out.gain.value, A.currentTime); out.gain.linearRampToValueAtTime(0.0001, A.currentTime + 0.4); }
  track = null;
}
// 매치포인트(누가 4점) → 2: 쉬지 않는 드롭
export function setIntensity(n) { intensity = n; }
// 상대 턴엔 소리가 먹먹하게, 내 턴엔 확 열림
export function setOpen(open) {
  if (!A) return; const t = A.currentTime;
  muffle.frequency.cancelScheduledValues(t); muffle.frequency.setValueAtTime(muffle.frequency.value, t);
  muffle.frequency.exponentialRampToValueAtTime(open ? 20000 : 1600, t + 0.5);
}
// 큰 연출 순간 잠깐 음악을 눌러서 효과음이 꽂히게
export function duck(sec = 0.6, to = 0.25) {
  if (!A || !track) return; const t = A.currentTime, L = level();
  out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(L * to, t + 0.03); out.gain.linearRampToValueAtTime(L, t + sec);
}
export function setOff(v) { bgmOff = v; localStorage.setItem(LS_OFF, v ? '1' : '0'); if (v) stop(); else if (want) { setup(); A.resume(); start(want); } }
export function setVol(v) { bgmVol = v; localStorage.setItem(LS_VOL, String(v)); if (A && track) { const t = A.currentTime; out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(level(), t + 0.05); } }
export function refresh() { if (muted || bgmOff) stop(); else if (want && !track) { setup(); A.resume(); start(want); } }
export const _dbg = () => ({ lastErr, step, track, want, timer: !!timer, state: A && A.state, gain: out && +out.gain.value.toFixed(3), muff: muffle && Math.round(muffle.frequency.value), bgmOff, muted, vol: bgmVol });
