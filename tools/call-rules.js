// 通報文の検証ルールとプロンプト。tools/gen-calls.js(事前生成)と shirei-server(実行時生成)で共有する。
// 重症度の手がかり。重症に軽症語、軽症に重症語が混ざると、プレイヤーが判断できなくなる。
const LIGHT_WORDS =
  /歩け(る|ます|なくは)|歩いてい?る|立って(い)?(る|ます)|立てる|軽く|ちょっと|少し|かすり|無事|けが(人)?は(い)?(ない|ません)|話せ(る|ます)|お話はできる|座って|大したこと|たいしたこと|念のため|ボヤ|消し止|消えた|小さな/;
const HEAVY_WORDS =
  /意識(が|は)?(ない|なく|不明)|意識不明|大量|血がたくさん|血が(出て|止まらない|噴)|出血|動かない|動けない|ぐったり|心肺|息(を)?(して)?(ない|できない)|息ができ|けいれん|呼びかけ|命|死|瀕死|刃物|ナイフ|殴り合|侵入|襲わ|燃え|炎|火が|煙|窓を割|脅|暴れ|はねられ|歩けない|立てない|立ち上がれ|起き上がれ|血(は|も)?止まらな|苦しい|苦しそう|倒れ|激しい|やっと|怪しい|歩行困難|動けなく|息苦し|横になれ|脂汗|辛そう|つらそう|握れない|立ってられ|泣くほど|嘔吐/;
// 「血は出てない」のような否定表現は重症語として数えない。
const NEGATED = /血は出て(い)?(ない|ません)|けが(人)?は(い)?(ない|ません)|けがはありません|出血はな/g;

const REAL_EMERGENCY = /火事|燃え|煙|血|倒れ|意識|事故|けが|刃物|侵入|救急|苦し|痛|殴|死|盗|泥棒|不審/;
const ABSURD_MARK =
  /笑|〜|宇宙|UFO|幽霊|怪獣|ピザ|寿司|ラーメン|カレー|猫|犬|カラス|月|星|魔法|ドラゴン|サンタ|逮捕|既読|彼氏|彼女|宿題|ゲーム|占い|歌|踊|おなら|アイス|プリン|ヒーロー|勇者|魔王|異世界|ロボット|恐竜|タイムマシン|おばけ|妖怪|ゾンビ|家賃|冷蔵庫|!\?|\?!/;

// c_game.js の deptOf(通報文から診療科を決める唯一の箇所)と同じ正規表現。
const DEPT_SURGERY = /血|切っ|くじ|けが|腫れ|すりむ|ころん|転/;
const INJURY_WORDS =
  /骨折|打撲|捻挫|ねんざ|やけど|火傷|切れ|切っ|打っ|打ち|ひねっ|痛め|滑|つまず|ぶつけ|ぶつか|挟|踏み外|尻餅|よろけ|手をつ|手を着|落ちて|落ちた|転|ころ|すりむ|くじ|腫れ|けが|傷|出血|血|膝|肘|足首|指を/;
const INTERNAL_WORDS = /発熱|熱|腹|胸|息(?!子)|めまい|頭痛|吐|下痢|けいれん|意識|せき|咳|ふらふら|のど/;
const CRASH_WORDS = /車|バイク|自転車|事故|衝突|接触|はね|追突|ぶつか|転倒/;

// セルごとの規則。cue は必須の手がかり、ban は含んではいけない語。
export const RULES = {
  'fire.severe': { cue: /火|炎|燃|煙|けむり|焦げ/, ban: /救急|倒れ|意識|血|事故|刃物|侵入/, sev: 'severe' },
  'medical.severe': {
    cue: /意識|倒れ|けいれん|息|苦し|胸の痛|血|出血|ぐったり|動かな|泡|青|冷た|心臓/,
    ban: /火|炎|燃|煙|事故|車|バイク|自転車|刃物|侵入/,
    sev: 'severe',
    dept: true,
  },
  'medical.mild': {
    cue: /熱|痛|腫れ|くじ|すりむ|けが|歩け|話せ|お話|座って|休んで|吐き気|咳|せき|めまい|のど|だるい|寝て|ねて|ねつ|心配|切っ/,
    ban: /火|炎|燃|煙|事故|車|バイク|自転車|刃物|侵入/,
    sev: 'mild',
    dept: true,
  },
  'crash_injury.severe': {
    cue: /動かな|血|意識|ぐったり|はねられ|倒れ|挟ま|出血|うめ|起き上がれ/,
    ban: /火事|燃|煙|刃物|侵入/,
    sev: 'severe',
    crash: true,
  },
  'crash_injury.mild': {
    cue: /歩け|立って|すりむ|痛|擦|軽|話せ|自力|座って|意識は|元気|ひざ|膝|肘|首|腕|手首/,
    ban: /火事|燃|煙|刃物|侵入/,
    sev: 'mild',
    crash: true,
  },
  'crash_property.mild': {
    cue: /(けが(人)?(は|も)?(い)?(ない|なく|ません|なし)|無事|ぴんぴん|元気|人は大丈夫|物損|けがはな)/,
    ban: /救急|血|倒れ|動かな|意識|痛/,
    extra: /車|塀|壁|フェンス|ミラー|バンパー|ガードレール|電柱|柵|ぶつ|こす|当て|接触|追突|擦|傷|へこ|壊/,
    sev: 'mild',
    crash: true,
  },
  'suspicious.severe': {
    cue: /刃物|ナイフ|殴|侵入|襲|割|追いかけ|暴れ|脅|凶器|悲鳴|助けて|ガラス/,
    ban: /救急|意識|火事|燃え|煙|事故|倒れ/,
    sev: 'severe',
  },
  'suspicious.mild': {
    cue: /立って|騒|光|見て|うろ|ずっと|不審|怪し|のぞ|たむろ|大声|ゴミ|ごみ|音|落書|インターホン|ピンポン|懐中電灯|様子/,
    ban: /救急|意識|火事|燃え|煙|事故|倒れ|血/,
    sev: 'mild',
  },
  absurd: { sev: null },
};

export const ALLOWED_CHARS = /^[぀-ヿ一-鿿々、。・ー〜…A-Za-z0-9!?.,~()\s-]+$/;
export const EXTRA_SPEAKERS = ['主婦', '近所の人', '警備員'];

export function normalize(s) {
  let t = String(s ?? '').trim();
  t = t.replace(/！/g, '!').replace(/？/g, '?').replace(/（/g, '(').replace(/）/g, ')').replace(/～/g, '〜');
  t = t.replace(/^[「『]/, '').replace(/[」』]$/, '').replace(/。$/, '').trim();
  return t;
}

const bigrams = (s) => {
  const c = [...s.replace(/\s/g, '')];
  const set = new Set();
  for (let i = 0; i < c.length - 1; i++) set.add(c[i] + c[i + 1]);
  return set;
};
export function similarity(a, b) {
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter || 1);
}

// 戻り値: 棄却理由の文字列、通ればnull。existing は比較対象の文(同じ型の既存+採用済み)。
export function validate(cell, speaker, text, existing, speakers) {
  if (!speaker) return '話者が空';
  if (!speakers.has(speaker)) return `話者が想定外(${speaker})`;
  const len = [...text].length;
  if (len < 15) return `短すぎる(${len}字)`;
  if (len > 60) return `長すぎる(${len}字)`;
  if (!ALLOWED_CHARS.test(text)) return '使えない文字を含む';
  if (existing.includes(text)) return '重複';
  const near = existing.find((e) => similarity(text, e) >= 0.45);
  if (near) return `既存と近似(${near.slice(0, 16)}…)`;
  const r = RULES[cell];
  if (cell === 'absurd') {
    if (REAL_EMERGENCY.test(text)) return '本物の緊急に見える語を含む';
    if (!ABSURD_MARK.test(text) && !/[〜~]$/.test(text)) return 'ふざけた内容に見えない';
    return null;
  }
  if (r.ban?.test(text)) return `他型の語を含む(${text.match(r.ban)[0]})`;
  if (r.crash && !CRASH_WORDS.test(text)) return '事故の手がかりがない';
  if (r.extra && !r.extra.test(text)) return '物損の手がかりがない';
  const stripped = text.replace(NEGATED, '');
  if (r.sev === 'severe') {
    const m = text.match(LIGHT_WORDS);
    if (m) return `重症に軽症語(${m[0]})`;
  } else {
    const m = stripped.match(HEAVY_WORDS);
    if (m && cell !== 'crash_property.mild') return `軽症に重症語(${m[0]})`;
  }
  if (!r.cue.test(text)) return `${r.sev === 'severe' ? '重症' : '軽症'}の手がかりが曖昧`;
  if (r.dept) {
    // 診療科はテキストの語だけで決まる。けが系なのに外科の語が無い、内科系なのに外科の語がある通報は判断不能になる。
    const body = text.replace(/息子/g, '');
    const surgery = DEPT_SURGERY.test(body);
    if (INJURY_WORDS.test(body) && !surgery) return '診療科が曖昧(けが系だが外科の語がない)';
    if (surgery && INTERNAL_WORDS.test(body)) return '診療科が曖昧(外科と内科の語が混在)';
  }
  return null;
}

// ---------- プロンプト ----------

export const DESC = {
  'fire.severe': '火災の通報。火・煙・炎が見えることがはっきり分かる。消防隊が必要。',
  'medical.severe':
    '急病・けがで命に関わる重症の通報。意識がない・息ができない・けいれん・大量の血など、重症だと分かる手がかりを必ず1つ入れる。急病(心臓・脳・呼吸)とけがを半々にする。けがの通報には「血」「切って」「転んで」のどれかの語を入れ、急病の通報にはけがの語を入れない。',
  'medical.mild':
    '急病・けがだが軽症の通報。通報者は心配しているが、歩ける・話せる・熱がある程度など、軽症だと分かる手がかりを必ず1つ入れる。半分は内科の症状(発熱・腹痛・頭痛・吐き気・めまい・せき)、半分はけが。けがの通報には必ず「けが」「腫れ」「すりむ」「くじいた」「転んで」「切って」のどれかの語を入れ、内科の通報にはけがの語を入れない。',
  'crash_injury.severe': '交通事故でけが人がいて重症の通報。倒れて動かない・意識がない・血が出ているなど重症の手がかりを入れる。',
  'crash_injury.mild': '交通事故でけが人がいるが軽症の通報。歩ける・立てる・すりむいた程度・話せるなど軽症の手がかりを入れる。',
  'crash_property.mild': '物損事故の通報。「けが人はいない」「みんな無事」など、人にけががないことを必ず明記する。',
  'suspicious.severe': '警察が緊急で必要な通報。刃物・殴り合い・侵入・暴れているなど、差し迫った危険がはっきり分かる。',
  'suspicious.mild': '警察が必要だが緊急ではない不審・迷惑の通報。不審な人影・騒音・うろつきなど。刃物・暴力・侵入は出さない。',
  absurd: 'いたずら電話。明らかにふざけた内容(宇宙人・ペット・恋愛相談・出前など)で、本物の事件や事故、けがや火事の話は一切入れない。語尾に〜や(笑)を付けてよい。',
};

export const PLACES = [
  '自宅', '学校', '職場', '商店街', '駅', '公園', '病院の前', 'コンビニ', 'スーパー', '工事現場', '川沿い',
  'マンション', '神社', '銭湯', 'ガソリンスタンド', '体育館', 'バス停', '飲食店', '図書館', '駐車場',
];

export function buildMessages(cell, shots, n, speakers) {
  const places = [...PLACES].sort(() => Math.random() - 0.5).slice(0, 6);
  const system =
    'あなたは日本の緊急通報(110番・119番)を題材にしたゲームのシナリオライターです。通報者の話し言葉の短い台詞を作ります。出力は必ずJSONだけにしてください。';
  const lines = shots.map((r) => `- 話者: ${r[0]} / 通報文: ${r[1]}`).join('\n');
  const user = [
    `【状況】${DESC[cell]}`,
    '【既存の例】',
    lines,
    '',
    `上の例と似すぎない、新しい通報文を${n}件作ってください。`,
    '条件:',
    '- 通報文は15〜50字程度の話し言葉。場所の住所は書かない(別に表示される)。',
    '- 通報文だけを読んで、プレイヤーが「消防・救急・警察のどれを送るか」「緊急か否か」を判断できるだけの情報を入れる。情報が足りない曖昧な文は不可。',
    '- 状況・場所・原因・言い回しをできるだけ変える。例の言い換えにしない。同じ書き出しや同じ語尾を繰り返さない。',
    `- 場面は次から選んでよい(使い切らなくてよい): ${places.join('、')}`,
    '- 暴力的・性的・差別的な表現、実在の団体や個人名は使わない。絵文字も使わない。',
    `- 話者は次のどれかにする: ${[...speakers].join('、')}`,
    '',
    '出力形式(JSONのみ): {"items":[{"speaker":"話者","text":"通報文"}]}',
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function itemsOf(res) {
  const arr = Array.isArray(res) ? res : Object.values(res ?? {}).find(Array.isArray) ?? [];
  return arr
    .map((x) => (Array.isArray(x) ? { speaker: x[0], text: x[1] } : x))
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({ speaker: String(x.speaker ?? x.caller ?? x['話者'] ?? '').trim(), text: normalize(x.text ?? x['通報文'] ?? '') }));
}
