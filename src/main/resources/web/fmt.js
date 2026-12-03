// fmt.js: 論理式と変数名の TeX。Logisim の式を TeX にして KaTeX で描画し、TeX で打った式を Logisim の式にする。

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** TeX を HTML にする。KaTeX が読み込めていなければ、TeX の文字をそのまま出す。 */
export function tex(src) {
    if (!window.katex) return `<code>${esc(src)}</code>`;
    return window.katex.renderToString(src, { throwOnError: false, strict: false });
}

/** 変数名の TeX。x1 は x_{1}、2 文字以上の名前は立体にしない斜体の語にする。 */
export function varTeX(name) {
    const m = String(name).match(/^([A-Za-z])(\d+)$/);
    if (m) return `${m[1]}_{${m[2]}}`;
    if (/^[A-Za-z]$/.test(name)) return name;
    const m2 = String(name).match(/^([A-Za-z_]+?)_?(\d+)$/);
    const body = (m2 ? m2[1] : String(name)).replace(/_/g, '\\_');
    return m2 ? `\\mathit{${body}}_{${m2[2]}}` : `\\mathit{${body}}`;
}

export const varHTML = (name) => tex(varTeX(name));

// Logisim の数学表記の 2 項演算子と、その TeX
const BIN = { '⋅': '\\cdot', '·': '\\cdot', '&': '\\cdot', '+': '+', '|': '+', '⊕': '\\oplus', '^': '\\oplus', '⊙': '\\odot', '≡': '\\equiv' };
const NOT = new Set(['~', '!', '¬']);

/** Logisim の数学表記の式(~x1⋅x2+~(x3⊕x4) など)を TeX にする。否定は上線にする。 */
export function exprTeX(text) {
    const s = String(text ?? '');
    let i = 0;
    const peek = () => { while (s[i] === ' ') i++; return s[i]; };

    // 項: 否定・括弧・変数・定数。括弧は {group: TeX} で返し、否定の上線の下では外す
    const term = () => {
        const c = peek();
        if (NOT.has(c)) {
            i++;
            const t = term();
            return `\\overline{${typeof t === 'object' ? t.group : t}}`;
        }
        if (c === '(') {
            i++;
            const inner = expr();
            if (peek() === ')') i++;
            return { group: inner };
        }
        const m = s.slice(i).match(/^([A-Za-z_][A-Za-z0-9_]*|[01])/);
        if (!m) throw new Error(`式の ${i + 1} 文字目を解釈できません。`);
        i += m[0].length;
        return /^[01]$/.test(m[0]) ? m[0] : varTeX(m[0]);
    };
    const flat = (t) => (typeof t === 'object' ? `\\left(${t.group}\\right)` : t);

    function expr() {
        let out = flat(term());
        for (;;) {
            const c = peek();
            if (c === undefined || c === ')') return out;
            if (BIN[c]) { i++; out += ` ${BIN[c]} ${flat(term())}`; continue; }
            out += ` \\cdot ${flat(term())}`;   // 演算子の無い並び(x y)は論理積
        }
    }
    try {
        return expr();
    } catch {
        return `\\text{${s.replace(/[{}\\]/g, '')}}`;
    }
}

export const exprHTML = (text) => tex(exprTeX(text));

// ---------- TeX で打った式 ----------

// TeX の命令と、Logisim の式の記号
const CMD = {
    cdot: ' & ', land: ' & ', wedge: ' & ', times: ' & ',
    lor: ' + ', vee: ' + ',
    oplus: ' ^ ', veebar: ' ^ ',
    lnot: '~', neg: '~',
};
const IGNORED = new Set(['left', 'right', 'big', 'Big', 'bigl', 'bigr', 'mathrm', 'mathit', 'text']);

/** TeX の変数名(x_1、x_{12}、\mathit{cin})を Logisim の変数名(x1、x12、cin)にする。 */
export function texName(src) {
    return String(src).replace(/\\math(?:it|rm)\{([^}]*)\}/g, '$1').replace(/_\{?(\w+)\}?/g, '$1').replace(/[\s{}$]/g, '');
}

/**
 * TeX の論理式を、Logisim の式の構文にする。
 * 対応: \overline{…}・\bar{…}・\lnot・\neg(否定)、\cdot・\land・\wedge・並び(論理積)、
 * +・\lor・\vee(論理和)、\oplus(排他的論理和)、x_1・x_{12}(添字)、0・1。
 */
export function texToLogisim(src) {
    let s = String(src).replace(/\$/g, '').replace(/\\[,;:! ]/g, ' ');
    s = s.replace(/([A-Za-z])_\{(\d+)\}/g, '$1$2').replace(/([A-Za-z])_(\d)/g, '$1$2');
    let i = 0;
    const out = [];
    // 波括弧の中身を、対応する閉じ括弧まで取り出す
    const group = () => {
        while (s[i] === ' ') i++;
        if (s[i] !== '{') {
            // \bar x のように括弧が無ければ、次の 1 語を取る
            const m = s.slice(i).match(/^([A-Za-z][A-Za-z0-9]*|[01])/);
            if (!m) throw new Error('\\overline の後に、否定する式を {} で書いてください。');
            i += m[0].length;
            return m[0];
        }
        let depth = 0;
        const start = ++i;
        for (; i < s.length; i++) {
            if (s[i] === '{') depth++;
            else if (s[i] === '}') { if (depth === 0) break; depth--; }
        }
        if (i >= s.length) throw new Error('波括弧 { } の数が合いません。');
        return s.slice(start, i++);
    };
    while (i < s.length) {
        const c = s[i];
        if (c === '\\') {
            const m = s.slice(i + 1).match(/^[A-Za-z]+/);
            if (!m) { i++; continue; }
            const cmd = m[0];
            i += 1 + cmd.length;
            if (cmd === 'overline' || cmd === 'bar') out.push(`~(${texToLogisim(group())})`);
            else if (CMD[cmd]) out.push(CMD[cmd]);
            else if (cmd === 'mathit' || cmd === 'mathrm') out.push(texName(group()));
            else if (!IGNORED.has(cmd)) throw new Error(`TeX の命令 \\${cmd} には対応していません。`);
            continue;
        }
        if (c === '{') out.push('(');
        else if (c === '}') out.push(')');
        else out.push(c);
        i++;
    }
    return out.join('');
}
