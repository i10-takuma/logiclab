/**
 * fields.js — 欄の表（spec）を読む純関数
 *
 * 表の形:
 *   sections: [{ id, title?, when?(ctx), fields: [{ key, label, control, opts?, when?(ctx), wide? }] }]
 * `control` は CONTROLS のどれか。`when` が偽を返す節と欄は出さない。
 */

/** 使える部品の名前 */
export const CONTROLS = ['num', 'pair', 'text', 'seg', 'pick', 'toggle', 'flags', 'color', 'field', 'proofs', 'button', 'icons', 'custom'];

/** 節か欄を出すか */
export function isShown(item, ctx) {
    return typeof item.when !== 'function' || !!item.when(ctx);
}

/**
 * いま出す節と欄の鍵。
 * @returns {{id: string, keys: string[]}[]}  欄が 1 つも無い節は含めない
 */
export function shownLayout(sections, ctx) {
    const out = [];
    for (const s of sections) {
        if (!isShown(s, ctx)) continue;
        const keys = s.fields.filter((f) => isShown(f, ctx)).map((f) => f.key);
        if (keys.length) out.push({ id: s.id, keys });
    }
    return out;
}

/**
 * 表の誤りを並べる（空なら正しい）。
 * @returns {string[]}
 */
export function checkSpec(sections) {
    const errs = [];
    const secIds = new Set();
    for (const s of sections || []) {
        if (!s.id) errs.push('節に id が無い');
        else if (secIds.has(s.id)) errs.push(`節の id が重なる: ${s.id}`);
        secIds.add(s.id);
        const keys = new Set();
        for (const f of s.fields || []) {
            if (!f.key) { errs.push(`${s.id}: 欄に key が無い`); continue; }
            if (keys.has(f.key)) errs.push(`${s.id}: key が重なる: ${f.key}`);
            keys.add(f.key);
            if (!CONTROLS.includes(f.control)) errs.push(`${s.id}.${f.key}: 知らない部品: ${f.control}`);
            if (f.control !== 'button' && f.control !== 'icons' && !f.label) errs.push(`${s.id}.${f.key}: label が無い`);
            if ((f.control === 'seg' || f.control === 'pick' || f.control === 'flags') && !Array.isArray(f.opts?.choices)) {
                errs.push(`${s.id}.${f.key}: choices が無い`);
            }
        }
    }
    return errs;
}
