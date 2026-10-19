// gen-calls.js と bake-tpl.js の共通部分。通報テンプレート(r_tpl.js)の読み書きとセル定義。
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SRC = join(ROOT, 'shirei', 'src');
export const GEN_DIR = join(ROOT, 'data', 'gen');
export const MOCK_DIR = join(GEN_DIR, 'mock');

// ゲームが実際に引くセル。fire は常に severe、crash_property は常に mild(c_game.js の pickSev)。
export const CELLS = [
  'fire.severe',
  'medical.severe',
  'medical.mild',
  'crash_injury.severe',
  'crash_injury.mild',
  'crash_property.mild',
  'suspicious.severe',
  'suspicious.mild',
  'absurd',
];

export const cellGet = (tpl, cell) => {
  const [type, sev] = cell.split('.');
  return sev ? tpl[type][sev] : tpl[type];
};

export function parseTpl(src) {
  return new Function(`${src}\nreturn TPL;`)();
}

// 手書き元データ r_tpl.hand.js が無ければ、今の r_tpl.js を退避して作る(初回のみ。以後は上書きしない)。
export function loadHand(srcDir) {
  const hand = join(srcDir, 'r_tpl.hand.js');
  if (!existsSync(hand)) {
    copyFileSync(join(srcDir, 'r_tpl.js'), hand);
    console.log(`手書きテンプレートを退避しました: ${hand}`);
  }
  return parseTpl(readFileSync(hand, 'utf8'));
}

const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const row = (indent, [who, text]) => `${indent}[${q(who)}, ${q(text)}],`;

// r_tpl.js の書式(2 スペース、単一引用符、末尾カンマ)で書き出す。
export function formatTpl(tpl) {
  const out = ['const TPL = {'];
  for (const [type, v] of Object.entries(tpl)) {
    if (Array.isArray(v)) {
      out.push(`  ${type}: [`, ...v.map((r) => row('    ', r)), '  ],');
      continue;
    }
    out.push(`  ${type}: {`);
    for (const [sev, arr] of Object.entries(v)) {
      if (!arr.length) out.push(`    ${sev}: [],`);
      else out.push(`    ${sev}: [`, ...arr.map((r) => row('      ', r)), '    ],');
    }
    out.push('  },');
  }
  out.push('};', '');
  return out.join('\n');
}
