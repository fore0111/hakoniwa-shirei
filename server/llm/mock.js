// API キーなしで動くモック。プロンプト(prompts.js の書式)から名前・職業・場所・噂を拾って、
// それらしい JSON を返す。乱数は注入された rng を使うので、シード固定で再現できる。
import { localGuard } from './guard.js';
import { pick } from '../rng.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const THOUGHTS = {
  plaza: ['広場で誰かに会えるかな', 'ここは人が多くて楽しい'],
  bakery: ['いい匂いがするなあ', 'パンの焼ける時間だ'],
  smithy: ['鉄を打つ音が心地いい', '今日も精が出るな'],
  tavern: ['一杯やりながら話そう', '今夜は賑やかそうだ'],
  well: ['水を汲んでおこう', '井戸端会議の時間かな'],
  farm: ['作物の様子を見なくちゃ', '今日は土の調子がいい'],
  shrine: ['お参りして心を落ち着けよう', '境内は静かでいいね'],
  clinic: ['体調の悪い人はいないかな', '薬草を整理しよう'],
  housing: ['家で少し休もう', '我が家が一番落ち着く'],
};
const GENERIC_THOUGHTS = ['さて、行ってみよう', '今日も一日がんばろう'];

const GREETINGS = ['やあ、{b}さん。', 'こんにちは、{b}さん。', 'おや、{b}さん、奇遇だね。', '{b}さん、元気かい?'];
const REPLIES = ['{a}さん、こんにちは。', 'ああ、{a}さん。会えてよかった。', 'やあ、{a}さん。いい天気だね。'];
const JOB_TALK = [
  '{job}の仕事はどうだい?',
  '最近は{job}の仕事が忙しくてね。',
  '{job}をしていると、毎日いろいろあるよ。',
];
const CHAT = ['そうなんだ、大変だね。', 'それは何よりだ。', 'ふむ、なるほど。', 'お互い頑張ろう。', 'また話を聞かせておくれ。'];

const RETELL_WRAPS = [
  (t) => `どうやら${t}らしい`,
  (t) => `なんでも${t}って話だ`,
  (t) => `${t}とか言っていたよ`,
  (t) => `${t}という噂だ`,
  (t) => `${t}って聞いたよ`,
];
const EXAGGERATE = [
  ['少し', 'かなり'],
  ['ちょっと', 'とても'],
  ['大きな', '巨大な'],
  ['見た', '何度も見た'],
  ['来た', '突然やって来た'],
  ['いる', 'いるらしい'],
];

function fmt(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}

function retell(rng, text) {
  let t = String(text)
    .replace(/。$/, '')
    .replace(/^(どうやら|なんでも)/, '')
    .replace(/(らしい|とか言っていたよ|という噂だ|って聞いたよ|って話だ)$/, '');
  if (rng() < 0.4) {
    const [from, to] = pick(rng, EXAGGERATE);
    if (t.includes(from) && !t.includes(to)) t = t.replace(from, to);
  }
  const out = rng() < 0.2 ? t : pick(rng, RETELL_WRAPS)(t);
  return out.length > 100 ? out.slice(0, 99) + '…' : out;
}

function userText(messages) {
  return messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
}

function mockDecide(rng, text) {
  const locIds = [];
  const locSection = text.split('【行き先の候補】')[1]?.split('【')[0] ?? '';
  for (const m of locSection.matchAll(/^- ([a-z0-9_]+): /gm)) locIds.push(m[1]);
  const out = [];
  const re = /【id: ([a-z0-9_]+) \/ [^】]+】\n職業: .*\n性格: .*\n現在地: (\S+)\nふだんの行き先: (\S+)/g;
  for (const m of text.matchAll(re)) {
    const [, id, cur, hint] = m;
    const r = rng();
    let go = hint;
    if (r > 0.75 && r <= 0.93 && locIds.length) go = pick(rng, locIds);
    else if (r > 0.93) go = cur;
    out.push({ id, go, thought: pick(rng, THOUGHTS[go] ?? GENERIC_THOUGHTS) });
  }
  return out;
}

function mockConverse(rng, text) {
  const head = /【話し手A】id=(\S+) 名前=(\S+) 年齢=(\S+) 職業=(\S+) 性格=(\S+)/.exec(text);
  const head2 = /【話し手B】id=(\S+) 名前=(\S+) 年齢=(\S+) 職業=(\S+) 性格=(\S+)/.exec(text);
  const place = /【場所】(.+?)\(([a-z0-9_]+)\)/.exec(text);
  if (!head || !head2) return { lines: [], summary: '', relationship_delta: 0 };
  const A = { id: head[1], name: head[2], job: head[4] };
  const B = { id: head2[1], name: head2[2], job: head2[4] };
  const placeName = place?.[1] ?? 'どこか';

  // 噂: 「【名前(id)だけが知っている噂】」の節
  const cands = [];
  for (const m of text.matchAll(/【[^【】\n]*?\(([a-z0-9_]+)\)だけが知っている噂】\n((?:\[[^\]\n]+\][^\n]*(?:\n|$))*)/g)) {
    const teller = m[1] === A.id ? A : B;
    const receiver = teller === A ? B : A;
    for (const rm of m[2].matchAll(/\[([^\]\n]+)\] ([^\n]*)/g)) {
      cands.push({ teller, receiver, rumorId: rm[1], text: rm[2] });
    }
  }
  let passed = null;
  if (cands.length && rng() < 0.75) passed = pick(rng, cands);

  const lines = [];
  lines.push({ speaker: A.id, text: fmt(pick(rng, GREETINGS), { b: B.name }) });
  lines.push({ speaker: B.id, text: fmt(pick(rng, REPLIES), { a: A.name }) });
  lines.push({ speaker: A.id, text: fmt(pick(rng, JOB_TALK), { job: B.job }) });
  lines.push({ speaker: B.id, text: fmt(pick(rng, JOB_TALK), { job: A.job }) });
  let rumor_passed;
  if (passed) {
    const retold = retell(rng, passed.text);
    lines.push({ speaker: passed.teller.id, text: `そういえば、${retold}。知ってるかい?` });
    lines.push({ speaker: passed.receiver.id, text: pick(rng, ['えっ、本当かい?', 'へえ、それは初耳だ。', 'まあ、そうなのかい。']) });
    rumor_passed = { rumorId: passed.rumorId, to: passed.receiver.id, retold_text: retold };
  } else {
    lines.push({ speaker: A.id, text: pick(rng, CHAT) });
    if (rng() < 0.5) lines.push({ speaker: B.id, text: pick(rng, CHAT) });
  }
  const delta = rng() < 0.08 ? -Math.ceil(rng() * 4) : Math.floor(rng() * 7);
  const res = {
    lines,
    summary: `${A.name}と${B.name}が${placeName}で世間話をした${passed ? '(噂話を含む)' : ''}`,
    relationship_delta: delta,
  };
  if (rumor_passed) res.rumor_passed = rumor_passed;
  return res;
}

function mockNewspaper(rng, text) {
  const day = /(\d+)日目の出来事/.exec(text)?.[1] ?? '?';
  const section = text.split('【今日の出来事】')[1]?.split('【')[0] ?? '';
  const items = [...section.matchAll(/^- (.+)$/gm)].map((m) => m[1]).filter((s) => !s.startsWith('特になし'));
  const titles = ['村だより', 'ほのぼの新聞', '今日の村', '井戸端通信'];
  const title = `${pick(rng, titles)} 第${day}号`;
  let body = items.length ? '今日の村の出来事をお伝えします。' : '今日の村は静かな一日でした。';
  for (const it of items.slice(0, 6)) {
    if (body.length > 280) break;
    body += it.replace(/。$/, '') + '。';
  }
  body += '明日も良い一日になりますように。';
  return { title, body };
}

export function createMockProvider({ rng = Math.random, delayMs = [50, 300] } = {}) {
  const [lo, hi] = delayMs;
  return {
    name: 'mock',
    async complete({ task, messages }) {
      const text = userText(messages);
      let result;
      // 結果はここで同期的に作る(乱数の消費順を呼び出し順に固定するため)。
      if (task === 'decide') result = mockDecide(rng, text);
      else if (task === 'converse') result = mockConverse(rng, text);
      else if (task === 'newspaper') result = mockNewspaper(rng, text);
      else result = { ok: true };
      let out = JSON.stringify(result);
      // パーサを鍛えるため、ときどきコードフェンスや前置きを付ける。
      const r = rng();
      if (r < 0.1) out = '```json\n' + out + '\n```';
      else if (r < 0.15) out = '以下が出力です。\n' + out;
      const ms = hi > 0 ? lo + rng() * (hi - lo) : 0;
      if (ms > 0) await sleep(ms);
      return out;
    },
    async guard(text) {
      if (hi > 0) await sleep(Math.min(lo, 50));
      return localGuard(text);
    },
  };
}
