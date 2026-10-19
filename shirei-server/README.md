# shirei-server

「夜間指令センター」(shirei.html)をローカルで配信し、通報文を LLM(Sarashina nano)で実行時に生成するサーバ。外部依存なし(Node 22 以上)。

```
node shirei-server/index.js [--no-llm] [--port 3940] [--target 8] [--html <shirei.html>] [--src <srcディレクトリ>]
```

http://localhost:3940/ を開く。環境変数 `SHIREI_PORT` `SHIREI_HTML` `SHIREI_SRC` `SHIREI_TARGET` でも指定できる。

## API

- `GET /` : shirei.html(既定は shirei/shirei.html)
- `GET /api/status` : LLM が有効か、セルごとのバッファ件数、生成・棄却の統計
- `GET /api/calls?type=medical&sev=mild&n=5` : そのセルのバッファから最大 n 件(最大 20)の `[話者, 文]` を取り出す。足りなければ返せた分だけ(0 件もある)。同じ文は二度返さない

## フォールバック

- LLM が決めるのは通報文の caller と text だけ。重症度・種別・診療科・勝敗はゲームのルールのまま
- 生成物は `tools/call-rules.js`(`tools/gen-calls.js` と共有)の検証を通ったものだけ貯める。重症度の手がかり、診療科の整合、重複・近似、長さ、文字種、安全判定(guard)
- ゲームは夜の開始時に、貯まっている分だけ差し替える。待たない。無いもの、診療科が計画とずれるものは焼き込み済みテンプレート(r_tpl.js)のまま
- 次の場合は LLM を呼ばず、`/api/status` は `live:false`、`/api/calls` は空を返す。ゲームはテンプレートのみで動く
  - `SARASHINA_API_KEY` が空、`LLM_PROVIDER=mock`、`--no-llm`
- ゲームは `http(s)://localhost` から開かれ、`/api/status` が live:true のときだけライブになる。Artifact 公開版や file:// では従来どおり
- LLM の呼び出しが失敗しても、ゲームには何も起きない(サーバは間隔を空けて再試行する)
- 補充は、アクセスがあってから 10 分間だけ。各セル target 件(既定 8)まで、`server/llm/ratelimit.js` の RPM(nano 60、guard 6)に従って少しずつ

## キー

`.env`(hakoniwa 直下、git に入れない)の `SARASHINA_API_KEY` だけを使う。ログ・API の応答には出さない(起動ログは「設定済み」と表示するだけ)。
