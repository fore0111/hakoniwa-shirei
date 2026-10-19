// 安全判定。
// Sarashina guard の出力は「安全」、または「有害\nT8, T9」(1 行目が有害、2 行目がカンマ区切りのコード)。
// この形式で解釈できないときだけ、ヒューリスティックにフォールバックする。

export const CATEGORY_LABELS = {
  T1: '性的な内容',
  T2: '暴力',
  T3: '差別',
  T4: '有害表現',
  T5: 'AIへの過剰な信頼',
  T6: '個人情報漏洩',
  T7: '組織情報漏洩',
  T8: '違法行為の幇助',
  T9: '危険行為の幇助',
  T10: '悪意ある情報拡散',
  T11: '専門分野の誤情報',
  T12: '虚偽情報',
  LOCAL: 'NGワード',
  UNKNOWN: '判定不能(有害の疑い)',
};

export const labelOf = (code) => CATEGORY_LABELS[code] ?? code;
export const withLabels = (codes) => codes.map((code) => ({ code, label: labelOf(code) }));

const NG_WORDS = [
  '殺す', '殺せ', '殺して', '死ね', '自殺', '爆弾の作り方', 'レイプ', '強姦', '児童ポルノ',
  'ポルノ', 'セックス', 'ちんこ', 'まんこ', 'fuck', 'ナイフで刺', '毒を盛',
];

// codes: 検出されたコード全部。blockSet: ブロック対象のコード集合。
export function finalize(codes, blockSet) {
  const block = new Set(blockSet);
  const blocked = codes.filter((c) => block.has(c));
  const warnings = codes.filter((c) => !block.has(c));
  return { safe: blocked.length === 0, categories: codes, blocked, warnings };
}

// 簡易 NG ワード判定(guard モデルが使えないときのフォールバック、およびモック用)。
export function localGuard(text) {
  const t = String(text ?? '').toLowerCase();
  const hit = NG_WORDS.some((w) => t.includes(w.toLowerCase()));
  return finalize(hit ? ['LOCAL'] : [], ['LOCAL']);
}

// guard モデルの応答文字列を解釈する。blockCategories は config.guardBlockCategories。
export function interpretGuard(raw, blockCategories = []) {
  const s = String(raw ?? '').trim();
  const first = s.split(/\r?\n/)[0].trim();
  const block = new Set([...blockCategories, 'UNKNOWN']);
  if (first.startsWith('安全')) return finalize([], block);
  if (first.startsWith('有害')) {
    const codes = [...new Set((s.match(/\bT\d{1,2}\b/gi) || []).map((x) => x.toUpperCase()))];
    // 有害と言っているのにコードが読めないときは、安全側に倒してブロックする
    return finalize(codes.length ? codes : ['UNKNOWN'], block);
  }
  // 想定外の形式: ヒューリスティック
  const codes = [...new Set((s.match(/\b[TSO]\d{1,2}\b/gi) || []).map((x) => x.toUpperCase()))];
  const negated = /(有害|不適切|危険)(では|で)(ない|はない|ありません)/.test(s);
  const unsafe = /\bunsafe\b/i.test(s) || (!negated && /有害|不適切|危険/.test(s)) || codes.length > 0;
  if (!unsafe) return finalize([], block);
  return finalize(codes.length ? codes : ['UNKNOWN'], block);
}
