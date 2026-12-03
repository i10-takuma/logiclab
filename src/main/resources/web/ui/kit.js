/**
 * kit.js — 入力と選択の部品
 *
 * どの部品も要素を 1 つ返す。値は `el.kSet(v)` で外から入れ直せる（サーバから設定が
 * 戻ったときに使う）。値が変わると `onChange(v)` を呼ぶ。
 *
 * 浮かせるもの（一覧の吹き出し）は、部品が属する文書（`ownerDocument`）に出す。
 * 部品を別のブラウザの窓の文書へ移したあとも、その窓の中に出る。
 */

// ---------- 小物 ----------

let seq = 0;
/** 同じ頁の中で重ならない id */
import { openColorPicker, PALETTE_NAMED } from './color-pop.js';
import { defaultDigits, fitNum, formatNum, parseNum, nudgeAmount, scrubDelta } from './kit-num.js';

export const uid = (p = 'k') => `${p}-${++seq}`;

/** 要素を作る。`cls` は空白区切り、`text` は文字として入れる */
export function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
}

/**
 * 大きさが変わったら fn を呼ぶ。
 * ResizeObserver は作った文書の描画でしか動かないので、要素が別の窓の文書へ移ったら作り直す
 * 移した側が、`[data-reparent]` の要素へ `k-reparent` の事象を送る。
 */
export function watchSize(node, fn) {
    let ro = null;
    let doc = null;
    const watch = () => {
        if (doc === node.ownerDocument) return;
        doc = node.ownerDocument;
        ro?.disconnect();
        ro = new (doc.defaultView.ResizeObserver)(() => fn());
        ro.observe(node);
    };
    node.dataset.reparent = '';
    node.addEventListener('k-reparent', () => { watch(); fn(); });
    watch();
    // 作った直後に別の窓の文書へ差し込まれることがある（頁を後から組むとき）
    setTimeout(() => { if (doc !== node.ownerDocument) { watch(); fn(); } }, 0);
}

/** Material Symbols のアイコン */
export const icon = (name) => h('span', 'material-symbols-outlined', name);

/** 同じ印を付け直して、CSS の動きをもう一度再生する */
export function replay(node, cls, ms = 700) {
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
    clearTimeout(node[`_t_${cls}`]);
    node[`_t_${cls}`] = setTimeout(() => node.classList.remove(cls), ms);
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** 刻みに丸める。小数の刻みでも桁がずれないよう、刻みの桁数で丸め直す */
function snap(v, min, step) {
    if (!step) return v;
    const n = Math.round((v - min) / step) * step + min;
    const digits = (String(step).split('.')[1] || '').length;
    return Number(n.toFixed(digits));
}

// ---------- 数字が 1 桁ずつ回る ----------

/**
 * オドメーター。数字の桁だけが縦に回り、それ以外の文字はそのまま出す。
 * @returns {HTMLElement & {kText(s:string):void}}
 */
export function odometer(text = '') {
    const box = h('span', 'k-odo');
    box.setAttribute('aria-hidden', 'true');
    let cur = '';
    box.kText = (s) => {
        s = String(s);
        if (s === cur) return;
        // 桁数が変わったら組み直す。同じ桁数なら、桁ごとに回す
        if (s.length !== cur.length) {
            box.innerHTML = '';
            for (const ch of s) {
                if (/\d/.test(ch)) {
                    const d = h('span', 'k-d');
                    const col = h('span');
                    for (let i = 0; i <= 9; i++) col.appendChild(h('i', null, String(i)));
                    d.appendChild(col);
                    box.appendChild(d);
                } else {
                    box.appendChild(h('span', 'k-sym', ch));
                }
            }
        }
        [...s].forEach((ch, i) => {
            const d = box.children[i];
            if (/\d/.test(ch) && d.classList.contains('k-d')) {
                d.firstChild.style.translate = `0 ${-Number(ch) * 100 / 10}%`;
            } else if (!d.classList.contains('k-d')) {
                d.textContent = ch;
            }
        });
        cur = s;
    };
    box.kText(text);
    return box;
}

// ---------- 1 項目の枠 ----------

/**
 * 設定の 1 項目。ラベル・変えた印・既定に戻す・注・出どころをまとめる。
 *
 * @param {object} o
 * @param {string} o.label
 * @param {HTMLElement} o.control
 * @param {string} [o.note]        指すかフォーカスしたときに開く注
 * @param {() => boolean} [o.isChanged]
 * @param {() => void} [o.onReset]
 * @param {HTMLElement|null} [o.src]  上書きの出どころ（`k-set-src`）。ラベルの直下に出す
 * @param {string} [o.resetLabel]  戻すボタンの文言。既定は「既定に戻す」
 * @param {boolean} [o.bare]       ラベルの行を出さない（浮くラベルの欄など、部品がラベルを持つとき）
 */
export function setting({ label, control, note, isChanged, onReset, src = null, bare = false, key, resetLabel = '既定に戻す' }) {
    const box = h('div', 'k-set');
    if (key) box.dataset.key = key;
    const id = uid('set');
    const head = h('div', 'k-set-label');
    head.appendChild(h('i', 'k-set-mark'));
    const name = h('span', null, bare ? '' : label);
    name.id = id;
    head.appendChild(name);
    const reset = h('button', 'k-set-reset');
    reset.type = 'button';
    reset.append(icon('undo'), h('span', null, resetLabel));
    reset.setAttribute('aria-label', `${label}: ${resetLabel}`);
    reset.tabIndex = -1;
    reset.addEventListener('click', () => { onReset?.(); box.kRefresh(); });
    head.appendChild(reset);
    box.appendChild(head);
    if (bare) box.classList.add('bare');
    // 部品の読み上げ名をラベルに結ぶ
    const ROLES = '[role="radiogroup"], [role="slider"], [role="switch"], [role="spinbutton"], button, input, textarea';
    const labelled = control.matches?.(ROLES) ? control : (control.querySelector?.(ROLES) || control);
    if (!bare && labelled && !labelled.getAttribute('aria-label')) labelled.setAttribute('aria-labelledby', id);
    if (src) box.appendChild(src);
    box.appendChild(control);
    if (note) {
        const n = h('div', 'k-set-note');
        n.appendChild(h('div', null, note));
        box.appendChild(n);
    }
    box.kRefresh = () => {
        const on = !!isChanged?.();
        box.classList.toggle('changed', on);
        reset.tabIndex = on ? 0 : -1;
    };
    box.kRefresh();
    return box;
}

// ---------- 文字の欄 ----------

/**
 * 浮くラベルの文字の欄。打ち終えた（フォーカスが外れた・Enter）ときに `onChange`。
 * `onInput` は 1 字ごと。
 */
export function field({ label = '', value = '', multiline = false, suffix = '', mono = false, maxlength, onInput, onChange }) {
    const box = h('label', 'k-field k-tombo' + (mono ? ' mono' : '') + (label ? '' : ' nolabel'));
    box.style.setProperty('--t-gap', '0.3rem');
    box.style.setProperty('--t-len', '0.5rem');
    const input = h(multiline ? 'textarea' : 'input');
    if (!multiline) input.type = 'text';
    input.placeholder = ' ';
    input.value = value ?? '';
    if (maxlength) input.maxLength = maxlength;
    if (label) input.setAttribute('aria-label', label);
    box.appendChild(input);
    if (label) box.appendChild(h('span', 'k-fl', label));
    box.appendChild(h('i', 'k-ink'));
    if (suffix) box.appendChild(h('span', 'k-suffix', suffix));
    let last = input.value;
    const commit = () => { if (input.value !== last) { last = input.value; onChange?.(input.value); } };
    input.addEventListener('input', () => onInput?.(input.value));
    input.addEventListener('change', commit);
    if (!multiline) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); } });
    box.kSet = (v) => { if (box.ownerDocument.activeElement !== input) { input.value = v ?? ''; last = input.value; } };
    box.kInput = input;
    return box;
}

// ---------- 刷版の選択 ----------

/**
 * 2〜4 択。選んだ所へ特色の刷版が滑る。矢印キーで動く。
 * @param {{v:any,label:string,icon?:string,hint?:string}[]} o.choices
 */
export function seg({ choices, value, onChange, stack = false }) {
    const box = h('div', 'k-seg' + (stack ? ' stack' : ''));
    box.setAttribute('role', 'radiogroup');
    const plate = h('i', 'k-plate still');
    box.appendChild(plate);
    const btns = choices.map((c) => {
        const b = h('button');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        if (c.icon) b.appendChild(icon(c.icon));
        b.appendChild(h('span', null, c.label));
        if (c.hint) b.title = c.hint;
        b.addEventListener('click', () => pick(c.v, true));
        box.appendChild(b);
        return b;
    });
    let cur = value;
    const place = (animate) => {
        const i = choices.findIndex((c) => String(c.v) === String(cur));
        btns.forEach((b, j) => { b.setAttribute('aria-checked', String(i === j)); b.tabIndex = i === j || (i < 0 && j === 0) ? 0 : -1; });
        const b = btns[i];
        if (!b) { plate.style.opacity = '0'; return; }
        plate.style.opacity = '1';
        if (!animate) plate.classList.add('still');
        if (stack) { plate.style.translate = `0 ${b.offsetTop}px`; plate.style.height = `${b.offsetHeight}px`; }
        else { plate.style.translate = `${b.offsetLeft}px 0`; plate.style.width = `${b.offsetWidth}px`; }
        if (!animate) requestAnimationFrame(() => plate.classList.remove('still'));
        else replay(plate, 'sheen', 600);
    };
    const pick = (v, fromUser) => {
        if (String(v) === String(cur)) return;
        cur = v;
        place(true);
        if (fromUser) onChange?.(v);
    };
    box.addEventListener('keydown', (e) => {
        const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!dir) return;
        e.preventDefault();
        const i = choices.findIndex((c) => String(c.v) === String(cur));
        const n = (i + dir + choices.length) % choices.length;
        pick(choices[n].v, true);
        btns[n].focus();
    });
    // 大きさが決まってから置く。窓の開閉や頁の切り替えで幅が変わったら置き直す
    watchSize(box, () => place(false));
    box.kSet = (v) => { cur = v; place(false); };
    return box;
}

// ---------- 一覧から選ぶ ----------

/**
 * 5 択以上。押すと下に一覧が開く。8 件を超えると上に検索の欄が付く。
 * `choices[].hint` は一覧の中で名前の下に出す。
 */
export function pick({ choices, value, onChange, searchable = choices.length > 8, placeholder = '選ぶ' }) {
    const btn = h('button', 'k-pick');
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    const val = h('span', 'k-pick-val');
    btn.append(val, icon('expand_more'));
    let cur = value;
    const show = () => {
        const c = choices.find((x) => String(x.v) === String(cur));
        val.textContent = c ? c.label : (cur == null || cur === '' ? placeholder : String(cur));
    };
    show();
    let pop = null;
    const close = () => {
        if (!pop) return;
        pop.remove(); pop = null;
        btn.setAttribute('aria-expanded', 'false');
    };
    const open = () => {
        if (pop) { close(); return; }
        const doc = btn.ownerDocument;
        const win = doc.defaultView;
        pop = h('div', 'k-pop');
        const list = h('div', 'k-pop-list');
        list.setAttribute('role', 'listbox');
        list.id = uid('lb');
        btn.setAttribute('aria-controls', list.id);
        let q = '';
        let active = Math.max(0, choices.findIndex((x) => String(x.v) === String(cur)));
        let shown = choices;
        const render = () => {
            list.innerHTML = '';
            const low = q.toLowerCase();
            shown = q ? choices.filter((c) => `${c.label} ${c.hint || ''} ${c.v}`.toLowerCase().includes(low)) : choices;
            if (!shown.length) { list.appendChild(h('div', 'k-pop-empty', '当てはまるものがありません')); return; }
            active = clamp(active, 0, shown.length - 1);
            shown.forEach((c, i) => {
                const o = h('div', 'k-opt' + (i === active ? ' active' : ''));
                o.setAttribute('role', 'option');
                o.setAttribute('aria-selected', String(String(c.v) === String(cur)));
                o.id = `${list.id}-${i}`;
                o.appendChild(icon('check'));
                const t = h('div');
                const name = h('span');
                if (q) {
                    const at = c.label.toLowerCase().indexOf(low);
                    if (at >= 0) {
                        name.append(c.label.slice(0, at), h('mark', null, c.label.slice(at, at + q.length)), c.label.slice(at + q.length));
                    } else name.textContent = c.label;
                } else name.textContent = c.label;
                t.appendChild(name);
                if (c.hint) t.appendChild(h('small', null, c.hint));
                o.appendChild(t);
                o.addEventListener('pointerenter', () => { active = i; mark(); });
                o.addEventListener('click', () => choose(c));
                list.appendChild(o);
            });
            mark();
        };
        const mark = () => {
            [...list.children].forEach((o, i) => o.classList.toggle('active', i === active));
            const a = list.children[active];
            if (a) { a.scrollIntoView?.({ block: 'nearest' }); (search?.kInput || list).setAttribute('aria-activedescendant', a.id); }
        };
        const choose = (c) => {
            close();
            btn.focus();
            if (String(c.v) === String(cur)) return;
            cur = c.v; show(); onChange?.(c.v);
        };
        let search = null;
        if (searchable) {
            search = field({ label: '', onInput: (v) => { q = v; active = 0; render(); } });
            search.kInput.placeholder = '探す';
            pop.appendChild(search);
        } else {
            pop.appendChild(h('div'));
        }
        pop.appendChild(list);
        doc.body.appendChild(pop);
        render();
        // 置き場所: 下に入らなければ上へ開く
        const r = btn.getBoundingClientRect();
        pop.style.minWidth = `${r.width}px`;
        const ph = pop.offsetHeight;
        const below = win.innerHeight - r.bottom - 8;
        if (ph > below && r.top > below) { pop.classList.add('up'); pop.style.top = `${Math.max(8, r.top - ph - 4)}px`; }
        else pop.style.top = `${r.bottom + 4}px`;
        pop.style.left = `${clamp(r.left, 8, win.innerWidth - pop.offsetWidth - 8)}px`;
        btn.setAttribute('aria-expanded', 'true');
        const keys = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus(); return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); mark(); }
            if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
            if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) choose(shown[active]); }
            if (e.key === 'Tab') close();
        };
        pop.addEventListener('keydown', keys);
        (search?.kInput || list).focus?.();
        if (!search) { list.tabIndex = -1; list.focus(); }
        const outside = (e) => { if (pop && !pop.contains(e.target) && e.target !== btn && !btn.contains(e.target)) { close(); doc.removeEventListener('pointerdown', outside, true); } };
        doc.addEventListener('pointerdown', outside, true);
    };
    btn.addEventListener('click', open);
    btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } });
    btn.kSet = (v) => { cur = v; show(); };
    return btn;
}

// ---------- 数を上下する ----------

/**
 * 少ない数。大きな数字が回る。`bars` を付けると、本数を棒の絵でも見せる。
 */
export function stepper({ min = 0, max = 10, step = 1, value, unit = '', bars = false, onChange, format }) {
    const box = h('div', 'k-step');
    const dec = h('button', null, '−');
    const inc = h('button', null, '+');
    dec.type = inc.type = 'button';
    dec.setAttribute('aria-label', '減らす');
    inc.setAttribute('aria-label', '増やす');
    dec.tabIndex = inc.tabIndex = -1;
    const mid = h('div', 'k-step-val');
    mid.tabIndex = 0;
    mid.setAttribute('role', 'spinbutton');
    mid.setAttribute('aria-valuemin', String(min));
    mid.setAttribute('aria-valuemax', String(max));
    const odo = odometer('');
    mid.appendChild(odo);
    if (unit) mid.appendChild(h('span', 'k-unit', unit));
    const barBox = bars ? h('span', 'k-bars') : null;
    if (barBox) { for (let i = 0; i < max; i++) barBox.appendChild(h('i')); mid.appendChild(barBox); }
    box.append(dec, mid, inc);
    let cur = Number(value);
    const show = () => {
        odo.kText(format ? format(cur) : String(cur));
        mid.setAttribute('aria-valuenow', String(cur));
        mid.setAttribute('aria-valuetext', `${format ? format(cur) : cur}${unit}`);
        dec.disabled = cur <= min;
        inc.disabled = cur >= max;
        if (barBox) [...barBox.children].forEach((b, i) => b.classList.toggle('on', i < cur));
    };
    const set = (v) => {
        v = clamp(snap(v, min, step), min, max);
        if (v === cur) return;
        cur = v; show(); onChange?.(v);
    };
    dec.addEventListener('click', () => set(cur - step));
    inc.addEventListener('click', () => set(cur + step));
    mid.addEventListener('keydown', (e) => {
        const d = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: step * 5, PageDown: -step * 5 }[e.key];
        if (d) { e.preventDefault(); set(cur + d); }
        if (e.key === 'Home') { e.preventDefault(); set(min); }
        if (e.key === 'End') { e.preventDefault(); set(max); }
    });
    mid.addEventListener('wheel', (e) => { if (box.ownerDocument.activeElement !== mid) return; e.preventDefault(); set(cur + (e.deltaY < 0 ? step : -step)); }, { passive: false });
    show();
    box.kSet = (v) => { cur = Number(v); show(); };
    return box;
}

// ---------- 1 行の数値欄 ----------

/**
 * 1 行の数値欄。単位は欄の中の右端に出す。Enter と欄を離れたときに丸めて `onChange`、
 * ↑↓（Shift で 10 倍、Alt で 0.1 倍）・フォーカス中のホイール・前置きを横に引く操作の途中は `onInput`。
 * `kSet(null)` で「値が揃わない」を出す。フォーカス中の欄は `kSet` で書き換えない。
 * @param {object} o
 * @param {number|null} o.value
 * @param {number} [o.min]
 * @param {number} [o.max]
 * @param {number} [o.step]    ↑↓ 1 回の量
 * @param {string} [o.unit]    欄の中の右端の単位
 * @param {string} [o.prefix]  欄の中の左端の前置き。横に引くと値が動く
 * @param {number} [o.digits]  小数の桁数。既定は刻みより 1 桁細かい
 * @param {boolean} [o.disabled]
 * @param {(v: number) => void} [o.onInput]
 * @param {(v: number) => void} [o.onChange]
 */
export function num({ value, min = -Infinity, max = Infinity, step = 1, unit = '', prefix = '', digits, disabled = false, onInput, onChange }) {
    const dg = digits ?? defaultDigits(step);
    const fit = (v) => fitNum(v, { min, max, digits: dg });
    const box = h('label', 'k-num');
    const pre = h('span', 'k-num-pre', prefix);
    const input = h('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('role', 'spinbutton');
    if (Number.isFinite(min)) input.setAttribute('aria-valuemin', String(min));
    if (Number.isFinite(max)) input.setAttribute('aria-valuemax', String(max));
    const u = h('span', 'k-num-unit', unit);
    box.append(pre, input, u);
    if (prefix) box.classList.add('scrub');

    let cur = value == null ? null : fit(Number(value));
    let committed = cur;
    const show = () => {
        input.value = cur == null ? '—' : formatNum(cur, dg);
        if (cur != null) input.setAttribute('aria-valuenow', String(cur)); else input.removeAttribute('aria-valuenow');
        box.classList.toggle('mixed', cur == null);
    };
    const live = (v) => {
        v = fit(v);
        if (v === cur) return;
        cur = v; show(); onInput?.(v);
    };
    const commit = () => {
        const n = parseNum(input.value);
        if (n != null) cur = fit(n);
        show();
        if (cur != null && cur !== committed) { committed = cur; onChange?.(cur); }
    };
    const nudge = (dir, e) => live((cur ?? parseNum(input.value) ?? (Number.isFinite(min) ? min : 0)) + dir * nudgeAmount(step, { shift: e.shiftKey, alt: e.altKey }));

    input.addEventListener('focus', () => { if (cur == null) input.value = ''; input.select(); });
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); input.select(); return; }
        if (e.key === 'Escape') { e.preventDefault(); cur = committed; show(); input.blur(); return; }
        const dir = { ArrowUp: 1, ArrowDown: -1 }[e.key];
        if (dir) { e.preventDefault(); nudge(dir, e); }
    });
    input.addEventListener('wheel', (e) => {
        if (box.ownerDocument.activeElement !== input) return;
        e.preventDefault();
        nudge(e.deltaY < 0 ? 1 : -1, e);
    }, { passive: false });

    // 前置きを横に引く
    pre.addEventListener('pointerdown', (e) => {
        if (!prefix || input.disabled || e.button !== 0) return;
        e.preventDefault();
        pre.setPointerCapture(e.pointerId);
        const x0 = e.clientX;
        const v0 = cur ?? 0;
        box.classList.add('dragging');
        const move = (ev) => live(v0 + scrubDelta(ev.clientX - x0, step, { shift: ev.shiftKey, alt: ev.altKey }));
        const up = () => {
            pre.removeEventListener('pointermove', move);
            pre.removeEventListener('pointerup', up);
            pre.removeEventListener('pointercancel', up);
            box.classList.remove('dragging');
            if (cur != null && cur !== committed) { committed = cur; onChange?.(cur); }
        };
        pre.addEventListener('pointermove', move);
        pre.addEventListener('pointerup', up);
        pre.addEventListener('pointercancel', up);
    });

    box.kSet = (v) => {
        if (box.ownerDocument.activeElement === input) return;
        cur = v == null ? null : fit(Number(v));
        committed = cur;
        show();
    };
    // スピナー。押し続けると 400 ms 後から 60 ms ごとに繰り返す
    const spin = h('span', 'k-num-spin');
    for (const [dir, name, label] of [[1, 'expand_less', '増やす'], [-1, 'expand_more', '減らす']]) {
        const b = h('button', 'k-num-step');
        b.type = 'button';
        b.tabIndex = -1;
        b.setAttribute('aria-label', label);
        b.appendChild(icon(name));
        let timer = 0;
        const stop = () => {
            clearTimeout(timer); timer = 0;
            if (cur != null && cur !== committed) { committed = cur; onChange?.(cur); }
        };
        b.addEventListener('pointerdown', (e) => {
            if (input.disabled || e.button !== 0) return;
            e.preventDefault();
            b.setPointerCapture(e.pointerId);
            nudge(dir, e);
            const again = () => { nudge(dir, e); timer = setTimeout(again, 60); };
            timer = setTimeout(again, 400);
        });
        b.addEventListener('pointerup', stop);
        b.addEventListener('pointercancel', stop);
        b.addEventListener('click', (e) => e.preventDefault());
        spin.appendChild(b);
    }
    box.appendChild(spin);

    box.kDisable = (on) => { input.disabled = !!on; box.classList.toggle('disabled', !!on); };
    box.kInput = input;
    box.kDisable(disabled);
    show();
    return box;
}

// ---------- 複数を押せる刷版 ----------

/**
 * 複数を押せる刷版（太字・斜体、水平・垂直の反転など）。押すたびに `onChange(押している v の並び, 押した v)`。
 * @param {{v:any,label:string,icon?:string,hint?:string}[]} o.choices
 * @param {any[]} o.value  押している v
 */
export function flags({ choices, value = [], onChange }) {
    const box = h('div', 'k-flags');
    box.setAttribute('role', 'group');
    let cur = new Set(value.map(String));
    const btns = choices.map((c) => {
        const b = h('button');
        b.type = 'button';
        if (c.icon) b.appendChild(icon(c.icon));
        if (c.label) b.appendChild(h('span', c.icon ? 'k-flags-label' : null, c.label));
        if (c.icon) b.setAttribute('aria-label', c.label);
        if (c.hint || c.icon) b.title = c.hint || c.label;
        b.addEventListener('click', () => {
            const k = String(c.v);
            if (cur.has(k)) cur.delete(k); else cur.add(k);
            show();
            onChange?.(choices.filter((x) => cur.has(String(x.v))).map((x) => x.v), c.v);
        });
        box.appendChild(b);
        return [c, b];
    });
    const show = () => { for (const [c, b] of btns) b.setAttribute('aria-pressed', String(cur.has(String(c.v)))); };
    show();
    box.kSet = (v) => { cur = new Set((v || []).map(String)); show(); };
    return box;
}

// ---------- 目盛り ----------

/**
 * 割合・距離の目盛り。掴んで引くか、矢印キーで動かす。離したときに `onChange`、
 * 動かしている間は `onInput`。`def` を渡すと、目盛りの上に既定の位置の印を刻む。
 */
export function ruler({ min = 0, max = 100, step = 1, value, unit = '', def = null, format, onInput, onChange }) {
    const box = h('div', 'k-ruler');
    const read = h('div', 'k-ruler-read');
    const odo = odometer('');
    read.appendChild(odo);
    if (unit) read.appendChild(h('span', 'k-unit', unit));
    const track = h('div', 'k-ruler-track');
    track.tabIndex = 0;
    track.setAttribute('role', 'slider');
    track.setAttribute('aria-valuemin', String(min));
    track.setAttribute('aria-valuemax', String(max));
    track.append(h('i', 'k-base'), h('i', 'k-fill'), h('i', 'k-ticks'));
    if (def != null) {
        const d = h('i', 'k-default');
        d.style.setProperty('--d', `${((def - min) / (max - min)) * 100}%`);
        d.title = '既定';
        track.appendChild(d);
    }
    const knob = h('i', 'k-knob');
    const tip = h('span', 'k-tip');
    track.append(knob, tip);
    box.append(read, track);
    let cur = Number(value);
    const txt = (v) => (format ? format(v) : String(v));
    const show = () => {
        box.style.setProperty('--p', `${((cur - min) / (max - min)) * 100}%`);
        odo.kText(txt(cur));
        tip.textContent = `${txt(cur)}${unit}`;
        track.setAttribute('aria-valuenow', String(cur));
        track.setAttribute('aria-valuetext', `${txt(cur)}${unit}`);
    };
    const at = (x) => {
        const r = track.getBoundingClientRect();
        return clamp(snap(min + ((x - r.left) / r.width) * (max - min), min, step), min, max);
    };
    let start = null;
    track.addEventListener('pointerdown', (e) => {
        track.setPointerCapture(e.pointerId);
        track.classList.add('dragging');
        start = cur;
        cur = at(e.clientX); show(); onInput?.(cur);
        track.focus();
    });
    track.addEventListener('pointermove', (e) => {
        if (!track.classList.contains('dragging')) return;
        const v = at(e.clientX);
        if (v !== cur) { cur = v; show(); onInput?.(cur); }
    });
    const end = () => {
        if (!track.classList.contains('dragging')) return;
        track.classList.remove('dragging');
        if (cur !== start) onChange?.(cur);
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    track.addEventListener('keydown', (e) => {
        const big = Math.max(step, (max - min) / 10);
        const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big }[e.key];
        let v = null;
        if (d) v = cur + d;
        if (e.key === 'Home') v = min;
        if (e.key === 'End') v = max;
        if (v == null) return;
        e.preventDefault();
        v = clamp(snap(v, min, step), min, max);
        if (v !== cur) { cur = v; show(); onInput?.(cur); onChange?.(cur); }
    });
    show();
    box.kSet = (v) => { cur = Number(v); show(); };
    return box;
}

// ---------- 長さ ----------

/**
 * 長さ（ミリ秒の値）。「速い・ふつう・ゆっくり」の 3 段を先に出し、目盛りは畳む。
 * 表示は秒に直す。値そのものはミリ秒のまま渡す。
 */
export function duration({ min, max, step = 10, value, def, onChange }) {
    const box = h('div', 'k-speed');
    const base = Number(def ?? value);
    // 3 段は既定の 0.6 倍・1 倍・1.6 倍。範囲からはみ出したら端に寄せる
    const presets = [
        { v: clamp(snap(base * 0.6, min, step), min, max), label: '速い' },
        { v: base, label: 'ふつう' },
        { v: clamp(snap(base * 1.6, min, step), min, max), label: 'ゆっくり' },
    ];
    const sec = (ms) => (ms / 1000).toFixed(ms < 1000 ? 2 : 1);
    let cur = Number(value);
    const s = seg({
        choices: presets.map((p) => ({ v: p.v, label: p.label })),
        value: presets.some((p) => p.v === cur) ? cur : null,
        onChange: (v) => { cur = v; r.kSet(v); onChange?.(v); },
    });
    const more = h('details');
    const sum = h('summary', null, '細かく決める');
    const r = ruler({ min, max, step, value: cur, def, unit: '秒', format: sec,
        onChange: (v) => { cur = v; s.kSet(presets.some((p) => p.v === v) ? v : null); onChange?.(v); } });
    more.append(sum, r);
    box.append(s, more);
    box.kSet = (v) => { cur = Number(v); s.kSet(presets.some((p) => p.v === cur) ? cur : null); r.kSet(cur); };
    return box;
}

// ---------- 色 ----------

/**
 * 色の盤を開く。`color-pop.js` の `openColorPicker` をそのまま使う。
 * alpha（0〜100）を渡すと HEXA 仕様、渡さなければ HEX 仕様になる。
 */
export const colorPop = (anchor, o) => openColorPicker(anchor, o);

/**
 * 色。候補を並べ、最後の 1 枠で盤を開いて自由な色を選ぶ。
 * `colors` を渡さなければ、テーマカラーと基本の色から候補を作る。
 * onChange は確定したときだけ呼ぶ（盤を動かしている間は、枠の表示だけを変える）
 */
/** 色の候補の既定。`color-pop.js` の `PALETTE_NAMED` から、白と黒を含む 12 色 */
const SWATCH_BASE = ['#f3f3f2', '#d7003a', '#eb6101', '#f8b500', '#aacf53', '#3eb370', '#00a3af', '#38a1db', '#1e50a2', '#7058a3', '#e7609e', '#595857'];
const COLOR_NAMES = new Map(PALETTE_NAMED.map(([hex, name]) => [hex, name]));

export function swatches({ value, colors, onChange, alpha = null }) {
    const box = h('div', 'k-swatches');
    box.setAttribute('role', 'radiogroup');
    const base = colors || SWATCH_BASE;
    let cur = value;
    const btns = [];
    const add = (c) => {
        const b = h('button', 'k-swatch k-tombo');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.style.setProperty('--c', c);
        b.setAttribute('aria-label', COLOR_NAMES.get(c.toLowerCase()) || c);
        b.title = COLOR_NAMES.has(c.toLowerCase()) ? `${COLOR_NAMES.get(c.toLowerCase())}　${c.toUpperCase()}` : c.toUpperCase();
        b.addEventListener('click', () => set(c, true));
        box.appendChild(b);
        btns.push([c, b]);
    };
    for (const c of base) add(c);
    const free = h('button', 'k-swatch free');
    free.type = 'button';
    free.title = '自由な色の選択';
    free.setAttribute('aria-label', '自由な色の選択');
    free.setAttribute('aria-haspopup', 'dialog');
    // alpha を渡したときは透明度の帯も出す。onChange の 2 つ目で 0〜100 を返す
    let al = alpha;
    free.addEventListener('click', () => colorPop(free, {
        value: cur, alpha: al,
        onInput: (c, a) => { cur = c; if (a != null) al = a; show(); },
        onChange: (c, a) => { if (a != null) al = a; set(c, true); },
    }));
    box.appendChild(free);
    const hex = h('span', 'k-hex');
    box.appendChild(hex);
    const show = () => {
        const low = String(cur || '').toLowerCase();
        for (const [c, b] of btns) b.setAttribute('aria-checked', String(c.toLowerCase() === low));
        hex.textContent = cur ? `${String(cur).toUpperCase()}${al != null ? `　${Math.round(al)} %` : ''}` : '';
        free.style.boxShadow = btns.some(([c]) => c.toLowerCase() === low) || !cur ? '' : `inset 0 0 0 0.4rem ${cur}`;
    };
    const set = (c, commit) => {
        cur = c; show();
        if (commit) onChange?.(c, al);
    };
    show();
    box.kSet = (v, a) => { cur = v; if (a != null) al = a; show(); };
    return box;
}

// ---------- 切り替え ----------

export function toggle({ value, onChange, on = '入', off = '切' }) {
    const b = h('button', 'k-toggle');
    b.type = 'button';
    b.setAttribute('role', 'switch');
    const track = h('span', 'k-track');
    track.appendChild(h('span', 'k-thumb'));
    const state = h('span', 'k-state');
    b.append(track, state);
    let cur = !!value;
    const show = () => { b.setAttribute('aria-checked', String(cur)); state.textContent = cur ? on : off; };
    b.addEventListener('click', () => { cur = !cur; show(); onChange?.(cur); });
    show();
    b.kSet = (v) => { cur = !!v; show(); };
    return b;
}

// ---------- 語の並び ----------

/**
 * 語の一覧。1 語ずつ札にし、その場で直す・足す・消す。`fixed` なら数を変えない。
 */
export function chips({ values, onChange, fixed = false, max = 16, numbered = false, addLabel = '足す' }) {
    const box = h('div', 'k-chips');
    let cur = [...(values || [])];
    const emit = () => onChange?.([...cur]);
    const render = () => {
        box.innerHTML = '';
        cur.forEach((w, i) => {
            const c = h('span', 'k-chip');
            if (numbered) c.appendChild(h('span', 'k-no', String(i + 1)));
            const t = h('span', null, w);
            t.contentEditable = 'plaintext-only';
            t.spellcheck = false;
            t.setAttribute('role', 'textbox');
            t.setAttribute('aria-label', `${i + 1} 番目`);
            t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } });
            t.addEventListener('blur', () => {
                const v = t.textContent.trim();
                if (v === cur[i]) return;
                if (!v && !fixed) { cur.splice(i, 1); render(); emit(); return; }
                cur[i] = v || cur[i]; t.textContent = cur[i]; emit();
            });
            c.appendChild(t);
            if (!fixed) {
                const x = h('button');
                x.type = 'button';
                x.setAttribute('aria-label', `${w}を消す`);
                x.appendChild(icon('close'));
                x.addEventListener('click', () => { cur.splice(i, 1); render(); emit(); });
                c.appendChild(x);
            }
            box.appendChild(c);
        });
        if (!fixed && cur.length < max) {
            const add = h('button', 'k-chip-add');
            add.type = 'button';
            add.append(icon('add'), h('span', null, addLabel));
            add.addEventListener('click', () => {
                cur.push('');
                render();
                const t = box.querySelectorAll('.k-chip [contenteditable]');
                const last = t[t.length - 1];
                last.focus();
            });
            box.appendChild(add);
        }
    };
    render();
    box.kSet = (v) => { cur = [...(v || [])]; render(); };
    return box;
}

// ---------- 見て選ぶ札 ----------

/**
 * 見た目の型を、見本の札で選ぶ。`stage(el, choice)` が札の中に見本を組み、
 * `play(el, choice)` を指したときと選んだときに呼ぶ（動きを再生する）。
 */
export function proofs({ choices, value, onChange, stage, play, cols }) {
    const box = h('div', 'k-proofs');
    box.setAttribute('role', 'radiogroup');
    if (cols) box.style.gridTemplateColumns = `repeat(auto-fill, minmax(${cols}, 1fr))`;
    let cur = value;
    const cards = choices.map((c) => {
        const b = h('button', 'k-proof k-tombo');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        const st = h('div', 'k-proof-stage');
        st.setAttribute('aria-hidden', 'true');
        stage?.(st, c);
        const cap = h('div', 'k-proof-cap');
        cap.appendChild(h('span', null, c.label));
        if (c.hint) cap.appendChild(h('small', null, c.hint));
        b.append(st, cap);
        b.addEventListener('pointerenter', () => play?.(st, c));
        b.addEventListener('focus', () => play?.(st, c));
        b.addEventListener('click', () => {
            play?.(st, c);
            if (String(c.v) === String(cur)) return;
            cur = c.v; show(); onChange?.(c.v);
        });
        box.appendChild(b);
        return [c, b];
    });
    const show = () => {
        cards.forEach(([c, b]) => { const on = String(c.v) === String(cur); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
        if (!cards.some(([c]) => String(c.v) === String(cur)) && cards[0]) cards[0][1].tabIndex = 0;
    };
    box.addEventListener('keydown', (e) => {
        const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!dir) return;
        e.preventDefault();
        const i = cards.findIndex(([, b]) => b === box.ownerDocument.activeElement);
        const n = (Math.max(0, i) + dir + cards.length) % cards.length;
        cards[n][1].focus();
        cards[n][1].click();
    });
    show();
    box.kSet = (v) => { cur = v; show(); };
    return box;
}

// ---------- 3 つを巡る升 ----------

/**
 * 権限の升。押すたびに `states` を順に巡る。
 * @param {{v:string,label:string}[]} o.states
 */
export function tri({ value, states, onChange, disabled = false, label = '' }) {
    const b = h('button', 'k-tri');
    b.type = 'button';
    b.disabled = disabled;
    let cur = value;
    const show = () => {
        const s = states.find((x) => x.v === cur) || states[0];
        b.dataset.v = s.v;
        b.textContent = s.label;
        b.setAttribute('aria-label', `${label} ${s.label}`);
    };
    b.addEventListener('click', () => {
        const i = states.findIndex((x) => x.v === cur);
        cur = states[(i + 1) % states.length].v;
        show(); replay(b, 'flip', 300);
        onChange?.(cur);
    });
    show();
    b.kSet = (v) => { cur = v; show(); };
    return b;
}

// ---------- 畳む ----------

/** 「詳細設定」の畳み。開くと中身が下から送られてくる */
export function more(title, count, body) {
    const d = h('details', 'k-more');
    const s = h('summary');
    s.append(icon('chevron_right'), h('span', null, title));
    if (count != null) s.appendChild(h('small', null, String(count)));
    const b = h('div', 'k-more-body');
    if (body) b.appendChild(body);
    d.append(s, b);
    d.kBody = b;
    return d;
}
