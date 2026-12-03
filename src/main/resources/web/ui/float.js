/**
 * float.js — 浮く窓と知らせの帯。見た目は float.css。
 */

import { h, icon } from './kit.js';
import { regIn, cutOut } from './motion.js';

// ---------- 浮く窓 ----------

/** 窓を画面の端から出さないときに残す幅 [px] */
const KEEP_PX = 48;

/**
 * 掴んで動かし、右下を引いて大きさを変えられる窓を開く。見当合わせで出て、断裁で消える。
 * @param {object} o
 * @param {string} o.title
 * @param {string} [o.icon]       題の左の Material Symbols の名前
 * @param {HTMLElement} o.body
 * @param {HTMLElement[]} [o.foot] 足元に並べるボタン。`.left` を付けたものは左に寄る
 * @param {{x:number,y:number,w:number,h:number}} [o.rect]  位置と大きさ [px]。無ければ画面の中央
 * @param {boolean} [o.crop]      四隅にトンボを刷る（materials.css の `.k-crop`）
 * @param {() => void} [o.onClose]
 * @returns {{el: HTMLElement, close: () => Promise<void>}}
 */
export function win({ title, icon: ic, body, foot = [], rect, crop = false, onClose }) {
    const el = h('div', `k-win${crop ? ' k-crop' : ''}`);
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', title);
    const bar = h('div', 'k-win-bar');
    bar.append(ic ? icon(ic) : h('span'), h('div', 'k-win-title', title));
    const x = h('button', 'k-win-close');
    x.type = 'button';
    x.setAttribute('aria-label', '閉じる');
    x.appendChild(icon('close'));
    bar.appendChild(x);
    const main = h('div', 'k-win-body');
    main.appendChild(body);
    const ft = h('div', 'k-win-foot');
    ft.append(...foot);
    const grip = h('div', 'k-win-grip');
    el.append(bar, main, ft, grip);
    document.body.appendChild(el);

    const r = rect ?? { w: Math.min(420, innerWidth - 32), h: Math.min(360, innerHeight - 32) };
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
    el.style.left = `${r.x ?? (innerWidth - r.w) / 2}px`;
    el.style.top = `${r.y ?? (innerHeight - r.h) / 2}px`;

    drag(bar, (dx, dy, s) => {
        el.style.left = `${clamp(s.left + dx, KEEP_PX - s.width, innerWidth - KEEP_PX)}px`;
        el.style.top = `${clamp(s.top + dy, 0, innerHeight - KEEP_PX)}px`;
    }, () => el.getBoundingClientRect());
    drag(grip, (dx, dy, s) => {
        el.style.width = `${Math.max(224, s.width + dx)}px`;
        el.style.height = `${Math.max(144, s.height + dy)}px`;
    }, () => el.getBoundingClientRect());

    let closing = null;
    const close = () => closing ??= cutOut(el, { remove: true }).then(() => onClose?.());
    x.addEventListener('click', close);
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    regIn(el);
    return { el, close };
}

/** 押してから離すまで、押した位置からのずれ [px] を fn へ渡す。`start` は押した瞬間の値 */
function drag(handle, fn, start) {
    handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        const s = start();
        const move = (m) => fn(m.clientX - e.clientX, m.clientY - e.clientY, s);
        const up = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', up);
            handle.removeEventListener('pointercancel', up);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
    });
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------- 知らせの帯 ----------

/** 種類ごとの字形 */
const NOTICE_ICON = { info: 'info', ok: 'check_circle', danger: 'error' };

/**
 * 画面の下に短い知らせを出し、`ms` の後に断裁で消す。
 * @param {string} text  画面の文言。2 文まで（事実と次の一手）
 * @param {{kind?: 'info'|'ok'|'danger', ms?: number}} [o]  ms は出しておく時間 [ms]。0 なら自動で消さない
 * @returns {{el: HTMLElement, close: () => Promise<void>}}
 */
export function notice(text, { kind = 'info', ms = 4000 } = {}) {
    let box = document.querySelector('.k-notices');
    if (!box) {
        box = h('div', 'k-notices');
        box.setAttribute('role', 'status');
        box.setAttribute('aria-live', 'polite');
        document.body.appendChild(box);
    }
    const el = h('div', `k-notice ${kind}`);
    el.append(icon(NOTICE_ICON[kind] ?? 'info'), h('div', '', text));
    box.appendChild(el);
    regIn(el);
    let closing = null;
    const close = () => closing ??= cutOut(el, { remove: true });
    if (ms > 0) setTimeout(close, ms);
    el.addEventListener('click', close);
    return { el, close };
}
