// 「夜間指令センター」の通報文を LLM(Sarashina)で事前生成し、検証して data/gen/pool.json に貯める。
// 実行時(ゲーム内)に LLM は呼ばない。焼き込みは tools/bake-tpl.js。
//   node tools/gen-calls.js [--mock] [--cell medical.mild,absurd] [--target 30] [--model nano|mini]
//                           [--batch 12] [--rounds 6] [--no-guard] [--src <dir>] [--out <dir>]
// API キーは .env の SARASHINA_API_KEY(ログには出さない)。未設定または --mock なら API を呼ばない。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';
import { createLLM } from '../server/llm/index.js';
import { buildMessages, EXTRA_SPEAKERS, itemsOf, validate, normalize } from './call-rules.js';
import { CELLS, DEFAULT_SRC, GEN_DIR, MOCK_DIR, ROOT, cellGet, loadHand } from './tpl-common.js';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};

try {
  process.loadEnvFile(join(ROOT, '.env'));
} catch {
  /* .env が無ければ mock になる */
}

const srcDir = opt('src', DEFAULT_SRC);
const target = Number(opt('target', 30));
const batch = Number(opt('batch', 12));
const maxRounds = Number(opt('rounds', 6));
const modelKey = opt('model', 'nano');
const cellsToRun = opt('cell', '') ? opt('cell', '').split(',') : CELLS;

const config = loadConfig(process.env, flag('mock') ? { provider: 'mock', mockDelayMs: [0, 0] } : {});
const isMock = config.provider === 'mock';
const outDir = opt('out', isMock ? MOCK_DIR : GEN_DIR);
const llm = createLLM(config);

// ---------- mock(API を呼ばずに配線だけ確認する) ----------

const MOCK = {
  'fire.severe': [
    ['となりの工場', '近くの空き家', '向かいのマンション', '公民館の裏', 'コンビニの倉庫', '古い木造のアパート', '駅前の雑居ビル'],
    ['から黒い煙がもくもく出てる!', 'の屋根から炎が見える!', 'が燃えてます!早く来て!', 'で火の手が上がってる。消せない'],
  ],
  'medical.severe': [
    ['うちの祖父が', 'となりの奥さんが', 'お店のお客さんが', 'バス停で男の人が', '私の娘が'],
    ['急に倒れて、呼んでも意識がないんです', '胸を押さえて苦しがって、息ができないみたい', '突然けいれんして、泡をふいてる', '倒れて顔が真っ青で、ぐったりして動かない'],
  ],
  'medical.mild': [
    ['息子が', 'うちの母が', '後輩が', 'となりのおじいさんが'],
    ['昨日から熱があって、ずっと寝てます。話はできます', '階段で足をくじいて、少し腫れてます。歩けます', 'せきが止まらなくて心配です。意識ははっきりしてる', '手を切ったけど、血はすぐ止まりました。念のため'],
  ],
  'crash_injury.severe': [
    ['バイクが車と衝突して', '交差点で自転車の人が車にはねられて', 'トラックと軽自動車がぶつかって', '路地で原付が転倒して'],
    ['、運転手が倒れたまま動かない!', '、血を流して起き上がれないようです', '、中の人が意識がないみたい'],
  ],
  'crash_injury.mild': [
    ['駐輪場で自転車同士が接触して', '信号待ちで追突されて', 'バイクが小石で滑って転んで'],
    ['、膝をすりむいたけど自分で立てます', '、首が少し痛いと言ってますが歩けます', '、腕をすりむいた程度で、話もできます'],
  ],
  'crash_property.mild': [
    ['コンビニの駐車場で', '自宅前の路地で', 'スーパーの出口で', '団地の駐車場で'],
    ['車のバンパーがこすれました。けが人はいません', 'ミラーがぶつかって割れた。みんな無事です', '車が塀に当たってへこんだ。けがはないです'],
  ],
  'suspicious.severe': [
    ['隣の部屋から', '商店街の裏で', 'アパートの廊下で', 'コンビニの前で'],
    ['男が刃物を持って暴れてる!', '怒鳴り声と物が割れる音!誰かが襲われてるかも', '知らない男がドアを蹴って侵入しようとしてる!'],
  ],
  'suspicious.mild': [
    ['夜中なのに', 'うちの裏の空き地で', '駐車場に', '公園のベンチに'],
    ['知らない人がずっと立っててこっちを見てます', '若者がたむろして大声で騒いでる', '怪しい人が何度もうろうろしてて気味が悪い'],
  ],
  absurd: [
    ['うちの冷蔵庫が', '庭のカラスが', 'タイムマシンで来た人が', '隣の犬が'],
    ['勝手に歌い出したので逮捕してください(笑)', '宿題をやってくれないんですけど〜', 'ピザの注文を間違えたので来てください〜', '魔法を使えるようになりました!すごくない?'],
  ],
};

function mockItems(cell, n, shots, speakers) {
  const [A, B] = MOCK[cell];
  const sp = [...speakers];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const items = [];
  for (let i = 0; i < n - 3; i++) items.push({ speaker: pick(sp), text: pick(A) + pick(B) });
  // 検証が働くことを確かめるための不良品
  items.push({ speaker: '', text: pick(A) + pick(B) });
  items.push({ speaker: pick(sp), text: '短い' });
  items.push({ speaker: pick(sp), text: shots.length ? pick(shots)[1] : 'これは重複確認用の通報文です' });
  return { items };
}

// ---------- 本体 ----------

const readJson = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);

async function main() {
  mkdirSync(outDir, { recursive: true });
  const poolPath = join(outDir, 'pool.json');
  const rejPath = join(outDir, 'rejected.json');
  const pool = readJson(poolPath, {});
  const rejected = readJson(rejPath, []);
  const hand = loadHand(srcDir);
  const speakers = new Set(EXTRA_SPEAKERS);
  for (const c of CELLS) for (const r of cellGet(hand, c)) speakers.add(r[0]);
  if (flag('selfcheck')) {
    // 検証ルールの較正用: 手書きテンプレートが自分の規則を通るか(通らないものは規則が厳しすぎる)
    for (const c of CELLS) for (const r of cellGet(hand, c)) {
      const why = validate(c, r[0], normalize(r[1]), [], speakers);
      if (why) console.log(`${c}: ${r[1]} -> ${why}`);
    }
    return;
  }

  console.log(
    `モード: ${isMock ? 'mock(APIは呼びません)' : `openai ${config.models[modelKey]}`} / 目標: 各セル${target}件 / 出力: ${outDir}`,
  );

  const summary = [];
  for (const cell of cellsToRun) {
    if (!CELLS.includes(cell)) {
      console.log(`不明なセル: ${cell}(${CELLS.join(', ')})`);
      continue;
    }
    const type = cell.split('.')[0];
    pool[cell] ??= [];
    const handRows = cellGet(hand, cell);
    const sameType = () => [
      ...Object.keys(pool)
        .filter((k) => k.split('.')[0] === type)
        .flatMap((k) => pool[k].map((e) => e.text)),
      ...CELLS.filter((k) => k.split('.')[0] === type).flatMap((k) => cellGet(hand, k).map((r) => r[1])),
    ];
    const known = new Set(rejected.filter((r) => r.cell === cell).map((r) => r.text));
    const stat = { cell, before: handRows.length + pool[cell].length, added: 0, rejected: 0, reasons: {} };
    let errs = 0;

    for (let round = 0; round < maxRounds; round++) {
      const need = target - (handRows.length + pool[cell].length);
      if (need <= 0) break;
      const n = Math.min(20, Math.max(batch, need + 4));
      const all = [...handRows, ...pool[cell].map((e) => [e.speaker, e.text])];
      const shots = all.sort(() => Math.random() - 0.5).slice(0, 10);
      let items;
      try {
        if (isMock) items = itemsOf(mockItems(cell, n, shots, speakers));
        else {
          const res = await llm.chat({
            task: 'gencall',
            model: modelKey,
            messages: buildMessages(cell, shots, n, speakers),
            json: true,
            maxTokens: 1800,
            temperature: 0.9,
          });
          items = itemsOf(res);
        }
        errs = 0;
      } catch (e) {
        console.warn(`  [${cell}] 生成に失敗: ${e?.message}`);
        if (++errs >= 2) break;
        continue;
      }

      const existing = sameType();
      const passed = [];
      const now = new Date().toISOString();
      const reject = (it, reason) => {
        stat.rejected++;
        const key = reason.replace(/\(.*$/, '');
        stat.reasons[key] = (stat.reasons[key] ?? 0) + 1;
        if (!rejected.some((r) => r.cell === cell && r.text === it.text && r.reason === reason)) {
          rejected.push({ cell, speaker: it.speaker, text: it.text, reason, at: now });
        }
      };
      for (const it of items) {
        if (known.has(it.text)) continue;
        const why = validate(cell, it.speaker, it.text, [...existing, ...passed.map((p) => p.text)], speakers);
        if (why) reject(it, why);
        else passed.push(it);
      }

      // 安全判定。まとめて1回で見て、引っかかったときだけ1件ずつ見る(guard は 6RPM と遅いため)。
      let safeItems = passed;
      if (passed.length && !flag('no-guard')) {
        const g = await llm.guard(passed.map((p) => p.text).join('\n'));
        if (!g.safe) {
          safeItems = [];
          for (const it of passed) {
            const gi = await llm.guard(it.text);
            if (gi.safe) safeItems.push(it);
            else reject(it, `guard(${gi.blocked.join(',')})`);
          }
        }
      }
      for (const it of safeItems) {
        if (pool[cell].length + handRows.length >= target) break;
        pool[cell].push({ speaker: it.speaker, text: it.text, model: isMock ? 'mock' : config.models[modelKey], at: now });
        stat.added++;
      }
      writeFileSync(poolPath, JSON.stringify(pool, null, 2) + '\n', 'utf8');
      writeFileSync(rejPath, JSON.stringify(rejected, null, 2) + '\n', 'utf8');
    }
    stat.after = handRows.length + pool[cell].length;
    summary.push(stat);
    const total = stat.added + stat.rejected;
    console.log(
      `${cell.padEnd(20)} ${stat.before} -> ${stat.after}  採用${stat.added} 棄却${stat.rejected}` +
        (total ? `(${Math.round((stat.rejected / total) * 100)}%)` : '') +
        (stat.rejected ? ' ' + JSON.stringify(stat.reasons) : ''),
    );
  }
  writeFileSync(poolPath, JSON.stringify(pool, null, 2) + '\n', 'utf8');
  writeFileSync(rejPath, JSON.stringify(rejected, null, 2) + '\n', 'utf8');
  console.log(`保存: ${poolPath}`);
}

main().catch((e) => {
  console.error(String(e?.message ?? e));
  process.exit(1);
});
