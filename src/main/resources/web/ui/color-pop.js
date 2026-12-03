/**
 * color-pop.js — サイト共通の色の盤
 *
 * 2 つの仕様がある。
 *
 * | 仕様 | 値 | 盤 |
 * | --- | --- | --- |
 * | HEX 仕様 | `#rrggbb` | 彩度と明度の盤・色相の帯 |
 * | HEXA 仕様 | `#rrggbb` と不透明度 0〜100 | 上に加えて透明度の帯。欄は `#rrggbbaa` |
 *
 * 盤の下に、元の色といまの色を左右に並べた比較の帯、最近使った色、HEX の欄・スポイト・決定のボタンの 1 行を並べる。
 * 色は盤を動かすたびに当たる。決定のボタン・盤の外を押す・Enter で確定し、Esc で元の色に戻す。押した要素の文書に出すので、本物の窓へ出した窓の中でも開く。
 * 盤そのものは vanilla-colorful（`ui/vendor/vanilla-colorful`、MIT License）を使う。
 *
 * 見た目は `color-pop.css`。読み込んでいなければ、最初に開いたときに読む。
 */

const RECENT_KEY = 'logiclab.recentColors';
const RECENT_MAX = 10;
const CSS_URL = new URL('./color-pop.css', import.meta.url).href;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function recentColors() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((c) => /^#[0-9a-f]{6}$/i.test(c)); } catch { return []; }
}
function rememberColor(hex) {
    const list = [hex, ...recentColors().filter((c) => c.toLowerCase() !== hex.toLowerCase())].slice(0, RECENT_MAX);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* 書けなくても続ける */ }
}

/** `#rgb`・`#rrggbb`（# は省略可）を `#rrggbb` に揃える。読めなければ null */
export function normalizeHex(v) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(v || '').trim());
    if (!m) return null;
    const x = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return `#${x.toLowerCase()}`;
}

/** 不透明度 0〜100 を 16 進の 2 桁にする */
const alphaHex = (a) => Math.round((clamp(a, 0, 100) / 100) * 255).toString(16).padStart(2, '0');

/** `#rrggbbaa` を読む。`#rrggbb` なら不透明度 100 */
function parseHexa(v) {
    const t = String(v || '').trim();
    const m = /^#?([0-9a-f]{8})$/i.exec(t);
    if (m) return { hex: `#${m[1].slice(0, 6).toLowerCase()}`, alpha: Math.round((parseInt(m[1].slice(6), 16) / 255) * 100) };
    const hex = normalizeHex(t);
    return hex ? { hex, alpha: 100 } : null;
}

/** 盤の部品を 1 度だけ読む。読めなければ false */
let loading = null;
function loadBoard() {
    if (!loading) {
        loading = Promise.all([
            import('./vendor/vanilla-colorful/hex-color-picker.js'),
            import('./vendor/vanilla-colorful/hex-alpha-color-picker.js'),
        ]).then(() => true).catch(() => false);
    }
    return loading;
}

/** その文書に見た目を読み込む。本物の窓へ出した窓は、本体の link を写しているので読み込み済みのことが多い */
function ensureCss(doc) {
    if (doc.querySelector(`link[href$="${CSS_URL}"]`)) return;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS_URL;
    doc.head.appendChild(link);
}

/** 盤を閉じる。確定の手応えとして、畳む動きを付けてから外す */
function leave(pop) {
    pop.classList.add('leaving');
    pop.style.pointerEvents = 'none';
    const win = pop.ownerDocument.defaultView;
    const reduce = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    win.setTimeout(() => pop.remove(), reduce ? 0 : 140);
}

/** 要素を作る */
function mk(doc, tag, cls, text) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
}

/** Material Symbols を読んでいないページでも出るよう、印は SVG で持つ */
const ICONS = {
    drop: '<svg viewBox="0 -960 960 960" aria-hidden="true"><path d="M120-120v-190l358-358-58-56 58-56 76 76 124-124q5-5 12.5-8t15.5-3q8 0 15 3t13 8l94 94q5 6 8 13t3 15q0 8-3 15.5t-8 12.5L705-555l76 78-57 57-56-58-358 358H120Zm80-80h78l332-334-76-76-334 332v78Zm447-410 96-96-37-37-96 96 37 37Zm0 0-37-37 37 37Z"/></svg>',
};

/**
 * 色の盤を開く。
 * @param {HTMLElement} anchor  盤を開いた要素。盤はこの下（入らなければ上）に出る
 * @param {object} o
 * @param {string} [o.value]  `#rrggbb`
 * @param {number|null} [o.alpha]  不透明度 0〜100。渡すと HEXA 仕様になる
 * @param {(hex: string, alpha: number|null) => void} [o.onInput]  盤を動かしている間
 * @param {(hex: string, alpha: number|null) => void} [o.onChange]  確定したとき
 * @param {(text: string) => void} [o.notify]  スポイトを使えないときなどの知らせ。無ければ title に出す
 */
export async function openColorPicker(anchor, { value, alpha = null, onInput, onChange, notify } = {}) {
    const doc = anchor.ownerDocument;
    const win = doc.defaultView;
    ensureCss(doc);
    const ok = await loadBoard();
    const hexa = alpha != null;
    const start = { hex: normalizeHex(value) || '#3d8bff', alpha: hexa ? clamp(Math.round(alpha), 0, 100) : null };
    const cur = { ...start };
    const text = () => (hexa ? cur.hex + alphaHex(cur.alpha) : cur.hex).toUpperCase();

    const pop = mk(doc, 'div', 'cpop' + (hexa ? ' hexa' : ''));
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', hexa ? '色と不透明度の選択' : '色の選択');

    // 盤。カスタム要素の定義は本体の窓にしか無いので、本体の文書で作ってから差し込む
    let board = null;
    if (ok) {
        board = document.createElement(hexa ? 'hex-alpha-color-picker' : 'hex-color-picker');
        board.className = 'cpop-board';
        board.addEventListener('color-changed', (e) => {
            const got = parseHexa(e.detail.value);
            if (!got) return;
            cur.hex = got.hex;
            if (hexa) cur.alpha = got.alpha;
            paint(false);
            onInput?.(cur.hex, cur.alpha);
        });
        pop.appendChild(board);
    } else {
        const input = mk(doc, 'input', 'cpop-native');
        input.type = 'color';
        input.value = cur.hex;
        input.addEventListener('input', () => { cur.hex = input.value; paint(false); onInput?.(cur.hex, cur.alpha); });
        pop.appendChild(input);
    }

    // 比較の帯。左が元の色、右がいまの色。左を押すと元の色に戻る
    const cmp = mk(doc, 'div', 'cpop-cmp');
    const was = mk(doc, 'button', 'cpop-was');
    was.type = 'button';
    was.title = '元の色に戻す';
    was.setAttribute('aria-label', '元の色に戻す');
    was.style.setProperty('--c', hexa ? start.hex + alphaHex(start.alpha) : start.hex);
    was.addEventListener('click', () => { Object.assign(cur, start); paint(true); onInput?.(cur.hex, cur.alpha); });
    const now = mk(doc, 'span', 'cpop-now');
    cmp.append(was, now);
    pop.appendChild(cmp);

    // HEX の欄・スポイト・決定。最近使った色の下の最終行に置く
    const row = mk(doc, 'div', 'cpop-row');
    const field = mk(doc, 'input', 'cpop-hex');
    field.type = 'text';
    field.spellcheck = false;
    field.maxLength = hexa ? 9 : 7;
    field.setAttribute('aria-label', hexa ? 'HEXA の値' : 'HEX の値');
    const readField = () => {
        const got = hexa ? parseHexa(field.value) : (normalizeHex(field.value) ? { hex: normalizeHex(field.value), alpha: null } : null);
        if (!got) { field.value = text(); return; }
        cur.hex = got.hex;
        if (hexa) cur.alpha = got.alpha;
        paint(true);
        onInput?.(cur.hex, cur.alpha);
    };
    field.addEventListener('change', readField);
    const tool = (name, title, run) => {
        const b = mk(doc, 'button', 'cpop-tool');
        b.type = 'button';
        b.title = title;
        b.setAttribute('aria-label', title);
        b.innerHTML = ICONS[name];
        b.addEventListener('click', run);
        return b;
    };
    // スポイトは HTTPS（か localhost）で開いたページでしか使えない。使えないときは押すと理由を出す
    const canDrop = 'EyeDropper' in win;
    const drop = tool('drop', canDrop ? '画面の色を拾う' : 'スポイト（HTTPS で開いた Chrome・Edge で使用可）', async () => {
        if (!canDrop) { say(win.isSecureContext ? 'このブラウザでは、スポイトを使えません。Chrome か Edge で使用できます。' : 'スポイトは、HTTPS で開いたページでのみ使用できます。'); return; }
        try {
            const r = await new win.EyeDropper().open();
            const got = normalizeHex(r.sRGBHex);
            if (got) { cur.hex = got; paint(true); onInput?.(cur.hex, cur.alpha); }
        } catch { /* Esc で取り消したとき */ }
    });
    if (!canDrop) drop.classList.add('off');
    const done = mk(doc, 'button', 'cpop-ok', '決定');
    done.type = 'button';
    done.addEventListener('click', () => close(true));
    row.append(field, drop, done);

    const note = mk(doc, 'div', 'cpop-note');
    note.hidden = true;
    const say = (t) => { if (notify) notify(t); else { note.textContent = t; note.hidden = false; } };

    const recent = recentColors();
    if (recent.length) {
        const list = mk(doc, 'div', 'cpop-recent');
        list.setAttribute('aria-label', '最近使った色');
        for (const c of recent) {
            const b = mk(doc, 'button', 'cpop-chip');
            b.type = 'button';
            b.style.setProperty('--c', c);
            b.title = c.toUpperCase();
            b.setAttribute('aria-label', c);
            b.addEventListener('click', () => { cur.hex = c; paint(true); onInput?.(cur.hex, cur.alpha); });
            list.appendChild(b);
        }
        pop.appendChild(list);
    }
    pop.append(row, note);

    // 盤を動かしている間は盤に値を書き戻さない。書き戻すと、つまみが掴んだ手から外れる
    const paint = (toBoard) => {
        if (toBoard && board) board.color = hexa ? cur.hex + alphaHex(cur.alpha) : cur.hex;
        if (doc.activeElement !== field) field.value = text();
        now.style.setProperty('--c', hexa ? cur.hex + alphaHex(cur.alpha) : cur.hex);
    };
    paint(true);

    doc.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const ph = pop.offsetHeight;
    const below = win.innerHeight - r.bottom - 8;
    pop.style.top = `${ph > below && r.top > below ? Math.max(8, r.top - ph - 4) : r.bottom + 4}px`;
    pop.style.left = `${clamp(r.left, 8, win.innerWidth - pop.offsetWidth - 8)}px`;
    (board?.shadowRoot?.querySelector('[role="slider"]') || field).focus?.();

    let closed = false;
    const close = (commit) => {
        if (closed) return;
        closed = true;
        leave(pop);
        doc.removeEventListener('pointerdown', outside, true);
        if (!commit) { onInput?.(start.hex, start.alpha); return; }
        if (cur.hex !== start.hex) rememberColor(cur.hex);
        onChange?.(cur.hex, cur.alpha);
        anchor.focus?.();
    };
    const outside = (e) => { if (!e.composedPath().includes(pop)) close(true); };
    doc.addEventListener('pointerdown', outside, true);
    pop.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
        if (e.key === 'Enter') { e.preventDefault(); if (e.target === field) readField(); close(true); }
    });
}

/**
 * 候補の色。日本の伝統色から、12 の色相（先頭は無彩色）を明・中・暗の 3 段で取る。
 * 値は `[HEX, 色名]`。色名は候補の盤で、色に乗せたときに出す。
 */
export const PALETTE_NAMED = [
    ['#f3f3f2', '白練'], ['#f5b1aa', '珊瑚色'], ['#f7b977', '杏色'], ['#fcd575', '卵色'], ['#d8e698', '若菜色'], ['#98d98e', '若緑'], ['#7ebea5', '青磁色'], ['#bce2e8', '水色'], ['#89c3eb', '勿忘草色'], ['#bbbcde', '藤色'], ['#a59aca', '藤紫'], ['#eebbcb', '撫子色'],
    ['#afafb0', '銀鼠'], ['#d7003a', '紅'], ['#eb6101', '朱色'], ['#f8b500', '山吹色'], ['#aacf53', '萌黄'], ['#3eb370', '緑'], ['#00a497', '青緑'], ['#00a3af', '浅葱色'], ['#38a1db', '露草色'], ['#5654a2', '桔梗色'], ['#7058a3', '菫色'], ['#e7609e', '牡丹色'],
    ['#595857', '墨'], ['#9e3d3f', '蘇芳'], ['#8f2e14', '弁柄色'], ['#c39143', '黄土色'], ['#69821b', '苔色'], ['#007b43', '常磐色'], ['#005243', '鉄色'], ['#008899', '納戸色'], ['#1e50a2', '瑠璃色'], ['#223a70', '紺色'], ['#824880', '茄子紺'], ['#aa4c8f', '梅紫'],
];
export const PALETTE = PALETTE_NAMED.map(([hex]) => hex);
const COLOR_NAME = new Map(PALETTE_NAMED.map(([hex, name]) => [hex, name]));

/**
 * 候補の色を先に並べる盤を開く。候補は 12 列 × 3 段の格子で並べる。
 * 候補に無い色は、右下の虹色のボタンから色の盤（openColorPicker）で選ぶ。
 * 候補を押すとその場で確定して閉じる。盤の外を押すか Esc で、何もせずに閉じる。
 * @param {HTMLElement} anchor
 * @param {object} o
 * @param {string|null} [o.value]  いまの色。null なら「色なし」
 * @param {(hex: string|null) => void} o.onChange  選んだとき。「色なし」なら null
 * @param {boolean} [o.allowNone]  「色なし」を出す
 * @param {string[]} [o.colors]  候補。行ごとに並べる。既定は PALETTE（12 列 × 3 段）
 * @param {string} [o.noneLabel]  「色なし」の文言
 */
export function openColorPalette(anchor, { value = null, onChange, allowNone = false, colors = PALETTE, noneLabel = '色なし' } = {}) {
    const doc = anchor.ownerDocument;
    const win = doc.defaultView;
    ensureCss(doc);
    const cur = normalizeHex(value);
    const cols = 12;
    const pop = mk(doc, 'div', 'cpop cpal');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '色の候補');
    const chip = (c, cls = 'cpop-chip') => {
        const b = mk(doc, 'button', cls);
        b.type = 'button';
        b.style.setProperty('--c', c);
        const name = COLOR_NAME.get(c.toLowerCase());
        b.title = name ? `${name}　${c.toUpperCase()}` : c.toUpperCase();
        b.setAttribute('aria-label', name || c);
        if (cur && c.toLowerCase() === cur) b.classList.add('on');
        b.addEventListener('click', () => { close(); rememberColor(c); onChange?.(c); });
        return b;
    };
    // chips は行の順（左上から右へ）に持ち、矢印の移動に使う
    const grid = mk(doc, 'div', 'cpal-grid');
    const chips = colors.map((c) => chip(c));
    grid.append(...chips);
    pop.appendChild(grid);

    const row = mk(doc, 'div', 'cpal-row');
    const recent = recentColors().filter((c) => !colors.some((x) => x.toLowerCase() === c.toLowerCase())).slice(0, 7);
    const list = mk(doc, 'div', 'cpal-recent');
    list.setAttribute('aria-label', '最近使った色');
    for (const c of recent) list.appendChild(chip(c));
    row.appendChild(list);
    if (allowNone) {
        const none = mk(doc, 'button', 'cpal-none' + (cur ? '' : ' on'));
        none.type = 'button';
        none.title = noneLabel;
        none.setAttribute('aria-label', noneLabel);
        none.addEventListener('click', () => { close(); onChange?.(null); });
        row.appendChild(none);
    }
    const more = mk(doc, 'button', 'cpal-free');
    more.type = 'button';
    more.title = '自由な色の選択';
    more.setAttribute('aria-label', '自由な色の選択');
    more.setAttribute('aria-haspopup', 'dialog');
    more.addEventListener('click', () => {
        close();
        openColorPicker(anchor, { value: cur || '#3d8bff', onChange: (hex) => onChange?.(hex) });
    });
    row.appendChild(more);
    pop.appendChild(row);

    doc.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const ph = pop.offsetHeight;
    const below = win.innerHeight - r.bottom - 8;
    pop.style.top = `${ph > below && r.top > below ? Math.max(8, r.top - ph - 4) : r.bottom + 4}px`;
    pop.style.left = `${clamp(r.left, 8, win.innerWidth - pop.offsetWidth - 8)}px`;
    (grid.querySelector('.on') || chips[0]).focus();

    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        leave(pop);
        doc.removeEventListener('pointerdown', outside, true);
    };
    const outside = (e) => { if (!e.composedPath().includes(pop) && e.target !== anchor && !anchor.contains(e.target)) close(); };
    doc.addEventListener('pointerdown', outside, true);
    pop.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus?.(); }
        // 矢印で候補を移る。行の順の格子として動く
        const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
        const i = chips.indexOf(e.target);
        if (d && i >= 0 && chips[i + d]) { e.preventDefault(); chips[i + d].focus(); }
    });
}

/**
 * 色のボタンを作り、host の中に置く。押すと色の盤を開く。Pickr の代わりに使う部品である。
 * alpha を渡すと HEXA 仕様になる（不透明度 0〜100）。
 * @param {HTMLElement} host  ボタンを置く要素。中身は置き換える
 * @param {{value?: string, alpha?: number|null, title?: string, onInput?: (hex: string, alpha: number|null) => void, onChange?: (hex: string, alpha: number|null) => void}} [o]
 *   onInput は盤を動かしている間、onChange は確定したとき
 * @returns {{el: HTMLButtonElement, get: () => {hex: string, alpha: number|null}, set: (hex: string, alpha?: number|null) => void, setDisabled: (on: boolean) => void}}
 *   set はボタンの色だけを変え、onInput と onChange を呼ばない
 */
export function colorButton(host, { value = '#000000', alpha = null, title = '色の選択', onInput, onChange } = {}) {
    const doc = host.ownerDocument;
    ensureCss(doc);
    const hexa = alpha != null;
    const cur = { hex: normalizeHex(value) || '#000000', alpha: hexa ? clamp(Math.round(alpha), 0, 100) : null };
    const btn = mk(doc, 'button', 'cpop-swatch' + (hexa ? ' hexa' : ''));
    btn.type = 'button';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.setAttribute('aria-haspopup', 'dialog');
    const paint = () => btn.style.setProperty('--c', hexa ? cur.hex + alphaHex(cur.alpha) : cur.hex);
    paint();
    btn.addEventListener('click', () => openColorPicker(btn, {
        value: cur.hex, alpha: cur.alpha,
        onInput: (hex, a) => { cur.hex = hex; if (hexa) cur.alpha = a; paint(); onInput?.(hex, a); },
        onChange: (hex, a) => { cur.hex = hex; if (hexa) cur.alpha = a; paint(); onChange?.(hex, a); },
    }));
    host.replaceChildren(btn);
    return {
        el: btn,
        get: () => ({ ...cur }),
        set: (hex, a = null) => {
            const h = normalizeHex(hex);
            if (h) cur.hex = h;
            if (hexa && a != null) cur.alpha = clamp(Math.round(a), 0, 100);
            paint();
        },
        setDisabled: (on) => { btn.disabled = !!on; },
    };
}

/**
 * 色の入力欄（`input[type=color]`）を、この盤を開くボタンに替える。値は元の入力欄が持ったままにし、
 * 変えたら input と change を送る。読む側は `input.value` を見ればよい。
 * @param {HTMLInputElement} input
 * @param {{getAlpha?: () => number, onAlpha?: (pct: number) => void, onChange?: (hex: string) => void}} [o]
 *   getAlpha を渡すと HEXA 仕様になり、onAlpha へ 0〜100 を返す
 */
export function attachColorInput(input, o = {}) {
    if (!input || input.dataset.cpop === '1') return;
    input.dataset.cpop = '1';
    const doc = input.ownerDocument;
    ensureCss(doc);
    const btn = mk(doc, 'button', `cpop-swatch ${input.className}`);
    btn.type = 'button';
    btn.title = input.title || '色の選択';
    btn.setAttribute('aria-label', input.getAttribute('aria-label') || '色の選択');
    const paint = () => btn.style.setProperty('--c', input.value || '#000000');
    paint();
    input.parentNode.insertBefore(btn, input);
    input.hidden = true;
    const hexa = typeof o.getAlpha === 'function';
    const fire = (hex, a, final) => {
        input.value = hex;
        paint();
        o.onChange?.(hex);
        if (hexa && a != null) o.onAlpha?.(a);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        if (final) input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    btn.addEventListener('click', () => openColorPicker(btn, {
        value: input.value, alpha: hexa ? o.getAlpha() : null,
        onInput: (hex, a) => fire(hex, a, false),
        onChange: (hex, a) => fire(hex, a, true),
    }));
    // ほかの場所から値を変えたときは、ボタンの色を合わせる
    input.addEventListener('cpop-set', paint);
}
