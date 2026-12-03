/**
 * kit-num.js — 数値欄（kit.js の num）の計算
 *
 * DOM を触らない。試験から直接読む。
 */

/** 刻みの小数の桁数 */
export function decimalsOf(step) {
    const s = String(step);
    if (s.includes('e-')) return Number(s.split('e-')[1]) || 0;
    return (s.split('.')[1] || '').length;
}

/** 欄に出す小数の桁数の既定。刻みより 1 桁細かく打てる。上限は 4 桁 */
export function defaultDigits(step) {
    return Math.min(4, decimalsOf(step || 1) + 1);
}

/**
 * 範囲へ収め、`digits` 桁に丸める。
 * @param {number} v
 * @param {{min?: number, max?: number, digits?: number}} o
 */
export function fitNum(v, { min = -Infinity, max = Infinity, digits = 2 } = {}) {
    const n = Math.min(max, Math.max(min, v));
    const k = 10 ** digits;
    const r = Math.round(n * k) / k;
    return Object.is(r, -0) ? 0 : r;
}

/** 表示の文字列。末尾の 0 は出さない */
export function formatNum(v, digits = 2) {
    if (v == null || !Number.isFinite(v)) return '';
    return String(fitNum(v, { digits }));
}

/**
 * 打った文字を数にする。全角の数字・マイナス・小数点と、桁区切りのカンマを受ける。
 * @returns {number|null}  数でなければ null
 */
export function parseNum(text) {
    if (text == null) return null;
    const t = String(text)
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[－−ー]/g, '-')
        .replace(/[．。]/g, '.')
        .replace(/[,，\s]/g, '');
    if (t === '' || t === '-' || t === '.') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
}

/** ↑↓・ホイール 1 回で動かす量。Shift で 10 倍、Alt で 0.1 倍 */
export function nudgeAmount(step = 1, { shift = false, alt = false } = {}) {
    if (shift) return step * 10;
    if (alt) return step * 0.1;
    return step;
}

/** 前置きを横に引いた距離 [px] から、値の変化。2 px で 1 刻み */
export function scrubDelta(dx, step = 1, mods = {}) {
    return Math.trunc(dx / 2) * nudgeAmount(step, mods);
}
