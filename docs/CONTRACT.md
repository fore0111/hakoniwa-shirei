# HAKONIWA 設計書 / インターフェース契約

小さな村の住人を LLM(Sarashina3)で動かし、噂が広がる様子を眺める箱庭シミュレーション。
プレイヤーは「神」として村に噂を流したり、天候・祭りなどの出来事を起こしたりできる。

この文書がバックエンドとフロントエンドの唯一の契約。変更する場合はこの文書も更新すること。

## 技術スタック(厳守)

- Node.js 24、ESM(`"type": "module"`)、**外部依存ゼロ**(npm パッケージを入れない)
- HTTP は `node:http`、LLM 呼び出しは組み込み `fetch`、テストは `node:test`
- 環境変数は `node --env-file-if-exists=.env` で読む(dotenv 不使用)
- フロントはビルドなしの素の HTML/CSS/JS(`public/`)、Canvas 2D で描画
- 永続化は `data/` 以下の JSON / JSONL ファイル

## ディレクトリ構成

```
hakoniwa/
  package.json          scripts: start, dev(--watch), test(`node --test "test/*.test.js"`。Node 24 は `test/` のようなディレクトリ指定を受け付けないため glob にしている)
  .env.example
  .gitignore            .env, data/, node_modules/
  README.md
  docs/CONTRACT.md      この文書
  server/
    index.js            HTTP サーバ、静的配信、REST API、SSE
    config.js           環境変数の読み込みと既定値
    rng.js              シード可能な乱数(テストの再現性用)
    llm/
      index.js          createLLM(config) → LLM クライアント
      openai.js         OpenAI 互換 Chat Completions クライアント
      mock.js           API キーなしで動くモック
      ratelimit.js      RPM 制限付きキュー
      json.js           LLM 出力から JSON を頑健に取り出す
      guard.js          guard 応答の解釈、カテゴリ表、簡易 NG ワード
      errors.js         LLMError
    sim/
      world.js          初期世界(場所・住人)の定義
      engine.js         Simulation クラス(tick 進行、状態、イベント発行)
      prompts.js        日本語プロンプト生成
      store.js          状態の保存・読み込み
  public/
    index.html  app.js  style.css
  test/                 node:test のテスト
  data/                 実行時に生成(world.json, events.jsonl)
```

## 環境変数(config.js)

| 変数 | 既定値 | 説明 |
|---|---|---|
| `PORT` | `3939` | |
| `LLM_PROVIDER` | キーがあれば `openai`、なければ `mock` | `mock` / `openai`。**明示した値が最優先**(キーがあっても `mock` を指定すれば mock)。キー無しで `openai` を指定した場合は mock に落ちる |
| `SARASHINA_API_KEY` | なし | Bearer トークン |
| `SARASHINA_BASE_URL` | `https://api.sarashina.ai/v1`(公式ドキュメントで確認済み) | `/chat/completions` を後ろに付けて呼ぶ |
| `MODEL_MINI` | `sarashina3-mini` | 夜の新聞(`CONVERSE_MODEL=mini` なら会話にも) |
| `MODEL_NANO` | `sarashina3-nano` | 行動決定(バッチ)、会話(既定) |
| `MODEL_GUARD` | `sarashina3-guard` | プレイヤー入力の安全判定 |
| `CONVERSE_MODEL` | `nano` | 会話に使うモデル(`nano` / `mini`)。mini は 6 RPM しかないので既定は nano |
| `GUARD_ENABLED` | `true` | |
| `GUARD_BLOCK_CATEGORIES` | `T1,T2,T3,T4,T6,T8,T9` | guard がこのコードを返したときだけブロック。他のコード(T5, T7, T10〜T12 など)は許可し `warnings` で返す |
| `RPM_MINI` / `RPM_NANO` / `RPM_GUARD` | `6` / `60` / `6` | **モデルごと**の 1 分あたり最大リクエスト数(旧 `RPM_LIMIT` は廃止) |
| `TICK_INTERVAL_MS` | `5000` | 実行中、tick 間の最小待ち時間(実時間) |
| `BATCH_SIZE` | `5` | 行動決定 1 回で扱う住人数。`1` ならバッチなし(住人ごとに別呼び出し) |
| `MAX_CONVERSATIONS_PER_TICK` | `3` | |
| `HAKONIWA_SEED` / `MOCK_DELAY_MS` / `DATA_DIR` | なし / `50-300` / `data` | 任意。乱数シード、mock の遅延(`0` か `50-300`)、保存先 |

## LLM 層(server/llm)

```js
const llm = createLLM(config);
await llm.chat({ task, model, messages, json, maxTokens, temperature });
// task: 'decide' | 'converse' | 'newspaper'(モックが出力形を切り替えるために使う)
// model: 'mini' | 'nano'(config のモデル ID に変換する)
// json: true のとき戻り値はパース済みオブジェクト。パース失敗時は 1 回だけ再試行し、それでも失敗したら LLMError を投げる
// 戻り値: json ? object : string
await llm.guard(text); // → { safe, categories: string[](検出コード全部), blocked: string[], warnings: string[], raw? }
                       //   safe は「GUARD_BLOCK_CATEGORIES に該当するコードが無い」の意味
llm.stats();           // → { calls, errors, queueLength(全モデルの合計), provider }
```

- **レート制限はモデルごと**(mini=6, nano=60, guard=6 RPM、60 秒のスライディングウィンドウ、バーストなし)。モデルごとに別の ratelimit キューを持ち、連続呼び出しの最小間隔も空ける。レスポンスに rate-limit ヘッダや Retry-After は付かない前提。429 は指数バックオフ(5s, 10s, 20s + ジッタ。Retry-After があればそれも尊重)で最大 3 回再試行。
- API は未知のパラメータを 400 で拒否する。送るのは `model, messages, max_completion_tokens(1〜8000。max_tokens は不可), temperature` と、JSON タスクのときの `response_format: {"type":"json_object"}` だけ。`response_format` で 400 が返ったら外して 1 回再試行し、以後そのセッションでは送らない。出力はそれでも JSON を保証しないので json.js の修復と検証は必須。
- guard の出力は厳密な形式: `安全`、または `有害\nT8, T9`(1 行目が「有害」、2 行目がカンマ区切りのコード)。T1 性的 / T2 暴力 / T3 差別 / T4 有害表現 / T5 AIへの過剰な信頼 / T6 個人情報漏洩 / T7 組織情報漏洩 / T8 違法行為の幇助 / T9 危険行為の幇助 / T10 悪意ある情報拡散 / T11 専門分野の誤情報 / T12 虚偽情報。この形式で読めない応答だけヒューリスティック判定にフォールバックする。コードの読めない「有害」は安全側に倒してブロックする。guard 呼び出し自体が失敗した場合は、ローカルの簡易 NG ワードリストにフォールバックし、警告をログに出す。
- 噂は作り話が前提なので、T10 / T12 などは既定ではブロックせず `warnings` として返す(`GUARD_BLOCK_CATEGORIES`)。
- json.js: コードフェンス除去、`<think>` 除去、最初の `{` または `[` から対応する閉じ括弧までを抽出、末尾カンマの除去、途中で切れた出力を閉じる、程度の修復を行う。
- mock.js: task ごとに妥当な JSON を返す。乱数で多少ばらつかせ、50〜300ms の遅延を入れる。会話の台詞は住人の名前・職業をプロンプトから拾って、それらしい日本語の定型文を組み合わせる。API キーなしで、シミュレーション全体が最後まで動くこと。

## シミュレーション(server/sim)

### 世界
- グリッド 20×14。場所は 8〜10 か所(例: 広場、パン屋、鍛冶屋、酒場、井戸、畑、神社、診療所、住宅地)。
- 住人は 10 人。架空の日本風の名前、年齢、職業、性格(一言)、絵文字、色、自宅(住宅地)、職場を持つ。実在の人物は使わない。
- 1 tick = ゲーム内 1 時間。22 時〜翌 5 時は全員就寝で、LLM を呼ばずに早送りする。

### tick の処理(起床時間帯)
1. **行動決定**: 起きている住人を BATCH_SIZE ごとに分け、nano にバッチで渡す(`BATCH_SIZE=1` ならバッチなし)。出力は `[{ "id": "...", "go": "<locationId>", "thought": "30字以内" }]`。
   - 文脈の混線を避けるため、このプロンプトには噂の内容や他の住人の記憶を入れない。住人ごとに `【id: x / 名前】` のブロックで区切り、本人の id・名前・職業・性格・現在地・本人の直近 2 件の記憶(噂の記憶を除く)だけを書く。今日の出来事は共有してよい。
   - 検証: バッチに無い id は無視、重複した id・欠落した id はその住人をスケジュールに基づくルールで補う。`go` が不正ならルールで補う。`thought` が「いま別の場所にいる他の住人の名前」を含んでいたら無難な文に置き換える。
2. **移動**: 位置を更新し、`move` イベントを出す。
3. **遭遇と会話**: 同じ場所に 2 人以上いれば、関係値と乱数でペアを選ぶ(1 か所 1 組、全体で最大 MAX_CONVERSATIONS_PER_TICK 組)。`CONVERSE_MODEL`(既定 nano)で会話を生成させる。プロンプトには 2 人の情報と、2 人のうち片方だけが知っている噂だけを入れる。出力形式:
   ```json
   { "lines": [{ "speaker": "<villagerId>", "text": "..." }],
     "summary": "一行要約",
     "relationship_delta": 0,
     "rumor_passed": { "rumorId": "...", "to": "<villagerId>", "retold_text": "..." } }
   ```
   `lines` は 4〜6 行。`relationship_delta` は -10〜10。`rumor_passed` は省略可。話し手が知っている噂の中からだけ選ばせる。また貰った側の言い回しで少し変形して伝えさせる(伝言ゲームになる)。
4. **噂の伝播**: rumor_passed があれば(話し手が知っていて受け手が知らない噂のときだけ有効)、受け手を knownBy に加え、`versions` に `{ by: 話し手, to: 受け手, text, time }` を追加し、`rumor_spread` イベントを出す。
5. **記憶**: 会話の参加者 2 人に、要約を記憶として追加する。記憶は 1 人 30 件まで保持し、古いものから捨てる。
6. **22 時**: その日のイベントログをもとに mini が「村の新聞」を書く(`{ "title": "...", "body": "300字程度" }`)。その後、23 時〜4 時は LLM を呼ばず、各 tick を短い待ち(150ms)で早送りする。初期時刻は 1 日目 6 時。tick は「時刻を 1 時間進めてから、その時刻の処理をする」。
7. 毎 tick 終了時に `data/world.json` へ保存し、イベントを `data/events.jsonl` に追記する。

LLM が失敗しても、シミュレーションは止めない(ルールベースで補い、`system` イベントで記録する)。

## データ形式

```ts
Time = { day: number, hour: number }   // day は 1 始まり、hour は 0〜23
Location = { id, name, emoji, kind, x, y, w, h }   // グリッド座標
Villager = { id, name, age, job, personality, emoji, color, homeId, workId,
             locationId, status: 'awake'|'asleep'|'talking', thought: string,
             memories: [{ time: Time, text: string }] }
Rumor = { id, text, origin: 'player'|villagerId, createdAt: Time,   // text は元の言い回し
          knownBy: villagerId[],
          versions: [{ by, to?, text, time: Time }] }
          // versions[0] は原文 { by: origin('player' か villagerId), to: 最初に聞いた住人, text: rumor.text, time: createdAt }。
          // 以降は伝言ごとに { by: 話し手, to: 聞き手, text: 言い直した文, time }。`to` は追加の任意項目。
// memories は古い順(追記順)。噂を聞いた記憶の text は「【噂】」で始まる。
// Location.kind は plaza | bakery | smithy | tavern | well | field | shrine | clinic | housing のいずれか。
// Event.id は全体で一意(カウンタを永続化し、reset しても巻き戻さない)。
// worldEvents = [{ id, kind, text, time }]
Event = { id, time: Time, type: 'move'|'conversation'|'rumor_spread'|'world'|'newspaper'|'system',
          locationId?: string, actors: villagerId[], summary: string,
          lines?: [{ speaker, text }], rumorId?: string }
Newspaper = { day, title, body }
```

## REST API

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/api/state` | 全体スナップショット(下記) |
| GET | `/api/villagers/:id` | Villager(memories を含む)に `relationships: [{ id, name, value }]` と `knownRumors: Rumor[]` を加えたもの |
| GET | `/api/events?limit=200` | 新しい順のイベント配列 |
| POST | `/api/control` | `{ action: 'start'|'pause'|'step'|'reset', intervalMs?: number }` → `{ ok, running, intervalMs }`。`intervalMs` はどの action でも受け付けて適用する。`start` 済みの `start`、停止中の `pause` は(intervalMs の適用以外)何もしない。`step` は tick が終わってから返る。状態が変わるたびに SSE `control` を送る |
| POST | `/api/rumor` | `{ villagerId, text }`。text は 1〜100 字。guard がブロック対象のコードを返したら `400 { error: 'unsafe', categories: [{ code, label }] }`(label は日本語名)。通れば「旅人から聞いた」という形で、その住人の記憶と噂リストに追加し、`rumor_spread` イベント(`rumorId`、`actors:[villagerId]`、summary は「旅人が○○に噂を囁いた: 「…」」)を出して `200 { ok, rumor, warnings: string[] }` を返す。`warnings` はブロック対象外の guard コード(例 `['T12']`)。文字数不正は `400 { error: 'invalid_text' }`、住人不明は `404 { error: 'villager_not_found' }` |
| POST | `/api/world-event` | `{ kind: 'storm'|'festival'|'traveler'|'custom', text? }`。custom の text(1〜100 字)は guard を通す(`/api/rumor` と同じ 400 / warnings)。全員の記憶に追加し、`world` イベントを出し、その日の行動決定プロンプトに「今日の出来事」として含める。`200 { ok, worldEvent: { id, kind, text, time }, warnings }` |

`/api/state` の形:
```json
{ "time": {}, "running": false, "intervalMs": 5000, "provider": "mock",
  "grid": { "w": 20, "h": 14 },
  "locations": [], "villagers": [],          // villagers は memories を含めない
  "relationships": { "<aId>": { "<bId>": 0 } },  // -100〜100
  "rumors": [], "newspapers": [], "worldEvents": [],
  "stats": { "calls": 0, "errors": 0, "queueLength": 0 } }
```

## SSE `/api/stream`

`text/event-stream`。接続時に `state` イベントでスナップショット全体を送る。以降は次のイベントを送る。
- `tick`: `{ time, villagers: [{ id, locationId, status, thought }], stats, running }`(各 tick の終わり)
- `event`: Event オブジェクト(1 件ずつ)
- `rumor`: Rumor(作成・更新時)
- `newspaper`: Newspaper
- `relationships`: relationships 全体(会話で変化したとき)
- `control`: `{ running, intervalMs }`
- `state`: 接続時のほか、`reset` の後にも(スナップショット全体を)送る。受け取ったらクライアントは全状態を置き換えること。

15 秒ごとにコメント行(`: ping`)を送ってコネクションを維持する。

## フロントエンド(public/)

- 日本語 UI。箱庭らしい温かい見た目(淡い緑の地面、場所ごとの色、絵文字)。
- 左に Canvas の地図。場所は角丸の矩形に絵文字と名前を描く。住人は円と絵文字と名前ラベルで描き、場所間を約 600ms でイージングしながら移動させる。同じ場所にいる住人は重ならないよう並べる。会話中は最後の台詞を吹き出しで数秒表示する。時刻に応じて夜の暗さを重ねる。住人をクリックすると詳細を表示する。
- 上部バー: 「n 日目 hh:00」の時計、開始 / 一時停止 / 1 ステップ / リセット、速度スライダー(intervalMs)、プロバイダのバッジ(mock / openai)、LLM の統計。
- 右パネルのタブ:
  - **ログ**: イベントの一覧。会話は折りたたみで台詞を表示する。種類で絞り込める。
  - **新聞**: 日ごとの新聞。
  - **住人**: 一覧と詳細(性格、現在の考え、記憶、関係値バー、知っている噂)。
  - **噂**: 噂ごとに、知っている人数 / 全員の進捗バーと、変形の履歴(versions)を表示する。
- 「神の手」パネル: 住人を選んで噂を流すフォーム(guard に落ちたら理由を表示する)と、世界イベントのボタン(嵐、祭り、旅人、自由記述)。
- 個人情報を入力しないよう、入力欄の近くに注意書きを置く(入力は学習に使われる可能性がある)。
- SSE が切れたら自動で再接続し、再接続後に `/api/state` を取り直す。
