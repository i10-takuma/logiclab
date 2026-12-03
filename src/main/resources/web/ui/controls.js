/**
 * controls.js — 欄の表から部品を組む関数と、それが使う小さな部品（色の札・2 つ並びの数値欄・アイコンの並び・読むだけの値・浮く小窓）
 *
 * 部品は kit.js と同じ約束で作る。要素を 1 つ返し、`el.kSet(v)` で値を入れ直す。
 * 見た目は form.css が受け持つ。詰めた密度は `.k-dense` の中に入れる。
 */

import { h, icon, num, seg, pick, toggle, field, flags, proofs, setting, more } from './kit.js';
import { colorButton } from './color-pop.js';
import { splitHexa, joinHexa } from './hexa.js';
import { isShown } from './fields.js';

// ---------- 浮く窓 ----------

/**
 * 要素の下（入らなければ上）に浮く窓を開く。外を押すか Esc で閉じる。
 * @param {HTMLElement} anchor
 * @param {HTMLElement} body
 * @param {{cls?: string, onClose?: () => void}} [o]
 * @returns {{el: HTMLElement, close: () => void, place: () => void}}
 */
export function openPop(anchor, body, { cls = '', onClose } = {}) {
    const doc = anchor.ownerDocument;
    const win = doc.defaultView;
    const pop = h('div', `k-pop k-pop-panel ${cls}`.trim());
    const inner = h('div', 'k-pop-body');
    inner.appendChild(body);
    pop.appendChild(inner);
    doc.body.appendChild(pop);
    const place = () => {
        const r = anchor.getBoundingClientRect();
        const ph = pop.offsetHeight;
        const below = win.innerHeight - r.bottom - 8;
        pop.classList.toggle('up', ph > below && r.top > below);
        pop.style.top = `${ph > below && r.top > below ? Math.max(8, r.top - ph - 4) : Math.min(r.bottom + 4, win.innerHeight - ph - 8)}px`;
        pop.style.left = `${Math.min(Math.max(8, r.left), win.innerWidth - pop.offsetWidth - 8)}px`;
    };
    place();
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        pop.remove();
        doc.removeEventListener('pointerdown', outside, true);
        doc.removeEventListener('keydown', keys, true);
        onClose?.();
    };
    // 色の盤など、この窓から開いた別の浮く物の中を押しても閉じない
    const outside = (e) => {
        if (pop.contains(e.target) || anchor.contains(e.target)) return;
        if (e.target.closest?.('.cpop, .cpal, .k-pop')) return;
        close();
    };
    const keys = (e) => { if (e.key === 'Escape' && !doc.querySelector('.cpop')) { e.stopPropagation(); close(); anchor.focus?.(); } };
    doc.addEventListener('pointerdown', outside, true);
    doc.addEventListener('keydown', keys, true);
    return { el: pop, close, place };
}

// ---------- 色 ----------

/**
 * 色の札（1 マス）と 16 進の表記。`hexa` なら不透明度を含む `#RRGGBBAA` を扱う。
 * `none` を付けると「なし」のボタンが並び、押すと null を返す。
 * @param {{value: string|null, hexa?: boolean, none?: boolean, noneLabel?: string,
 *   onInput?: (v: string) => void, onChange?: (v: string|null) => void}} o
 */
export function color({ value, hexa = false, none = false, noneLabel = 'なし', onInput, onChange }) {
    const box = h('div', 'k-color');
    const host = h('span');
    const hex = h('span', 'k-color-hex');
    box.append(host, hex);
    let cur = value ?? null;
    let last = cur || '#000000';
    const out = (hx, a) => (hexa ? joinHexa(hx, a) : hx.toUpperCase());
    const parts = () => splitHexa(cur || last);
    const btn = colorButton(host, {
        value: parts().hex, alpha: hexa ? parts().alpha : null,
        onInput: (hx, a) => { cur = last = out(hx, a); show(); onInput?.(cur); },
        onChange: (hx, a) => { cur = last = out(hx, a); show(); onChange?.(cur); },
    });
    let noneBtn = null;
    if (none) {
        noneBtn = h('button', 'k-color-none', noneLabel);
        noneBtn.type = 'button';
        noneBtn.addEventListener('click', () => {
            cur = cur == null ? last : null;
            show();
            onChange?.(cur);
        });
        box.appendChild(noneBtn);
    }
    const show = () => {
        box.classList.toggle('none', cur == null);
        hex.textContent = cur == null ? noneLabel : String(cur).toUpperCase();
        noneBtn?.setAttribute('aria-pressed', String(cur == null));
        const p = parts();
        btn.set(p.hex, hexa ? p.alpha : null);
    };
    show();
    box.kSet = (v) => { cur = v ?? null; if (cur) last = cur; show(); };
    box.kButton = btn;
    return box;
}

/**
 * 1.8rem 四方のアイコンボタンの並び。
 * @param {{items: {id: string, icon: string, title: string}[], onClick: (id: string) => void}} o
 */
export function iconRow({ items, onClick }) {
    const box = h('div', 'k-icons');
    const btns = new Map();
    for (const it of items) {
        const b = h('button');
        b.type = 'button';
        b.title = it.title;
        b.setAttribute('aria-label', it.title);
        b.appendChild(icon(it.icon));
        b.addEventListener('click', () => onClick?.(it.id));
        box.appendChild(b);
        btns.set(it.id, b);
    }
    /** 押せるかを入れ直す */
    box.kEnable = (id, on) => { const b = btns.get(id); if (b) b.disabled = !on; };
    return box;
}

// ---------- 2 つ並びの数値欄 ----------

/**
 * 数値欄を 2 つ横に並べる（X・Y、幅・高さ）。値は `[a, b]` で、変えると両方の値を渡す。
 * @param {{items: object[], value: (number|null)[]|null, onInput?: (v: number[], i: number) => void,
 *   onChange?: (v: number[], i: number) => void}} o  items は `num` の引数（value と on* を除く）
 */
export function pair({ items, value, onInput, onChange }) {
    const box = h('div', 'k-pair');
    let cur = value ? value.slice() : items.map(() => null);
    const nums = items.map((o, i) => num({
        ...o, value: cur[i],
        onInput: (v) => { cur[i] = v; onInput?.(cur.slice(), i); },
        onChange: (v) => { cur[i] = v; onChange?.(cur.slice(), i); },
    }));
    box.append(...nums);
    box.kSet = (v) => { cur = v ? v.slice() : items.map(() => null); nums.forEach((n, i) => n.kSet(cur[i])); };
    box.kDisable = (on) => nums.forEach((n) => n.kDisable(on));
    box.kNums = nums;
    return box;
}

// ---------- 読むだけの値 ----------

/** 読むだけの値の行 */
export function readout() {
    const el = h('span', 'k-readout');
    el.kSet = (v) => { el.textContent = v == null ? '' : String(v); };
    return el;
}

// ---------- 欄の表から組む ----------

/**
 * 欄の表から部品を組み、host に入れる。
 *
 * adapter:
 *   read(field) → 値。write(field, value, phase) で書く（phase は 'input' か 'change'）。
 *   ctx() → `when`・`disabled` に渡す値。action(field) はボタンが呼ぶ。
 * 節に `fold: true` を付けると、節の欄を畳みの中に入れる。
 * @returns {{refresh: () => void, destroy: () => void}}
 *   refresh は値と出し入れを入れ直す。DOM は作り直さないので、フォーカスとスクロールを保つ
 */
export function renderFields(host, sections, adapter) {
    const rows = [];
    const secs = [];
    for (const s of sections) {
        const sec = h('div', 'k-form-sec');
        sec.dataset.sec = s.id;
        let into = sec;
        if (s.fold) {
            const fold = more(s.title, null, null);
            fold.classList.add('k-fold');
            sec.appendChild(fold);
            into = fold.kBody;
        } else if (s.title) sec.appendChild(h('div', 'k-form-h', s.title));
        const secRows = [];
        for (const f of s.fields) {
            const control = buildControl(f, adapter);
            const row = f.bare || f.control === 'button' || f.control === 'icons'
                ? wrapBare(control)
                : setting({ label: f.label, control, key: f.key });
            if (f.wide || f.control === 'proofs') row.classList.add('wide');
            if (f.sub) row.classList.add('sub');
            into.appendChild(row);
            const r = { f, row, control };
            rows.push(r);
            secRows.push(r);
        }
        host.appendChild(sec);
        secs.push({ s, sec, rows: secRows });
    }
    const refresh = () => {
        const ctx = adapter.ctx?.();
        for (const { s, sec, rows: rs } of secs) {
            let any = false;
            for (const { f, row, control } of rs) {
                const on = isShown(s, ctx) && isShown(f, ctx);
                row.hidden = !on;
                if (!on) continue;
                any = true;
                if (control.kSet && f.control !== 'button' && f.control !== 'icons') control.kSet(adapter.read(f));
                if (f.enabled && control.kEnable) for (const [id, fn] of Object.entries(f.enabled)) control.kEnable(id, fn(ctx));
                if (f.disabled) {
                    const off = !!f.disabled(ctx);
                    if (control.kDisable) control.kDisable(off);
                    else if (control.tagName === 'BUTTON') control.disabled = off;
                    else { control.inert = off; control.classList.toggle('disabled', off); }
                }
            }
            sec.hidden = !any;
        }
    };
    refresh();
    return {
        refresh,
        destroy: () => { for (const { sec } of secs) sec.remove(); },
        /** 鍵で部品を探す（ドラッグの途中の値を部品へ入れるとき） */
        control: (key) => rows.find((r) => r.f.key === key)?.control || null,
    };
}

/** ラベルの無い行（ボタン・アイコンの並び） */
function wrapBare(control) {
    const row = h('div', 'k-set wide');
    row.appendChild(control);
    return row;
}

/** 表の 1 欄から部品を作る */
function buildControl(f, adapter) {
    const o = f.opts || {};
    const value = f.control === 'button' || f.control === 'icons' ? undefined : adapter.read(f);
    const input = (v) => adapter.write(f, v, 'input');
    const change = (v) => adapter.write(f, v, 'change');
    switch (f.control) {
        case 'num':
            return num({ ...o, value, onInput: input, onChange: change });
        case 'pair':
            return pair({ items: o.items, value, onInput: input, onChange: change });
        case 'text':
            return readout();
        case 'seg':
            return seg({ choices: o.choices, value, onChange: change });
        case 'pick':
            return pick({ choices: o.choices, value, onChange: change, searchable: o.searchable ?? o.choices.length > 8 });
        case 'toggle':
            return toggle({ value, onChange: change });
        case 'flags':
            return flags({ choices: o.choices, value: value || [], onChange: change });
        case 'color':
            return color({ value, hexa: !!o.hexa, none: !!o.none, noneLabel: o.noneLabel, onInput: input, onChange: change });
        case 'field':
            return field({ value, multiline: !!o.multiline, onChange: change });
        case 'proofs': {
            const p = proofs({ choices: o.choices, value, onChange: change, stage: o.stage, cols: o.cols });
            if (o.list) p.classList.add('list');
            return p;
        }
        case 'button': {
            const b = h('button', `k-btn sm ${o.spot ? 'spot' : ''}`.trim());
            b.type = 'button';
            if (o.icon) b.appendChild(icon(o.icon));
            b.appendChild(h('span', null, f.label));
            b.addEventListener('click', () => adapter.action?.(f));
            return b;
        }
        case 'icons':
            return iconRow({ items: o.items, onClick: (id) => adapter.action?.(f, id) });
        case 'custom':
            return o.build(adapter, f);
        default:
            throw new Error(`知らない部品: ${f.control}`);
    }
}
