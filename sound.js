// 효과음 (WebAudio 합성 — 외부 파일 없음)
let ac = null, master = null;
export let muted = localStorage.getItem('ca_mute') === '1';
export function setMuted(v) { muted = v; localStorage.setItem('ca_mute', v ? '1' : '0'); }
function ctx() {
  if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination); }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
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
      case 'coin': tone(988, 0.08, 'square', 0.08); tone(1319, 0.25, 'square', 0.08, 0, 0.08); break;
    }
  } catch (e) {}
}
