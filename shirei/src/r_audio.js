// ---------- 音 ----------
let ac = null, muted = false;
function initAudio() {
  if (ac) return;
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
}
function tone(freq, dur, type = 'square', vol = 0.04, when = 0) {
  if (!ac || muted) return;
  const t = ac.currentTime + when;
  const o = ac.createOscillator(), gn = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  gn.gain.setValueAtTime(vol, t);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(gn).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
function thud() {
  if (!ac || muted) return;
  const len = Math.floor(ac.sampleRate * 0.09);
  const buf = ac.createBuffer(1, len, ac.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain();
  src.buffer = buf; f.type = 'lowpass'; f.frequency.value = 600; gn.gain.value = 0.5;
  src.connect(f).connect(gn).connect(ac.destination); src.start();
}
const sfx = {
  ring() { for (let i = 0; i < 2; i++) { tone(880, 0.06, 'square', 0.03, i * 0.16); tone(700, 0.06, 'square', 0.03, i * 0.16 + 0.07); } },
  stamp() { thud(); },
  good() { tone(660, 0.07, 'square', 0.035); tone(990, 0.1, 'square', 0.035, 0.07); },
  bad() { tone(140, 0.25, 'sawtooth', 0.04); },
  nope() { tone(220, 0.08, 'square', 0.03); tone(180, 0.1, 'square', 0.03, 0.09); },
  click() { tone(520, 0.03, 'square', 0.025); },
};
