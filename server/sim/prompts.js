// 日本語プロンプト。Sarashina3 の nano/mini は小さいモデルなので、短く・明示的に・出力例つきで書く。
// 書式は llm/mock.js が解析するので、変えるときは mock.js も合わせて直すこと。

export const RUMOR_MEMORY_PREFIX = '【噂】';

export const partOfDay = (h) =>
  h < 5 ? '深夜' : h < 10 ? '朝' : h < 12 ? '昼前' : h < 15 ? '昼' : h < 18 ? '午後' : h < 21 ? '夕方' : '夜';

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

// 住人本人の最近の記憶(噂の内容は含めない)。行動決定プロンプト用。
export function recentPlainMemories(v, n = 2) {
  return v.memories
    .filter((m) => !m.text.startsWith(RUMOR_MEMORY_PREFIX))
    .slice(-n)
    .map((m) => clip(m.text, 40));
}

function locationList(locations) {
  return locations.map((l) => `- ${l.id}: ${l.name}`).join('\n');
}

function eventList(texts) {
  return texts.length ? texts.map((t) => `- ${clip(t, 60)}`).join('\n') : '- 特になし';
}

// 行動決定(nano、バッチ)。
// 他の住人の記憶や噂は入れない。住人ごとにブロックで区切り、本人の情報だけを書く。
export function decidePrompt({ time, batch, locations, todayEvents, hints }) {
  const first = batch[0];
  const blocks = batch
    .map((v) => {
      const mem = recentPlainMemories(v, 2);
      return [
        `【id: ${v.id} / ${v.name}】`,
        `職業: ${v.job}`,
        `性格: ${v.personality}`,
        `現在地: ${v.locationId}`,
        `ふだんの行き先: ${hints[v.id] ?? v.workId}`,
        `最近の記憶: ${mem.length ? mem.join(' / ') : 'なし'}`,
      ].join('\n');
    })
    .join('\n\n');
  const ids = batch.map((v) => v.id).join(', ');
  const exampleGo = locations.find((l) => l.id !== first.locationId)?.id ?? locations[0].id;
  const user = `いまは${time.day}日目の${time.hour}時(${partOfDay(time.hour)})です。
各住人が次にどこへ行くかを決めてください。住人ごとに別々に判断し、他の住人の情報は使わないでください。

【今日の出来事】
${eventList(todayEvents)}

【行き先の候補】(go にはこの id のどれか1つだけを書く)
${locationList(locations)}

【住人】(${batch.length}人: ${ids})
${blocks}

【出力形式】JSONオブジェクトだけを出力。decisions 配列に住人1人につき要素1つ(${batch.length}個)。例:
{"decisions":[{"id":"${first.id}","go":"${exampleGo}","thought":"少し休みたいな"}, ...]}

【守ること】
- 出力の id は、上の【id: ...】にある ${ids} をそれぞれ1回ずつ。それ以外の id は書かない。
- go は上の候補の id だけ。日本語の場所名は書かない。迷ったら「ふだんの行き先」にする。
- thought は30字以内の日本語1文。その住人本人の気持ちだけを書き、他の人の名前は書かない。`;
  return [
    {
      role: 'system',
      content:
        'あなたは村シミュレーションの「住人の行動決定係」です。出力は {"decisions":[...]} の形のJSONだけ。前置き・説明・コードブロックは書きません。',
    },
    { role: 'user', content: user },
  ];
}

// 会話(2人)。この2人が知っている噂だけを入れる。
// passableAtoB: Aだけが知っている噂(Bに伝えられる)、passableBtoA: その逆。
export function conversePrompt({ time, location, a, b, relation, todayEvents, passableAtoB, passableBtoA }) {
  const person = (label, v) => {
    const mem = v.memories.slice(-3).map((m) => clip(m.text, 50));
    return `【話し手${label}】id=${v.id} 名前=${v.name} 年齢=${v.age} 職業=${v.job} 性格=${v.personality}
${v.name}の最近の記憶: ${mem.length ? mem.join(' / ') : 'なし'}`;
  };
  const rumorBlock = (teller, list) =>
    list.length
      ? `【${teller.name}(${teller.id})だけが知っている噂】\n${list.map((r) => `[${r.id}] ${clip(r.text, 100)}`).join('\n')}\n`
      : '';
  const anyRumor = passableAtoB.length + passableBtoA.length > 0;
  const rumorExample = anyRumor
    ? (() => {
        const r = passableAtoB[0] ?? passableBtoA[0];
        const to = passableAtoB[0] ? b : a;
        return `,"rumor_passed":{"rumorId":"${r.id}","to":"${to.id}","retold_text":"(噂を自分の言葉で言い直した1文)"}`;
      })()
    : '';
  const user = `${time.day}日目の${time.hour}時、${location.name}(${location.id})で2人が出会いました。短い会話を作ってください。

【場所】${location.name}(${location.id})
${person('A', a)}
${person('B', b)}
2人の仲の良さ: ${relation}(-100〜100、高いほど仲良し)
今日の出来事: ${todayEvents.length ? todayEvents.map((t) => clip(t, 40)).join(' / ') : '特になし'}
${rumorBlock(a, passableAtoB)}${rumorBlock(b, passableBtoA)}
【出力形式】JSONオブジェクトだけを出力。例:
{"lines":[{"speaker":"${a.id}","text":"やあ、${b.name}さん。"},{"speaker":"${b.id}","text":"こんにちは。"},{"speaker":"${a.id}","text":"..."},{"speaker":"${b.id}","text":"..."}],"summary":"${a.name}と${b.name}が世間話をした","relationship_delta":2${rumorExample}}

【守ること】
- speaker は ${a.id} か ${b.id} のどちらかだけ。
- lines は4〜6行。1行は40字以内。それぞれの性格と職業が出る話し方にする。自分の職業と相手の職業を取り違えない。
- 噂を知らない側は、相手から聞くまでその噂の内容を口にしない(聞いた後に驚いたり質問したりするのはよい)。
- summary は30字程度の一行要約。
- relationship_delta は -10〜10 の整数。
${
  anyRumor
    ? `- 噂を話題にするときだけ rumor_passed を付ける。rumorId は上の【...だけが知っている噂】にある [ ] 内の id だけ。to は聞く側の id。retold_text は話す人が自分の言葉で少し言い換えた1文(100字以内)。噂を話さないなら rumor_passed は書かない。`
    : '- 噂の話はしない。rumor_passed は書かない。'
}`;
  return [
    {
      role: 'system',
      content:
        'あなたは村の住人2人の会話を作る脚本係です。出力はJSONオブジェクトだけ。前置き・説明・コードブロックは書きません。出会った2人以外の人は登場させません。',
    },
    { role: 'user', content: user },
  ];
}

// 夜の新聞(mini)。
export function newspaperPrompt({ day, items }) {
  const user = `${day}日目の出来事をもとに「村の新聞」を書いてください。

【今日の出来事】
${eventList(items)}

【出力形式】JSONオブジェクトだけを出力。例:
{"title":"広場で噂話が広がる","body":"今日の村では、広場でさまざまな話が交わされました。……"}

【守ること】
- title は20字以内。body は300字程度の日本語。
- 上の【今日の出来事】に書かれていないことは書かない。人名も出来事に出てくるものだけ。`;
  return [
    {
      role: 'system',
      content: 'あなたは小さな村の新聞記者です。出力はJSONオブジェクトだけ。前置き・説明・コードブロックは書きません。',
    },
    { role: 'user', content: user },
  ];
}
