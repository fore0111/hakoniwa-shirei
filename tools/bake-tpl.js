// pool.json(gen-calls.js の生成物)と手書きテンプレート(r_tpl.hand.js)をマージして r_tpl.js を書き出す。
// 実行時に LLM は呼ばない。何度実行しても、手書き + pool の内容から同じ結果になる。
//   node tools/bake-tpl.js [--mock] [--pool <path>] [--src <dir>] [--dry]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CELLS, DEFAULT_SRC, GEN_DIR, MOCK_DIR, cellGet, formatTpl, loadHand } from './tpl-common.js';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};

const srcDir = opt('src', DEFAULT_SRC);
// 既定は目視で選別済みの pool.curated.json(tools/curate-pool.cjs で作る)。無ければ生の pool.json。
const genDir = flag('mock') ? MOCK_DIR : GEN_DIR;
const curated = join(genDir, 'pool.curated.json');
const poolPath = opt('pool', existsSync(curated) ? curated : join(genDir, 'pool.json'));

const tpl = loadHand(srcDir);
const pool = existsSync(poolPath) ? JSON.parse(readFileSync(poolPath, 'utf8')) : {};
if (!existsSync(poolPath)) console.log(`pool が見つからないため手書きのみで焼き込みます: ${poolPath}`);

for (const cell of CELLS) {
  const arr = cellGet(tpl, cell);
  const seen = new Set(arr.map((r) => r[1]));
  let added = 0;
  for (const e of pool[cell] ?? []) {
    if (seen.has(e.text)) continue;
    seen.add(e.text);
    arr.push([e.speaker, e.text]);
    added++;
  }
  console.log(`${cell.padEnd(20)} 手書き${String(arr.length - added).padStart(3)} + 生成${String(added).padStart(3)} = ${arr.length}`);
}

const out = formatTpl(tpl);
if (flag('dry')) process.exit(0);
writeFileSync(join(srcDir, 'r_tpl.js'), out, 'utf8');
console.log(`書き出しました: ${join(srcDir, 'r_tpl.js')}`);
