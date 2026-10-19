import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractJSON, tryExtractJSON } from '../server/llm/json.js';

test('素の JSON', () => {
  assert.deepEqual(extractJSON('{"a":1}'), { a: 1 });
});

test('コードフェンスを除去する', () => {
  assert.deepEqual(extractJSON('```json\n{"a":[1,2]}\n```'), { a: [1, 2] });
  assert.deepEqual(extractJSON('```\n[{"id":"x"}]\n```'), [{ id: 'x' }]);
});

test('前後の説明文を無視して最初の JSON を取り出す', () => {
  assert.deepEqual(extractJSON('はい、こちらです。\n{"title":"t","body":"b"}\n以上です。'), { title: 't', body: 'b' });
});

test('文字列中の括弧や引用符に惑わされない', () => {
  const s = '前置き {"text":"「{なにか}」と言った \\"ほんとう\\" だ]","n":1} 後書き {"x":2}';
  assert.deepEqual(extractJSON(s), { text: '「{なにか}」と言った "ほんとう" だ]', n: 1 });
});

test('末尾カンマを直す', () => {
  assert.deepEqual(extractJSON('{"a":[1,2,],"b":{"c":1,},}'), { a: [1, 2], b: { c: 1 } });
});

test('文字列内のカンマ+括弧は壊さない', () => {
  assert.deepEqual(extractJSON('{"a":"x,}"}'), { a: 'x,}' });
});

test('途中で切れた出力を閉じる', () => {
  const r = extractJSON('[{"id":"a","go":"plaza"},{"id":"b","go":"well"');
  assert.equal(r.length, 2);
  assert.equal(r[1].go, 'well');
});

test('<think> ブロックを無視する', () => {
  assert.deepEqual(extractJSON('<think>{"x":0}</think>{"y":1}'), { y: 1 });
});

test('JSON が無ければ例外 / tryExtractJSON は undefined', () => {
  assert.throws(() => extractJSON('ごめんなさい、できません'));
  assert.equal(tryExtractJSON('なし'), undefined);
  assert.throws(() => extractJSON('{ これは: 壊れている'));
});
