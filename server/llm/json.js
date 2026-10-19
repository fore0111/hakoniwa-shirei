// LLM の出力から JSON を頑健に取り出す。

export class JSONExtractError extends Error {
  constructor(message) {
    super(message);
    this.name = 'JSONExtractError';
  }
}

function stripNoise(text) {
  let s = String(text ?? '');
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '');
  s = s.replace(/^﻿/, '');
  return s;
}

// 最初の { か [ から、対応する閉じ括弧までを(文字列リテラルを考慮して)切り出す。
// 閉じ括弧が無い(出力が途中で切れた)場合は closed=false で末尾までを返す。
function sliceBalanced(s) {
  let start = -1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{' || s[i] === '[') {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return { text: s.slice(start, i + 1), closed: true };
    }
  }
  return { text: s.slice(start), closed: false };
}

// 文字列リテラルの外にある末尾カンマを取り除く。
export function removeTrailingCommas(s) {
  let out = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === ',') {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] === '}' || s[j] === ']' || j >= s.length) continue;
      out += c;
    } else out += c;
  }
  return out;
}

// 途中で切れた JSON を閉じる(簡易)。
function closeTruncated(text) {
  let inStr = false;
  let esc = false;
  const stack = [];
  for (const c of text) {
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') stack.push('}');
    else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') stack.pop();
  }
  let out = text;
  if (inStr) out += '"';
  out = out.replace(/[,:\s]+$/, '');
  // 値の無いキーで終わっている場合は、そのキーを捨てる
  out = out.replace(/,\s*"[^"]*"$/, '');
  return removeTrailingCommas(out) + stack.reverse().join('');
}

function normalizeQuotes(s) {
  return s.replace(/[“”]/g, '"');
}

export function extractJSON(text) {
  let s = stripNoise(text);
  const fence = s.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1];
  else s = s.replace(/```(?:json|JSON)?/g, '');
  const sliced = sliceBalanced(s);
  if (!sliced) throw new JSONExtractError('JSON が見つかりません');
  const attempts = [
    sliced.text,
    removeTrailingCommas(sliced.text),
    removeTrailingCommas(normalizeQuotes(sliced.text)),
  ];
  if (!sliced.closed) attempts.push(closeTruncated(sliced.text));
  let lastErr;
  for (const a of attempts) {
    try {
      return JSON.parse(a);
    } catch (e) {
      lastErr = e;
    }
  }
  throw new JSONExtractError(`JSON として解釈できません: ${lastErr?.message ?? ''}`);
}

export function tryExtractJSON(text) {
  try {
    return extractJSON(text);
  } catch {
    return undefined;
  }
}
