// 효과음 (WebAudio 합성 — 외부 파일 없음)
let ac = null, master = null, limiter = null;
export let muted = localStorage.getItem('ca_mute') === '1';
export function setMuted(v) { muted = v; localStorage.setItem('ca_mute', v ? '1' : '0'); }
function ctx() {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
    // 마지막 단 리미터: 효과음+음악이 겹쳐도 소리가 찢어지지(클리핑) 않게
    limiter = ac.createDynamicsCompressor(); limiter.threshold.value = -4; limiter.knee.value = 2; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.12;
    limiter.connect(ac.destination);
    master = ac.createGain(); master.gain.value = 0.5; master.connect(limiter);
  }
  if (ac.state !== 'running') ac.resume().catch(() => {});
  return ac;
}
export function audio() { return ctx(); }
export function outBus() { ctx(); return limiter; }
function tone(f, dur, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
  const a = ctx(), t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, freq = 1500, type = 'lowpass', delay = 0) {
  const a = ctx(), t = a.currentTime + delay, n = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
  const s = a.createBufferSource(); s.buffer = buf;
  const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = a.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(master); s.start(t);
}
export function sfx(name) {
  if (muted) return;
  try {
    switch (name) {
      case 'click': tone(720, 0.05, 'square', 0.05); break;
      case 'place': noise(0.09, 0.9, 2200); tone(140, 0.09, 'triangle', 0.35, 70); break; // "착!"
      case 'flip': noise(0.07, 0.35, 3500, 'highpass'); break;
      case 'hit': noise(0.14, 0.6, 900); tone(110, 0.16, 'sawtooth', 0.18, 45); break;
      case 'miss': tone(900, 0.12, 'sine', 0.12, 1500); break;
      case 'lever': tone(320, 0.04, 'square', 0.12); tone(190, 0.05, 'square', 0.12, 0, 0.07); noise(0.05, 0.3, 1200, 'lowpass', 0.07); break;
      case 'magic': [660, 880, 1100, 1320].forEach((f, i) => tone(f, 0.22, 'sine', 0.09, 0, i * 0.05)); break;
      case 'ability': tone(220, 0.25, 'sawtooth', 0.1, 660); tone(440, 0.25, 'triangle', 0.08, 1320, 0.05); break;
      case 'heal': [520, 780, 1040].forEach((f, i) => tone(f, 0.25, 'triangle', 0.08, 0, i * 0.07)); break;
      case 'death': tone(260, 0.55, 'sawtooth', 0.18, 50); noise(0.4, 0.3, 600); break;
      case 'revive': [400, 600, 800, 1200].forEach((f, i) => tone(f, 0.3, 'sine', 0.1, 0, i * 0.08)); break;
      case 'turn': tone(523, 0.12, 'triangle', 0.15); tone(784, 0.2, 'triangle', 0.15, 0, 0.1); break;
      case 'rare': [784, 988, 1175, 1568, 1976].forEach((f, i) => tone(f, 0.5, 'sine', 0.08, 0, i * 0.06)); noise(0.6, 0.12, 6000, 'highpass', 0.1); break;
      case 'win': [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.15, 0, i * 0.12)); break;
      case 'lose': [392, 349, 311, 262].forEach((f, i) => tone(f, 0.35, 'triangle', 0.13, 0, i * 0.18)); break;
      case 'whoosh': noise(0.22, 0.5, 2600, 'bandpass'); tone(300, 0.18, 'sine', 0.06, 900); break;
      case 'slam': noise(0.12, 1.0, 1800); tone(90, 0.35, 'sine', 0.5, 38); tone(180, 0.12, 'square', 0.12, 60); noise(0.3, 0.25, 400, 'lowpass', 0.03); break;
      case 'crit': noise(0.1, 1, 3000); tone(1400, 0.25, 'square', 0.08, 2400); tone(70, 0.5, 'sine', 0.55, 30); [1568, 2093].forEach((f, i) => tone(f, 0.2, 'triangle', 0.07, 0, 0.05 + i * 0.05)); break;
      case 'shatter': noise(0.5, 0.7, 5000, 'highpass'); noise(0.25, 0.8, 900); tone(80, 0.6, 'sine', 0.5, 30); for (let i = 0; i < 6; i++) tone(2000 + Math.random() * 3000, 0.08, 'triangle', 0.05, 0, 0.03 + i * 0.04); break;
      case 'trap': [880, 660, 880, 660].forEach((f, i) => tone(f, 0.11, 'square', 0.09, 0, i * 0.11)); noise(0.5, 0.35, 700, 'lowpass', 0.45); tone(55, 0.7, 'sawtooth', 0.25, 30, 0.45); break;
      case 'negate': tone(1200, 0.3, 'square', 0.08, 200); noise(0.25, 0.5, 1500, 'bandpass'); tone(100, 0.3, 'sine', 0.35, 50); break;
      case 'cutin': noise(0.18, 0.55, 4000, 'highpass'); tone(500, 0.2, 'sawtooth', 0.08, 1500); tone(1500, 0.3, 'triangle', 0.06, 0, 0.12); break;
      case 'ko': tone(60, 0.8, 'sine', 0.6, 25); noise(0.6, 0.5, 600); [392, 330, 262].forEach((f, i) => tone(f, 0.25, 'sawtooth', 0.08, 0, 0.1 + i * 0.09)); break;
      case 'fanfare': [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.45, 'triangle', 0.12, 0, i * 0.09)); noise(1, 0.15, 7000, 'highpass', 0.4); break;
      case 'coin': tone(988, 0.08, 'square', 0.08); tone(1319, 0.25, 'square', 0.08, 0, 0.08); break;
    }
  } catch (e) {}
}
