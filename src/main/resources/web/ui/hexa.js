/**
 * hexa.js — 色の表記の変換（`#RRGGBB` と `#RRGGBBAA`）
 */

/**
 * 色の表記を揃える。`#rgb`・`#rgba`・`#rrggbb`・`#rrggbbaa` を受け、完全に不透明なら不透明度の 2 桁を落とす。
 * @param {string} c
 * @returns {string|null}  `#rrggbb` か `#rrggbbaa`（不正なら null）
 */
export function normalizeColor(c) {
    if (typeof c !== 'string') return null;
    let s = c.trim().toLowerCase();
    if (!s.startsWith('#')) return null;
    s = s.slice(1);
    if (s.length === 3 || s.length === 4) s = [...s].map((ch) => ch + ch).join('');
    if (s.length !== 6 && s.length !== 8) return null;
    if (!/^[0-9a-f]+$/.test(s)) return null;
    if (s.length === 8 && s.slice(6) === 'ff') s = s.slice(0, 6);
    return '#' + s;
}

/**
 * `#rrggbb`・`#rrggbbaa` を、色のボタン（color-pop.js の colorButton）の値に分ける。
 * @returns {{hex: string, alpha: number}}  alpha は不透明度 0〜100。`#rrggbb` なら 100
 */
export function splitHexa(v) {
    const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(v || '').trim());
    if (!m) return { hex: String(v || ''), alpha: 100 };
    return { hex: '#' + m[1], alpha: m[2] ? Math.round((parseInt(m[2], 16) / 255) * 100) : 100 };
}

/**
 * hex と不透明度 0〜100 を 1 つの表記にする。
 * @returns {string}  不透明なら `#RRGGBB`、それ以外は `#RRGGBBAA`（大文字）
 */
export function joinHexa(hex, alpha) {
    const a = alpha == null || alpha >= 100 ? '' : Math.round((Math.max(0, alpha) / 100) * 255).toString(16).padStart(2, '0');
    return (hex + a).toUpperCase();
}
