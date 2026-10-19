// 再現可能な乱数。seed が無ければ Math.random を使う。
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed) {
  if (seed === undefined || seed === null || seed === '') return Math.random;
  let n = Number(seed);
  if (!Number.isFinite(n)) {
    n = 2166136261;
    for (const ch of String(seed)) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  }
  return mulberry32(n);
}

export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
