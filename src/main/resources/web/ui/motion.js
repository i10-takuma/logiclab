/**
 * motion.js — motion.css の動きの型を、JS から再生する関数。
 *
 * どの関数も、動きが終わったときに解決する Promise を返す。
 * 動きを減らす設定では長さが 1 ms になるので、すぐに解決する。
 */

/** 動きが終わらないときに打ち切るまでの時間 [ms]。いちばん長い型（--m-epic の 720 ms）より長い */
const GIVE_UP_MS = 1500;

/**
 * 印の class を付け直して、動きの型を 1 回再生する。終わったら印を外す。
 * @param {HTMLElement} el
 * @param {string} cls  `k-reg-in`・`k-stamp` など
 * @param {{keep?: boolean}} [o]  keep なら、終わっても印を外さない（消える型は外すと元に戻って見える）
 * @returns {Promise<void>}
 */
export function play(el, cls, { keep = false } = {}) {
    return new Promise((resolve) => {
        el.classList.remove(cls);
        void el.offsetWidth;   // 外した状態を一度描かせる。描かずに付け直すと再生しない
        el.classList.add(cls);
        let done = false;
        const end = (e) => {
            if (done || (e && e.target !== el)) return;
            done = true;
            el.removeEventListener('animationend', end);
            if (!keep) el.classList.remove(cls);
            resolve();
        };
        el.addEventListener('animationend', end);
        setTimeout(end, GIVE_UP_MS);
    });
}

/**
 * 要素を見当合わせで出す。`hidden` を外してから再生する。
 * @param {HTMLElement} el
 */
export function regIn(el) {
    el.hidden = false;
    return play(el, 'k-reg-in');
}

/**
 * 要素を断裁で消す。終わったら `hidden` にする。`remove` なら文書から外す。
 * @param {HTMLElement} el
 * @param {{remove?: boolean, axis?: 'y'|'x'}} [o]  axis が 'x' なら横から切る
 */
export async function cutOut(el, { remove = false, axis = 'y' } = {}) {
    const cls = axis === 'x' ? 'k-cut-x' : 'k-cut-out';
    await play(el, cls, { keep: true });
    if (remove) el.remove();
    else { el.hidden = true; el.classList.remove(cls); }
}

/**
 * 子を下から 1 枚ずつ送って出す。
 * @param {HTMLElement} parent
 * @param {{step?: number}} [o]  step は 1 枚ごとの遅れ [ms]
 */
export function feed(parent, { step = 40 } = {}) {
    const kids = [...parent.children];
    kids.forEach((k, i) => k.style.setProperty('--i', String(i)));
    parent.style.setProperty('--k-feed-step', `${step}ms`);
    const last = kids[kids.length - 1];
    parent.classList.remove('k-feed');
    void parent.offsetWidth;
    parent.classList.add('k-feed');
    if (!last) return Promise.resolve();
    return new Promise((resolve) => {
        const end = () => { last.removeEventListener('animationend', end); resolve(); };
        last.addEventListener('animationend', end);
        setTimeout(end, GIVE_UP_MS + step * kids.length);
    });
}

/** 外から値が書き換わったことを、特色を一瞬乗せて知らせる */
export const reprint = (el) => play(el, 'k-reprint');

/** 決まった値を押印で出す */
export const stamp = (el) => play(el, 'k-stamp');

/** 刷った瞬間の光沢を 1 回走らせる */
export const sheen = (el) => play(el, 'k-sheen-run');

/** 版の待ち（読み込み中の印）を作る */
export function waiting(label = '読み込んでいます') {
    const el = document.createElement('span');
    el.className = 'k-wait';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-label', label);
    el.innerHTML = '<i></i><i></i><i></i>';
    return el;
}
